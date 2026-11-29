import type { SQLiteDatabase } from 'expo-sqlite';

import type { AppointmentRepository, OverlapQuery } from '../application/appointment-repository';
import { validateStoredAppointment, type Appointment } from '../domain/appointment';
import { calendarDatabase } from './calendar-database';

type CalendarCoordinator = Pick<typeof calendarDatabase, 'run'>;

type Row = {
  id: string;
  title: string;
  description: string | null;
  profile_key: 'work' | 'personal';
  time_zone_id: string;
  start_local_date: string;
  start_local_time: string;
  start_offset_seconds: number;
  start_utc_ms: number;
  end_local_date: string;
  end_local_time: string;
  end_offset_seconds: number;
  end_utc_ms: number;
  created_at_utc_ms: number;
  modified_at_utc_ms: number;
  revision: number;
  deleted_at_utc_ms: number | null;
};

const columns = `id, title, description, profile_key, time_zone_id,
  start_local_date, start_local_time, start_offset_seconds, start_utc_ms,
  end_local_date, end_local_time, end_offset_seconds, end_utc_ms,
  created_at_utc_ms, modified_at_utc_ms, revision, deleted_at_utc_ms`;

function fromRow(row: Row): Appointment {
  return validateStoredAppointment({
    id: row.id,
    title: row.title,
    description: row.description,
    profileKey: row.profile_key,
    timeZoneId: row.time_zone_id,
    start: {
      localDate: row.start_local_date,
      localTime: row.start_local_time,
      offsetSeconds: row.start_offset_seconds,
      instantUtcMs: row.start_utc_ms,
    },
    end: {
      localDate: row.end_local_date,
      localTime: row.end_local_time,
      offsetSeconds: row.end_offset_seconds,
      instantUtcMs: row.end_utc_ms,
    },
    createdAtUtcMs: row.created_at_utc_ms,
    modifiedAtUtcMs: row.modified_at_utc_ms,
    revision: row.revision,
    deletedAtUtcMs: row.deleted_at_utc_ms,
  });
}

function values(a: Appointment): (string | number | null)[] {
  return [
    a.id,
    a.title,
    a.description,
    a.profileKey,
    a.timeZoneId,
    a.start.localDate,
    a.start.localTime,
    a.start.offsetSeconds,
    a.start.instantUtcMs,
    a.end.localDate,
    a.end.localTime,
    a.end.offsetSeconds,
    a.end.instantUtcMs,
    a.createdAtUtcMs,
    a.modifiedAtUtcMs,
    a.revision,
    a.deletedAtUtcMs,
  ];
}

function assertId(id: string): void {
  if (
    typeof id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
  )
    throw new Error('Invalid UUIDv4');
}

async function state(
  db: SQLiteDatabase,
  id: string,
): Promise<{
  revision: number;
  deleted_at_utc_ms: number | null;
  created_at_utc_ms: number;
  modified_at_utc_ms: number;
} | null> {
  return db.getFirstAsync(
    'SELECT revision, deleted_at_utc_ms, created_at_utc_ms, modified_at_utc_ms FROM calendar_appointments WHERE id = ?',
    id,
  );
}

export class DuplicateAppointmentIdError extends Error {
  constructor() {
    super('Duplicate appointment ID');
  }
}

export class SqliteAppointmentRepository implements AppointmentRepository {
  constructor(private readonly coordinator: CalendarCoordinator = calendarDatabase) {}

  getActive(id: string): Promise<Appointment | null> {
    assertId(id);
    return this.coordinator.run(async (db) => {
      const row = await db.getFirstAsync<Row>(
        `SELECT ${columns} FROM calendar_appointments WHERE id = ? AND deleted_at_utc_ms IS NULL`,
        id,
      );
      return row ? fromRow(row) : null;
    });
  }

  listOverlapping(query: OverlapQuery): Promise<Appointment[]> {
    if (
      !Number.isSafeInteger(query.startUtcMs) ||
      !Number.isSafeInteger(query.endUtcMs) ||
      query.endUtcMs <= query.startUtcMs
    )
      throw new Error('Invalid range');
    if (
      query.profileKey !== undefined &&
      query.profileKey !== 'work' &&
      query.profileKey !== 'personal'
    )
      throw new Error('Invalid profile filter');
    return this.coordinator.run(async (db) => {
      const filter = query.profileKey === undefined ? '' : ' AND profile_key = ?';
      const rows = await db.getAllAsync<Row>(
        `SELECT ${columns} FROM calendar_appointments WHERE deleted_at_utc_ms IS NULL AND start_utc_ms < ? AND end_utc_ms > ?${filter} ORDER BY start_utc_ms, id`,
        query.endUtcMs,
        query.startUtcMs,
        ...(query.profileKey === undefined ? [] : [query.profileKey]),
      );
      return rows.map(fromRow);
    });
  }

  create(appointment: Appointment): Promise<void> {
    const a = validateStoredAppointment(appointment);
    if (a.revision !== 1 || a.deletedAtUtcMs !== null || a.modifiedAtUtcMs !== a.createdAtUtcMs)
      throw new Error('Invalid new appointment');
    return this.coordinator.run(async (db) => {
      await db.withTransactionAsync(async () => {
        if (await state(db, a.id)) throw new DuplicateAppointmentIdError();
        await db.runAsync(
          `INSERT INTO calendar_appointments (${columns}) VALUES (${Array(17).fill('?').join(', ')})`,
          ...values(a),
        );
      });
    });
  }

  update(
    appointment: Appointment,
    expectedRevision: number,
  ): Promise<'updated' | 'missing' | 'deleted' | 'conflict'> {
    const a = validateStoredAppointment(appointment);
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1 ||
      expectedRevision >= Number.MAX_SAFE_INTEGER ||
      a.revision !== expectedRevision + 1 ||
      a.deletedAtUtcMs !== null
    )
      throw new Error('Invalid update revision');
    return this.coordinator.run(async (db) => {
      let outcome: 'updated' | 'missing' | 'deleted' | 'conflict' = 'conflict';
      await db.withTransactionAsync(async () => {
        const prior = await state(db, a.id);
        if (!prior) {
          outcome = 'missing';
          return;
        }
        if (prior.deleted_at_utc_ms !== null) {
          outcome = 'deleted';
          return;
        }
        if (prior.revision !== expectedRevision) {
          outcome = 'conflict';
          return;
        }
        if (
          a.createdAtUtcMs !== prior.created_at_utc_ms ||
          a.modifiedAtUtcMs < prior.modified_at_utc_ms
        )
          throw new Error('Invalid update timestamps');
        const result = await db.runAsync(
          `UPDATE calendar_appointments SET
          title = ?, description = ?, profile_key = ?, time_zone_id = ?,
          start_local_date = ?, start_local_time = ?, start_offset_seconds = ?, start_utc_ms = ?,
          end_local_date = ?, end_local_time = ?, end_offset_seconds = ?, end_utc_ms = ?,
          modified_at_utc_ms = ?, revision = ?
          WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`,
          a.title,
          a.description,
          a.profileKey,
          a.timeZoneId,
          a.start.localDate,
          a.start.localTime,
          a.start.offsetSeconds,
          a.start.instantUtcMs,
          a.end.localDate,
          a.end.localTime,
          a.end.offsetSeconds,
          a.end.instantUtcMs,
          a.modifiedAtUtcMs,
          a.revision,
          a.id,
          expectedRevision,
        );
        if (result.changes !== 1) throw new Error('Calendar update lost ownership');
        outcome = 'updated';
      });
      return outcome;
    });
  }

  markDeleted(
    id: string,
    expectedRevision: number,
    deletedAtUtcMs: number,
  ): Promise<'deleted' | 'missing' | 'alreadyDeleted' | 'conflict'> {
    assertId(id);
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1 ||
      expectedRevision >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(deletedAtUtcMs)
    )
      throw new Error('Invalid deletion arguments');
    return this.coordinator.run(async (db) => {
      let outcome: 'deleted' | 'missing' | 'alreadyDeleted' | 'conflict' = 'conflict';
      await db.withTransactionAsync(async () => {
        const prior = await state(db, id);
        if (!prior) {
          outcome = 'missing';
          return;
        }
        if (prior.deleted_at_utc_ms !== null) {
          outcome = 'alreadyDeleted';
          return;
        }
        if (prior.revision !== expectedRevision) {
          outcome = 'conflict';
          return;
        }
        const modified = Math.max(deletedAtUtcMs, prior.modified_at_utc_ms);
        const result = await db.runAsync(
          `UPDATE calendar_appointments SET deleted_at_utc_ms = ?, modified_at_utc_ms = ?, revision = ?
          WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`,
          modified,
          modified,
          expectedRevision + 1,
          id,
          expectedRevision,
        );
        if (result.changes !== 1) throw new Error('Calendar delete lost ownership');
        outcome = 'deleted';
      });
      return outcome;
    });
  }
}
