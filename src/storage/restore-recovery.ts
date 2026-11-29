import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { BACKUP_DATASET_NAMES, type BackupRows } from './backup-format';
import { readBackupSnapshot } from './backup-export';
import {
  RECOVERY_MAX_BACKUP_BYTES,
  RECOVERY_PROTOCOL_VERSION,
  RECOVERY_ROWSET_DIGEST_VERSION,
  RECOVERY_SCHEMA_VERSION,
} from './restore-recovery-schema';

export type RawDesignState = Readonly<{ present: boolean; value: string | null }>;
export type RecoveryPhase = 'PREPARED' | 'COMMITTED' | 'ABORTED' | 'FINALIZED';

export type RecoveryRecord = {
  slot: 1;
  protocol_version: 1;
  operation_id: string;
  phase: RecoveryPhase;
  backup_file_sha256: string;
  backup_payload_sha256: string;
  backup_byte_length: number;
  backup_format_version: 1;
  source_schema_version: 3 | 4;
  target_schema_version: 4;
  backup_created_at_utc_ms: number;
  prior_design_present: 0 | 1;
  prior_design_value: string | null;
  target_design_present: 0 | 1;
  target_design_value: string | null;
  rowset_digest_version: 1;
  original_rows_sha256: string;
  target_rows_sha256: string;
  target_calendar_appointments_count: number;
  target_notes_notebooks_count: number;
  target_notes_sections_count: number;
  target_notes_pages_count: number;
  target_tasks_items_count: number;
  prepared_at_utc_ms: number;
  committed_at_utc_ms: number | null;
  closed_at_utc_ms: number | null;
};

type RecoveryDatabase = Pick<
  SQLiteDatabase,
  'getAllAsync' | 'getFirstAsync' | 'runAsync' | 'withTransactionAsync' | 'isInTransactionAsync'
>;

const fields: (keyof RecoveryRecord)[] = [
  'slot',
  'protocol_version',
  'operation_id',
  'phase',
  'backup_file_sha256',
  'backup_payload_sha256',
  'backup_byte_length',
  'backup_format_version',
  'source_schema_version',
  'target_schema_version',
  'backup_created_at_utc_ms',
  'prior_design_present',
  'prior_design_value',
  'target_design_present',
  'target_design_value',
  'rowset_digest_version',
  'original_rows_sha256',
  'target_rows_sha256',
  'target_calendar_appointments_count',
  'target_notes_notebooks_count',
  'target_notes_sections_count',
  'target_notes_pages_count',
  'target_tasks_items_count',
  'prepared_at_utc_ms',
  'committed_at_utc_ms',
  'closed_at_utc_ms',
];
const hash = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const designs = ['modern-minimal', 'elegant-planner', 'digital-workspace'];

function safeNonnegative(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && !Object.is(value, -0);
}

function validDesign(present: unknown, value: unknown): boolean {
  return (present === 0 && value === null) || (present === 1 && designs.includes(value as string));
}

export function validateRecoveryRecord(value: unknown): RecoveryRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid recovery record');
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== fields.length ||
    !fields.every((field) => Object.hasOwn(row, field))
  )
    throw new Error('Invalid recovery fields');
  if (
    row.slot !== 1 ||
    row.protocol_version !== RECOVERY_PROTOCOL_VERSION ||
    !uuid.test(row.operation_id as string) ||
    !['PREPARED', 'COMMITTED', 'ABORTED', 'FINALIZED'].includes(row.phase as string) ||
    !hash.test(row.backup_file_sha256 as string) ||
    !hash.test(row.backup_payload_sha256 as string) ||
    !safeNonnegative(row.backup_byte_length) ||
    row.backup_byte_length === 0 ||
    (row.backup_byte_length as number) > RECOVERY_MAX_BACKUP_BYTES ||
    row.backup_format_version !== 1 ||
    (row.source_schema_version !== 3 && row.source_schema_version !== 4) ||
    row.target_schema_version !== RECOVERY_SCHEMA_VERSION ||
    !safeNonnegative(row.backup_created_at_utc_ms) ||
    !validDesign(row.prior_design_present, row.prior_design_value) ||
    !validDesign(row.target_design_present, row.target_design_value) ||
    row.rowset_digest_version !== RECOVERY_ROWSET_DIGEST_VERSION ||
    !hash.test(row.original_rows_sha256 as string) ||
    !hash.test(row.target_rows_sha256 as string) ||
    !fields.slice(18, 23).every((field) => safeNonnegative(row[field])) ||
    !safeNonnegative(row.prepared_at_utc_ms)
  )
    throw new Error('Invalid recovery metadata');
  const prepared = row.prepared_at_utc_ms as number;
  const committed = row.committed_at_utc_ms;
  const closed = row.closed_at_utc_ms;
  if (
    (committed !== null && (!safeNonnegative(committed) || committed < prepared)) ||
    (closed !== null && (!safeNonnegative(closed) || closed < (committed ?? prepared))) ||
    (row.phase === 'PREPARED' && (committed !== null || closed !== null)) ||
    (row.phase === 'COMMITTED' && (committed === null || closed !== null)) ||
    (row.phase === 'ABORTED' && (committed !== null || closed === null)) ||
    (row.phase === 'FINALIZED' && (committed === null || closed === null))
  )
    throw new Error('Invalid recovery phase metadata');
  return row as RecoveryRecord;
}

export async function readRecoveryRecord(db: RecoveryDatabase): Promise<RecoveryRecord | null> {
  const rows = await db.getAllAsync<RecoveryRecord>('SELECT * FROM restore_recovery');
  if (rows.length > 1) throw new Error('Multiple recovery records');
  return rows.length ? validateRecoveryRecord(rows[0]) : null;
}

/** The caller must hold ownership and the frozen admission barrier. */
export async function insertPreparedRecovery(
  db: RecoveryDatabase,
  input: Omit<RecoveryRecord, 'slot' | 'phase' | 'committed_at_utc_ms' | 'closed_at_utc_ms'>,
): Promise<void> {
  const row = validateRecoveryRecord({
    slot: 1,
    ...input,
    phase: 'PREPARED',
    committed_at_utc_ms: null,
    closed_at_utc_ms: null,
  });
  await db.withTransactionAsync(async () => {
    const previous = await readRecoveryRecord(db);
    if (previous && !['ABORTED', 'FINALIZED'].includes(previous.phase))
      throw new Error('Unresolved recovery operation');
    if (previous?.operation_id === row.operation_id)
      throw new Error('Recovery operation ID reused');
    await db.runAsync(
      `INSERT OR REPLACE INTO restore_recovery (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`,
      ...fields.map((field) => row[field]),
    );
  });
  const stored = await readRecoveryRecord(db);
  if (stored?.operation_id !== row.operation_id || stored.phase !== 'PREPARED')
    throw new Error('Recovery preparation readback failed');
}

/** Call as the final mutation inside the future replacement transaction. */
export async function markCommittedInTransaction(
  db: RecoveryDatabase,
  operationId: string,
  committedAtUtcMs: number,
): Promise<void> {
  if (!(await db.isInTransactionAsync())) throw new Error('Recovery receipt requires transaction');
  if (!safeNonnegative(committedAtUtcMs)) throw new Error('Invalid recovery commit timestamp');
  const prepared = await readRecoveryRecord(db);
  if (
    prepared?.phase !== 'PREPARED' ||
    prepared.operation_id !== operationId ||
    committedAtUtcMs < prepared.prepared_at_utc_ms
  )
    throw new Error('Invalid recovery receipt source');
  const result = await db.runAsync(
    `UPDATE restore_recovery SET phase = 'COMMITTED', committed_at_utc_ms = ?
     WHERE slot = 1 AND operation_id = ? AND phase = 'PREPARED'`,
    committedAtUtcMs,
    operationId,
  );
  if (result.changes !== 1) throw new Error('Recovery receipt transition failed');
}

async function closeRecovery(
  db: RecoveryDatabase,
  record: RecoveryRecord,
  phase: 'ABORTED' | 'FINALIZED',
  closedAtUtcMs: number,
): Promise<void> {
  if (
    !safeNonnegative(closedAtUtcMs) ||
    closedAtUtcMs < (record.committed_at_utc_ms ?? record.prepared_at_utc_ms)
  )
    throw new Error('Invalid recovery close timestamp');
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      `UPDATE restore_recovery SET phase = ?, closed_at_utc_ms = ?
       WHERE slot = 1 AND operation_id = ? AND phase = ?`,
      phase,
      closedAtUtcMs,
      record.operation_id,
      record.phase,
    );
    if (result.changes !== 1) throw new Error('Recovery close transition failed');
  });
  if ((await readRecoveryRecord(db))?.phase !== phase)
    throw new Error('Recovery close readback failed');
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const input = new Uint8Array(bytes.length);
  input.set(bytes);
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, input));
  if (digest.length !== 32) throw new Error('Invalid rowset digest');
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function digestBackupRows(rows: BackupRows): Promise<string> {
  const ordered = Object.fromEntries(BACKUP_DATASET_NAMES.map((name) => [name, rows[name]]));
  return sha256(new TextEncoder().encode(JSON.stringify(ordered)));
}

export function createRecoveryService(deps: {
  runFeature<T>(operation: (db: RecoveryDatabase) => Promise<T>): Promise<T>;
  readSettings(): Promise<string | null>;
  writeSettings(state: RawDesignState): Promise<void>;
  assertOwner(): void;
  now(): number;
}) {
  return async function recoverAtStartup(): Promise<RecoveryPhase | null> {
    deps.assertOwner();
    return deps.runFeature(async (db) => {
      deps.assertOwner();
      const record = await readRecoveryRecord(db);
      if (!record) return null;
      if (record.phase === 'ABORTED' || record.phase === 'FINALIZED') return record.phase;
      const expectedRows =
        record.phase === 'PREPARED' ? record.original_rows_sha256 : record.target_rows_sha256;
      const expectedSetting: RawDesignState =
        record.phase === 'PREPARED'
          ? { present: record.prior_design_present === 1, value: record.prior_design_value }
          : { present: record.target_design_present === 1, value: record.target_design_value };
      const verifyRows = async () => {
        deps.assertOwner();
        const { rows, sourceSchemaVersion } = await readBackupSnapshot(db as never);
        if (
          sourceSchemaVersion !== RECOVERY_SCHEMA_VERSION ||
          (await digestBackupRows(rows)) !== expectedRows
        )
          throw new Error('Recovery rowset digest mismatch');
        if (record.phase === 'COMMITTED') {
          const expectedCounts = [
            record.target_calendar_appointments_count,
            record.target_notes_notebooks_count,
            record.target_notes_sections_count,
            record.target_notes_pages_count,
            record.target_tasks_items_count,
          ];
          if (
            BACKUP_DATASET_NAMES.some((name, index) => rows[name].length !== expectedCounts[index])
          )
            throw new Error('Recovery rowset count mismatch');
        }
      };
      await verifyRows();
      deps.assertOwner();
      await deps.writeSettings(expectedSetting);
      deps.assertOwner();
      const actual = await deps.readSettings();
      if (actual !== expectedSetting.value || (actual !== null) !== expectedSetting.present)
        throw new Error('Recovery Settings readback mismatch');
      await verifyRows();
      deps.assertOwner();
      const terminal = record.phase === 'PREPARED' ? 'ABORTED' : 'FINALIZED';
      await closeRecovery(db, record, terminal, deps.now());
      deps.assertOwner();
      return terminal;
    });
  };
}
