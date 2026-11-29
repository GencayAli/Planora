import * as Crypto from 'expo-crypto';

export const BACKUP_FORMAT = 'planora-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_SCHEMA_VERSION = 3;
export const SUPPORTED_BACKUP_SOURCE_SCHEMAS = [3, 4] as const;
export type BackupSourceSchemaVersion = (typeof SUPPORTED_BACKUP_SOURCE_SCHEMAS)[number];
export function isBackupSourceSchemaVersion(value: unknown): value is BackupSourceSchemaVersion {
  return value === 3 || value === 4;
}
export const BACKUP_MAX_BYTES = 52_428_800;

type Column = readonly [sql: string, json: string, kind: 'text' | 'integer', nullable?: true];
type Dataset = {
  table: string;
  columns: readonly Column[];
};

/** Wire order and physical schema order are both part of the reviewed v1 contract. */
export const BACKUP_DATASETS = {
  calendarAppointments: {
    table: 'calendar_appointments',
    columns: [
      ['id', 'id', 'text'],
      ['title', 'title', 'text'],
      ['description', 'description', 'text', true],
      ['profile_key', 'profileKey', 'text'],
      ['time_zone_id', 'timeZoneId', 'text'],
      ['start_local_date', 'startLocalDate', 'text'],
      ['start_local_time', 'startLocalTime', 'text'],
      ['start_offset_seconds', 'startOffsetSeconds', 'integer'],
      ['start_utc_ms', 'startUtcMs', 'integer'],
      ['end_local_date', 'endLocalDate', 'text'],
      ['end_local_time', 'endLocalTime', 'text'],
      ['end_offset_seconds', 'endOffsetSeconds', 'integer'],
      ['end_utc_ms', 'endUtcMs', 'integer'],
      ['created_at_utc_ms', 'createdAtUtcMs', 'integer'],
      ['modified_at_utc_ms', 'modifiedAtUtcMs', 'integer'],
      ['revision', 'revision', 'integer'],
      ['deleted_at_utc_ms', 'deletedAtUtcMs', 'integer', true],
    ],
  },
  notesNotebooks: {
    table: 'notes_notebooks',
    columns: [
      ['id', 'id', 'text'],
      ['title', 'title', 'text'],
      ['position', 'position', 'integer'],
      ['created_at_utc_ms', 'createdAtUtcMs', 'integer'],
      ['modified_at_utc_ms', 'modifiedAtUtcMs', 'integer'],
      ['revision', 'revision', 'integer'],
      ['deleted_at_utc_ms', 'deletedAtUtcMs', 'integer', true],
    ],
  },
  notesSections: {
    table: 'notes_sections',
    columns: [
      ['id', 'id', 'text'],
      ['notebook_id', 'notebookId', 'text'],
      ['title', 'title', 'text'],
      ['position', 'position', 'integer'],
      ['created_at_utc_ms', 'createdAtUtcMs', 'integer'],
      ['modified_at_utc_ms', 'modifiedAtUtcMs', 'integer'],
      ['revision', 'revision', 'integer'],
      ['deleted_at_utc_ms', 'deletedAtUtcMs', 'integer', true],
    ],
  },
  notesPages: {
    table: 'notes_pages',
    columns: [
      ['id', 'id', 'text'],
      ['section_id', 'sectionId', 'text'],
      ['title', 'title', 'text'],
      ['content_text', 'contentText', 'text'],
      ['position', 'position', 'integer'],
      ['created_at_utc_ms', 'createdAtUtcMs', 'integer'],
      ['modified_at_utc_ms', 'modifiedAtUtcMs', 'integer'],
      ['revision', 'revision', 'integer'],
      ['deleted_at_utc_ms', 'deletedAtUtcMs', 'integer', true],
    ],
  },
  tasksItems: {
    table: 'tasks_items',
    columns: [
      ['id', 'id', 'text'],
      ['title', 'title', 'text'],
      ['description', 'description', 'text'],
      ['profile_key', 'profileKey', 'text'],
      ['due_local_date', 'dueLocalDate', 'text', true],
      ['priority', 'priority', 'integer'],
      ['completed_at_utc_ms', 'completedAtUtcMs', 'integer', true],
      ['sort_order', 'sortOrder', 'integer'],
      ['created_at_utc_ms', 'createdAtUtcMs', 'integer'],
      ['modified_at_utc_ms', 'modifiedAtUtcMs', 'integer'],
      ['revision', 'revision', 'integer'],
      ['deleted_at_utc_ms', 'deletedAtUtcMs', 'integer', true],
    ],
  },
} as const satisfies Record<string, Dataset>;

export type DatasetName = keyof typeof BACKUP_DATASETS;
export const BACKUP_DATASET_NAMES = Object.keys(BACKUP_DATASETS) as DatasetName[];
export type BackupRow = Record<string, string | null>;
export type BackupRows = Record<DatasetName, BackupRow[]>;

const decimal = /^(?:0|-?[1-9][0-9]*)$/;
const maxPositive = '9223372036854775807';
const maxNegativeMagnitude = '9223372036854775808';

export function isSqliteIntegerText(value: unknown): value is string {
  if (typeof value !== 'string' || !decimal.test(value)) return false;
  const negative = value.startsWith('-');
  const magnitude = negative ? value.slice(1) : value;
  const maximum = negative ? maxNegativeMagnitude : maxPositive;
  return (
    magnitude.length < maximum.length ||
    (magnitude.length === maximum.length && magnitude <= maximum)
  );
}

export function assertUnicode(value: string): void {
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error('Unpaired high surrogate');
    } else if (unit >= 0xdc00 && unit <= 0xdfff) throw new Error('Unpaired low surrogate');
  }
}

function assertKeys(
  value: unknown,
  keys: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).join('|') !== keys.join('|')
  )
    throw new Error(`Invalid ${label} keys`);
}

function compareUtf8(left: string, right: string): number {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

export function validateAndOrderRows(name: DatasetName, input: readonly unknown[]): BackupRow[] {
  const columns = BACKUP_DATASETS[name].columns;
  const keys = columns.map((column) => column[1]);
  const seen = new Set<string>();
  const rows = input.map((candidate) => {
    assertKeys(candidate, keys, `${name} row`);
    const row: BackupRow = {};
    for (const [, key, kind, nullable] of columns) {
      const value = candidate[key];
      if (value === null && nullable) row[key] = null;
      else if (kind === 'integer' ? isSqliteIntegerText(value) : typeof value === 'string') {
        assertUnicode(value as string);
        row[key] = value as string;
      } else throw new Error(`Invalid ${name}.${key}`);
    }
    const id = row.id;
    if (!id || seen.has(id)) throw new Error(`Duplicate or empty ${name} ID`);
    seen.add(id);
    return row;
  });
  rows.sort((a, b) => compareUtf8(a.id!, b.id!));
  return rows;
}

function assertSafeNonnegative(value: unknown, label: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || Object.is(value, -0))
    throw new Error(`Invalid ${label}`);
}

export type BackupPayload = {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  sourceSchemaVersion: BackupSourceSchemaVersion;
  createdAtUtcMs: number;
  datasets: BackupRows;
  settings: { designPreference: { present: boolean; value: string | null } };
  counts: Record<DatasetName, number>;
};

export function createBackupPayload(
  rows: BackupRows,
  design: string | null,
  createdAtUtcMs: number,
  sourceSchemaVersion: BackupSourceSchemaVersion = BACKUP_SCHEMA_VERSION,
): BackupPayload {
  if (!isBackupSourceSchemaVersion(sourceSchemaVersion))
    throw new Error('Unsupported backup source schema');
  assertSafeNonnegative(createdAtUtcMs, 'backup timestamp');
  if (
    design !== null &&
    !['modern-minimal', 'elegant-planner', 'digital-workspace'].includes(design)
  )
    throw new Error('Invalid design preference');
  const datasets = {} as BackupRows;
  const counts = {} as Record<DatasetName, number>;
  for (const name of BACKUP_DATASET_NAMES) {
    datasets[name] = validateAndOrderRows(name, rows[name]);
    counts[name] = datasets[name].length;
    assertSafeNonnegative(counts[name], `${name} count`);
  }
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    sourceSchemaVersion,
    createdAtUtcMs,
    datasets,
    settings: { designPreference: { present: design !== null, value: design } },
    counts,
  };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const input = new Uint8Array(bytes.length);
  input.set(bytes);
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, input));
  if (digest.length !== 32) throw new Error('Invalid SHA-256 digest length');
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function encodeBackup(
  payload: BackupPayload,
  maxBytes = BACKUP_MAX_BYTES,
): Promise<Uint8Array> {
  const validated = createBackupPayload(
    payload.datasets,
    payload.settings.designPreference.value,
    payload.createdAtUtcMs,
    payload.sourceSchemaVersion,
  );
  if (JSON.stringify(validated) !== JSON.stringify(payload))
    throw new Error('Noncanonical backup payload');
  const text = JSON.stringify(validated);
  const bytes = new TextEncoder().encode(text);
  // The reviewed v1 suffix is exactly 106 UTF-8 bytes, including the digest.
  if (bytes.length + 106 > maxBytes)
    throw new Error(
      maxBytes === BACKUP_MAX_BYTES
        ? 'Backup exceeds 50 MiB file limit'
        : 'Backup exceeds pre-restore size limit',
    );
  const hex = await sha256Hex(bytes);
  const final = new TextEncoder().encode(
    `${text.slice(0, -1)},"digest":{"algorithm":"SHA-256","hex":"${hex}"}}`,
  );
  if (final.length > maxBytes)
    throw new Error(
      maxBytes === BACKUP_MAX_BYTES
        ? 'Backup exceeds 50 MiB file limit'
        : 'Backup exceeds pre-restore size limit',
    );
  return final;
}

/** Read-only validation of a produced document; this does not implement restore. */
export async function verifyBackupDocument(bytes: Uint8Array): Promise<BackupPayload> {
  if (bytes.length > BACKUP_MAX_BYTES) throw new Error('Backup exceeds 50 MiB file limit');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const parsed: unknown = JSON.parse(text);
  assertKeys(
    parsed,
    [
      'format',
      'formatVersion',
      'sourceSchemaVersion',
      'createdAtUtcMs',
      'datasets',
      'settings',
      'counts',
      'digest',
    ],
    'backup envelope',
  );
  if (
    parsed.format !== BACKUP_FORMAT ||
    parsed.formatVersion !== BACKUP_FORMAT_VERSION ||
    !isBackupSourceSchemaVersion(parsed.sourceSchemaVersion)
  )
    throw new Error('Unsupported backup format or schema');
  assertKeys(parsed.datasets, BACKUP_DATASET_NAMES, 'datasets');
  assertKeys(parsed.settings, ['designPreference'], 'settings');
  assertKeys(parsed.settings.designPreference, ['present', 'value'], 'design preference');
  const preference = parsed.settings.designPreference;
  if (
    typeof preference.present !== 'boolean' ||
    (preference.present ? typeof preference.value !== 'string' : preference.value !== null)
  )
    throw new Error('Invalid design preference presence');
  assertKeys(parsed.counts, BACKUP_DATASET_NAMES, 'counts');
  assertKeys(parsed.digest, ['algorithm', 'hex'], 'digest');
  if (
    parsed.digest.algorithm !== 'SHA-256' ||
    typeof parsed.digest.hex !== 'string' ||
    !/^[0-9a-f]{64}$/.test(parsed.digest.hex)
  )
    throw new Error('Invalid digest metadata');
  const rows = {} as BackupRows;
  for (const name of BACKUP_DATASET_NAMES) {
    if (!Array.isArray(parsed.datasets[name])) throw new Error(`Invalid ${name} dataset`);
    rows[name] = validateAndOrderRows(name, parsed.datasets[name] as unknown[]);
    if (parsed.counts[name] !== rows[name].length) throw new Error(`Invalid ${name} count`);
  }
  const payload = createBackupPayload(
    rows,
    preference.value as string | null,
    parsed.createdAtUtcMs as number,
    parsed.sourceSchemaVersion,
  );
  const canonical = JSON.stringify({ ...payload, digest: parsed.digest });
  if (text !== canonical) throw new Error('Noncanonical backup document');
  if ((await sha256Hex(new TextEncoder().encode(JSON.stringify(payload)))) !== parsed.digest.hex)
    throw new Error('Backup digest mismatch');
  return payload;
}
