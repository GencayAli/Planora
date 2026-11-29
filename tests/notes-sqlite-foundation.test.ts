import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateCalendarDatabase } from '../src/features/calendar/infrastructure/calendar-schema';
import {
  validatePageContent,
  validateStoredNotebook,
  validateStoredPage,
  validateStoredSection,
  validateNoteTitle,
} from '../src/features/notes/domain/note-records';
import { migrateNotesDatabase } from '../src/features/notes/infrastructure/notes-schema';
import { createFeatureDatabaseCoordinator } from '../src/storage/feature-database';
import { migrateFeatureDatabase } from '../src/storage/feature-database-schema';

type MigrationDb = Parameters<typeof migrateFeatureDatabase>[0];
const notebookId = '123e4567-e89b-42d3-a456-426614174000';
const sectionId = '123e4567-e89b-42d3-a456-426614174001';
const pageId = '123e4567-e89b-42d3-a456-426614174002';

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
  expect(db.prepare('PRAGMA foreign_keys').get()).toMatchObject({ foreign_keys: 1 });
}

function insertNotebook(db: DatabaseSync, id = notebookId, title = '  Ideas ✨  ', position = 0) {
  db.prepare(
    `INSERT INTO notes_notebooks
    (id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
    VALUES (?, ?, ?, 100, 100, 1)`,
  ).run(id, title, position);
}

function insertSection(db: DatabaseSync, parent = notebookId, id = sectionId, position = 0) {
  db.prepare(
    `INSERT INTO notes_sections
    (id, notebook_id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
    VALUES (?, ?, 'Planning', ?, 100, 100, 1)`,
  ).run(id, parent, position);
}

function insertPage(db: DatabaseSync, parent = sectionId, content = 'One\n\nTwo', position = 0) {
  db.prepare(
    `INSERT INTO notes_pages
    (id, section_id, title, content_text, position, created_at_utc_ms, modified_at_utc_ms, revision)
    VALUES (?, ?, 'Page', ?, ?, 100, 100, 1)`,
  ).run(pageId, parent, content, position);
}

describe('Notes version-2 SQLite foundation', () => {
  it('upgrades a Calendar version-1 file without changing its row, and repeats safely', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      prepare(db);
      await migrateCalendarDatabase(adapter(db));
      db.exec(`INSERT INTO calendar_appointments
        (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
         start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
         end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES ('123e4567-e89b-42d3-a456-426614174010', 'Calendar stays', 'work', 'UTC',
          '2026-11-18', '09:00', 0, 100, '2026-11-18', '10:00', 0, 200, 50, 50, 1)`);
      const before = db.prepare('SELECT * FROM calendar_appointments').get();
      await migrateFeatureDatabase(adapter(db));
      expect(version(db)).toBe(4);
      expect(db.prepare('SELECT * FROM calendar_appointments').get()).toEqual(before);
      await migrateFeatureDatabase(adapter(db));
      expect(db.prepare('SELECT * FROM calendar_appointments').get()).toEqual(before);
      expect(
        db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name LIKE 'notes_%'").get(),
      ).toMatchObject({ count: 3 });
    } finally {
      db.close();
    }
  });

  it('enforces relationships, active positions, limits, and retains tombstones', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      prepare(db);
      await migrateFeatureDatabase(adapter(db));
      expect(version(db)).toBe(4);
      expect(() => insertSection(db)).toThrow();
      expect(() => insertNotebook(db, 'not-a-uuid')).toThrow();
      expect(() => insertNotebook(db, notebookId, 'x'.repeat(201))).toThrow();
      expect(() => insertNotebook(db, notebookId, ' \t ')).toThrow();
      insertNotebook(db);
      expect(db.prepare('SELECT title FROM notes_notebooks').get()).toMatchObject({
        title: '  Ideas ✨  ',
      });
      expect(() =>
        insertNotebook(db, '123e4567-e89b-42d3-a456-426614174003', 'Again', 0),
      ).toThrow();
      insertSection(db);
      expect(() => insertPage(db, '123e4567-e89b-42d3-a456-426614174004')).toThrow();
      insertPage(db);
      expect(() =>
        db
          .prepare('UPDATE notes_pages SET content_text = ? WHERE id = ?')
          .run('é'.repeat(524289), pageId),
      ).toThrow();
      expect(() =>
        db
          .prepare('UPDATE notes_pages SET content_text = ? WHERE id = ?')
          .run('a'.repeat(1048576), pageId),
      ).not.toThrow();
      expect(() => db.prepare('DELETE FROM notes_sections WHERE id = ?').run(sectionId)).toThrow();
      db.exec(`UPDATE notes_pages SET deleted_at_utc_ms = 101, modified_at_utc_ms = 101 WHERE id = '${pageId}';
        UPDATE notes_sections SET deleted_at_utc_ms = 101, modified_at_utc_ms = 101 WHERE id = '${sectionId}';
        UPDATE notes_notebooks SET deleted_at_utc_ms = 101, modified_at_utc_ms = 101 WHERE id = '${notebookId}'`);
      insertNotebook(db, '123e4567-e89b-42d3-a456-426614174003', 'Replacement', 0);
      expect(db.prepare('SELECT count(*) AS count FROM notes_pages').get()).toMatchObject({
        count: 1,
      });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('rolls back a failed Notes migration to intact Calendar version 1', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      prepare(db);
      await migrateCalendarDatabase(adapter(db));
      const failing = adapter(db);
      const execute = failing.execAsync.bind(failing);
      failing.execAsync = async (sql: string) => {
        await execute(sql);
        if (sql.includes('CREATE TABLE notes_notebooks')) throw new Error('synthetic interruption');
      };
      await expect(migrateNotesDatabase(failing)).rejects.toThrow('synthetic interruption');
      expect(version(db)).toBe(1);
      expect(
        db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE name LIKE 'notes_%'").get(),
      ).toMatchObject({ count: 0 });
      await migrateFeatureDatabase(adapter(db));
      expect(version(db)).toBe(4);
    } finally {
      db.close();
    }
  });

  it('rejects disabled foreign keys, schema drift, and unknown future versions', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('PRAGMA foreign_keys = OFF');
      await expect(migrateFeatureDatabase(adapter(db))).rejects.toThrow('foreign keys disabled');
      prepare(db);
      await migrateFeatureDatabase(adapter(db));
      db.exec('DROP INDEX idx_notes_pages_active_recent');
      await expect(migrateFeatureDatabase(adapter(db))).rejects.toThrow('catalog mismatch');
      db.exec('PRAGMA user_version = 5');
      await expect(migrateFeatureDatabase(adapter(db))).rejects.toThrow('Unknown newer');
    } finally {
      db.close();
    }
  });

  it('validates exact titles, Unicode, byte limits, IDs, and revisions in the domain', () => {
    const base = {
      id: notebookId,
      title: '  Ideas ✨  ',
      position: 0,
      createdAtUtcMs: 100,
      modifiedAtUtcMs: 100,
      revision: 1,
      deletedAtUtcMs: null,
    };
    expect(validateStoredNotebook(base)).toBe(base);
    expect(validateStoredSection({ ...base, id: sectionId, notebookId })).toMatchObject({
      notebookId,
    });
    expect(
      validateStoredPage({ ...base, id: pageId, sectionId, contentText: 'One\n\nTwo' }),
    ).toMatchObject({ contentText: 'One\n\nTwo' });
    expect(() => validateNoteTitle(' '.repeat(3))).toThrow();
    expect(() => validateNoteTitle('😀'.repeat(201))).toThrow();
    expect(() => validateNoteTitle('😀'.repeat(200))).not.toThrow();
    expect(() => validateNoteTitle('\ud800')).toThrow();
    expect(() => validatePageContent('é'.repeat(524289))).toThrow();
    expect(() => validatePageContent('a'.repeat(1048576))).not.toThrow();
    expect(() => validateStoredNotebook({ ...base, revision: 0 })).toThrow();
    expect(() => validateStoredNotebook({ ...base, id: 'invalid' })).toThrow();
  });

  it('shares one persistent connection while leaving Settings storage separate', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'planora-notes-foundation-'));
    const dataPath = join(directory, 'planora-calendar.db');
    const settingsPath = join(directory, 'settings.db');
    const settings = new DatabaseSync(settingsPath);
    let data: DatabaseSync | undefined;
    try {
      settings.exec(
        "CREATE TABLE preference (value TEXT); INSERT INTO preference VALUES ('elegant-planner')",
      );
      let opens = 0;
      const coordinator = createFeatureDatabaseCoordinator(async () => {
        opens += 1;
        data = new DatabaseSync(dataPath);
        return { ...adapter(data), closeAsync: async () => data?.close() } as SQLiteDatabase;
      });
      await Promise.all([
        coordinator.run(async () => undefined),
        coordinator.run(async () => undefined),
      ]);
      expect(opens).toBe(1);
      expect(version(data!)).toBe(4);
      insertNotebook(data!);
      data!.close();
      data = new DatabaseSync(dataPath);
      prepare(data);
      await migrateFeatureDatabase(adapter(data));
      expect(data.prepare('SELECT title FROM notes_notebooks').get()).toMatchObject({
        title: '  Ideas ✨  ',
      });
      expect(settings.prepare('SELECT value FROM preference').get()).toMatchObject({
        value: 'elegant-planner',
      });
    } finally {
      data?.close();
      settings.close();
      const actual = realpathSync(directory);
      const allowed = realpathSync(tmpdir());
      if (!actual.startsWith(allowed + sep)) throw new Error('Unsafe test cleanup path');
      rmSync(actual, { recursive: true, force: true });
    }
  });
});
