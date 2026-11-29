import { createNotesApplication } from '../src/features/notes/application/notes';
import {
  createNotesDraftCoordinator,
  StaleNotesOperationError,
} from '../src/features/notes/application/notes-draft-coordinator';
import { createBackupAdmissionController } from '../src/storage/backup-admission';
import { syntheticNotes } from './notes-ui-fixture';

async function setup() {
  const fixture = syntheticNotes();
  const app = createNotesApplication(fixture.deps);
  const book = await app.createNotebook('Book');
  if (book.kind !== 'ok') throw new Error('Book fixture failed');
  const section = await app.createSection(book.value.id, book.value.revision, 'Section');
  if (section.kind !== 'ok') throw new Error('Section fixture failed');
  const page = await app.createPage(section.value.id, section.value.revision, 'Page', 'Original');
  if (page.kind !== 'ok') throw new Error('Page fixture failed');
  const admission = createBackupAdmissionController();
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let owned = true;
  const draft = createNotesDraftCoordinator(
    fixture.deps,
    admission,
    {
      now: () => 1000,
      set: (callback) => {
        const id = ++nextTimer;
        timers.set(id, callback);
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      clear: (timer) => {
        timers.delete(timer as unknown as number);
      },
    },
    () => owned,
  );
  const fire = () => {
    const callbacks = [...timers.values()];
    timers.clear();
    callbacks.forEach((callback) => callback());
  };
  return {
    fixture,
    app,
    page: page.value,
    admission,
    draft,
    timers,
    fire,
    loseOwnership: () => {
      owned = false;
    },
  };
}

it('keeps one root draft and timer after route disposal, then reattaches without losing text', async () => {
  const h = await setup();
  const old = h.draft.attachController();
  expect(h.draft.openPage(h.page, old)).toBe(true);
  expect(h.draft.edit('Detached draft', old)).toBe(true);
  expect(h.timers.size).toBe(1);
  old.detach();
  expect(() => h.draft.edit('Stale overwrite', old)).toThrow(StaleNotesOperationError);
  const next = h.draft.attachController();
  expect(h.draft.openPage(h.page, next)).toBe(true);
  expect(h.draft.getSnapshot().text).toBe('Detached draft');
  h.fire();
  await Promise.resolve();
  await h.draft.flush();
  expect((await h.app.getPage(h.page.id))?.contentText).toBe('Detached draft');
  expect(h.draft.getSnapshot().status).toBe('saved');
});

it('retires old Notes handles when verified maintenance invalidates the root draft', async () => {
  const h = await setup();
  const old = h.draft.attachController();
  expect(h.draft.openPage(h.page, old)).toBe(true);
  h.draft.freezeEdits();
  h.draft.invalidateAfterMaintenance();
  h.draft.resumeEdits();
  expect(h.draft.getSnapshot().pageId).toBeNull();
  expect(() => h.draft.openPage(h.page, old)).toThrow(StaleNotesOperationError);
  const fresh = h.draft.attachController();
  expect(h.draft.openPage(h.page, fresh)).toBe(true);
});

it('blocks another page while a failed draft is retained and allows explicit retry', async () => {
  const h = await setup();
  const section = await h.app.getSection(h.page.sectionId);
  if (!section) throw new Error('Section fixture missing');
  const second = await h.app.createPage(h.page.sectionId, section.revision, 'Other');
  if (second.kind !== 'ok') throw new Error('Second page fixture failed');
  const handle = h.draft.attachController();
  h.draft.openPage(h.page, handle);
  h.draft.edit('Recoverable text', handle);
  const write = h.fixture.repository.updatePageContent;
  h.fixture.repository.updatePageContent = async () => {
    throw new Error('Synthetic SQLite failure');
  };
  expect(await h.draft.flush()).toBe(false);
  expect(h.draft.getSnapshot().status).toBe('failed');
  expect(h.draft.openPage(second.value, handle)).toBe(false);
  h.fixture.repository.updatePageContent = write;
  expect(await h.draft.flush(true)).toBe(true);
  expect(h.draft.openPage(second.value, handle)).toBe(true);
  expect((await h.app.getPage(h.page.id))?.contentText).toBe('Recoverable text');
});

it('waits for an in-flight save and persists a newer edit without duplicate writers', async () => {
  const h = await setup();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const write = h.fixture.repository.updatePageContent;
  let calls = 0;
  h.fixture.repository.updatePageContent = async (input) => {
    calls++;
    if (calls === 1) await gate;
    return write(input);
  };
  const handle = h.draft.attachController();
  h.draft.openPage(h.page, handle);
  h.draft.edit('First', handle);
  const saving = h.draft.flush();
  h.draft.edit('Second', handle);
  handle.detach();
  release();
  expect(await saving).toBe(true);
  expect(await h.draft.flush()).toBe(true);
  expect(calls).toBe(2);
  expect((await h.app.getPage(h.page.id))?.contentText).toBe('Second');
});

it('keeps the root participant visible to backup after the controller detaches', async () => {
  const h = await setup();
  const unregister = h.admission.registerNotes(h.draft);
  try {
    const handle = h.draft.attachController();
    h.draft.openPage(h.page, handle);
    h.draft.edit('Backup sees this', handle);
    handle.detach();
    const barrier = h.admission.begin();
    try {
      expect(barrier.participants).toHaveLength(1);
      await barrier.participants[0]!.flushAndVerify();
      barrier.freeze();
      expect((await h.app.getPage(h.page.id))?.contentText).toBe('Backup sees this');
    } finally {
      barrier.release();
    }
  } finally {
    unregister();
  }
});

it('rejects edits and fresh saves after ownership loss', async () => {
  const h = await setup();
  const handle = h.draft.attachController();
  h.draft.openPage(h.page, handle);
  h.draft.edit('Local only', handle);
  h.loseOwnership();
  expect(() => h.draft.edit('Unsafe', handle)).toThrow(StaleNotesOperationError);
  expect(await h.draft.flush()).toBe(false);
  expect((await h.app.getPage(h.page.id))?.contentText).toBe('Original');
});

it('prevents an older editor from changing a draft after a new controller attaches', async () => {
  const h = await setup();
  const old = h.draft.attachController();
  h.draft.openPage(h.page, old);
  h.draft.edit('First controller', old);
  const next = h.draft.attachController();
  expect(h.draft.openPage(h.page, next)).toBe(true);
  expect(old.current()).toBe(false);
  expect(() => h.draft.edit('Late old callback', old)).toThrow(StaleNotesOperationError);
  old.detach();
  expect(h.draft.edit('Current controller', next)).toBe(true);
  expect(h.draft.getSnapshot().text).toBe('Current controller');
});

it('drains an in-flight write before the frozen backup flushes a newer revision', async () => {
  const h = await setup();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const write = h.fixture.repository.updatePageContent;
  let calls = 0;
  h.fixture.repository.updatePageContent = async (input) => {
    calls++;
    if (calls === 1) await gate;
    return write(input);
  };
  const handle = h.draft.attachController();
  h.draft.openPage(h.page, handle);
  h.draft.edit('Before freeze', handle);
  const saving = h.draft.flush();
  h.draft.edit('At freeze', handle);
  const unregister = h.admission.registerNotes(h.draft);
  const barrier = h.admission.begin();
  try {
    const verifying = barrier.participants[0]!.flushAndVerify();
    release();
    await saving;
    await verifying;
    barrier.freeze();
    expect(calls).toBe(2);
    expect((await h.app.getPage(h.page.id))?.contentText).toBe('At freeze');
  } finally {
    barrier.release();
    unregister();
  }
});
