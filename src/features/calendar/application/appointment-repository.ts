import type { Appointment, ProfileKey, ZonedEndpoint } from '../domain/appointment';

export type OverlapQuery = {
  startUtcMs: number;
  endUtcMs: number;
  profileKey?: ProfileKey;
};

export interface AppointmentRepository {
  getActive(id: string): Promise<Appointment | null>;
  listOverlapping(query: OverlapQuery): Promise<Appointment[]>;
  create(appointment: Appointment): Promise<void>;
  update(
    appointment: Appointment,
    expectedRevision: number,
  ): Promise<'updated' | 'missing' | 'deleted' | 'conflict'>;
  markDeleted(
    id: string,
    expectedRevision: number,
    deletedAtUtcMs: number,
  ): Promise<'deleted' | 'missing' | 'alreadyDeleted' | 'conflict'>;
}

export type LocalEndpoint = {
  localDate: string;
  localTime: string;
  occurrence?: 'earlier' | 'later';
};

/** Current IANA-rule candidates for a newly entered wall time. */
export interface TimeZoneResolver {
  possibleEndpoints(timeZoneId: string, endpoint: LocalEndpoint): ZonedEndpoint[];
}

export interface AppointmentIdGenerator {
  newId(): string;
}

export interface AppointmentClock {
  nowUtcMs(): number;
}
