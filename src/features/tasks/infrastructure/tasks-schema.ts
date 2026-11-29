import type { SQLiteDatabase } from 'expo-sqlite';

export const TASKS_SCHEMA_VERSION = 3;

type MigrationDatabase = Pick<
  SQLiteDatabase,
  'getFirstAsync' | 'getAllAsync' | 'execAsync' | 'withTransactionAsync'
>;

// ECMAScript String.trim whitespace, expressed as Unicode code points for SQLite trim().
const titleWhitespace =
  'char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)';
const dueDateCheck = `
  CHECK (due_local_date IS NULL OR (
    due_local_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND substr(due_local_date, 1, 4) BETWEEN '0001' AND '9999'
    AND CAST(substr(due_local_date, 6, 2) AS INTEGER) BETWEEN 1 AND 12
    AND CAST(substr(due_local_date, 9, 2) AS INTEGER) BETWEEN 1 AND
      CASE CAST(substr(due_local_date, 6, 2) AS INTEGER)
        WHEN 2 THEN CASE WHEN
          CAST(substr(due_local_date, 1, 4) AS INTEGER) % 4 = 0 AND
          (CAST(substr(due_local_date, 1, 4) AS INTEGER) % 100 <> 0 OR
           CAST(substr(due_local_date, 1, 4) AS INTEGER) % 400 = 0)
          THEN 29 ELSE 28 END
        WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30
        ELSE 31
      END
  ))`;

const tasksSchema = `
CREATE TABLE tasks_items (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0 AND instr(id, char(0)) = 0),
  title TEXT NOT NULL CHECK (
    instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200
    AND title = trim(title, ${titleWhitespace})
  ),
  description TEXT NOT NULL DEFAULT '' CHECK (
    instr(description, char(0)) = 0
    AND length(CAST(description AS BLOB)) <= 1048576
  ),
  profile_key TEXT NOT NULL CHECK (profile_key IN ('work', 'personal')),
  due_local_date TEXT ${dueDateCheck},
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority IN (0, 1, 2)),
  completed_at_utc_ms INTEGER CHECK (completed_at_utc_ms BETWEEN 0 AND 9007199254740991),
  sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 0 AND 9007199254740991),
  created_at_utc_ms INTEGER NOT NULL CHECK (created_at_utc_ms BETWEEN 0 AND 9007199254740991),
  modified_at_utc_ms INTEGER NOT NULL CHECK (modified_at_utc_ms BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  deleted_at_utc_ms INTEGER CHECK (deleted_at_utc_ms BETWEEN 0 AND 9007199254740991),
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (completed_at_utc_ms IS NULL OR completed_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)
) STRICT;

CREATE INDEX idx_tasks_active_order
  ON tasks_items(sort_order, id) WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_tasks_active_profile_order
  ON tasks_items(profile_key, sort_order, id) WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_tasks_active_due
  ON tasks_items(due_local_date, sort_order, id) WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_tasks_active_completed
  ON tasks_items(completed_at_utc_ms, sort_order, id) WHERE deleted_at_utc_ms IS NULL;
`;

const objectNames = [
  'tasks_items',
  'idx_tasks_active_order',
  'idx_tasks_active_profile_order',
  'idx_tasks_active_due',
  'idx_tasks_active_completed',
];
const definitions = new Map(
  tasksSchema
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
    .map((statement, index) => [objectNames[index], statement.replace(/\s+/g, ' ')]),
);

async function version(db: MigrationDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!Number.isSafeInteger(row?.user_version)) throw new Error('Invalid Tasks schema version');
  return row!.user_version;
}

async function verifyConnection(db: MigrationDatabase): Promise<void> {
  const foreignKeys = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
  if (foreignKeys?.foreign_keys !== 1) throw new Error('Tasks foreign keys disabled');
  const encoding = await db.getFirstAsync<{ encoding: string }>('PRAGMA encoding');
  if (encoding?.encoding.toUpperCase() !== 'UTF-8') throw new Error('Tasks database is not UTF-8');
}

export async function verifyTasksSchema(db: MigrationDatabase): Promise<void> {
  await verifyConnection(db);
  const rows = await db.getAllAsync<{ name: string; sql: string | null }>(
    "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
  );
  const tasks = rows.filter(
    (row) => row.name.startsWith('tasks_') || row.name.startsWith('idx_tasks_'),
  );
  if (
    tasks
      .map((row) => row.name)
      .sort()
      .join('|') !== [...objectNames].sort().join('|')
  ) {
    throw new Error('Tasks schema catalog mismatch');
  }
  for (const object of tasks) {
    if (object.sql?.replace(/\s+/g, ' ').trim() !== definitions.get(object.name)) {
      throw new Error('Tasks schema definition mismatch');
    }
  }
  const integrity = await db.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity?.integrity_check !== 'ok') throw new Error('Tasks integrity check failed');
  if ((await db.getAllAsync('PRAGMA foreign_key_check')).length > 0)
    throw new Error('Tasks foreign key check failed');
}

/** Append the Tasks schema only after a verified shared version-2 database. */
export async function migrateTasksDatabase(db: MigrationDatabase): Promise<void> {
  await verifyConnection(db);
  const current = await version(db);
  if (current === TASKS_SCHEMA_VERSION) return verifyTasksSchema(db);
  if (current !== 2) throw new Error('Tasks migration requires shared schema version 2');
  await db.withTransactionAsync(async () => {
    if ((await version(db)) !== 2) throw new Error('Feature schema changed during Tasks migration');
    await db.execAsync(tasksSchema);
    await verifyTasksSchema(db);
    await db.execAsync(`PRAGMA user_version = ${TASKS_SCHEMA_VERSION}`);
    if ((await version(db)) !== TASKS_SCHEMA_VERSION)
      throw new Error('Tasks schema version was not committed');
  });
}
