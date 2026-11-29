import type { SQLiteDatabase } from 'expo-sqlite';

import {
  CALENDAR_SCHEMA_VERSION,
  migrateCalendarDatabase,
  verifyCalendarSchema,
} from '../features/calendar/infrastructure/calendar-schema';
import {
  NOTES_SCHEMA_VERSION,
  migrateNotesDatabase,
  verifyNotesSchema,
} from '../features/notes/infrastructure/notes-schema';
import {
  TASKS_SCHEMA_VERSION,
  migrateTasksDatabase,
  verifyTasksSchema,
} from '../features/tasks/infrastructure/tasks-schema';
import {
  RECOVERY_SCHEMA_VERSION,
  RECOVERY_TABLE_SQL,
  verifyRecoverySchema,
} from './restore-recovery-schema';

type MigrationDatabase = Pick<
  SQLiteDatabase,
  'getFirstAsync' | 'getAllAsync' | 'execAsync' | 'withTransactionAsync'
>;

async function schemaVersion(db: MigrationDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version;
  if (!Number.isSafeInteger(version) || version! < 0)
    throw new Error('Invalid feature schema version');
  if (version! > RECOVERY_SCHEMA_VERSION) throw new Error('Unknown newer feature schema');
  return version!;
}

async function verifyCombinedCatalog(db: MigrationDatabase, version: 3 | 4): Promise<void> {
  const actual = (
    await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
    )
  ).map((row) => row.name);
  const expected = [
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
  if (version === RECOVERY_SCHEMA_VERSION) expected.push('restore_recovery');
  if (actual.join('|') !== expected.sort().join('|'))
    throw new Error('Feature schema catalog mismatch');
}

export async function migrateFeatureDatabase(db: MigrationDatabase): Promise<void> {
  let version = await schemaVersion(db);
  if (version === 0) {
    await migrateCalendarDatabase(db);
    version = await schemaVersion(db);
  }
  if (version === CALENDAR_SCHEMA_VERSION) {
    await migrateCalendarDatabase(db);
    await migrateNotesDatabase(db);
    version = await schemaVersion(db);
  }
  if (version === NOTES_SCHEMA_VERSION) {
    await verifyCalendarSchema(db);
    await verifyNotesSchema(db);
    await migrateTasksDatabase(db);
    version = await schemaVersion(db);
  }
  if (version !== TASKS_SCHEMA_VERSION && version !== RECOVERY_SCHEMA_VERSION)
    throw new Error('Feature migration did not complete');
  await verifyCombinedCatalog(db, version);
  await verifyCalendarSchema(db);
  await verifyNotesSchema(db);
  await verifyTasksSchema(db);
  if (version === TASKS_SCHEMA_VERSION) {
    await db.withTransactionAsync(async () => {
      if ((await schemaVersion(db)) !== TASKS_SCHEMA_VERSION)
        throw new Error('Feature schema changed during recovery migration');
      await db.execAsync(RECOVERY_TABLE_SQL);
      await verifyCombinedCatalog(db, RECOVERY_SCHEMA_VERSION);
      await verifyRecoverySchema(db);
      await db.execAsync(`PRAGMA user_version = ${RECOVERY_SCHEMA_VERSION}`);
      if ((await schemaVersion(db)) !== RECOVERY_SCHEMA_VERSION)
        throw new Error('Recovery schema version was not committed');
    });
  } else {
    await verifyRecoverySchema(db);
  }
}
