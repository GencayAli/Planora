import { validateNoteId, validateNoteTitle, validatePageContent } from '../domain/note-records';
import type { NotesRepository, NoteWriteResult, PageSummary } from './notes-repository';
import type { Notebook, Page, Section } from '../domain/note-records';

export type NotesDependencies = {
  repository: NotesRepository;
  ids: { newId(): string };
  clock: { nowUtcMs(): number };
};

function now(deps: NotesDependencies): number {
  const value = deps.clock.nowUtcMs();
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid note clock');
  return value;
}

function revision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER)
    throw new Error('Invalid note revision');
}

function newId(deps: NotesDependencies): string {
  const id = deps.ids.newId();
  validateNoteId(id);
  return id;
}

function order(expectedIds: readonly string[], orderedIds: readonly string[]): void {
  if (!Array.isArray(expectedIds) || !Array.isArray(orderedIds))
    throw new Error('Invalid note order');
  expectedIds.forEach(validateNoteId);
  orderedIds.forEach(validateNoteId);
  if (
    expectedIds.length !== orderedIds.length ||
    new Set(expectedIds).size !== expectedIds.length ||
    new Set(orderedIds).size !== orderedIds.length ||
    orderedIds.some((id) => !expectedIds.includes(id))
  )
    throw new Error('Invalid note order');
}

export function createNotesApplication(deps: NotesDependencies) {
  const repository = deps.repository;
  return {
    createNotebook(title: string): Promise<NoteWriteResult<Notebook>> {
      validateNoteTitle(title);
      return repository.createNotebook({ id: newId(deps), title, nowUtcMs: now(deps) });
    },
    getNotebook(id: string): Promise<Notebook | null> {
      validateNoteId(id);
      return repository.getNotebook(id);
    },
    listNotebooks(): Promise<Notebook[]> {
      return repository.listNotebooks();
    },
    renameNotebook(id: string, expectedRevision: number, title: string) {
      validateNoteId(id);
      revision(expectedRevision);
      validateNoteTitle(title);
      return repository.renameNotebook({ id, expectedRevision, title, nowUtcMs: now(deps) });
    },
    reorderNotebooks(expectedIds: readonly string[], orderedIds: readonly string[]) {
      order(expectedIds, orderedIds);
      return repository.reorderNotebooks({ expectedIds, orderedIds, nowUtcMs: now(deps) });
    },
    deleteNotebook(id: string, expectedRevision: number) {
      validateNoteId(id);
      revision(expectedRevision);
      return repository.deleteNotebook({ id, expectedRevision, nowUtcMs: now(deps) });
    },
    createSection(notebookId: string, expectedNotebookRevision: number, title: string) {
      validateNoteId(notebookId);
      revision(expectedNotebookRevision);
      validateNoteTitle(title);
      return repository.createSection({
        id: newId(deps),
        notebookId,
        expectedNotebookRevision,
        title,
        nowUtcMs: now(deps),
      });
    },
    getSection(id: string): Promise<Section | null> {
      validateNoteId(id);
      return repository.getSection(id);
    },
    listSections(notebookId: string): Promise<Section[]> {
      validateNoteId(notebookId);
      return repository.listSections(notebookId);
    },
    renameSection(id: string, expectedRevision: number, title: string) {
      validateNoteId(id);
      revision(expectedRevision);
      validateNoteTitle(title);
      return repository.renameSection({ id, expectedRevision, title, nowUtcMs: now(deps) });
    },
    reorderSections(
      parentId: string,
      expectedParentRevision: number,
      expectedIds: readonly string[],
      orderedIds: readonly string[],
    ) {
      validateNoteId(parentId);
      revision(expectedParentRevision);
      order(expectedIds, orderedIds);
      return repository.reorderSections({
        parentId,
        expectedParentRevision,
        expectedIds,
        orderedIds,
        nowUtcMs: now(deps),
      });
    },
    deleteSection(id: string, expectedRevision: number) {
      validateNoteId(id);
      revision(expectedRevision);
      return repository.deleteSection({ id, expectedRevision, nowUtcMs: now(deps) });
    },
    createPage(
      sectionId: string,
      expectedSectionRevision: number,
      title: string,
      contentText = '',
    ) {
      validateNoteId(sectionId);
      revision(expectedSectionRevision);
      validateNoteTitle(title);
      validatePageContent(contentText);
      return repository.createPage({
        id: newId(deps),
        sectionId,
        expectedSectionRevision,
        title,
        contentText,
        nowUtcMs: now(deps),
      });
    },
    getPage(id: string): Promise<Page | null> {
      validateNoteId(id);
      return repository.getPage(id);
    },
    listPages(sectionId: string): Promise<PageSummary[]> {
      validateNoteId(sectionId);
      return repository.listPages(sectionId);
    },
    listRecentPages(limit: number): Promise<PageSummary[]> {
      if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid recent page limit');
      return repository.listRecentPages(limit);
    },
    renamePage(id: string, expectedRevision: number, title: string) {
      validateNoteId(id);
      revision(expectedRevision);
      validateNoteTitle(title);
      return repository.renamePage({ id, expectedRevision, title, nowUtcMs: now(deps) });
    },
    updatePageContent(id: string, expectedRevision: number, contentText: string) {
      validateNoteId(id);
      revision(expectedRevision);
      validatePageContent(contentText);
      return repository.updatePageContent({
        id,
        expectedRevision,
        contentText,
        nowUtcMs: now(deps),
      });
    },
    reorderPages(
      parentId: string,
      expectedParentRevision: number,
      expectedIds: readonly string[],
      orderedIds: readonly string[],
    ) {
      validateNoteId(parentId);
      revision(expectedParentRevision);
      order(expectedIds, orderedIds);
      return repository.reorderPages({
        parentId,
        expectedParentRevision,
        expectedIds,
        orderedIds,
        nowUtcMs: now(deps),
      });
    },
    deletePage(id: string, expectedRevision: number) {
      validateNoteId(id);
      revision(expectedRevision);
      return repository.deletePage({ id, expectedRevision, nowUtcMs: now(deps) });
    },
  };
}
