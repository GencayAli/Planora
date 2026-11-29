import { DatabaseSync } from 'node:sqlite';

import { migrateCalendarDatabase } from '../src/features/calendar/infrastructure/calendar-schema';
import { migrateNotesDatabase } from '../src/features/notes/infrastructure/notes-schema';
import {
  normalizeTaskTitle,
  validateNewTaskId,
  validateStoredTask,
  validateTaskDescription,
  validateTaskDueLocalDate,
} from '../src/features/tasks/domain/task-record';
import {
  migrateTasksDatabase,
  verifyTasksSchema,
} from '../src/features/tasks/infrastructure/tasks-schema';
import { migrateFeatureDatabase } from '../src/storage/feature-database-schema';

type MigrationDb = Parameters<typeof migrateFeatureDatabase>[0];
const calendarId = '123e4567-e89b-42d3-a456-426614174010';
const notebookId = '123e4567-e89b-42d3-a456-426614174011';

function adapter(db: DatabaseSync): MigrationDb {
  return {
    getFirstAsync: async <T>(sql: string) => (db.prepare(sql).get() as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string) => db.prepare(sql).all() as T[],
    execAsync: async (sql: string) => db.exec(sql),
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  } as MigrationDb;
}

function version(db: DatabaseSync): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

function prepare(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys = ON');
}

async function versionTwo(db: DatabaseSync) {
  prepare(db);
  await migrateCalendarDatabase(adapter(db));
  await migrateNotesDatabase(adapter(db));
  expect(version(db)).toBe(2);
}

function insertTask(
  db: DatabaseSync,
  id: string,
  title = 'Task',
  description = '',
  dueLocalDate: string | null = null,
  sortOrder = 0,
) {
  db.prepare(
    `INSERT INTO tasks_items
      (id, title, description, profile_key, due_local_date, priority, sort_order,
       created_at_utc_ms, modified_at_utc_ms, revision)
     VALUES (?, ?, ?, 'work', ?, 0, ?, 100, 100, 1)`,
  ).run(id, title, description, dueLocalDate, sortOrder);
}

describe('Tasks version-3 SQLite foundation', () => {
  it('upgrades version 2 without changing Calendar, Notes, or separate Settings and repeats safely', async () => {
    const db = new DatabaseSync(':memory:');
    const settings = new DatabaseSync(':memory:');
    try {
      await versionTwo(db);
      db.exec(`INSERT INTO calendar_appointments
        (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
         start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
         end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES ('${calendarId}', 'Calendar stays', 'work', 'UTC',
          '2026-11-20', '09:00', 0, 100, '2026-11-20', '10:00', 0, 200, 50, 50, 1)`);
      db.exec(`INSERT INTO notes_notebooks
        (id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES ('${notebookId}', 'Notes stay', 0, 100, 100, 1)`);
      settings.exec(
        "CREATE TABLE preference (value TEXT); INSERT INTO preference VALUES ('elegant-planner')",
      );
      const calendar = db.prepare('SELECT * FROM calendar_appointments').get();
      const notebook = db.prepare('SELECT * FROM notes_notebooks').get();
      const preference = settings.prepare('SELECT * FROM preference').get();

      await migrateFeatureDatabase(adapter(db));
      expect(version(db)).toBe(4);
      expect(db.prepare('SELECT * FROM calendar_appointments').get()).toEqual(calendar);
      expect(db.prepare('SELECT * FROM notes_notebooks').get()).toEqual(notebook);
      expect(settings.prepare('SELECT * FROM preference').get()).toEqual(preference);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      await migrateFeatureDatabase(adapter(db));
      expect(version(db)).toBe(4);
      expect(db.prepare('SELECT * FROM calendar_appointments').get()).toEqual(calendar);
      expect(db.prepare('SELECT * FROM notes_notebooks').get()).toEqual(notebook);
      expect(
        db
          .prepare("SELECT count(*) AS count FROM sqlite_master WHERE name LIKE 'idx_tasks_%'")
          .get(),
      ).toMatchObject({ count: 4 });
    } finally {
      db.close();
      settings.close();
    }
  });

  it('enforces codepoint title, UTF-8 byte description, date, timestamps, and stable tie order', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await versionTwo(db);
      await migrateTasksDatabase(adapter(db));
      insertTask(db, 'legacy-id', '😀'.repeat(200), 'é'.repeat(524288), '2024-02-29', 3);
      insertTask(db, 'another-id', 'Second', '', null, 3);
      expect(
        db.prepare('SELECT title, description FROM tasks_items WHERE id = ?').get('legacy-id'),
      ).toMatchObject({ title: '😀'.repeat(200), description: 'é'.repeat(524288) });
      expect(db.prepare('SELECT id FROM tasks_items ORDER BY sort_order, id').all()).toEqual([
        { id: 'another-id' },
        { id: 'legacy-id' },
      ]);
      expect(() => insertTask(db, 'bad-title', '😀'.repeat(201))).toThrow();
      expect(() => insertTask(db, 'untrimmed', ' Title ')).toThrow();
      expect(() => insertTask(db, 'unicode-space', '\u00a0Title')).toThrow();
      expect(() => insertTask(db, 'blank', '\u2003')).toThrow();
      expect(() => insertTask(db, 'oversize', 'Valid', 'é'.repeat(524289))).toThrow();
      expect(() => insertTask(db, 'bad-date', 'Valid', '', '2026-02-30')).toThrow();
      expect(() => insertTask(db, 'zero-year', 'Valid', '', '0000-01-01')).toThrow();
      expect(() =>
        db.prepare("UPDATE tasks_items SET profile_key = 'all' WHERE id = 'legacy-id'").run(),
      ).toThrow();
      expect(() =>
        db.prepare('UPDATE tasks_items SET revision = 0 WHERE id = ?').run('legacy-id'),
      ).toThrow();
      expect(() =>
        db.prepare('UPDATE tasks_items SET modified_at_utc_ms = 99 WHERE id = ?').run('legacy-id'),
      ).toThrow();
      expect(() =>
        db.prepare('UPDATE tasks_items SET priority = 3 WHERE id = ?').run('legacy-id'),
      ).toThrow();
      db.prepare('UPDATE tasks_items SET deleted_at_utc_ms = 101 WHERE id = ?').run('legacy-id');
      expect(db.prepare('SELECT count(*) AS count FROM tasks_items').get()).toMatchObject({
        count: 2,
      });
      expect(
        db
          .prepare(
            'SELECT id FROM tasks_items WHERE deleted_at_utc_ms IS NULL ORDER BY sort_order, id',
          )
          .all(),
      ).toEqual([{ id: 'another-id' }]);
      expect(db.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' });
    } finally {
      db.close();
    }
  });

  it('rolls back a failed Tasks migration and rejects unknown versions or schema drift', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await versionTwo(db);
      const failing = adapter(db);
      const execute = failing.execAsync.bind(failing);
      failing.execAsync = async (sql: string) => {
        await execute(sql);
        if (sql.includes('CREATE TABLE tasks_items')) throw new Error('synthetic interruption');
      };
      await expect(migrateTasksDatabase(failing)).rejects.toThrow('synthetic interruption');
      expect(version(db)).toBe(2);
      expect(
        db
          .prepare(
            "SELECT count(*) AS count FROM sqlite_master WHERE name LIKE 'tasks_%' OR name LIKE 'idx_tasks_%'",
          )
          .get(),
      ).toMatchObject({ count: 0 });
      await migrateFeatureDatabase(adapter(db));
      expect(version(db)).toBe(4);
      db.exec('DROP INDEX idx_tasks_active_due');
      await expect(verifyTasksSchema(adapter(db))).rejects.toThrow('catalog mismatch');
      db.exec('PRAGMA user_version = 5');
      await expect(migrateFeatureDatabase(adapter(db))).rejects.toThrow('Unknown newer');
    } finally {
      db.close();
    }
  });

  it('validates title trimming and exact description bytes in the platform-free domain', () => {
    expect(normalizeTaskTitle('  😀 task\u00a0')).toBe('😀 task');
    expect(normalizeTaskTitle('😀'.repeat(200))).toBe('😀'.repeat(200));
    expect(() => normalizeTaskTitle('😀'.repeat(201))).toThrow();
    expect(() => normalizeTaskTitle('\ud800')).toThrow();
    expect(() => validateTaskDescription('é'.repeat(524289))).toThrow();
    expect(() => validateTaskDescription('é'.repeat(524288))).not.toThrow();
    expect(() => validateTaskDescription('  keep exact  ')).not.toThrow();
    expect(() => validateTaskDueLocalDate('2024-02-29')).not.toThrow();
    expect(() => validateTaskDueLocalDate('2026-02-30')).toThrow();
    expect(() => validateNewTaskId('legacy-id')).toThrow();
    expect(() => validateNewTaskId('123e4567-e89b-42d3-a456-426614174010')).not.toThrow();
    const row = {
      id: 'legacy-id',
      title: 'Trimmed',
      description: '  keep exact  ',
      owner: 'work' as const,
      dueLocalDate: null,
      priority: 0 as const,
      completedAtUtcMs: null,
      sortOrder: 1,
      createdAtUtcMs: 100,
      modifiedAtUtcMs: 100,
      revision: 1,
      deletedAtUtcMs: null,
    };
    expect(validateStoredTask(row)).toBe(row);
    expect(() => validateStoredTask({ ...row, title: ' Trimmed' })).toThrow();
    expect(() => validateStoredTask({ ...row, revision: 0 })).toThrow();
  });
});
