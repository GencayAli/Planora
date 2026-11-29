import {
  normalizeAppointmentDescription,
  normalizeAppointmentTitle,
  validateStoredAppointment,
  type Appointment,
  type ProfileKey,
  type ZonedEndpoint,
} from '../domain/appointment';
import type {
  AppointmentClock,
  AppointmentIdGenerator,
  AppointmentRepository,
  LocalEndpoint,
  TimeZoneResolver,
} from './appointment-repository';

export type AppointmentDependencies = {
  repository: AppointmentRepository;
  resolver: TimeZoneResolver;
  ids: AppointmentIdGenerator;
  clock: AppointmentClock;
};

export type AppointmentTimeInput = {
  timeZoneId: string;
  start: LocalEndpoint;
  end: LocalEndpoint;
};

export type CreateAppointmentInput = AppointmentTimeInput & {
  title: string;
  description?: string | null;
  profileKey: ProfileKey;
};

export type UpdateAppointmentInput = {
  id: string;
  expectedRevision: number;
  title?: string;
  description?: string | null;
  profileKey?: ProfileKey;
  time?: AppointmentTimeInput;
};

function resolveEndpoint(
  resolver: TimeZoneResolver,
  zone: string,
  input: LocalEndpoint,
): ZonedEndpoint {
  const candidates = resolver.possibleEndpoints(zone, input);
  if (candidates.length === 0) throw new Error('Nonexistent local time');
  if (candidates.length > 2) throw new Error('Unsupported local time ambiguity');
  if (candidates.length === 1) {
    if (input.occurrence !== undefined) throw new Error('Occurrence choice is unnecessary');
    return candidates[0]!;
  }
  if (input.occurrence === undefined) throw new Error('Repeated local time requires an occurrence');
  if (input.occurrence !== 'earlier' && input.occurrence !== 'later')
    throw new Error('Invalid occurrence choice');
  return candidates[input.occurrence === 'earlier' ? 0 : 1]!;
}

function resolveTime(resolver: TimeZoneResolver, input: AppointmentTimeInput) {
  return {
    timeZoneId: input.timeZoneId,
    start: resolveEndpoint(resolver, input.timeZoneId, input.start),
    end: resolveEndpoint(resolver, input.timeZoneId, input.end),
  };
}

function resolveChangedTime(
  resolver: TimeZoneResolver,
  current: Appointment,
  input: AppointmentTimeInput,
) {
  const sameZone = input.timeZoneId === current.timeZoneId;
  const preserveStart =
    sameZone &&
    input.start.localDate === current.start.localDate &&
    input.start.localTime === current.start.localTime &&
    input.start.occurrence === undefined;
  const preserveEnd =
    sameZone &&
    input.end.localDate === current.end.localDate &&
    input.end.localTime === current.end.localTime &&
    input.end.occurrence === undefined;
  return {
    timeZoneId: input.timeZoneId,
    start: preserveStart ? current.start : resolveEndpoint(resolver, input.timeZoneId, input.start),
    end: preserveEnd ? current.end : resolveEndpoint(resolver, input.timeZoneId, input.end),
  };
}

function timestamp(clock: AppointmentClock): number {
  const now = clock.nowUtcMs();
  if (!Number.isSafeInteger(now)) throw new Error('Invalid clock timestamp');
  return now;
}

export function CreateAppointment(
  deps: AppointmentDependencies,
  input: CreateAppointmentInput,
): Promise<Appointment> {
  const title = normalizeAppointmentTitle(input.title);
  const description = normalizeAppointmentDescription(input.description ?? null);
  const time = resolveTime(deps.resolver, input);
  const now = timestamp(deps.clock);
  const appointment = validateStoredAppointment({
    id: deps.ids.newId(),
    title,
    description,
    profileKey: input.profileKey,
    ...time,
    createdAtUtcMs: now,
    modifiedAtUtcMs: now,
    revision: 1,
    deletedAtUtcMs: null,
  });
  return deps.repository.create(appointment).then(() => appointment);
}

export function GetAppointment(
  repository: AppointmentRepository,
  id: string,
): Promise<Appointment | null> {
  if (typeof id !== 'string' || id.length !== 36) throw new Error('Invalid appointment ID');
  return repository.getActive(id);
}

export function ListAppointments(
  repository: AppointmentRepository,
  query: { startUtcMs: number; endUtcMs: number; profile: ProfileKey | 'all' },
): Promise<Appointment[]> {
  if (
    !Number.isSafeInteger(query.startUtcMs) ||
    !Number.isSafeInteger(query.endUtcMs) ||
    query.endUtcMs <= query.startUtcMs
  )
    throw new Error('Invalid range');
  if (query.profile !== 'all' && query.profile !== 'work' && query.profile !== 'personal')
    throw new Error('Invalid profile filter');
  return repository.listOverlapping({
    startUtcMs: query.startUtcMs,
    endUtcMs: query.endUtcMs,
    ...(query.profile === 'all' ? {} : { profileKey: query.profile }),
  });
}

export async function UpdateAppointment(
  deps: AppointmentDependencies,
  input: UpdateAppointmentInput,
): Promise<'updated' | 'missing' | 'deleted' | 'conflict'> {
  if (
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 1 ||
    input.expectedRevision >= Number.MAX_SAFE_INTEGER
  )
    throw new Error('Invalid expected revision');
  const current = await GetAppointment(deps.repository, input.id);
  if (!current) return 'missing';
  if (current.revision !== input.expectedRevision) return 'conflict';
  const updated = validateStoredAppointment({
    ...current,
    title: input.title === undefined ? current.title : normalizeAppointmentTitle(input.title),
    description:
      input.description === undefined
        ? current.description
        : normalizeAppointmentDescription(input.description),
    profileKey: input.profileKey ?? current.profileKey,
    ...(input.time === undefined ? {} : resolveChangedTime(deps.resolver, current, input.time)),
    modifiedAtUtcMs: Math.max(timestamp(deps.clock), current.modifiedAtUtcMs),
    revision: current.revision + 1,
  });
  return deps.repository.update(updated, input.expectedRevision);
}

export function DeleteAppointment(
  deps: AppointmentDependencies,
  id: string,
  expectedRevision: number,
): Promise<'deleted' | 'missing' | 'alreadyDeleted' | 'conflict'> {
  if (typeof id !== 'string' || id.length !== 36) throw new Error('Invalid appointment ID');
  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 1 ||
    expectedRevision >= Number.MAX_SAFE_INTEGER
  )
    throw new Error('Invalid expected revision');
  return deps.repository.markDeleted(id, expectedRevision, timestamp(deps.clock));
}
