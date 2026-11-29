import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  CreateAppointment,
  DeleteAppointment,
  GetAppointment,
  ListAppointments,
  UpdateAppointment,
} from '../src/features/calendar/application/appointments';
import { createCalendarDatabaseCoordinator } from '../src/features/calendar/infrastructure/calendar-database';
import { IntlTimeZoneResolver } from '../src/features/calendar/infrastructure/intl-time-zone-resolver';
import {
  DuplicateAppointmentIdError,
  SqliteAppointmentRepository,
} from '../src/features/calendar/infrastructure/sqlite-appointment-repository';

const firstId = '123e4567-e89b-42d3-a456-426614174000';
const secondId = '123e4567-e89b-42d3-a456-426614174001';
const thirdId = '123e4567-e89b-42d3-a456-426614174002';
const resolver = new IntlTimeZoneResolver();

function sqliteAdapter(db: DatabaseSync, failWrite: () => boolean): SQLiteDatabase {
  return {
    getFirstAsync: async <T>(sql: string, ...args: (string | number | null)[]) =>
      (db.prepare(sql).get(...args) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, ...args: (string | number | null)[]) =>
      db.prepare(sql).all(...args) as T[],
    runAsync: async (sql: string, ...args: (string | number | null)[]) => {
      const result = db.prepare(sql).run(...args);
      if (failWrite() && sql.startsWith('INSERT INTO calendar_appointments'))
        throw new Error('synthetic write interruption');
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
    },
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
    closeAsync: async () => db.close(),
  } as unknown as SQLiteDatabase;
}

function input(profileKey: 'work' | 'personal' = 'work') {
  return {
    title: 'Synthetic meeting',
    profileKey,
    timeZoneId: 'Europe/Berlin',
    start: { localDate: '2026-11-17', localTime: '23:30' },
    end: { localDate: '2026-11-18', localTime: '00:30' },
  };
}

describe('Calendar repository and use cases with synthetic SQLite', () => {
  let dir: string;
  let db: DatabaseSync;
  let failInsert: boolean;
  let opens: number;
  const now = Date.UTC(2026, 10, 17, 0);
  let ids: string[];
  let repository: SqliteAppointmentRepository;
  let deps: Parameters<typeof CreateAppointment>[0];

  function openRepository(path: string) {
    const coordinator = createCalendarDatabaseCoordinator(async () => {
      opens += 1;
      db = new DatabaseSync(path);
      return sqliteAdapter(db, () => failInsert);
    });
    repository = new SqliteAppointmentRepository(coordinator);
    deps = {
      repository,
      resolver,
      ids: { newId: () => ids.shift() ?? firstId },
      clock: { nowUtcMs: () => now },
    };
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'planora-calendar-repo-'));
    failInsert = false;
    opens = 0;
    ids = [firstId, secondId, thirdId];
    openRepository(join(dir, 'calendar.db'));
  });

  afterEach(() => {
    if (opens) db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates, reads, filters, overlaps midnight, and persists after reopen', async () => {
    const work = await CreateAppointment(deps, input());
    const personal = await CreateAppointment(deps, { ...input('personal'), title: 'Personal' });
    expect(work.start.instantUtcMs).toBeLessThan(work.end.instantUtcMs);
    expect(await GetAppointment(repository, work.id)).toEqual(work);
    const range = { startUtcMs: work.start.instantUtcMs + 1, endUtcMs: work.end.instantUtcMs + 1 };
    expect(
      (await ListAppointments(repository, { ...range, profile: 'all' })).map((a) => a.id),
    ).toEqual([work.id, personal.id]);
    expect(
      (await ListAppointments(repository, { ...range, profile: 'work' })).map((a) => a.id),
    ).toEqual([work.id]);
    expect(
      (await ListAppointments(repository, { ...range, profile: 'personal' })).map((a) => a.id),
    ).toEqual([personal.id]);
    expect(
      await ListAppointments(repository, {
        startUtcMs: work.end.instantUtcMs,
        endUtcMs: work.end.instantUtcMs + 1,
        profile: 'all',
      }),
    ).toEqual([]);
    db.close();
    opens = 0;
    openRepository(join(dir, 'calendar.db'));
    expect(await GetAppointment(repository, work.id)).toEqual(work);
    expect(opens).toBe(1);
  });

  it('rejects invalid inputs and duplicate IDs without replacing records', async () => {
    expect(() => CreateAppointment(deps, { ...input(), title: '  ' })).toThrow('Invalid title');
    expect(() =>
      CreateAppointment(deps, {
        ...input(),
        start: { localDate: '2026-02-30', localTime: '12:00' },
      }),
    ).toThrow();
    expect(() => CreateAppointment(deps, { ...input(), end: input().start })).toThrow(
      'Invalid appointment duration',
    );
    const created = await CreateAppointment(deps, input());
    ids = [created.id];
    await expect(
      CreateAppointment(deps, { ...input(), title: 'Collision' }),
    ).rejects.toBeInstanceOf(DuplicateAppointmentIdError);
    expect(await GetAppointment(repository, created.id)).toEqual(created);
  });

  it('increments revisions, rejects stale writes, and soft deletes', async () => {
    const created = await CreateAppointment(deps, input());
    expect(
      await UpdateAppointment(deps, { id: created.id, expectedRevision: 1, title: 'Revised' }),
    ).toBe('updated');
    const revised = (await GetAppointment(repository, created.id))!;
    expect(revised.revision).toBe(2);
    expect(revised.title).toBe('Revised');
    expect(revised.start).toEqual(created.start);
    expect(
      await UpdateAppointment(deps, { id: created.id, expectedRevision: 1, title: 'Stale' }),
    ).toBe('conflict');
    expect(await DeleteAppointment(deps, created.id, 1)).toBe('conflict');
    expect(await DeleteAppointment(deps, created.id, 2)).toBe('deleted');
    expect(await GetAppointment(repository, created.id)).toBeNull();
    expect(
      await ListAppointments(repository, {
        startUtcMs: created.start.instantUtcMs,
        endUtcMs: created.end.instantUtcMs,
        profile: 'all',
      }),
    ).toEqual([]);
    expect(await DeleteAppointment(deps, created.id, 2)).toBe('alreadyDeleted');
    expect(
      (
        db
          .prepare('SELECT revision, deleted_at_utc_ms FROM calendar_appointments WHERE id = ?')
          .get(created.id) as { revision: number; deleted_at_utc_ms: number }
      ).revision,
    ).toBe(3);
  });

  it('classifies missing and deleted rows and preserves saved times without a resolver', async () => {
    const created = await CreateAppointment(deps, input());
    expect(await repository.update({ ...created, id: thirdId, revision: 2 }, 1)).toBe('missing');
    expect(await repository.markDeleted(thirdId, 1, now)).toBe('missing');
    deps.resolver = {
      possibleEndpoints: () => {
        throw new Error('Zone rules unavailable');
      },
    };
    expect(
      await UpdateAppointment(deps, { id: created.id, expectedRevision: 1, title: 'Preserved' }),
    ).toBe('updated');
    const saved = (await GetAppointment(repository, created.id))!;
    expect(saved.start).toEqual(created.start);
    expect(saved.end).toEqual(created.end);
    expect(await DeleteAppointment(deps, created.id, 2)).toBe('deleted');
    expect(await repository.update({ ...saved, revision: 3 }, 2)).toBe('deleted');
  });

  it('rolls back an interrupted insert and serializes concurrent requests', async () => {
    failInsert = true;
    await expect(CreateAppointment(deps, input())).rejects.toThrow('synthetic write interruption');
    expect(
      (db.prepare('SELECT count(*) AS n FROM calendar_appointments').get() as { n: number }).n,
    ).toBe(0);
    failInsert = false;
    const [one, two] = await Promise.all([
      CreateAppointment(deps, input()),
      CreateAppointment(deps, input('personal')),
    ]);
    expect(await GetAppointment(repository, one.id)).toEqual(one);
    expect(await GetAppointment(repository, two.id)).toEqual(two);
    const results = await Promise.all([
      UpdateAppointment(deps, { id: one.id, expectedRevision: 1, title: 'First write' }),
      UpdateAppointment(deps, { id: one.id, expectedRevision: 1, title: 'Second write' }),
    ]);
    expect(results.sort()).toEqual(['conflict', 'updated']);
    expect(opens).toBe(1);
  });

  it('resolves DST gaps and overlaps explicitly', async () => {
    expect(
      resolver.possibleEndpoints('Europe/Berlin', { localDate: '2026-03-29', localTime: '02:30' }),
    ).toEqual([]);
    expect(() =>
      CreateAppointment(deps, {
        ...input(),
        start: { localDate: '2026-03-29', localTime: '02:30' },
      }),
    ).toThrow('Nonexistent local time');
    const candidates = resolver.possibleEndpoints('Europe/Berlin', {
      localDate: '2026-10-25',
      localTime: '02:30',
    });
    expect(candidates).toHaveLength(2);
    expect(candidates[1]!.instantUtcMs - candidates[0]!.instantUtcMs).toBe(3_600_000);
    expect(() =>
      CreateAppointment(deps, {
        ...input(),
        start: { localDate: '2026-10-25', localTime: '02:30' },
      }),
    ).toThrow('requires an occurrence');
    const appointment = await CreateAppointment(deps, {
      ...input(),
      start: { localDate: '2026-10-25', localTime: '02:30', occurrence: 'earlier' },
      end: { localDate: '2026-10-25', localTime: '02:30', occurrence: 'later' },
    });
    expect(appointment.end.instantUtcMs - appointment.start.instantUtcMs).toBe(3_600_000);
    expect(
      await UpdateAppointment(deps, {
        id: appointment.id,
        expectedRevision: 1,
        time: {
          timeZoneId: 'Europe/Berlin',
          start: { localDate: '2026-10-25', localTime: '02:30' },
          end: { localDate: '2026-10-25', localTime: '03:30' },
        },
      }),
    ).toBe('updated');
    expect((await GetAppointment(repository, appointment.id))?.start).toEqual(appointment.start);
  });
});
