import type { SQLiteDatabase } from 'expo-sqlite';

export const NOTES_SCHEMA_VERSION = 2;

type MigrationDatabase = Pick<
  SQLiteDatabase,
  'getFirstAsync' | 'getAllAsync' | 'execAsync' | 'withTransactionAsync'
>;

const idCheck = `
    CHECK (length(id) = 36 AND id = lower(id)
      AND substr(id, 9, 1) = '-' AND substr(id, 14, 1) = '-'
      AND substr(id, 15, 1) = '4' AND substr(id, 19, 1) = '-'
      AND substr(id, 20, 1) IN ('8', '9', 'a', 'b')
      AND substr(id, 24, 1) = '-'
      AND length(replace(id, '-', '')) = 32
      AND replace(id, '-', '') NOT GLOB '*[^0-9a-f]*')`;
const titleCheck = `CHECK (instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200
  AND length(trim(title, char(9) || char(10) || char(13) || ' ')) > 0)`;
const timeChecks = `
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)`;

const notesSchema = `
CREATE TABLE notes_notebooks (
  id TEXT PRIMARY KEY NOT NULL ${idCheck},
  title TEXT NOT NULL ${titleCheck},
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 9007199254740991),
  created_at_utc_ms INTEGER NOT NULL CHECK (created_at_utc_ms BETWEEN 0 AND 9007199254740991),
  modified_at_utc_ms INTEGER NOT NULL CHECK (modified_at_utc_ms BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  deleted_at_utc_ms INTEGER CHECK (deleted_at_utc_ms BETWEEN 0 AND 9007199254740991),
  ${timeChecks}
) STRICT;

CREATE TABLE notes_sections (
  id TEXT PRIMARY KEY NOT NULL ${idCheck},
  notebook_id TEXT NOT NULL REFERENCES notes_notebooks(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  title TEXT NOT NULL ${titleCheck},
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 9007199254740991),
  created_at_utc_ms INTEGER NOT NULL CHECK (created_at_utc_ms BETWEEN 0 AND 9007199254740991),
  modified_at_utc_ms INTEGER NOT NULL CHECK (modified_at_utc_ms BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  deleted_at_utc_ms INTEGER CHECK (deleted_at_utc_ms BETWEEN 0 AND 9007199254740991),
  ${timeChecks}
) STRICT;

CREATE TABLE notes_pages (
  id TEXT PRIMARY KEY NOT NULL ${idCheck},
  section_id TEXT NOT NULL REFERENCES notes_sections(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  title TEXT NOT NULL ${titleCheck},
  content_text TEXT NOT NULL DEFAULT ''
    CHECK (instr(content_text, char(0)) = 0 AND length(CAST(content_text AS BLOB)) <= 1048576),
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 9007199254740991),
  created_at_utc_ms INTEGER NOT NULL CHECK (created_at_utc_ms BETWEEN 0 AND 9007199254740991),
  modified_at_utc_ms INTEGER NOT NULL CHECK (modified_at_utc_ms BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  deleted_at_utc_ms INTEGER CHECK (deleted_at_utc_ms BETWEEN 0 AND 9007199254740991),
  ${timeChecks}
) STRICT;

CREATE UNIQUE INDEX idx_notes_notebooks_active_position
  ON notes_notebooks(position) WHERE deleted_at_utc_ms IS NULL;
CREATE UNIQUE INDEX idx_notes_sections_active_position
  ON notes_sections(notebook_id, position) WHERE deleted_at_utc_ms IS NULL;
CREATE UNIQUE INDEX idx_notes_pages_active_position
  ON notes_pages(section_id, position) WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_notes_pages_active_recent
  ON notes_pages(modified_at_utc_ms DESC, id) WHERE deleted_at_utc_ms IS NULL;
`;

const objectNames = [
  'notes_notebooks',
  'notes_sections',
  'notes_pages',
  'idx_notes_notebooks_active_position',
  'idx_notes_sections_active_position',
  'idx_notes_pages_active_position',
  'idx_notes_pages_active_recent',
];
const definitions = new Map(
  notesSchema
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean)
    .map((statement, index) => [objectNames[index], statement.replace(/\s+/g, ' ')]),
);

async function version(db: MigrationDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!Number.isSafeInteger(row?.user_version)) throw new Error('Invalid Notes schema version');
  return row!.user_version;
}

async function verifyConnection(db: MigrationDatabase): Promise<void> {
  const foreignKeys = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
  if (foreignKeys?.foreign_keys !== 1) throw new Error('Notes foreign keys disabled');
  const encoding = await db.getFirstAsync<{ encoding: string }>('PRAGMA encoding');
  if (encoding?.encoding.toUpperCase() !== 'UTF-8') throw new Error('Notes database is not UTF-8');
}

export async function verifyNotesSchema(db: MigrationDatabase): Promise<void> {
  await verifyConnection(db);
  const rows = await db.getAllAsync<{ name: string; sql: string | null }>(
    "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
  );
  const notes = rows.filter(
    (row) => row.name.startsWith('notes_') || row.name.startsWith('idx_notes_'),
  );
  if (
    notes
      .map((row) => row.name)
      .sort()
      .join('|') !== [...objectNames].sort().join('|')
  ) {
    throw new Error('Notes schema catalog mismatch');
  }
  for (const object of notes) {
    if (object.sql?.replace(/\s+/g, ' ').trim() !== definitions.get(object.name)) {
      throw new Error('Notes schema definition mismatch');
    }
  }
  const integrity = await db.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity?.integrity_check !== 'ok') throw new Error('Notes integrity check failed');
  if ((await db.getAllAsync('PRAGMA foreign_key_check')).length > 0)
    throw new Error('Notes foreign key check failed');
}

/** Apply only after a verified version-1 Calendar schema, on the shared connection. */
export async function migrateNotesDatabase(db: MigrationDatabase): Promise<void> {
  await verifyConnection(db);
  const current = await version(db);
  if (current === NOTES_SCHEMA_VERSION) return verifyNotesSchema(db);
  if (current !== 1) throw new Error('Notes migration requires Calendar schema version 1');
  await db.withTransactionAsync(async () => {
    if ((await version(db)) !== 1) throw new Error('Feature schema changed during Notes migration');
    await db.execAsync(notesSchema);
    await verifyNotesSchema(db);
    await db.execAsync(`PRAGMA user_version = ${NOTES_SCHEMA_VERSION}`);
    if ((await version(db)) !== NOTES_SCHEMA_VERSION)
      throw new Error('Notes schema version was not committed');
  });
}
