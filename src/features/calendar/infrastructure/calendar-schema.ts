import type { SQLiteDatabase } from 'expo-sqlite';

export const CALENDAR_SCHEMA_VERSION = 1;

type MigrationDatabase = Pick<
  SQLiteDatabase,
  'getFirstAsync' | 'getAllAsync' | 'execAsync' | 'withTransactionAsync'
>;

const initialSchema = `
CREATE TABLE calendar_appointments (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  title TEXT NOT NULL
    CHECK (instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200),
  description TEXT
    CHECK (description IS NULL OR
      (instr(description, char(0)) = 0 AND length(description) <= 10000)),
  profile_key TEXT NOT NULL CHECK (profile_key IN ('work', 'personal')),
  time_zone_id TEXT NOT NULL CHECK (length(time_zone_id) BETWEEN 1 AND 128),
  start_local_date TEXT NOT NULL
    CHECK (start_local_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  start_local_time TEXT NOT NULL
    CHECK (start_local_time GLOB '[01][0-9]:[0-5][0-9]' OR
           start_local_time GLOB '2[0-3]:[0-5][0-9]'),
  start_offset_seconds INTEGER NOT NULL
    CHECK (start_offset_seconds BETWEEN -86400 AND 86400),
  start_utc_ms INTEGER NOT NULL,
  end_local_date TEXT NOT NULL
    CHECK (end_local_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  end_local_time TEXT NOT NULL
    CHECK (end_local_time GLOB '[01][0-9]:[0-5][0-9]' OR
           end_local_time GLOB '2[0-3]:[0-5][0-9]'),
  end_offset_seconds INTEGER NOT NULL
    CHECK (end_offset_seconds BETWEEN -86400 AND 86400),
  end_utc_ms INTEGER NOT NULL,
  created_at_utc_ms INTEGER NOT NULL,
  modified_at_utc_ms INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  deleted_at_utc_ms INTEGER,
  CHECK (end_utc_ms > start_utc_ms),
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)
) STRICT;

CREATE INDEX idx_calendar_active_end_start
  ON calendar_appointments (end_utc_ms, start_utc_ms, id)
  WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_calendar_active_profile_end_start
  ON calendar_appointments (profile_key, end_utc_ms, start_utc_ms, id)
  WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_calendar_active_start
  ON calendar_appointments (start_utc_ms, id)
  WHERE deleted_at_utc_ms IS NULL;
`;

const expectedObjects = [
  'calendar_appointments',
  'idx_calendar_active_end_start',
  'idx_calendar_active_profile_end_start',
  'idx_calendar_active_start',
].sort();

const expectedDefinitions = new Map(
  initialSchema
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
    .map((statement, index) => [
      [
        'calendar_appointments',
        'idx_calendar_active_end_start',
        'idx_calendar_active_profile_end_start',
        'idx_calendar_active_start',
      ][index],
      statement.replace(/\s+/g, ' '),
    ]),
);

async function readVersion(db: MigrationDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version;
  if (!Number.isSafeInteger(version) || version! < 0) {
    throw new Error('Invalid Calendar schema version');
  }
  if (version! > CALENDAR_SCHEMA_VERSION) throw new Error('Unknown newer Calendar schema');
  return version!;
}

async function readObjects(db: MigrationDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return rows.map((row) => row.name).sort();
}

async function verifyInitialSchema(
  db: MigrationDatabase,
  allowOtherObjects = false,
): Promise<void> {
  const names = await readObjects(db);
  if (
    allowOtherObjects
      ? !expectedObjects.every((name) => names.includes(name))
      : names.join('|') !== expectedObjects.join('|')
  ) {
    throw new Error('Calendar schema catalog mismatch');
  }
  const definitions = await db.getAllAsync<{ name: string; sql: string | null }>(
    "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
  );
  for (const object of definitions) {
    if (
      expectedDefinitions.has(object.name) &&
      object.sql?.replace(/\s+/g, ' ').trim() !== expectedDefinitions.get(object.name)
    ) {
      throw new Error('Calendar schema definition mismatch');
    }
  }
  const table = await db.getFirstAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE name = 'calendar_appointments' AND type = 'table'",
  );
  if (!table?.sql.trimEnd().endsWith('STRICT')) throw new Error('Calendar STRICT table missing');
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(calendar_appointments)',
  );
  const expectedColumns = [
    'id',
    'title',
    'description',
    'profile_key',
    'time_zone_id',
    'start_local_date',
    'start_local_time',
    'start_offset_seconds',
    'start_utc_ms',
    'end_local_date',
    'end_local_time',
    'end_offset_seconds',
    'end_utc_ms',
    'created_at_utc_ms',
    'modified_at_utc_ms',
    'revision',
    'deleted_at_utc_ms',
  ];
  if (columns.map((column) => column.name).join('|') !== expectedColumns.join('|')) {
    throw new Error('Calendar columns mismatch');
  }
  const integrity = await db.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity?.integrity_check !== 'ok') throw new Error('Calendar integrity check failed');
  const foreignKeyErrors = await db.getAllAsync('PRAGMA foreign_key_check');
  if (foreignKeyErrors.length > 0) throw new Error('Calendar foreign key check failed');
}

/** Verify version-1 Calendar objects within the shared version-2 database. */
export function verifyCalendarSchema(db: MigrationDatabase): Promise<void> {
  return verifyInitialSchema(db, true);
}

/** Call only through the Calendar coordinator's serialized connection. */
export async function migrateCalendarDatabase(db: MigrationDatabase): Promise<void> {
  const version = await readVersion(db);
  if (version === CALENDAR_SCHEMA_VERSION) {
    await verifyInitialSchema(db);
    return;
  }
  if ((await readObjects(db)).length !== 0) {
    throw new Error('Unexpected objects in unversioned Calendar database');
  }

  await db.withTransactionAsync(async () => {
    if ((await readVersion(db)) !== 0 || (await readObjects(db)).length !== 0) {
      throw new Error('Calendar schema changed during initialization');
    }
    await db.execAsync(initialSchema);
    await verifyInitialSchema(db);
    await db.execAsync(`PRAGMA user_version = ${CALENDAR_SCHEMA_VERSION}`);
    if ((await readVersion(db)) !== CALENDAR_SCHEMA_VERSION) {
      throw new Error('Calendar schema version was not committed');
    }
  });
}
