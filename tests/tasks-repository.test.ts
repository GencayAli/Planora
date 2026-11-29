import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';

import { createTasksApplication } from '../src/features/tasks/application/tasks';
import { SqliteTaskRepository } from '../src/features/tasks/infrastructure/sqlite-task-repository';
import { createFeatureDatabaseCoordinator } from '../src/storage/feature-database';

const ids = Array.from(
  { length: 24 },
  (_, i) => `123e4567-e89b-42d3-a456-${String(426614174000 + i)}`,
);

function runtime(db: DatabaseSync): SQLiteDatabase {
  return {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getFirstAsync: async <T>(sql: string, ...parameters: unknown[]) =>
      (db.prepare(sql).get(...(parameters as [])) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, ...parameters: unknown[]) =>
      db.prepare(sql).all(...(parameters as [])) as T[],
    runAsync: async (sql: string, ...parameters: unknown[]) => {
      const result = db.prepare(sql).run(...(parameters as []));
      return { changes: result.changes, lastInsertRowId: Number(result.lastInsertRowid) };
    },
    withTransactionAsync: async (work: () => Promise<void>) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        await work();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    closeAsync: async () => {
      db.close();
    },
  } as SQLiteDatabase;
}
function harness(db = new DatabaseSync(':memory:')) {
  const coordinator = createFeatureDatabaseCoordinator(async () => runtime(db));
  const repository = new SqliteTaskRepository(coordinator);
  let next = 0,
    instant = 100;
  const app = createTasksApplication({
    repository,
    ids: { newId: () => ids[next++]! },
    clock: { nowUtcMs: () => ++instant },
    localDate: { todayLocalDate: () => '2026-11-20' },
  });
  return { db, repository, app };
}
function value<T>(result: { kind: string; value?: T }): T {
  if (result.kind !== 'ok') throw new Error(`Setup failed: ${result.kind}`);
  return result.value!;
}

describe('Tasks repository and application', () => {
  it('creates, reads, updates, completes, reopens, and retains tombstones', async () => {
    const { db, app } = harness();
    try {
      const created = value(
        await app.createTask('  Task 😀  ', 'work', ' exact\n', '2026-11-20', 2),
      );
      expect(created).toMatchObject({
        title: 'Task 😀',
        description: ' exact\n',
        revision: 1,
        sortOrder: 0,
      });
      expect(await app.getTask(created.id)).toEqual(created);
      const changed = value(
        await app.updateTask(created.id, 1, { owner: 'personal', title: ' Updated ' }),
      );
      expect(changed).toMatchObject({
        owner: 'personal',
        title: 'Updated',
        revision: 2,
        sortOrder: 0,
      });
      expect((await app.updateTask(created.id, 1, { title: 'Stale' })).kind).toBe('conflict');
      const done = value(await app.completeTask(created.id, 2));
      expect(done.completedAtUtcMs).not.toBeNull();
      expect(done.sortOrder).toBe(0);
      expect(value(await app.completeTask(created.id, 3)).revision).toBe(3);
      const open = value(await app.reopenTask(created.id, 3));
      expect(open).toMatchObject({ completedAtUtcMs: null, revision: 4, sortOrder: 0 });
      expect(value(await app.reopenTask(created.id, 4)).revision).toBe(4);
      expect((await app.deleteTask(created.id, 3)).kind).toBe('conflict');
      expect((await app.deleteTask(created.id, 4)).kind).toBe('ok');
      expect(await app.getTask(created.id)).toBeNull();
      expect(await app.listTasks('all')).toEqual([]);
      expect((await app.deleteTask(created.id, 5)).kind).toBe('deleted');
      expect(db.prepare('SELECT revision, deleted_at_utc_ms FROM tasks_items').get()).toMatchObject(
        { revision: 5, deleted_at_utc_ms: expect.any(Number) },
      );
    } finally {
      db.close();
    }
  });

  it('filters owners and views without changing global order', async () => {
    const { db, app } = harness();
    try {
      const a = value(await app.createTask('Overdue', 'work', '', '2026-11-19'));
      const b = value(await app.createTask('Today', 'personal', '', '2026-11-20', 2));
      const c = value(await app.createTask('Future', 'work', '', '2026-11-21', 2));
      const d = value(await app.createTask('No due', 'personal'));
      value(await app.completeTask(c.id, 1));
      expect((await app.listTasks('all', 'today')).map((t) => t.id)).toEqual([a.id, b.id]);
      expect((await app.listTasks('work', 'planned')).map((t) => t.id)).toEqual([a.id]);
      expect((await app.listTasks('personal', 'important')).map((t) => t.id)).toEqual([b.id]);
      expect((await app.listTasks('all', 'completed')).map((t) => t.id)).toEqual([c.id]);
      expect((await app.listTasks('all', 'active')).map((t) => t.id)).toEqual([a.id, b.id, d.id]);
      expect((await app.listTasks('all')).map((t) => t.id)).toEqual([a.id, b.id, c.id, d.id]);
      expect(
        (await app.reorderTasks([a.id, b.id, c.id, d.id], [d.id, c.id, b.id, a.id])).kind,
      ).toBe('ok');
      expect((await app.listTasks('all')).map((t) => t.id)).toEqual([d.id, c.id, b.id, a.id]);
      expect((await app.listTasks('work')).map((t) => t.id)).toEqual([c.id, a.id]);
      expect(
        (await app.reorderTasks([a.id, b.id, c.id, d.id], [a.id, b.id, c.id, d.id])).kind,
      ).toBe('conflict');
      expect(
        (await app.reorderTasks([d.id, c.id, b.id, a.id], [d.id, c.id, b.id, a.id])).kind,
      ).toBe('ok');
      expect((await app.getTask(d.id))?.revision).toBe(2);
    } finally {
      db.close();
    }
  });

  it('rejects invalid text, dates, IDs, and duplicate IDs without truncation', async () => {
    const { db, app, repository } = harness();
    try {
      expect(() => app.createTask('  ', 'work')).toThrow();
      expect(() => app.createTask('😀'.repeat(201), 'work')).toThrow();
      expect(() => app.createTask('Bad\uD800', 'work')).toThrow();
      expect(() => app.createTask('Valid', 'work', 'é'.repeat(524289))).toThrow();
      expect(() => app.createTask('Valid', 'work', '', '2025-02-29')).toThrow();
      const exact = value(
        await app.createTask('😀'.repeat(200), 'work', 'é'.repeat(524288), '2024-02-29'),
      );
      expect((await app.getTask(exact.id))?.description).toBe('é'.repeat(524288));
      expect(
        (
          await repository.create({
            id: exact.id,
            title: 'Duplicate',
            description: '',
            owner: 'work',
            dueLocalDate: null,
            priority: 0,
            completedAtUtcMs: null,
            createdAtUtcMs: 200,
            modifiedAtUtcMs: 200,
          })
        ).kind,
      ).toBe('duplicateId');
      expect((await app.updateTask(ids[20]!, 1, { title: 'Missing' })).kind).toBe('missing');
      expect(() => app.reorderTasks([exact.id, exact.id], [exact.id, exact.id])).toThrow();
    } finally {
      db.close();
    }
  });

  it('serializes conflicting writes and rolls back a failed reorder', async () => {
    const { db, app } = harness();
    try {
      const a = value(await app.createTask('A', 'work'));
      const b = value(await app.createTask('B', 'personal'));
      const outcomes = await Promise.all([
        app.updateTask(a.id, 1, { title: 'First' }),
        app.updateTask(a.id, 1, { title: 'Second' }),
      ]);
      expect(outcomes.map((result) => result.kind).sort()).toEqual(['conflict', 'ok']);
      db.exec(`CREATE TRIGGER synthetic_task_reorder_failure BEFORE UPDATE OF sort_order ON tasks_items
        WHEN NEW.id = '${a.id}' BEGIN SELECT RAISE(ABORT, 'synthetic reorder failure'); END`);
      await expect(app.reorderTasks([a.id, b.id], [b.id, a.id])).rejects.toThrow(
        'synthetic reorder failure',
      );
      expect((await app.listTasks('all')).map((t) => [t.id, t.sortOrder, t.revision])).toEqual([
        [a.id, 0, 2],
        [b.id, 1, 1],
      ]);
      db.exec('DROP TRIGGER synthetic_task_reorder_failure');
      expect((await app.reorderTasks([a.id, b.id], [b.id, a.id])).kind).toBe('ok');
    } finally {
      db.close();
    }
  });

  it('persists across a restart and preserves Calendar, Notes, and Settings fixtures', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'planora-tasks-repository-'));
    const settings = new DatabaseSync(join(directory, 'settings.db'));
    let db: DatabaseSync | undefined;
    try {
      settings.exec(
        "CREATE TABLE preference (value TEXT); INSERT INTO preference VALUES ('elegant-planner')",
      );
      db = new DatabaseSync(join(directory, 'planora-calendar.db'));
      let first = harness(db);
      await first.repository.listActive({ scope: 'all', view: 'all' });
      db.prepare(
        `INSERT INTO calendar_appointments (id, title, profile_key, time_zone_id,
        start_local_date, start_local_time, start_offset_seconds, start_utc_ms,
        end_local_date, end_local_time, end_offset_seconds, end_utc_ms,
        created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES (?, 'Calendar stays', 'work', 'UTC', '2026-11-20', '09:00', 0, 100,
          '2026-11-20', '10:00', 0, 200, 50, 50, 1)`,
      ).run(ids[20]!);
      db.prepare(
        `INSERT INTO notes_notebooks
        (id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES (?, 'Notes stay', 0, 100, 100, 1)`,
      ).run(ids[21]!);
      const calendar = db.prepare('SELECT * FROM calendar_appointments').get();
      const notes = db.prepare('SELECT * FROM notes_notebooks').get();
      const created = value(await first.app.createTask('Persistent', 'work'));
      db.close();
      db = new DatabaseSync(join(directory, 'planora-calendar.db'));
      first = harness(db);
      expect((await first.app.getTask(created.id))?.title).toBe('Persistent');
      expect(db.prepare('SELECT * FROM calendar_appointments').get()).toEqual(calendar);
      expect(db.prepare('SELECT * FROM notes_notebooks').get()).toEqual(notes);
      expect(settings.prepare('SELECT value FROM preference').get()).toMatchObject({
        value: 'elegant-planner',
      });
    } finally {
      db?.close();
      settings.close();
      const actual = realpathSync(directory),
        allowed = realpathSync(tmpdir());
      if (!actual.startsWith(allowed + sep)) throw new Error('Unsafe test cleanup path');
      rmSync(actual, { recursive: true, force: true });
    }
  });
});
