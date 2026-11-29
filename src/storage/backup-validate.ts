import {
  BACKUP_DATASET_NAMES,
  verifyBackupDocument,
  isSqliteIntegerText,
  type BackupPayload,
  type BackupRow,
  type DatasetName,
  type BackupSourceSchemaVersion,
} from './backup-format';

/** A provisional input limit for preview, independent of the v1 export-file ceiling. */
export const RESTORE_PREVIEW_MAX_BYTES = 10_485_760;

const safeMaximum = '9007199254740991';
const signedMaximum = '9223372036854775807';
const signedMinimum = '-9223372036854775808';
const noteUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const localDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const localTime = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;

export type RestorePreview = Readonly<{
  createdAtUtcMs: number;
  createdAtUtcIso: string | null;
  formatVersion: 1;
  sourceSchemaVersion: BackupSourceSchemaVersion;
  backupBytes: number;
  counts: Readonly<Record<DatasetName, number>>;
  deletedCounts: Readonly<Record<DatasetName, number>>;
  settingsDesignPreference: Readonly<{ present: boolean; value: string | null }>;
  integrityVerified: true;
  /** Schema-valid active descendants of deleted Notes ancestors are hidden by normal reads. */
  hiddenActiveNotes: number;
}>;

function fail(label: string): never {
  throw new Error(`Invalid backup ${label}`);
}

type Frame = { kind: 'object'; keys: Set<string>; expectKey: boolean } | { kind: 'array' };

/** A bounded lexical guard, before the full JSON parser allocates a document model. */
function scanStructure(bytes: Uint8Array): void {
  const frames: Frame[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let index = 0; index < bytes.length; index++) {
    const byte = bytes[index];
    if (byte === 0x22) {
      const start = index;
      let escaped = false;
      for (index++; index < bytes.length; index++) {
        if (escaped) escaped = false;
        else if (bytes[index] === 0x5c) escaped = true;
        else if (bytes[index] === 0x22) break;
      }
      if (index === bytes.length) fail('JSON string');
      const current = frames[frames.length - 1];
      if (current?.kind === 'object' && current.expectKey) {
        let key: unknown;
        try {
          key = JSON.parse(decoder.decode(bytes.subarray(start, index + 1)));
        } catch {
          fail('JSON key');
        }
        if (typeof key !== 'string') fail('JSON key');
        if (current.keys.has(key)) fail('duplicate JSON key');
        current.keys.add(key);
        if (current.keys.size > 17) fail('object field count');
        current.expectKey = false;
      }
    } else if (byte === 0x7b || byte === 0x5b) {
      frames.push(
        byte === 0x7b ? { kind: 'object', keys: new Set(), expectKey: true } : { kind: 'array' },
      );
      if (frames.length > 4) fail('nesting depth');
    } else if (byte === 0x7d || byte === 0x5d) {
      const current = frames.pop();
      if (!current || (byte === 0x7d ? current.kind !== 'object' : current.kind !== 'array'))
        fail('JSON nesting');
    } else if (byte === 0x2c) {
      const current = frames[frames.length - 1];
      if (current?.kind === 'object') current.expectKey = true;
    }
  }
  if (frames.length !== 0) fail('JSON structure');
}

/** Compare signed decimal strings without converting persisted SQLite values to Number. */
function compareInteger(left: string, right: string): number {
  if (left === right) return 0;
  const leftNegative = left.startsWith('-');
  const rightNegative = right.startsWith('-');
  if (leftNegative !== rightNegative) return leftNegative ? -1 : 1;
  const a = leftNegative ? left.slice(1) : left;
  const b = rightNegative ? right.slice(1) : right;
  const magnitude = a.length === b.length ? (a < b ? -1 : 1) : a.length < b.length ? -1 : 1;
  return leftNegative ? -magnitude : magnitude;
}

function requiredText(row: BackupRow, key: string, label: string): string {
  const value = row[key];
  if (typeof value !== 'string') fail(`${label}.${key}`);
  return value;
}

function integer(
  row: BackupRow,
  key: string,
  label: string,
  minimum = signedMinimum,
  maximum = signedMaximum,
): string {
  const value = requiredText(row, key, label);
  if (
    !isSqliteIntegerText(value) ||
    compareInteger(value, minimum) < 0 ||
    compareInteger(value, maximum) > 0
  )
    fail(`${label}.${key}`);
  return value;
}

function optionalInteger(
  row: BackupRow,
  key: string,
  label: string,
  minimum = signedMinimum,
  maximum = signedMaximum,
): string | null {
  return row[key] === null ? null : integer(row, key, label, minimum, maximum);
}

function textLength(value: string): number {
  return [...value].length;
}

function textBytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function timeOrder(
  row: BackupRow,
  label: string,
  minimum = signedMinimum,
  maximum = signedMaximum,
): void {
  const created = integer(row, 'createdAtUtcMs', label, minimum, maximum);
  const modified = integer(row, 'modifiedAtUtcMs', label, minimum, maximum);
  const deleted = optionalInteger(row, 'deletedAtUtcMs', label, minimum, maximum);
  integer(row, 'revision', label, '1', maximum);
  if (
    compareInteger(modified, created) < 0 ||
    (deleted !== null && compareInteger(deleted, created) < 0)
  )
    fail(`${label} timestamp order`);
}

function validateCalendar(row: BackupRow): void {
  const label = 'calendar appointment';
  // The applied STRICT schema checks length 36, not UUID syntax. Do not reject historical
  // schema-valid IDs merely because the current creation path generates UUIDv4.
  if (textLength(requiredText(row, 'id', label)) !== 36) fail(`${label}.id`);
  const title = requiredText(row, 'title', label);
  if (title.includes('\0') || textLength(title) < 1 || textLength(title) > 200)
    fail(`${label}.title`);
  const description = row.description;
  if (
    description !== null &&
    (typeof description !== 'string' ||
      description.includes('\0') ||
      textLength(description) > 10_000)
  )
    fail(`${label}.description`);
  if (!['work', 'personal'].includes(requiredText(row, 'profileKey', label)))
    fail(`${label}.profileKey`);
  const zone = requiredText(row, 'timeZoneId', label);
  if (textLength(zone) < 1 || textLength(zone) > 128) fail(`${label}.timeZoneId`);
  for (const key of ['startLocalDate', 'endLocalDate'])
    if (!localDate.test(requiredText(row, key, label))) fail(`${label}.${key}`);
  for (const key of ['startLocalTime', 'endLocalTime'])
    if (!localTime.test(requiredText(row, key, label))) fail(`${label}.${key}`);
  integer(row, 'startOffsetSeconds', label, '-86400', '86400');
  integer(row, 'endOffsetSeconds', label, '-86400', '86400');
  const start = integer(row, 'startUtcMs', label);
  const end = integer(row, 'endUtcMs', label);
  if (compareInteger(end, start) <= 0) fail(`${label} duration`);
  timeOrder(row, label);
}

function validateNoteBase(row: BackupRow, label: string): void {
  if (!noteUuid.test(requiredText(row, 'id', label))) fail(`${label}.id`);
  const title = requiredText(row, 'title', label);
  if (
    title.includes('\0') ||
    textLength(title) < 1 ||
    textLength(title) > 200 ||
    title.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '').length === 0
  )
    fail(`${label}.title`);
  integer(row, 'position', label, '0', safeMaximum);
  timeOrder(row, label, '0', safeMaximum);
}

function validateTask(row: BackupRow): void {
  const label = 'task';
  const id = requiredText(row, 'id', label);
  if (!id || id.includes('\0')) fail(`${label}.id`);
  const title = requiredText(row, 'title', label);
  if (
    title.includes('\0') ||
    textLength(title) < 1 ||
    textLength(title) > 200 ||
    title !== title.trim()
  )
    fail(`${label}.title`);
  const description = requiredText(row, 'description', label);
  if (description.includes('\0') || textBytes(description) > 1_048_576)
    fail(`${label}.description`);
  if (!['work', 'personal'].includes(requiredText(row, 'profileKey', label)))
    fail(`${label}.profileKey`);
  if (row.dueLocalDate !== null) {
    const due = requiredText(row, 'dueLocalDate', label);
    if (!localDate.test(due)) fail(`${label}.dueLocalDate`);
    const year = Number(due.slice(0, 4));
    const month = Number(due.slice(5, 7));
    const day = Number(due.slice(8, 10));
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]!)
      fail(`${label}.dueLocalDate`);
  }
  integer(row, 'priority', label, '0', '2');
  integer(row, 'sortOrder', label, '0', safeMaximum);
  timeOrder(row, label, '0', safeMaximum);
  const completed = optionalInteger(row, 'completedAtUtcMs', label, '0', safeMaximum);
  if (
    completed !== null &&
    compareInteger(completed, requiredText(row, 'createdAtUtcMs', label)) < 0
  )
    fail(`${label}.completedAtUtcMs`);
}

function validateRelationships(payload: BackupPayload): number {
  const {
    notesNotebooks: notebooks,
    notesSections: sections,
    notesPages: pages,
  } = payload.datasets;
  const notebookById = new Map(notebooks.map((row) => [row.id, row]));
  const sectionById = new Map(sections.map((row) => [row.id, row]));
  const activeNotebookPositions = new Set<string>();
  const activeSectionPositions = new Set<string>();
  const activePagePositions = new Set<string>();
  let hiddenActiveNotes = 0;
  for (const row of notebooks) {
    if (row.deletedAtUtcMs === null) {
      if (activeNotebookPositions.has(row.position!)) fail('duplicate active notebook position');
      activeNotebookPositions.add(row.position!);
    }
  }
  for (const row of sections) {
    const parent = notebookById.get(row.notebookId!);
    if (!parent) fail('section notebook reference');
    if (row.deletedAtUtcMs === null) {
      const key = `${row.notebookId!}\0${row.position!}`;
      if (activeSectionPositions.has(key)) fail('duplicate active section position');
      activeSectionPositions.add(key);
      if (parent.deletedAtUtcMs !== null) hiddenActiveNotes++;
    }
  }
  for (const row of pages) {
    const parent = sectionById.get(row.sectionId!);
    if (!parent) fail('page section reference');
    if (row.deletedAtUtcMs === null) {
      const key = `${row.sectionId!}\0${row.position!}`;
      if (activePagePositions.has(key)) fail('duplicate active page position');
      activePagePositions.add(key);
      if (
        parent.deletedAtUtcMs !== null ||
        notebookById.get(parent.notebookId!)?.deletedAtUtcMs !== null
      )
        hiddenActiveNotes++;
    }
  }
  return hiddenActiveNotes;
}

function validateStoredRows(payload: BackupPayload): number {
  for (const row of payload.datasets.calendarAppointments) validateCalendar(row);
  for (const row of payload.datasets.notesNotebooks) validateNoteBase(row, 'notebook');
  for (const row of payload.datasets.notesSections) {
    validateNoteBase(row, 'section');
    if (!noteUuid.test(requiredText(row, 'notebookId', 'section'))) fail('section.notebookId');
  }
  for (const row of payload.datasets.notesPages) {
    validateNoteBase(row, 'page');
    if (!noteUuid.test(requiredText(row, 'sectionId', 'page'))) fail('page.sectionId');
    const content = requiredText(row, 'contentText', 'page');
    if (content.includes('\0') || textBytes(content) > 1_048_576) fail('page.contentText');
  }
  for (const row of payload.datasets.tasksItems) validateTask(row);
  return validateRelationships(payload);
}

/** Pure, read-only validation. No SQLite connection, Settings access, migration, or writes. */
export async function validateBackupForRestore(input: Uint8Array): Promise<RestorePreview> {
  if (!(input instanceof Uint8Array)) fail('byte input');
  if (input.byteLength > RESTORE_PREVIEW_MAX_BYTES) fail('preview input size limit');
  scanStructure(input);
  const payload = await verifyBackupDocument(input);
  const hiddenActiveNotes = validateStoredRows(payload);
  const deletedCounts = {} as Record<DatasetName, number>;
  for (const name of BACKUP_DATASET_NAMES)
    deletedCounts[name] = payload.datasets[name].filter(
      (row) => row.deletedAtUtcMs !== null,
    ).length;
  const iso = new Date(payload.createdAtUtcMs);
  return Object.freeze({
    createdAtUtcMs: payload.createdAtUtcMs,
    createdAtUtcIso: Number.isNaN(iso.valueOf()) ? null : iso.toISOString(),
    formatVersion: payload.formatVersion,
    sourceSchemaVersion: payload.sourceSchemaVersion,
    backupBytes: input.byteLength,
    counts: Object.freeze({ ...payload.counts }),
    deletedCounts: Object.freeze(deletedCounts),
    settingsDesignPreference: Object.freeze({ ...payload.settings.designPreference }),
    integrityVerified: true,
    hiddenActiveNotes,
  });
}
