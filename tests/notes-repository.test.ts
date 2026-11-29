import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';

import { createNotesApplication } from '../src/features/notes/application/notes';
import { SqliteNotesRepository } from '../src/features/notes/infrastructure/sqlite-notes-repository';
import { createFeatureDatabaseCoordinator } from '../src/storage/feature-database';

const ids = Array.from(
  { length: 30 },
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
    closeAsync: async () => {
      db.close();
    },
  } as SQLiteDatabase;
}

function harness() {
  const db = new DatabaseSync(':memory:');
  const coordinator = createFeatureDatabaseCoordinator(async () => runtime(db));
  const repository = new SqliteNotesRepository(coordinator);
  let next = 0;
  let instant = 100;
  const app = createNotesApplication({
    repository,
    ids: { newId: () => ids[next++]! },
    clock: { nowUtcMs: () => ++instant },
  });
  return { db, repository, app };
}

async function seed(app: ReturnType<typeof createNotesApplication>) {
  const notebook = await app.createNotebook('  Notebook ✨  ');
  expect(notebook.kind).toBe('ok');
  if (notebook.kind !== 'ok') throw Error('Notebook setup failed');
  const section = await app.createSection(notebook.value.id, notebook.value.revision, 'Section');
  expect(section.kind).toBe('ok');
  if (section.kind !== 'ok') throw Error('Section setup failed');
  const page = await app.createPage(section.value.id, section.value.revision, 'Page', 'One\n\nTwo');
  expect(page.kind).toBe('ok');
  if (page.kind !== 'ok') throw Error('Page setup failed');
  return { notebook: notebook.value, section: section.value, page: page.value };
}

describe('Notes repository and application', () => {
  it('creates, reads, renames, edits, and persists exact text', async () => {
    const { db, app } = harness();
    try {
      const { notebook, section, page } = await seed(app);
      expect((await app.listNotebooks())[0]?.title).toBe('  Notebook ✨  ');
      expect((await app.listSections(notebook.id))[0]?.id).toBe(section.id);
      expect((await app.listPages(section.id))[0]).not.toHaveProperty('contentText');
      expect((await app.getPage(page.id))?.contentText).toBe('One\n\nTwo');
      expect((await app.listRecentPages(1))[0]?.id).toBe(page.id);
      expect((await app.renameNotebook(notebook.id, 2, 'Renamed')).kind).toBe('ok');
      expect((await app.renameSection(section.id, 2, 'Renamed section')).kind).toBe('ok');
      expect((await app.renamePage(page.id, 1, 'Renamed page')).kind).toBe('ok');
      const content = await app.updatePageContent(page.id, 2, 'é 😀\nlast');
      expect(content).toMatchObject({
        kind: 'ok',
        value: { contentText: 'é 😀\nlast', revision: 3 },
      });
      expect((await app.getPage(page.id))?.contentText).toBe('é 😀\nlast');
      expect((await app.updatePageContent(page.id, 2, 'stale')).kind).toBe('conflict');
      expect((await app.renamePage(ids[20]!, 1, 'Missing')).kind).toBe('missing');
      expect((await app.getPage(page.id))?.contentText).toBe('é 😀\nlast');
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('rejects bad input, duplicate IDs, missing and deleted parents, and stale parent revisions', async () => {
    const { db, repository, app } = harness();
    try {
      const { notebook, section, page } = await seed(app);
      expect(() => app.createNotebook('  ')).toThrow();
      expect(() => app.createNotebook('😀'.repeat(201))).toThrow();
      expect(() => app.createPage(section.id, 2, 'Good', 'é'.repeat(524289))).toThrow();
      expect(
        (await repository.createNotebook({ id: notebook.id, title: 'Other', nowUtcMs: 200 })).kind,
      ).toBe('duplicateId');
      expect(
        (await repository.createNotebook({ id: page.id, title: 'Other', nowUtcMs: 200 })).kind,
      ).toBe('duplicateId');
      expect((await app.createSection(ids[20]!, 1, 'Missing')).kind).toBe('missing');
      expect((await app.createPage(ids[20]!, 1, 'Missing')).kind).toBe('missing');
      expect((await app.createSection(notebook.id, 1, 'Stale')).kind).toBe('conflict');
      expect((await app.deleteNotebook(notebook.id, 2)).kind).toBe('ok');
      expect((await app.createSection(notebook.id, 3, 'No')).kind).toBe('deleted');
      expect((await app.createPage(section.id, 2, 'No')).kind).toBe('deleted');
      expect((await app.renamePage(page.id, 1, 'No')).kind).toBe('deleted');
      expect(await app.listNotebooks()).toEqual([]);
      expect(await app.listSections(notebook.id)).toEqual([]);
      expect(await app.listPages(section.id)).toEqual([]);
      expect(await app.listRecentPages(10)).toEqual([]);
      expect(await app.getPage(page.id)).toBeNull();
      expect(db.prepare('SELECT count(*) AS count FROM notes_pages').get()).toMatchObject({
        count: 1,
      });
      expect(
        db
          .prepare('SELECT count(*) AS count FROM notes_pages WHERE deleted_at_utc_ms IS NOT NULL')
          .get(),
      ).toMatchObject({ count: 1 });
    } finally {
      db.close();
    }
  });

  it('reorders full sibling lists, detects stale membership, and rejects conflicting writes', async () => {
    const { db, app } = harness();
    try {
      const first = await app.createNotebook('A');
      const second = await app.createNotebook('B');
      if (first.kind !== 'ok' || second.kind !== 'ok') throw Error('Setup failed');
      const a = first.value.id,
        b = second.value.id;
      expect((await app.reorderNotebooks([a, b], [b, a])).kind).toBe('ok');
      expect((await app.listNotebooks()).map((row) => row.id)).toEqual([b, a]);
      expect((await app.reorderNotebooks([a, b], [b, a])).kind).toBe('conflict');
      const section1 = await app.createSection(a, 2, 'S1');
      if (section1.kind !== 'ok') throw Error('Setup failed');
      const section2 = await app.createSection(a, 3, 'S2');
      if (section2.kind !== 'ok') throw Error('Setup failed');
      expect(
        (
          await app.reorderSections(
            a,
            4,
            [section1.value.id, section2.value.id],
            [section2.value.id, section1.value.id],
          )
        ).kind,
      ).toBe('ok');
      expect((await app.listSections(a)).map((row) => row.id)).toEqual([
        section2.value.id,
        section1.value.id,
      ]);
      expect(
        (
          await app.reorderSections(
            a,
            4,
            [section2.value.id, section1.value.id],
            [section1.value.id, section2.value.id],
          )
        ).kind,
      ).toBe('conflict');
      const p1 = await app.createPage(section1.value.id, 2, 'P1');
      if (p1.kind !== 'ok') throw Error('Setup failed');
      const p2 = await app.createPage(section1.value.id, 3, 'P2');
      if (p2.kind !== 'ok') throw Error('Setup failed');
      expect(
        (
          await app.reorderPages(
            section1.value.id,
            4,
            [p1.value.id, p2.value.id],
            [p2.value.id, p1.value.id],
          )
        ).kind,
      ).toBe('ok');
      expect((await app.listPages(section1.value.id)).map((row) => row.id)).toEqual([
        p2.value.id,
        p1.value.id,
      ]);
      expect(() => app.reorderNotebooks([a, a], [a, a])).toThrow();
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('rolls back a failed subtree deletion, preserving rows and revisions', async () => {
    const { db, app } = harness();
    try {
      const { notebook, page } = await seed(app);
      db.exec(`CREATE TRIGGER synthetic_notes_failure BEFORE UPDATE ON notes_sections
        BEGIN SELECT RAISE(ABORT, 'synthetic interruption'); END`);
      await expect(app.deleteNotebook(notebook.id, 2)).rejects.toThrow('synthetic interruption');
      expect(await app.getPage(page.id)).toMatchObject({ revision: 1, deletedAtUtcMs: null });
      expect(await app.getNotebook(notebook.id)).toMatchObject({
        revision: 2,
        deletedAtUtcMs: null,
      });
      db.exec('DROP TRIGGER synthetic_notes_failure');
      expect((await app.deleteNotebook(notebook.id, 2)).kind).toBe('ok');
    } finally {
      db.close();
    }
  });

  it('filters active children of a tombstoned ancestor and rejects their updates', async () => {
    const { db, app } = harness();
    try {
      const { notebook, section, page } = await seed(app);
      db.prepare(
        `UPDATE notes_notebooks SET deleted_at_utc_ms = 200,
        modified_at_utc_ms = 200, revision = revision + 1 WHERE id = ?`,
      ).run(notebook.id);
      expect(await app.getSection(section.id)).toBeNull();
      expect(await app.getPage(page.id)).toBeNull();
      expect(await app.listSections(notebook.id)).toEqual([]);
      expect(await app.listPages(section.id)).toEqual([]);
      expect(await app.listRecentPages(10)).toEqual([]);
      expect((await app.renameSection(section.id, 2, 'Blocked')).kind).toBe('inactiveParent');
      expect((await app.updatePageContent(page.id, 1, 'Blocked')).kind).toBe('inactiveParent');
      expect((await app.createPage(section.id, 2, 'Blocked')).kind).toBe('inactiveParent');
    } finally {
      db.close();
    }
  });

  it('serializes simultaneous writes so only one expected revision wins', async () => {
    const { db, app } = harness();
    try {
      const { page } = await seed(app);
      const outcomes = await Promise.all([
        app.updatePageContent(page.id, 1, 'First'),
        app.updatePageContent(page.id, 1, 'Second'),
      ]);
      expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual(['conflict', 'ok']);
      expect((await app.getPage(page.id))?.contentText).toBe('First');
    } finally {
      db.close();
    }
  });

  it('accepts exact Unicode and UTF-8 limits without truncation', async () => {
    const { db, app } = harness();
    try {
      const title = '😀'.repeat(200);
      const notebook = await app.createNotebook(title);
      if (notebook.kind !== 'ok') throw Error('Notebook setup failed');
      expect((await app.getNotebook(notebook.value.id))?.title).toBe(title);
      const section = await app.createSection(notebook.value.id, 1, 'Section');
      if (section.kind !== 'ok') throw Error('Section setup failed');
      const content = 'é'.repeat(524288);
      const page = await app.createPage(section.value.id, 1, 'Page', content);
      if (page.kind !== 'ok') throw Error('Page setup failed');
      expect((await app.getPage(page.value.id))?.contentText).toBe(content);
      expect(() => app.updatePageContent(page.value.id, 1, content + 'a')).toThrow();
      expect((await app.getPage(page.value.id))?.revision).toBe(1);
    } finally {
      db.close();
    }
  });

  it('soft deletes sections and pages, preserves rows, and rolls back failed reorders', async () => {
    const { db, app } = harness();
    try {
      const { notebook, section, page } = await seed(app);
      const second = await app.createPage(section.id, 2, 'Second');
      if (second.kind !== 'ok') throw Error('Page setup failed');
      db.exec(`CREATE TRIGGER synthetic_reorder_failure BEFORE UPDATE OF position ON notes_pages
        WHEN NEW.id = '${second.value.id}' AND NEW.position = 0
        BEGIN SELECT RAISE(ABORT, 'synthetic reorder interruption'); END`);
      await expect(
        app.reorderPages(section.id, 3, [page.id, second.value.id], [second.value.id, page.id]),
      ).rejects.toThrow('synthetic reorder interruption');
      expect(
        (await app.listPages(section.id)).map((row) => [row.id, row.position, row.revision]),
      ).toEqual([
        [page.id, 0, 1],
        [second.value.id, 1, 1],
      ]);
      expect((await app.getSection(section.id))?.revision).toBe(3);
      db.exec('DROP TRIGGER synthetic_reorder_failure');
      expect((await app.deletePage(page.id, 1)).kind).toBe('ok');
      expect(await app.getPage(page.id)).toBeNull();
      expect((await app.listPages(section.id)).map((row) => row.id)).toEqual([second.value.id]);
      expect((await app.deletePage(page.id, 1)).kind).toBe('deleted');
      expect((await app.deleteSection(section.id, 4)).kind).toBe('ok');
      expect(await app.getSection(section.id)).toBeNull();
      expect(await app.getPage(second.value.id)).toBeNull();
      expect((await app.listSections(notebook.id)).length).toBe(0);
      expect(db.prepare('SELECT count(*) AS count FROM notes_pages').get()).toMatchObject({
        count: 2,
      });
      expect(
        db
          .prepare('SELECT count(*) AS count FROM notes_pages WHERE deleted_at_utc_ms IS NOT NULL')
          .get(),
      ).toMatchObject({ count: 2 });
    } finally {
      db.close();
    }
  });

  it('persists after a restart without changing Calendar or Settings fixtures', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'planora-notes-repository-'));
    const dbPath = join(directory, 'planora-calendar.db');
    const settingsPath = join(directory, 'settings.db');
    const settings = new DatabaseSync(settingsPath);
    let db: DatabaseSync | undefined;
    try {
      settings.exec(
        "CREATE TABLE preference (value TEXT); INSERT INTO preference VALUES ('elegant-planner')",
      );
      db = new DatabaseSync(dbPath);
      let coordinator = createFeatureDatabaseCoordinator(async () => runtime(db!));
      let repository = new SqliteNotesRepository(coordinator);
      await coordinator.run(async (connection) =>
        connection.runAsync(
          `INSERT INTO calendar_appointments (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
          start_offset_seconds, start_utc_ms, end_local_date, end_local_time, end_offset_seconds, end_utc_ms,
          created_at_utc_ms, modified_at_utc_ms, revision)
          VALUES (?, 'Calendar stays', 'work', 'UTC', '2026-11-18', '09:00', 0, 100,
          '2026-11-18', '10:00', 0, 200, 50, 50, 1)`,
          ids[25]!,
        ),
      );
      const before = db.prepare('SELECT * FROM calendar_appointments').get();
      const created = await repository.createNotebook({
        id: ids[0]!,
        title: 'Persistent',
        nowUtcMs: 100,
      });
      expect(created.kind).toBe('ok');
      db.close();
      db = new DatabaseSync(dbPath);
      coordinator = createFeatureDatabaseCoordinator(async () => runtime(db!));
      repository = new SqliteNotesRepository(coordinator);
      expect((await repository.getNotebook(ids[0]!))?.title).toBe('Persistent');
      expect(db.prepare('SELECT * FROM calendar_appointments').get()).toEqual(before);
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
