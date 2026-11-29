import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  CALENDAR_SCHEMA_VERSION,
  migrateCalendarDatabase,
} from '../src/features/calendar/infrastructure/calendar-schema';
import { createCalendarDatabaseCoordinator } from '../src/features/calendar/infrastructure/calendar-database';

type MigrationDb = Parameters<typeof migrateCalendarDatabase>[0];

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

function names(db: DatabaseSync): string[] {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all() as {
      name: string;
    }[]
  )
    .map((row) => row.name)
    .sort();
}

describe('Calendar SQLite foundation with synthetic databases', () => {
  it('migrates once, creates the approved STRICT schema, and rejects invalid rows', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await migrateCalendarDatabase(adapter(db));
      expect(version(db)).toBe(CALENDAR_SCHEMA_VERSION);
      expect(names(db)).toEqual([
        'calendar_appointments',
        'idx_calendar_active_end_start',
        'idx_calendar_active_profile_end_start',
        'idx_calendar_active_start',
      ]);
      await migrateCalendarDatabase(adapter(db));
      expect(version(db)).toBe(1);
      expect(() =>
        db.exec(`INSERT INTO calendar_appointments
          (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
           start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
           end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
          VALUES ('123e4567-e89b-42d3-a456-426614174000', 'Meeting', 'all', 'UTC',
           '2026-11-17', '09:00', 0, 1, '2026-11-17', '10:00', 0, 2, 1, 1, 1)`),
      ).toThrow();
    } finally {
      db.close();
    }
  });

  it('rolls back the entire migration when a step fails', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const failing = adapter(db);
      const execute = failing.execAsync.bind(failing);
      failing.execAsync = async (sql: string) => {
        await execute(sql);
        if (sql.includes('CREATE TABLE calendar_appointments'))
          throw new Error('synthetic interruption');
      };
      await expect(migrateCalendarDatabase(failing)).rejects.toThrow('synthetic interruption');
      expect(version(db)).toBe(0);
      expect(names(db)).toEqual([]);
      await migrateCalendarDatabase(adapter(db));
      expect(version(db)).toBe(1);
    } finally {
      db.close();
    }
  });

  it('fails closed on unknown versions, unexpected objects, and schema drift', async () => {
    const newer = new DatabaseSync(':memory:');
    const unexpected = new DatabaseSync(':memory:');
    const drift = new DatabaseSync(':memory:');
    try {
      newer.exec('PRAGMA user_version = 2');
      await expect(migrateCalendarDatabase(adapter(newer))).rejects.toThrow('Unknown newer');
      expect(names(newer)).toEqual([]);
      unexpected.exec('CREATE TABLE unrelated (id INTEGER)');
      await expect(migrateCalendarDatabase(adapter(unexpected))).rejects.toThrow(
        'Unexpected objects',
      );
      expect(version(unexpected)).toBe(0);
      await migrateCalendarDatabase(adapter(drift));
      drift.exec('DROP INDEX idx_calendar_active_start');
      await expect(migrateCalendarDatabase(adapter(drift))).rejects.toThrow('catalog mismatch');
    } finally {
      newer.close();
      unexpected.close();
      drift.close();
    }
  });

  it('serializes operations on one shared connection and preserves a separate Settings database', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'planora-sqlite-test-'));
    const calendarPath = join(directory, 'calendar.db');
    const settingsPath = join(directory, 'settings.db');
    const settings = new DatabaseSync(settingsPath);
    let calendar: DatabaseSync | undefined;
    try {
      settings.exec(
        "CREATE TABLE storage (key TEXT PRIMARY KEY, value TEXT); INSERT INTO storage VALUES ('planora.settings.design.v1', 'digital-workspace')",
      );
      let opens = 0;
      const coordinator = createCalendarDatabaseCoordinator(async () => {
        opens += 1;
        calendar = new DatabaseSync(calendarPath);
        return {
          ...adapter(calendar),
          closeAsync: async () => calendar?.close(),
        } as SQLiteDatabase;
      });
      const order: number[] = [];
      await Promise.all([
        coordinator.run(async () => {
          order.push(1);
          await new Promise((resolve) => setTimeout(resolve, 5));
          order.push(2);
        }),
        coordinator.run(async () => {
          order.push(3);
        }),
      ]);
      expect(order).toEqual([1, 2, 3]);
      expect(opens).toBe(1);
      expect(version(calendar!)).toBe(4);
      await coordinator.run((db) =>
        db.execAsync(`INSERT INTO calendar_appointments
          (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
           start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
           end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
          VALUES ('123e4567-e89b-42d3-a456-426614174000', 'Synthetic meeting', 'work',
           'Europe/Berlin', '2026-11-17', '09:00', 3600, 1794902400000,
           '2026-11-17', '10:00', 3600, 1794906000000, 1794900000000,
           1794900000000, 1)`),
      );
      calendar!.close();
      calendar = new DatabaseSync(calendarPath);
      expect(version(calendar)).toBe(4);
      expect(names(calendar)).toContain('calendar_appointments');
      expect(calendar.prepare('SELECT title FROM calendar_appointments').get()).toMatchObject({
        title: 'Synthetic meeting',
      });
      expect(
        settings
          .prepare("SELECT value FROM storage WHERE key = 'planora.settings.design.v1'")
          .get(),
      ).toMatchObject({
        value: 'digital-workspace',
      });
    } finally {
      calendar?.close();
      settings.close();
      const actual = realpathSync(directory);
      const allowed = realpathSync(tmpdir());
      if (!actual.startsWith(allowed + sep)) throw new Error('Unsafe test cleanup path');
      rmSync(actual, { recursive: true, force: true });
    }
  });
});
