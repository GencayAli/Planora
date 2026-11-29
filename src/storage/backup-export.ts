import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { backupConsistency } from './backup-consistency';
import { getWebStorageOwnershipController } from './web-storage-ownership';
import { verifyRecoverySchema } from './restore-recovery-schema';
import {
  BACKUP_DATASETS,
  BACKUP_DATASET_NAMES,
  BACKUP_MAX_BYTES,
  createBackupPayload,
  encodeBackup,
  isBackupSourceSchemaVersion,
  validateAndOrderRows,
  type BackupRows,
  type BackupSourceSchemaVersion,
} from './backup-format';

type ReadDatabase = Pick<SQLiteDatabase, 'getFirstAsync' | 'getAllAsync' | 'getEachAsync'>;

function assertOwner(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Backup export cancelled');
  if (
    Platform.OS === 'web' &&
    (typeof window === 'undefined' || getWebStorageOwnershipController().getSnapshot() !== 'owned')
  )
    throw new Error('Backup storage ownership lost');
}

const featureCatalogV3 = [
  'calendar_appointments',
  'idx_calendar_active_end_start',
  'idx_calendar_active_profile_end_start',
  'idx_calendar_active_start',
  'notes_notebooks',
  'notes_sections',
  'notes_pages',
  'idx_notes_notebooks_active_position',
  'idx_notes_sections_active_position',
  'idx_notes_pages_active_position',
  'idx_notes_pages_active_recent',
  'tasks_items',
  'idx_tasks_active_order',
  'idx_tasks_active_profile_order',
  'idx_tasks_active_due',
  'idx_tasks_active_completed',
].sort();

/** Read the physical version and the fixed v1 user-data mapping in one snapshot. */
export async function readBackupSnapshot(
  db: ReadDatabase,
  signal?: AbortSignal,
  maxBytes = BACKUP_MAX_BYTES,
): Promise<{ rows: BackupRows; sourceSchemaVersion: BackupSourceSchemaVersion }> {
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!isBackupSourceSchemaVersion(version?.user_version))
    throw new Error('Unsupported feature schema version');
  const sourceSchemaVersion = version.user_version;
  const catalog = await db.getAllAsync<{ name: string; type: string }>(
    "SELECT name, type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const expected =
    sourceSchemaVersion === 4 ? [...featureCatalogV3, 'restore_recovery'].sort() : featureCatalogV3;
  if (
    catalog
      .map((object) => object.name)
      .sort()
      .join('|') !== expected.join('|') ||
    catalog.some((object) => object.type !== (object.name.startsWith('idx_') ? 'index' : 'table'))
  )
    throw new Error('Backup schema catalog mismatch');
  if (sourceSchemaVersion === 4) await verifyRecoverySchema(db);
  const integrity = await db.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity?.integrity_check !== 'ok')
    throw new Error('Feature database integrity check failed');
  if ((await db.getAllAsync('PRAGMA foreign_key_check')).length)
    throw new Error('Feature database foreign key check failed');

  const rows = {} as BackupRows;
  let rowByteBudget = 0;
  for (const name of BACKUP_DATASET_NAMES) {
    if (signal?.aborted) throw new Error('Backup export cancelled');
    const { table, columns } = BACKUP_DATASETS[name];
    const actual = await db.getAllAsync<{ name: string; type: string }>(
      `PRAGMA table_info(${table})`,
    );
    if (
      actual.length !== columns.length ||
      actual.some(
        (column, index) =>
          column.name !== columns[index]![0] ||
          column.type.toUpperCase() !== (columns[index]![2] === 'integer' ? 'INTEGER' : 'TEXT'),
      )
    )
      throw new Error(`Backup schema mismatch: ${table}`);

    const selection = columns
      .map(
        ([sql, json, kind]) => `${kind === 'integer' ? `CAST(${sql} AS TEXT)` : sql} AS "${json}"`,
      )
      .join(', ');
    const captured: unknown[] = [];
    for await (const row of db.getEachAsync<Record<string, unknown>>(
      `SELECT ${selection} FROM ${table} ORDER BY id COLLATE BINARY`,
    )) {
      if (signal?.aborted) throw new Error('Backup export cancelled');
      const checked = validateAndOrderRows(name, [row])[0]!;
      rowByteBudget += new TextEncoder().encode(JSON.stringify(checked)).length;
      if (rowByteBudget > maxBytes)
        throw new Error(
          maxBytes === BACKUP_MAX_BYTES
            ? 'Backup exceeds 50 MiB file limit'
            : 'Backup exceeds pre-restore size limit',
        );
      captured.push(checked);
    }
    const count = await db.getFirstAsync<{ count_text: string }>(
      `SELECT CAST(COUNT(*) AS TEXT) AS count_text FROM ${table}`,
    );
    if (count?.count_text !== String(captured.length))
      throw new Error(`Backup row count changed: ${table}`);
    rows[name] = validateAndOrderRows(name, captured);
  }
  return { rows, sourceSchemaVersion };
}

/** The table and column identifiers come only from the reviewed static v1 contract. */
export async function readBackupRows(db: ReadDatabase, signal?: AbortSignal): Promise<BackupRows> {
  return (await readBackupSnapshot(db, signal)).rows;
}

/** Produces bytes in memory. No file handoff, UI, restore, or extra SQLite connection. */
export async function exportBackupBytes(
  signal?: AbortSignal,
  maxBytes = BACKUP_MAX_BYTES,
): Promise<Uint8Array> {
  assertOwner(signal);
  const snapshot = await backupConsistency.withConsistentRead(async (db, design, interrupted) => {
    const createdAtUtcMs = Date.now();
    const { rows, sourceSchemaVersion } = await readBackupSnapshot(db, interrupted, maxBytes);
    if (sourceSchemaVersion === 4) {
      const recovery = await db.getAllAsync<{ phase: string }>(
        'SELECT phase FROM restore_recovery',
      );
      if (recovery.length > 1) throw new Error('Multiple recovery records');
      if (recovery.length && recovery[0]?.phase !== 'ABORTED' && recovery[0]?.phase !== 'FINALIZED')
        throw new Error('Unresolved recovery operation');
    }
    return createBackupPayload(rows, design, createdAtUtcMs, sourceSchemaVersion);
  }, signal);
  // The transaction and barrier have settled; the detached rows contain no live SQLite handles.
  assertOwner(signal);
  const bytes = await encodeBackup(snapshot, maxBytes);
  assertOwner(signal);
  return bytes;
}
