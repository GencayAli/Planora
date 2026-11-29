import type { Notebook, Page, Section } from '../domain/note-records';

export type PageSummary = Omit<Page, 'contentText'>;
export type NoteWriteResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'missing' | 'deleted' | 'inactiveParent' | 'conflict' | 'duplicateId' };

export type CreateNotebookRecord = { id: string; title: string; nowUtcMs: number };
export type CreateSectionRecord = CreateNotebookRecord & {
  notebookId: string;
  expectedNotebookRevision: number;
};
export type CreatePageRecord = CreateNotebookRecord & {
  sectionId: string;
  contentText: string;
  expectedSectionRevision: number;
};
export type ChangeTitle = { id: string; expectedRevision: number; title: string; nowUtcMs: number };
export type ChangeContent = {
  id: string;
  expectedRevision: number;
  contentText: string;
  nowUtcMs: number;
};
export type DeleteNote = { id: string; expectedRevision: number; nowUtcMs: number };
export type ReorderNotes = {
  expectedIds: readonly string[];
  orderedIds: readonly string[];
  nowUtcMs: number;
};
export type ReorderChildren = ReorderNotes & { parentId: string; expectedParentRevision: number };

/** Persistence contract; every command is atomic and revision guarded. */
export interface NotesRepository {
  createNotebook(input: CreateNotebookRecord): Promise<NoteWriteResult<Notebook>>;
  getNotebook(id: string): Promise<Notebook | null>;
  listNotebooks(): Promise<Notebook[]>;
  renameNotebook(input: ChangeTitle): Promise<NoteWriteResult<Notebook>>;
  reorderNotebooks(input: ReorderNotes): Promise<NoteWriteResult<void>>;
  deleteNotebook(input: DeleteNote): Promise<NoteWriteResult<void>>;

  createSection(input: CreateSectionRecord): Promise<NoteWriteResult<Section>>;
  getSection(id: string): Promise<Section | null>;
  listSections(notebookId: string): Promise<Section[]>;
  renameSection(input: ChangeTitle): Promise<NoteWriteResult<Section>>;
  reorderSections(input: ReorderChildren): Promise<NoteWriteResult<void>>;
  deleteSection(input: DeleteNote): Promise<NoteWriteResult<void>>;

  createPage(input: CreatePageRecord): Promise<NoteWriteResult<Page>>;
  getPage(id: string): Promise<Page | null>;
  listPages(sectionId: string): Promise<PageSummary[]>;
  listRecentPages(limit: number): Promise<PageSummary[]>;
  renamePage(input: ChangeTitle): Promise<NoteWriteResult<Page>>;
  updatePageContent(input: ChangeContent): Promise<NoteWriteResult<Page>>;
  reorderPages(input: ReorderChildren): Promise<NoteWriteResult<void>>;
  deletePage(input: DeleteNote): Promise<NoteWriteResult<void>>;
}
