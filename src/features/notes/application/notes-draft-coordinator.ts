import { validatePageContent } from '../domain/note-records';
import type { Page } from '../domain/note-records';
import { createNotesApplication, type NotesDependencies } from './notes';
import type { NoteWriteResult } from './notes-repository';

export type DraftStatus = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'failed';
export type DraftSnapshot = Readonly<{
  pageId: string | null;
  text: string;
  committed: string;
  revision: number;
  status: DraftStatus;
  error: string | null;
  latest: Page | null;
  generation: number;
}>;

export interface DraftAdmission {
  isEditBlocked(): boolean;
  invokeNotesFlush<T>(call: () => Promise<T>): Promise<T>;
}

export interface DraftScheduler {
  now(): number;
  set(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  clear(timer: ReturnType<typeof setTimeout>): void;
}

const defaultScheduler: DraftScheduler = {
  now: () => Date.now(),
  set: (callback, delay) => setTimeout(callback, delay),
  clear: (timer) => clearTimeout(timer),
};

export class StaleNotesOperationError extends Error {
  constructor() {
    super('Notes controller operation is no longer current');
  }
}

export function createNotesDraftCoordinator(
  deps: NotesDependencies,
  admission: DraftAdmission,
  scheduler: DraftScheduler = defaultScheduler,
  isOwned: () => boolean = () => true,
) {
  const app = createNotesApplication(deps);
  const listeners = new Set<() => void>();
  let snapshot: DraftSnapshot = {
    pageId: null,
    text: '',
    committed: '',
    revision: 0,
    status: 'saved',
    error: null,
    latest: null,
    generation: 0,
  };
  let dirtySince: number | null = null;
  let invalidDraft = false;
  let inFlight: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frozen = false;
  let disposed = false;
  let controllerGeneration = 0;
  let lifecycleGeneration = 0;
  let activeEditor: number | null = null;
  const retiredControllers = new Set<number>();

  const publish = (change: Partial<DraftSnapshot>) => {
    snapshot = { ...snapshot, ...change };
    listeners.forEach((listener) => listener());
  };
  const clearTimer = () => {
    if (timer !== null) scheduler.clear(timer);
    timer = null;
  };
  const canWrite = () => !disposed && !frozen && isOwned() && !admission.isEditBlocked();
  const schedule = () => {
    clearTimer();
    if (!canWrite() || !snapshot.pageId || snapshot.status !== 'unsaved') return;
    const delay = Math.min(
      600,
      Math.max(0, 3000 - (scheduler.now() - (dirtySince ?? scheduler.now()))),
    );
    const generation = snapshot.generation;
    timer = scheduler.set(() => {
      timer = null;
      if (generation === snapshot.generation && canWrite()) void flush();
    }, delay);
  };

  async function readback(id: string, forBackup: boolean) {
    return forBackup ? admission.invokeNotesFlush(() => app.getPage(id)) : app.getPage(id);
  }

  async function flush(retry = false, forBackup = false): Promise<boolean> {
    clearTimer();
    if (disposed || !isOwned()) return false;
    if (inFlight) {
      const settled = await inFlight;
      if (!settled) return false;
      if (snapshot.text !== snapshot.committed) return flush(retry, forBackup);
      return true;
    }
    const id = snapshot.pageId;
    if (!id) return true;
    if (snapshot.text === snapshot.committed) {
      publish({ status: 'saved', error: null });
      return true;
    }
    if (invalidDraft) return false;
    if ((snapshot.status === 'failed' || snapshot.status === 'conflict') && !retry) return false;
    if (snapshot.status === 'conflict') return false;
    if (!forBackup && !canWrite()) return false;
    if (forBackup && !frozen) return false;

    const sent = snapshot.text;
    const expected = snapshot.revision;
    publish({ status: 'saving', error: null });
    const task = (async () => {
      try {
        // The repository enters the feature FIFO synchronously. The root owns this call,
        // including its result, after every route controller has detached.
        if (!isOwned() || disposed) return false;
        const outcome = await (forBackup
          ? admission.invokeNotesFlush(() => app.updatePageContent(id, expected, sent))
          : app.updatePageContent(id, expected, sent));
        if (outcome.kind === 'ok') {
          const same = snapshot.text === sent;
          if (snapshot.pageId !== id) return false;
          publish({
            revision: outcome.value.revision,
            committed: sent,
            status: same ? 'saved' : invalidDraft ? 'failed' : 'unsaved',
            error: invalidDraft ? snapshot.error : null,
          });
          if (same) dirtySince = null;
          return true;
        }
        if (outcome.kind === 'conflict') {
          const latest = await readback(id, forBackup);
          publish({
            latest,
            status: 'conflict',
            error:
              'This page changed elsewhere. Your draft is still here. Review the saved version before choosing what to do.',
          });
          return false;
        }
        publish({ status: 'failed', error: writeFailure(outcome) });
        return false;
      } catch {
        try {
          const latest = await readback(id, forBackup);
          if (latest && latest.revision > expected && latest.contentText === sent) {
            const same = snapshot.text === sent;
            publish({
              revision: latest.revision,
              committed: sent,
              status: same ? 'saved' : invalidDraft ? 'failed' : 'unsaved',
              error: invalidDraft ? snapshot.error : null,
            });
            if (same) dirtySince = null;
            return true;
          }
          if (latest && latest.revision !== expected) {
            publish({
              latest,
              status: 'conflict',
              error: 'This page changed elsewhere. Your draft is still here.',
            });
            return false;
          }
        } catch {
          // An uncertain commit remains a failed, retained draft.
        }
        publish({
          status: 'failed',
          error:
            'Notes storage could not complete the request. Your draft is still here. Please retry.',
        });
        return false;
      }
    })();
    inFlight = task;
    const saved = await task;
    if (inFlight === task) inFlight = null;
    if (saved && snapshot.text !== snapshot.committed) {
      if (forBackup) return flush(false, true);
      schedule();
    }
    return saved;
  }

  function writeFailure(outcome: NoteWriteResult<unknown>): string {
    if (outcome.kind === 'duplicateId') return 'Could not create a unique note. Please retry.';
    return 'This note or its parent is no longer available. Reload the list.';
  }

  const assertHandle = (active: boolean, generation: number, lifecycle: number) => {
    if (
      disposed ||
      !active ||
      lifecycle !== lifecycleGeneration ||
      retiredControllers.has(generation) ||
      !isOwned()
    )
      throw new StaleNotesOperationError();
  };
  const activateEditor = (generation: number) => {
    if (activeEditor !== null && activeEditor !== generation) retiredControllers.add(activeEditor);
    activeEditor = generation;
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    attachController() {
      const generation = ++controllerGeneration;
      const lifecycle = lifecycleGeneration;
      let attached = true;
      const handle = {
        generation,
        attach: () => {
          attached = true;
        },
        assert: () => assertHandle(attached, generation, lifecycle),
        current: () =>
          !disposed &&
          attached &&
          lifecycle === lifecycleGeneration &&
          !retiredControllers.has(generation) &&
          isOwned(),
        editor: () => activeEditor === generation,
        detach: () => {
          attached = false;
          if (activeEditor === generation) activeEditor = null;
        },
      };
      return handle;
    },
    openPage(page: Page, handle: { assert(): void; generation: number }): boolean {
      handle.assert();
      if (disposed || !isOwned() || frozen || admission.isEditBlocked()) return false;
      if (snapshot.pageId === page.id) {
        // A new route may take over the same retained draft.
        activateEditor(handle.generation);
        if (
          !inFlight &&
          snapshot.text === snapshot.committed &&
          snapshot.revision !== page.revision
        ) {
          publish({
            text: page.contentText,
            committed: page.contentText,
            revision: page.revision,
            status: 'saved',
            error: null,
            latest: null,
            generation: snapshot.generation + 1,
          });
        }
        return true;
      }
      if (
        inFlight ||
        snapshot.text !== snapshot.committed ||
        snapshot.status === 'failed' ||
        snapshot.status === 'conflict'
      )
        return false;
      clearTimer();
      dirtySince = null;
      invalidDraft = false;
      publish({
        pageId: page.id,
        text: page.contentText,
        committed: page.contentText,
        revision: page.revision,
        status: 'saved',
        error: null,
        latest: null,
        generation: snapshot.generation + 1,
      });
      activateEditor(handle.generation);
      return true;
    },
    edit(text: string, handle: { assert(): void; editor(): boolean }): boolean {
      handle.assert();
      if (!handle.editor() || !canWrite() || !snapshot.pageId) return false;
      if (text === snapshot.text) return true;
      dirtySince ??= scheduler.now();
      let invalid = false;
      try {
        validatePageContent(text);
      } catch {
        invalid = true;
      }
      invalidDraft = invalid;
      publish({
        text,
        generation: snapshot.generation + 1,
        status: invalid
          ? 'failed'
          : text === snapshot.committed && !inFlight
            ? 'saved'
            : inFlight
              ? 'saving'
              : 'unsaved',
        error: invalid
          ? 'This text exceeds 1 MiB or contains unsupported characters. Your draft is still here.'
          : null,
      });
      if (text === snapshot.committed && !inFlight) dirtySince = null;
      schedule();
      return true;
    },
    flush,
    freezeEdits() {
      frozen = true;
      clearTimer();
    },
    resumeEdits() {
      frozen = false;
      schedule();
    },
    async flushAndVerify() {
      const generation = snapshot.generation;
      const id = snapshot.pageId;
      if (!id) return;
      if (!(await flush(false, true))) throw new Error('Notes backup flush failed');
      const saved = await readback(id, true);
      if (
        !saved ||
        saved.revision !== snapshot.revision ||
        saved.contentText !== snapshot.text ||
        snapshot.text !== snapshot.committed ||
        inFlight ||
        generation !== snapshot.generation
      )
        throw new Error('Notes backup flush did not verify committed content');
    },
    hasUnresolvedDraft: () =>
      !!snapshot.pageId && (snapshot.text !== snapshot.committed || !!inFlight),
    useLatestSavedVersion() {
      if (!canWrite() || !snapshot.latest || inFlight) return false;
      const page = snapshot.latest;
      dirtySince = null;
      invalidDraft = false;
      clearTimer();
      publish({
        text: page.contentText,
        committed: page.contentText,
        revision: page.revision,
        status: 'saved',
        error: null,
        latest: null,
        generation: snapshot.generation + 1,
      });
      return true;
    },
    discardDraft() {
      if (!canWrite() || inFlight) return false;
      clearTimer();
      dirtySince = null;
      invalidDraft = false;
      publish({
        text: snapshot.committed,
        status: 'saved',
        error: null,
        latest: null,
        generation: snapshot.generation + 1,
      });
      return true;
    },
    releaseEditor(handle: { generation: number }) {
      if (activeEditor === handle.generation) activeEditor = null;
    },
    invalidateAfterMaintenance() {
      if (disposed || !frozen || inFlight || snapshot.text !== snapshot.committed)
        throw new Error('Notes draft cannot be invalidated during maintenance');
      clearTimer();
      lifecycleGeneration++;
      activeEditor = null;
      publish({
        pageId: null,
        text: '',
        committed: '',
        revision: 0,
        status: 'saved',
        error: null,
        latest: null,
        generation: snapshot.generation + 1,
      });
    },
    dispose() {
      disposed = true;
      controllerGeneration++;
      clearTimer();
      listeners.clear();
      // The root is disposed only with the owner document. An admitted promise may
      // finish, but its result cannot create another write in the retired owner.
    },
  };
}

export type NotesDraftCoordinator = ReturnType<typeof createNotesDraftCoordinator>;
