export type NoteRecordBase = {
  id: string;
  title: string;
  position: number;
  createdAtUtcMs: number;
  modifiedAtUtcMs: number;
  revision: number;
  deletedAtUtcMs: number | null;
};

export type Notebook = NoteRecordBase;
export type Section = NoteRecordBase & { notebookId: string };
export type Page = NoteRecordBase & { sectionId: string; contentText: string };

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const maxContentBytes = 1024 * 1024;

function validUnicode(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0)!;
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) return false;
  }
  return true;
}

export function validateNoteId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !uuidV4.test(value)) throw new Error('Invalid note ID');
}

export function validateNoteTitle(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !validUnicode(value) ||
    value.includes('\0') ||
    value.trim().length === 0 ||
    [...value].length > 200
  )
    throw new Error('Invalid note title');
}

export function validatePageContent(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.includes('\0')) throw new Error('Invalid page content');
  let bytes = 0;
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) throw new Error('Invalid page content');
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    if (bytes > maxContentBytes) throw new Error('Invalid page content');
  }
}

function validateBase(value: NoteRecordBase): void {
  validateNoteId(value.id);
  validateNoteTitle(value.title);
  if (!Number.isSafeInteger(value.position) || value.position < 0)
    throw new Error('Invalid note position');
  if (!Number.isSafeInteger(value.createdAtUtcMs) || value.createdAtUtcMs < 0)
    throw new Error('Invalid note creation time');
  if (!Number.isSafeInteger(value.modifiedAtUtcMs) || value.modifiedAtUtcMs < value.createdAtUtcMs)
    throw new Error('Invalid note modification time');
  if (!Number.isSafeInteger(value.revision) || value.revision < 1)
    throw new Error('Invalid note revision');
  if (
    value.deletedAtUtcMs !== null &&
    (!Number.isSafeInteger(value.deletedAtUtcMs) || value.deletedAtUtcMs < value.createdAtUtcMs)
  )
    throw new Error('Invalid note deletion time');
}

export function validateStoredNotebook(value: Notebook): Notebook {
  validateBase(value);
  return value;
}

export function validateStoredSection(value: Section): Section {
  validateBase(value);
  validateNoteId(value.notebookId);
  return value;
}

export function validateStoredPage(value: Page): Page {
  validateBase(value);
  validateNoteId(value.sectionId);
  validatePageContent(value.contentText);
  return value;
}
