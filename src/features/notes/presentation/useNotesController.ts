import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { createNotesApplication, type NotesDependencies } from '../application/notes';
import type { NoteWriteResult } from '../application/notes-repository';
import { backupAdmission, type BackupAdmissionController } from '../../../storage/backup-admission';
import { createNotesDraftCoordinator } from '../application/notes-draft-coordinator';
import { useRootNotesCoordinator } from './RootNotesProvider';

export type NoteStage =
  | 'library'
  | 'notebook'
  | 'section'
  | 'page'
  | 'editor'
  | 'new-notebook'
  | 'new-section'
  | 'new-page';
export type NoteCreation = 'notebook' | 'section' | 'page';
export type NoteListItem = { id: string; title: string; revision: number };
export type NoteBookItem = NoteListItem & { detail: string; icon: string; color: string };
export type RecentNoteItem = NoteListItem & { path: string; date: string };
export type NoteSaveStatus = 'saved' | 'unsaved' | 'saving' | 'conflict' | 'failed';
export type NoteAction = 'rename' | 'delete' | null;

const colors = ['#CFE8D4', '#DCE7F1', '#F0E1D2'] as const;
const icons = ['✦', '▤', '◌'] as const;
const historyLimit = 50;

function message(error: unknown): string {
  const value = error instanceof Error ? error.message : String(error);
  if (value.includes('Invalid note title'))
    return 'Enter a title of 1–200 Unicode characters. Spaces alone are not a title.';
  if (value.includes('Invalid page content'))
    return 'This text exceeds 1 MiB or contains unsupported characters. Your draft is still here.';
  return 'Notes storage could not complete the request. Your draft is still here. Please retry.';
}

function resultMessage(result: NoteWriteResult<unknown>): string {
  if (result.kind === 'conflict')
    return 'This note changed elsewhere. Reload the list before retrying.';
  if (result.kind === 'duplicateId') return 'Could not create a unique note. Please retry.';
  return 'This note or its parent is no longer available. Reload the list.';
}

export function useNotesController(
  deps: NotesDependencies,
  screen: string,
  design: string,
  admission: BackupAdmissionController = backupAdmission,
) {
  const app = useMemo(() => createNotesApplication(deps), [deps]);
  const rootCoordinator = useRootNotesCoordinator();
  const [localCoordinator] = useState(() =>
    rootCoordinator ? null : createNotesDraftCoordinator(deps, admission),
  );
  const coordinator = rootCoordinator ?? localCoordinator!;
  const draft = useSyncExternalStore(
    coordinator.subscribe,
    coordinator.getSnapshot,
    coordinator.getSnapshot,
  );
  const [handle] = useState(() => coordinator.attachController());
  const registration = useRef(0);
  useEffect(() => {
    const epoch = ++registration.current;
    const stillCurrent = () => registration.current === epoch;
    handle.attach();
    if (rootCoordinator) return () => handle.detach();
    const fallback = localCoordinator!;
    const unregister = admission.registerNotes(fallback);
    return () => {
      handle.detach();
      unregister();
      queueMicrotask(() => {
        if (stillCurrent()) fallback.dispose();
      });
    };
  }, [admission, handle, localCoordinator, rootCoordinator]);
  const [noteStage, setStage] = useState<NoteStage>('library');
  const [notebookId, setNotebookId] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [pageId, setPageId] = useState<string | null>(null);
  const [selectedNotebook, setSelectedNotebook] = useState('');
  const [selectedSection, setSelectedSection] = useState('');
  const [selectedPage, setSelectedPage] = useState('');
  const [notebookRevision, setNotebookRevision] = useState(0);
  const [sectionRevision, setSectionRevision] = useState(0);
  const [pageRevision, setPageRevision] = useState(0);
  const [notebookItems, setNotebookItems] = useState<NoteBookItem[]>([]);
  const [sectionItems, setSectionItems] = useState<NoteListItem[]>([]);
  const [pageItems, setPageItems] = useState<NoteListItem[]>([]);
  const [recentPages, setRecentPages] = useState<RecentNoteItem[]>([]);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteAction, setNoteAction] = useState<NoteAction>(null);
  const [noteActionDraft, setNoteActionDraft] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [discardArmed, setDiscardArmed] = useState(false);
  const [leaveArmed, setLeaveArmed] = useState(false);
  const noteText = draft.text;
  const saveStatus = draft.status;
  const saveError = draft.error;
  const latestPage = draft.latest;
  const historyRef = useRef({ values: [''], index: 0 });
  const stageRef = useRef<NoteStage>('library');
  const selectionGeneration = useRef(0);
  const renderedSelection = selectionGeneration.current;
  const blocked = () =>
    !handle.current() ||
    selectionGeneration.current !== renderedSelection ||
    admission.isEditBlocked();
  const changedSelection = () => {
    selectionGeneration.current++;
  };
  const refresh = () => setRefreshKey((value) => value + 1);

  useEffect(() => {
    if (screen !== 'notes' && screen !== 'dashboard') return;
    let active = true;
    (async () => {
      await Promise.resolve();
      if (!active) return;
      setNoteLoading(true);
      const books = await app.listNotebooks();
      const bookRows: NoteBookItem[] = [];
      for (const [index, book] of books.entries()) {
        const sections = await app.listSections(book.id);
        bookRows.push({
          id: book.id,
          title: book.title,
          revision: book.revision,
          detail: `${sections.length} ${sections.length === 1 ? 'section' : 'sections'}`,
          icon: icons[index % icons.length]!,
          color: colors[index % colors.length]!,
        });
      }
      const sections = notebookId ? await app.listSections(notebookId) : [];
      const pages = sectionId ? await app.listPages(sectionId) : [];
      const recent = await app.listRecentPages(6);
      const recentRows: RecentNoteItem[] = [];
      for (const page of recent) {
        const section = await app.getSection(page.sectionId);
        const notebook = section ? await app.getNotebook(section.notebookId) : null;
        if (section && notebook)
          recentRows.push({
            id: page.id,
            title: page.title,
            revision: page.revision,
            path: `${notebook.title} / ${section.title}`,
            date: '',
          });
      }
      if (!active) return;
      setNotebookItems(bookRows);
      setSectionItems(sections.map(({ id, title, revision }) => ({ id, title, revision })));
      setPageItems(pages.map(({ id, title, revision }) => ({ id, title, revision })));
      setRecentPages(recentRows);
      setNoteError(null);
    })()
      .catch((error) => {
        if (active) setNoteError(message(error));
      })
      .finally(() => {
        if (active) setNoteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [app, screen, design, notebookId, sectionId, refreshKey]);

  const setDraftText = (text: string) => {
    try {
      coordinator.edit(text, handle);
    } catch (error) {
      if (handle.current()) setNoteError(message(error));
    }
  };
  const setNoteText = (text: string) => {
    if (blocked() || text === coordinator.getSnapshot().text) return;
    setLeaveArmed(false);
    const history = historyRef.current;
    const values = [...history.values.slice(0, history.index + 1), text].slice(-historyLimit);
    historyRef.current = { values, index: values.length - 1 };
    setDraftText(text);
  };
  const undoNoteText = () => {
    if (blocked()) return;
    const history = historyRef.current;
    if (history.index === 0) return;
    historyRef.current = { ...history, index: history.index - 1 };
    setDraftText(history.values[history.index - 1]!);
  };
  const redoNoteText = () => {
    if (blocked()) return;
    const history = historyRef.current;
    if (history.index >= history.values.length - 1) return;
    historyRef.current = { ...history, index: history.index + 1 };
    setDraftText(history.values[history.index + 1]!);
  };

  const changeStage = async (next: NoteStage): Promise<boolean> => {
    if (blocked()) return false;
    if (stageRef.current === 'editor' && next !== 'editor' && !(await coordinator.flush()))
      return false;
    if (blocked()) return false;
    if (next === 'editor') {
      if (!pageId) return false;
      setNoteBusy(true);
      try {
        const page = await app.getPage(pageId);
        if (blocked()) return false;
        if (!page) {
          setNoteError('This page is no longer available.');
          return false;
        }
        if (!coordinator.openPage(page, handle)) {
          setNoteError('Save or resolve the current draft before opening another page.');
          return false;
        }
        historyRef.current = { values: [coordinator.getSnapshot().text], index: 0 };
        setDiscardArmed(false);
        setLeaveArmed(false);
      } catch (error) {
        setNoteError(message(error));
        return false;
      } finally {
        setNoteBusy(false);
      }
    } else if (stageRef.current === 'editor') coordinator.releaseEditor(handle);
    if (stageRef.current !== next) changedSelection();
    stageRef.current = next;
    setStage(next);
    setNoteAction(null);
    return true;
  };
  const leaveNotes = async (): Promise<boolean> => {
    if (blocked()) return false;
    if (stageRef.current === 'editor' && !(await coordinator.flush())) return false;
    if (blocked()) return false;
    coordinator.releaseEditor(handle);
    if (stageRef.current !== 'library') changedSelection();
    stageRef.current = 'library';
    setStage('library');
    setNoteAction(null);
    return true;
  };
  const openNotes = () => {
    if (blocked()) return;
    if (stageRef.current !== 'library') changedSelection();
    stageRef.current = 'library';
    setStage('library');
    setNoteAction(null);
    refresh();
  };
  const openNotebook = (id: string) => {
    if (blocked()) return;
    const book = notebookItems.find((row) => row.id === id);
    if (!book) return;
    setNotebookId(id);
    setSelectedNotebook(book.title);
    setNotebookRevision(book.revision);
    setSectionId(null);
    changedSelection();
    stageRef.current = 'notebook';
    setStage('notebook');
    setNoteAction(null);
  };
  const openSection = (id: string) => {
    if (blocked()) return;
    const section = sectionItems.find((row) => row.id === id);
    if (!section) return;
    setSectionId(id);
    setSelectedSection(section.title);
    setSectionRevision(section.revision);
    changedSelection();
    stageRef.current = 'section';
    setStage('section');
    setNoteAction(null);
  };
  const openPage = (id: string) => {
    if (blocked()) return;
    const page = pageItems.find((row) => row.id === id);
    if (!page) return;
    setPageId(id);
    setSelectedPage(page.title);
    setPageRevision(page.revision);
    changedSelection();
    stageRef.current = 'page';
    setStage('page');
    setNoteAction(null);
  };
  const openRecentPage = async (id: string) => {
    if (blocked()) return;
    try {
      const page = await app.getPage(id);
      const section = page ? await app.getSection(page.sectionId) : null;
      const book = section ? await app.getNotebook(section.notebookId) : null;
      if (blocked()) return;
      if (!page || !section || !book) {
        setNoteError('This page is no longer available.');
        refresh();
        return;
      }
      setNotebookId(book.id);
      setSelectedNotebook(book.title);
      setNotebookRevision(book.revision);
      setSectionId(section.id);
      setSelectedSection(section.title);
      setSectionRevision(section.revision);
      setPageId(page.id);
      setSelectedPage(page.title);
      setPageRevision(page.revision);
      changedSelection();
      stageRef.current = 'page';
      setStage('page');
      setNoteAction(null);
    } catch (error) {
      setNoteError(message(error));
    }
  };
  const startNoteCreate = (kind: NoteCreation) => {
    setNoteDraft('');
    setNoteError(null);
    setNoteAction(null);
    const next: NoteStage = `new-${kind}`;
    changedSelection();
    stageRef.current = next;
    setStage(next);
  };
  const cancelNoteCreate = () => {
    setNoteDraft('');
    setNoteError(null);
    const next: NoteStage =
      noteStage === 'new-section' ? 'notebook' : noteStage === 'new-page' ? 'section' : 'library';
    changedSelection();
    stageRef.current = next;
    setStage(next);
  };
  const commitNoteCreate = async () => {
    if (noteBusy || blocked()) return;
    setNoteBusy(true);
    setNoteError(null);
    try {
      let outcome: NoteWriteResult<unknown>;
      if (noteStage === 'new-notebook') outcome = await app.createNotebook(noteDraft);
      else if (noteStage === 'new-section' && notebookId) {
        const parent = await app.getNotebook(notebookId);
        if (blocked()) return;
        outcome = parent
          ? await app.createSection(notebookId, parent.revision, noteDraft)
          : { kind: 'missing' };
      } else if (noteStage === 'new-page' && sectionId) {
        const parent = await app.getSection(sectionId);
        if (blocked()) return;
        outcome = parent
          ? await app.createPage(sectionId, parent.revision, noteDraft)
          : { kind: 'missing' };
      } else return;
      if (outcome.kind !== 'ok') {
        setNoteError(resultMessage(outcome));
        return;
      }
      if (noteStage === 'new-section' && notebookId) {
        const parent = await app.getNotebook(notebookId);
        if (parent) setNotebookRevision(parent.revision);
      } else if (noteStage === 'new-page' && sectionId) {
        const parent = await app.getSection(sectionId);
        if (parent) setSectionRevision(parent.revision);
      }
      cancelNoteCreate();
      refresh();
    } catch (error) {
      setNoteError(message(error));
    } finally {
      setNoteBusy(false);
    }
  };
  const useLatestSavedVersion = () => {
    if (blocked()) return;
    if (!latestPage) return;
    if (!discardArmed) {
      setDiscardArmed(true);
      return;
    }
    if (!coordinator.useLatestSavedVersion()) return;
    historyRef.current = { values: [latestPage.contentText], index: 0 };
    setDiscardArmed(false);
    setLeaveArmed(false);
  };
  const discardDraftAndLeave = () => {
    if (blocked()) return;
    if (!leaveArmed) {
      setLeaveArmed(true);
      return;
    }
    if (!coordinator.discardDraft()) return;
    setLeaveArmed(false);
    changedSelection();
    stageRef.current = 'library';
    setStage('library');
    refresh();
  };

  const selectedActionTarget = () => {
    if (noteStage === 'notebook' && notebookId)
      return {
        kind: 'notebook' as const,
        id: notebookId,
        title: selectedNotebook,
        revision: notebookRevision,
      };
    if (noteStage === 'section' && sectionId)
      return {
        kind: 'section' as const,
        id: sectionId,
        title: selectedSection,
        revision: sectionRevision,
      };
    if (noteStage === 'page' && pageId)
      return { kind: 'page' as const, id: pageId, title: selectedPage, revision: pageRevision };
    return null;
  };
  const startNoteRename = () => {
    const target = selectedActionTarget();
    if (!target) return;
    setNoteActionDraft(target.title);
    setNoteError(null);
    setNoteAction('rename');
  };
  const startNoteDelete = () => {
    if (!selectedActionTarget()) return;
    setNoteError(null);
    setNoteAction('delete');
  };
  const cancelNoteAction = () => {
    setNoteAction(null);
    setNoteError(null);
  };
  const commitNoteRename = async () => {
    const target = selectedActionTarget();
    if (noteBusy || noteAction !== 'rename' || !target || blocked()) return;
    setNoteBusy(true);
    setNoteError(null);
    try {
      const outcome =
        target.kind === 'notebook'
          ? await app.renameNotebook(target.id, target.revision, noteActionDraft)
          : target.kind === 'section'
            ? await app.renameSection(target.id, target.revision, noteActionDraft)
            : await app.renamePage(target.id, target.revision, noteActionDraft);
      if (outcome.kind !== 'ok') {
        setNoteError(resultMessage(outcome));
        return;
      }
      if (target.kind === 'notebook') {
        setSelectedNotebook(noteActionDraft);
        setNotebookRevision(outcome.value.revision);
      } else if (target.kind === 'section') {
        setSelectedSection(noteActionDraft);
        setSectionRevision(outcome.value.revision);
      } else {
        setSelectedPage(noteActionDraft);
        setPageRevision(outcome.value.revision);
      }
      setNoteAction(null);
      refresh();
    } catch (error) {
      setNoteError(message(error));
    } finally {
      setNoteBusy(false);
    }
  };
  const confirmNoteDelete = async () => {
    const target = selectedActionTarget();
    if (noteBusy || noteAction !== 'delete' || !target || blocked()) return;
    setNoteBusy(true);
    setNoteError(null);
    try {
      const outcome =
        target.kind === 'notebook'
          ? await app.deleteNotebook(target.id, target.revision)
          : target.kind === 'section'
            ? await app.deleteSection(target.id, target.revision)
            : await app.deletePage(target.id, target.revision);
      if (outcome.kind !== 'ok') {
        setNoteError(resultMessage(outcome));
        return;
      }
      if (target.kind === 'notebook') {
        setNotebookId(null);
        setSectionId(null);
        setPageId(null);
        changedSelection();
        stageRef.current = 'library';
        setStage('library');
      } else if (target.kind === 'section') {
        setSectionId(null);
        setPageId(null);
        changedSelection();
        stageRef.current = 'notebook';
        setStage('notebook');
        const parent = notebookId ? await app.getNotebook(notebookId) : null;
        if (parent) setNotebookRevision(parent.revision);
      } else {
        setPageId(null);
        changedSelection();
        stageRef.current = 'section';
        setStage('section');
        const parent = sectionId ? await app.getSection(sectionId) : null;
        if (parent) setSectionRevision(parent.revision);
      }
      setNoteAction(null);
      refresh();
    } catch (error) {
      setNoteError(message(error));
    } finally {
      setNoteBusy(false);
    }
  };
  const moveSelectedNote = async (direction: -1 | 1) => {
    const target = selectedActionTarget();
    if (noteBusy || !target || blocked()) return;
    const siblings =
      target.kind === 'notebook'
        ? notebookItems
        : target.kind === 'section'
          ? sectionItems
          : pageItems;
    const expectedIds = siblings.map((item) => item.id);
    const index = expectedIds.indexOf(target.id);
    const swap = index + direction;
    if (index < 0 || swap < 0 || swap >= expectedIds.length) return;
    const orderedIds = [...expectedIds];
    [orderedIds[index], orderedIds[swap]] = [orderedIds[swap]!, orderedIds[index]!];
    setNoteBusy(true);
    setNoteError(null);
    try {
      let outcome: NoteWriteResult<void>;
      if (target.kind === 'notebook') outcome = await app.reorderNotebooks(expectedIds, orderedIds);
      else if (target.kind === 'section' && notebookId) {
        const parent = notebookItems.find((item) => item.id === notebookId);
        outcome = parent
          ? await app.reorderSections(notebookId, parent.revision, expectedIds, orderedIds)
          : { kind: 'missing' };
      } else if (target.kind === 'page' && sectionId) {
        const parent = sectionItems.find((item) => item.id === sectionId);
        outcome = parent
          ? await app.reorderPages(sectionId, parent.revision, expectedIds, orderedIds)
          : { kind: 'missing' };
      } else return;
      if (outcome.kind !== 'ok') {
        setNoteError(resultMessage(outcome));
        return;
      }
      const selected =
        target.kind === 'notebook'
          ? await app.getNotebook(target.id)
          : target.kind === 'section'
            ? await app.getSection(target.id)
            : await app.getPage(target.id);
      if (selected) {
        if (target.kind === 'notebook') setNotebookRevision(selected.revision);
        else if (target.kind === 'section') setSectionRevision(selected.revision);
        else setPageRevision(selected.revision);
      }
      refresh();
    } catch (error) {
      setNoteError(message(error));
    } finally {
      setNoteBusy(false);
    }
  };

  return {
    noteStage,
    setNoteStage: changeStage,
    leaveNotes,
    openNotes,
    selectedNotebook,
    selectedSection,
    selectedPage,
    notebookItems,
    sectionItems,
    pageItems,
    recentPages,
    openNotebook,
    openSection,
    openPage,
    openRecentPage,
    noteDraft,
    setNoteDraft,
    startNoteCreate,
    commitNoteCreate,
    cancelNoteCreate,
    noteError,
    noteLoading,
    noteBusy,
    noteAction,
    noteActionDraft,
    setNoteActionDraft,
    startNoteRename,
    startNoteDelete,
    cancelNoteAction,
    commitNoteRename,
    confirmNoteDelete,
    moveSelectedNote,
    noteText,
    setNoteText,
    undoNoteText,
    redoNoteText,
    saveStatus,
    saveError,
    saveNow: () => (blocked() ? Promise.resolve(false) : coordinator.flush()),
    retrySave: () => (blocked() ? Promise.resolve(false) : coordinator.flush(true)),
    latestSavedText: latestPage?.contentText ?? null,
    discardArmed,
    useLatestSavedVersion,
    leaveArmed,
    discardDraftAndLeave,
  };
}
