import type { SQLiteDatabase } from 'expo-sqlite';

export const RECOVERY_SCHEMA_VERSION = 4;
export const RECOVERY_PROTOCOL_VERSION = 1;
export const RECOVERY_ROWSET_DIGEST_VERSION = 1;
export const RECOVERY_MAX_BACKUP_BYTES = 10_485_760;

/** One fixed slot; no user data or backup file text is stored here. */
export const RECOVERY_TABLE_SQL = `CREATE TABLE restore_recovery (
  slot INTEGER PRIMARY KEY NOT NULL CHECK (slot = 1),
  protocol_version INTEGER NOT NULL CHECK (protocol_version = 1),
  operation_id TEXT NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('PREPARED', 'COMMITTED', 'ABORTED', 'FINALIZED')),
  backup_file_sha256 TEXT NOT NULL,
  backup_payload_sha256 TEXT NOT NULL,
  backup_byte_length INTEGER NOT NULL CHECK (backup_byte_length BETWEEN 1 AND 10485760),
  backup_format_version INTEGER NOT NULL CHECK (backup_format_version = 1),
  source_schema_version INTEGER NOT NULL CHECK (source_schema_version IN (3, 4)),
  target_schema_version INTEGER NOT NULL CHECK (target_schema_version = 4),
  backup_created_at_utc_ms INTEGER NOT NULL CHECK (backup_created_at_utc_ms BETWEEN 0 AND 9007199254740991),
  prior_design_present INTEGER NOT NULL CHECK (prior_design_present IN (0, 1)),
  prior_design_value TEXT,
  target_design_present INTEGER NOT NULL CHECK (target_design_present IN (0, 1)),
  target_design_value TEXT,
  rowset_digest_version INTEGER NOT NULL CHECK (rowset_digest_version = 1),
  original_rows_sha256 TEXT NOT NULL,
  target_rows_sha256 TEXT NOT NULL,
  target_calendar_appointments_count INTEGER NOT NULL CHECK (target_calendar_appointments_count >= 0),
  target_notes_notebooks_count INTEGER NOT NULL CHECK (target_notes_notebooks_count >= 0),
  target_notes_sections_count INTEGER NOT NULL CHECK (target_notes_sections_count >= 0),
  target_notes_pages_count INTEGER NOT NULL CHECK (target_notes_pages_count >= 0),
  target_tasks_items_count INTEGER NOT NULL CHECK (target_tasks_items_count >= 0),
  prepared_at_utc_ms INTEGER NOT NULL CHECK (prepared_at_utc_ms BETWEEN 0 AND 9007199254740991),
  committed_at_utc_ms INTEGER CHECK (committed_at_utc_ms BETWEEN 0 AND 9007199254740991),
  closed_at_utc_ms INTEGER CHECK (closed_at_utc_ms BETWEEN 0 AND 9007199254740991),
  CHECK ((prior_design_present = 0 AND prior_design_value IS NULL) OR
         (prior_design_present = 1 AND prior_design_value IN ('modern-minimal', 'elegant-planner', 'digital-workspace'))),
  CHECK ((target_design_present = 0 AND target_design_value IS NULL) OR
         (target_design_present = 1 AND target_design_value IN ('modern-minimal', 'elegant-planner', 'digital-workspace'))),
  CHECK ((phase = 'PREPARED' AND committed_at_utc_ms IS NULL AND closed_at_utc_ms IS NULL) OR
         (phase = 'COMMITTED' AND committed_at_utc_ms IS NOT NULL AND closed_at_utc_ms IS NULL) OR
         (phase = 'ABORTED' AND committed_at_utc_ms IS NULL AND closed_at_utc_ms IS NOT NULL) OR
         (phase = 'FINALIZED' AND committed_at_utc_ms IS NOT NULL AND closed_at_utc_ms IS NOT NULL))
) STRICT`;

type CatalogDatabase = Pick<SQLiteDatabase, 'getFirstAsync' | 'getAllAsync'>;

export async function verifyRecoverySchema(db: CatalogDatabase): Promise<void> {
  const object = await db.getFirstAsync<{ type: string; sql: string | null }>(
    "SELECT type, sql FROM sqlite_master WHERE name = 'restore_recovery'",
  );
  if (
    object?.type !== 'table' ||
    object.sql?.replace(/\s+/g, ' ').trim() !== RECOVERY_TABLE_SQL.replace(/\s+/g, ' ').trim()
  )
    throw new Error('Recovery schema definition mismatch');
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(restore_recovery)');
  const expected = [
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
  if (columns.map((column) => column.name).join('|') !== expected.join('|'))
    throw new Error('Recovery schema column mismatch');
}
