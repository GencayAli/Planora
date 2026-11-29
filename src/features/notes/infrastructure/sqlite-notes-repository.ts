import type { SQLiteDatabase } from 'expo-sqlite';

import { featureDatabase } from '../../../storage/feature-database';
import type {
  ChangeContent,
  ChangeTitle,
  CreateNotebookRecord,
  CreatePageRecord,
  CreateSectionRecord,
  DeleteNote,
  NoteWriteResult,
  NotesRepository,
  PageSummary,
  ReorderChildren,
  ReorderNotes,
} from '../application/notes-repository';
import {
  validateNoteId,
  validateNoteTitle,
  validatePageContent,
  validateStoredNotebook,
  validateStoredPage,
  validateStoredSection,
} from '../domain/note-records';
import type { Notebook, Page, Section } from '../domain/note-records';

type Coordinator = Pick<typeof featureDatabase, 'run'>;
type Row = {
  id: string;
  title: string;
  position: number;
  created_at_utc_ms: number;
  modified_at_utc_ms: number;
  revision: number;
  deleted_at_utc_ms: number | null;
  notebook_id?: string;
  section_id?: string;
  content_text?: string;
};
type Kind = 'notebooks' | 'sections' | 'pages';
const table = {
  notebooks: 'notes_notebooks',
  sections: 'notes_sections',
  pages: 'notes_pages',
} as const;
const parentColumn = { sections: 'notebook_id', pages: 'section_id' } as const;
const base =
  'id, title, position, created_at_utc_ms, modified_at_utc_ms, revision, deleted_at_utc_ms';
const columns = {
  notebooks: base,
  sections: `${base}, notebook_id`,
  pages: `${base}, section_id, content_text`,
};
const active = 'deleted_at_utc_ms IS NULL';
const ok = <T>(value: T): NoteWriteResult<T> => ({ kind: 'ok', value });
const fail = (kind: Exclude<NoteWriteResult<never>['kind'], 'ok'>): NoteWriteResult<never> => ({
  kind,
});

function time(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid note time');
}
function revision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER)
    throw new Error('Invalid note revision');
}
function checkOrder(input: ReorderNotes): void {
  time(input.nowUtcMs);
  if (!Array.isArray(input.expectedIds) || !Array.isArray(input.orderedIds))
    throw new Error('Invalid note order');
  input.expectedIds.forEach(validateNoteId);
  input.orderedIds.forEach(validateNoteId);
  if (
    input.expectedIds.length !== input.orderedIds.length ||
    new Set(input.expectedIds).size !== input.expectedIds.length ||
    new Set(input.orderedIds).size !== input.orderedIds.length ||
    input.orderedIds.some((id) => !input.expectedIds.includes(id))
  )
    throw new Error('Invalid note order');
}
function mapped(kind: 'notebooks', row: Row): Notebook;
function mapped(kind: 'sections', row: Row): Section;
function mapped(kind: 'pages', row: Row): Page;
function mapped(kind: Kind, row: Row): Notebook | Section | Page {
  const baseRecord = {
    id: row.id,
    title: row.title,
    position: row.position,
    createdAtUtcMs: row.created_at_utc_ms,
    modifiedAtUtcMs: row.modified_at_utc_ms,
    revision: row.revision,
    deletedAtUtcMs: row.deleted_at_utc_ms,
  };
  if (kind === 'notebooks') return validateStoredNotebook(baseRecord);
  if (kind === 'sections')
    return validateStoredSection({ ...baseRecord, notebookId: row.notebook_id! });
  return validateStoredPage({
    ...baseRecord,
    sectionId: row.section_id!,
    contentText: row.content_text!,
  });
}
function pageSummary(row: Row): PageSummary {
  const { contentText: _contentText, ...summary } = mapped('pages', { ...row, content_text: '' });
  return summary;
}
async function raw(db: SQLiteDatabase, kind: Kind, id: string): Promise<Row | null> {
  return db.getFirstAsync<Row>(`SELECT ${columns[kind]} FROM ${table[kind]} WHERE id = ?`, id);
}
async function existsAnywhere(db: SQLiteDatabase, id: string): Promise<boolean> {
  for (const kind of ['notebooks', 'sections', 'pages'] as const)
    if (await db.getFirstAsync(`SELECT id FROM ${table[kind]} WHERE id = ?`, id)) return true;
  return false;
}
async function hierarchy(
  db: SQLiteDatabase,
  kind: Kind,
  row: Row,
): Promise<'ok' | 'inactiveParent'> {
  if (kind === 'notebooks') return 'ok';
  const section = kind === 'pages' ? await raw(db, 'sections', row.section_id!) : row;
  if (!section || section.deleted_at_utc_ms !== null) return 'inactiveParent';
  const notebook = await raw(db, 'notebooks', section.notebook_id!);
  return notebook?.deleted_at_utc_ms === null ? 'ok' : 'inactiveParent';
}
async function target(
  db: SQLiteDatabase,
  kind: Kind,
  id: string,
  expectedRevision: number,
): Promise<Row | NoteWriteResult<never>> {
  const row = await raw(db, kind, id);
  if (!row) return fail('missing');
  if (row.deleted_at_utc_ms !== null) return fail('deleted');
  if ((await hierarchy(db, kind, row)) !== 'ok') return fail('inactiveParent');
  if (row.revision !== expectedRevision) return fail('conflict');
  return row;
}
function isFailure(value: Row | NoteWriteResult<never>): value is NoteWriteResult<never> {
  return 'kind' in value;
}
async function bump(
  db: SQLiteDatabase,
  kind: 'notebooks' | 'sections',
  row: Row,
  nowUtcMs: number,
): Promise<void> {
  revision(row.revision);
  const result = await db.runAsync(
    `UPDATE ${table[kind]} SET revision = ?, modified_at_utc_ms = ? WHERE id = ? AND revision = ? AND ${active}`,
    row.revision + 1,
    Math.max(nowUtcMs, row.modified_at_utc_ms),
    row.id,
    row.revision,
  );
  if (result.changes !== 1) throw new Error('Notes parent changed during write');
}
async function appendPosition(db: SQLiteDatabase, kind: Kind, parentId?: string): Promise<number> {
  const clause =
    parentId === undefined ? '' : ` AND ${parentColumn[kind as 'sections' | 'pages']} = ?`;
  const result = await db.getFirstAsync<{ maximum: number }>(
    `SELECT COALESCE(MAX(position), -1) AS maximum FROM ${table[kind]} WHERE ${active}${clause}`,
    ...(parentId === undefined ? [] : [parentId]),
  );
  const position = result!.maximum + 1;
  if (!Number.isSafeInteger(position)) throw new Error('Notes position capacity exceeded');
  return position;
}
async function markDeleted(db: SQLiteDatabase, kind: Kind, row: Row, at: number): Promise<void> {
  revision(row.revision);
  const stamp = Math.max(at, row.modified_at_utc_ms);
  const result = await db.runAsync(
    `UPDATE ${table[kind]} SET deleted_at_utc_ms = ?, modified_at_utc_ms = ?, revision = ? WHERE id = ? AND revision = ? AND ${active}`,
    stamp,
    stamp,
    row.revision + 1,
    row.id,
    row.revision,
  );
  if (result.changes !== 1) throw new Error('Notes delete changed during write');
}
async function children(
  db: SQLiteDatabase,
  kind: 'sections' | 'pages',
  parentId: string,
): Promise<Row[]> {
  return db.getAllAsync<Row>(
    `SELECT ${columns[kind]} FROM ${table[kind]} WHERE ${parentColumn[kind]} = ? AND ${active} ORDER BY position, id`,
    parentId,
  );
}

export class SqliteNotesRepository implements NotesRepository {
  constructor(private readonly coordinator: Coordinator = featureDatabase) {}

  private read<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
    return this.coordinator.run(operation);
  }
  private write<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
    return this.read(async (db) => {
      let value!: T;
      await db.withTransactionAsync(async () => {
        value = await operation(db);
      });
      return value;
    });
  }
  private async get<K extends Kind>(
    kind: K,
    id: string,
  ): Promise<Notebook | Section | Page | null> {
    validateNoteId(id);
    return this.read(async (db) => {
      const row = await raw(db, kind, id);
      return row?.deleted_at_utc_ms === null && (await hierarchy(db, kind, row)) === 'ok'
        ? mapped(kind as 'notebooks', row)
        : null;
    });
  }
  private async list<K extends Kind>(
    kind: K,
    parentId?: string,
  ): Promise<(Notebook | Section | Page)[]> {
    if (parentId !== undefined) validateNoteId(parentId);
    return this.read(async (db) => {
      const where =
        parentId === undefined ? '' : ` AND ${parentColumn[kind as 'sections' | 'pages']} = ?`;
      const rows = await db.getAllAsync<Row>(
        `SELECT ${columns[kind]} FROM ${table[kind]} WHERE ${active}${where} ORDER BY position, id`,
        ...(parentId === undefined ? [] : [parentId]),
      );
      const visible: (Notebook | Section | Page)[] = [];
      for (const row of rows)
        if ((await hierarchy(db, kind, row)) === 'ok')
          visible.push(mapped(kind as 'notebooks', row));
      return visible;
    });
  }
  getNotebook(id: string): Promise<Notebook | null> {
    return this.get('notebooks', id) as Promise<Notebook | null>;
  }
  listNotebooks(): Promise<Notebook[]> {
    return this.list('notebooks') as Promise<Notebook[]>;
  }
  getSection(id: string): Promise<Section | null> {
    return this.get('sections', id) as Promise<Section | null>;
  }
  listSections(notebookId: string): Promise<Section[]> {
    return this.list('sections', notebookId) as Promise<Section[]>;
  }
  getPage(id: string): Promise<Page | null> {
    return this.get('pages', id) as Promise<Page | null>;
  }
  listPages(sectionId: string): Promise<PageSummary[]> {
    validateNoteId(sectionId);
    return this.read(async (db) => {
      const rows = await db.getAllAsync<Row>(
        `SELECT p.${base.replaceAll(', ', ', p.')}, p.section_id FROM notes_pages p
         JOIN notes_sections s ON s.id = p.section_id AND s.deleted_at_utc_ms IS NULL
         JOIN notes_notebooks n ON n.id = s.notebook_id AND n.deleted_at_utc_ms IS NULL
         WHERE p.section_id = ? AND p.deleted_at_utc_ms IS NULL ORDER BY p.position, p.id`,
        sectionId,
      );
      return rows.map(pageSummary);
    });
  }
  listRecentPages(limit: number): Promise<PageSummary[]> {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid recent page limit');
    return this.read(async (db) => {
      const rows = await db.getAllAsync<Row>(
        `SELECT p.${base.replaceAll(', ', ', p.')}, p.section_id FROM notes_pages p
         JOIN notes_sections s ON s.id = p.section_id AND s.deleted_at_utc_ms IS NULL
         JOIN notes_notebooks n ON n.id = s.notebook_id AND n.deleted_at_utc_ms IS NULL
         WHERE p.deleted_at_utc_ms IS NULL ORDER BY p.modified_at_utc_ms DESC, p.id LIMIT ?`,
        limit,
      );
      return rows.map(pageSummary);
    });
  }

  createNotebook(input: CreateNotebookRecord): Promise<NoteWriteResult<Notebook>> {
    validateNoteId(input.id);
    validateNoteTitle(input.title);
    time(input.nowUtcMs);
    return this.write(async (db) => {
      if (await existsAnywhere(db, input.id)) return fail('duplicateId');
      const position = await appendPosition(db, 'notebooks');
      await db.runAsync(
        `INSERT INTO notes_notebooks (${base}) VALUES (?, ?, ?, ?, ?, 1, NULL)`,
        input.id,
        input.title,
        position,
        input.nowUtcMs,
        input.nowUtcMs,
      );
      return ok(mapped('notebooks', (await raw(db, 'notebooks', input.id))!));
    });
  }
  createSection(input: CreateSectionRecord): Promise<NoteWriteResult<Section>> {
    validateNoteId(input.id);
    validateNoteId(input.notebookId);
    validateNoteTitle(input.title);
    revision(input.expectedNotebookRevision);
    time(input.nowUtcMs);
    return this.write(async (db) => {
      if (await existsAnywhere(db, input.id)) return fail('duplicateId');
      const parent = await target(
        db,
        'notebooks',
        input.notebookId,
        input.expectedNotebookRevision,
      );
      if (isFailure(parent)) return parent;
      const position = await appendPosition(db, 'sections', input.notebookId);
      const stamp = Math.max(input.nowUtcMs, parent.modified_at_utc_ms);
      await db.runAsync(
        `INSERT INTO notes_sections (${base}, notebook_id) VALUES (?, ?, ?, ?, ?, 1, NULL, ?)`,
        input.id,
        input.title,
        position,
        stamp,
        stamp,
        input.notebookId,
      );
      await bump(db, 'notebooks', parent, stamp);
      return ok(mapped('sections', (await raw(db, 'sections', input.id))!));
    });
  }
  createPage(input: CreatePageRecord): Promise<NoteWriteResult<Page>> {
    validateNoteId(input.id);
    validateNoteId(input.sectionId);
    validateNoteTitle(input.title);
    validatePageContent(input.contentText);
    revision(input.expectedSectionRevision);
    time(input.nowUtcMs);
    return this.write(async (db) => {
      if (await existsAnywhere(db, input.id)) return fail('duplicateId');
      const parent = await target(db, 'sections', input.sectionId, input.expectedSectionRevision);
      if (isFailure(parent)) return parent;
      const position = await appendPosition(db, 'pages', input.sectionId);
      const stamp = Math.max(input.nowUtcMs, parent.modified_at_utc_ms);
      await db.runAsync(
        `INSERT INTO notes_pages (${base}, section_id, content_text) VALUES (?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
        input.id,
        input.title,
        position,
        stamp,
        stamp,
        input.sectionId,
        input.contentText,
      );
      await bump(db, 'sections', parent, stamp);
      return ok(mapped('pages', (await raw(db, 'pages', input.id))!));
    });
  }

  private change(
    kind: Kind,
    input: ChangeTitle | ChangeContent,
    field: 'title' | 'content_text',
  ): Promise<NoteWriteResult<Notebook | Section | Page>> {
    validateNoteId(input.id);
    revision(input.expectedRevision);
    time(input.nowUtcMs);
    if (field === 'title') validateNoteTitle((input as ChangeTitle).title);
    else validatePageContent((input as ChangeContent).contentText);
    return this.write(async (db) => {
      const prior = await target(db, kind, input.id, input.expectedRevision);
      if (isFailure(prior)) return prior;
      const value =
        field === 'title' ? (input as ChangeTitle).title : (input as ChangeContent).contentText;
      const result = await db.runAsync(
        `UPDATE ${table[kind]} SET ${field} = ?, modified_at_utc_ms = ?, revision = ? WHERE id = ? AND revision = ? AND ${active}`,
        value,
        Math.max(input.nowUtcMs, prior.modified_at_utc_ms),
        prior.revision + 1,
        input.id,
        input.expectedRevision,
      );
      if (result.changes !== 1) throw new Error('Notes update changed during write');
      return ok(mapped(kind as 'notebooks', (await raw(db, kind, input.id))!));
    });
  }
  renameNotebook(input: ChangeTitle): Promise<NoteWriteResult<Notebook>> {
    return this.change('notebooks', input, 'title') as Promise<NoteWriteResult<Notebook>>;
  }
  renameSection(input: ChangeTitle): Promise<NoteWriteResult<Section>> {
    return this.change('sections', input, 'title') as Promise<NoteWriteResult<Section>>;
  }
  renamePage(input: ChangeTitle): Promise<NoteWriteResult<Page>> {
    return this.change('pages', input, 'title') as Promise<NoteWriteResult<Page>>;
  }
  updatePageContent(input: ChangeContent): Promise<NoteWriteResult<Page>> {
    return this.change('pages', input, 'content_text') as Promise<NoteWriteResult<Page>>;
  }

  private reorder(
    kind: Kind,
    input: ReorderNotes,
    parentId?: string,
    parentRevision?: number,
  ): Promise<NoteWriteResult<void>> {
    checkOrder(input);
    if (parentId !== undefined) {
      validateNoteId(parentId);
      revision(parentRevision!);
    }
    return this.write(async (db) => {
      let parent: Row | undefined;
      if (parentId !== undefined) {
        const prior = await target(
          db,
          kind === 'sections' ? 'notebooks' : 'sections',
          parentId,
          parentRevision!,
        );
        if (isFailure(prior)) return prior;
        parent = prior;
      }
      const where =
        parentId === undefined ? '' : ` AND ${parentColumn[kind as 'sections' | 'pages']} = ?`;
      const rows = await db.getAllAsync<Row>(
        `SELECT ${columns[kind]} FROM ${table[kind]} WHERE ${active}${where} ORDER BY position, id`,
        ...(parentId === undefined ? [] : [parentId]),
      );
      if (
        rows.length !== input.expectedIds.length ||
        rows.some((row, i) => row.id !== input.expectedIds[i])
      )
        return fail('conflict');
      if (rows.every((row, i) => row.id === input.orderedIds[i] && row.position === i))
        return ok(undefined);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const max = rows.reduce((value, row) => Math.max(value, row.position), -1);
      if (!Number.isSafeInteger(max + rows.length + 1))
        throw new Error('Notes position capacity exceeded');
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        await db.runAsync(
          `UPDATE ${table[kind]} SET position = ? WHERE id = ? AND revision = ? AND ${active}`,
          max + 1 + i,
          row.id,
          row.revision,
        );
      }
      for (let i = 0; i < input.orderedIds.length; i++) {
        const row = byId.get(input.orderedIds[i]!)!;
        const changed = row.position !== i;
        if (changed) revision(row.revision);
        const result = await db.runAsync(
          `UPDATE ${table[kind]} SET position = ?, revision = ?, modified_at_utc_ms = ? WHERE id = ? AND revision = ? AND ${active}`,
          i,
          row.revision + (changed ? 1 : 0),
          changed ? Math.max(input.nowUtcMs, row.modified_at_utc_ms) : row.modified_at_utc_ms,
          row.id,
          row.revision,
        );
        if (result.changes !== 1) throw new Error('Notes reorder changed during write');
      }
      if (parent)
        await bump(db, kind === 'sections' ? 'notebooks' : 'sections', parent, input.nowUtcMs);
      return ok(undefined);
    });
  }
  reorderNotebooks(input: ReorderNotes): Promise<NoteWriteResult<void>> {
    return this.reorder('notebooks', input);
  }
  reorderSections(input: ReorderChildren): Promise<NoteWriteResult<void>> {
    return this.reorder('sections', input, input.parentId, input.expectedParentRevision);
  }
  reorderPages(input: ReorderChildren): Promise<NoteWriteResult<void>> {
    return this.reorder('pages', input, input.parentId, input.expectedParentRevision);
  }

  private remove(kind: Kind, input: DeleteNote): Promise<NoteWriteResult<void>> {
    validateNoteId(input.id);
    revision(input.expectedRevision);
    time(input.nowUtcMs);
    return this.write(async (db) => {
      const prior = await target(db, kind, input.id, input.expectedRevision);
      if (isFailure(prior)) return prior;
      const sections = kind === 'notebooks' ? await children(db, 'sections', input.id) : [];
      const pages: Row[] = [];
      if (kind === 'sections')
        for (const page of await children(db, 'pages', input.id)) pages.push(page);
      if (kind === 'notebooks')
        for (const section of sections)
          for (const page of await children(db, 'pages', section.id)) pages.push(page);
      let at = Math.max(input.nowUtcMs, prior.modified_at_utc_ms);
      for (const row of sections) at = Math.max(at, row.modified_at_utc_ms);
      for (const row of pages) at = Math.max(at, row.modified_at_utc_ms);
      if (kind === 'notebooks') {
        for (const page of pages) await markDeleted(db, 'pages', page, at);
        for (const section of sections) await markDeleted(db, 'sections', section, at);
      } else if (kind === 'sections') {
        for (const page of pages) await markDeleted(db, 'pages', page, at);
      }
      await markDeleted(db, kind, prior, at);
      if (kind !== 'notebooks') {
        const parentKind = kind === 'sections' ? 'notebooks' : 'sections';
        const parentId = kind === 'sections' ? prior.notebook_id! : prior.section_id!;
        const parent = await raw(db, parentKind, parentId);
        if (!parent || parent.deleted_at_utc_ms !== null)
          throw new Error('Notes parent changed during delete');
        await bump(db, parentKind, parent, at);
      }
      return ok(undefined);
    });
  }
  deleteNotebook(input: DeleteNote): Promise<NoteWriteResult<void>> {
    return this.remove('notebooks', input);
  }
  deleteSection(input: DeleteNote): Promise<NoteWriteResult<void>> {
    return this.remove('sections', input);
  }
  deletePage(input: DeleteNote): Promise<NoteWriteResult<void>> {
    return this.remove('pages', input);
  }
}
