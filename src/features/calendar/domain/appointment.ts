export type ProfileKey = 'work' | 'personal';

export type ZonedEndpoint = {
  localDate: string;
  localTime: string;
  offsetSeconds: number;
  instantUtcMs: number;
};

export type Appointment = {
  id: string;
  title: string;
  description: string | null;
  profileKey: ProfileKey;
  timeZoneId: string;
  start: ZonedEndpoint;
  end: ZonedEndpoint;
  createdAtUtcMs: number;
  modifiedAtUtcMs: number;
  revision: number;
  deletedAtUtcMs: number | null;
};

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const localDate = /^(\d{4})-(\d{2})-(\d{2})$/;
const localTime = /^([01]\d|2[0-3]):([0-5]\d)$/;
const zoneShape = /^[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)*$/;
const titleControls = /[\u0000-\u001f\u007f-\u009f]/;

function assertNoUnpairedSurrogates(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error('Unpaired surrogate');
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new Error('Unpaired surrogate');
    }
  }
}

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) throw new Error(`Invalid ${label}`);
}

export function normalizeAppointmentTitle(value: string): string {
  if (typeof value !== 'string') throw new Error('Invalid title');
  assertNoUnpairedSurrogates(value);
  const normalized = value.normalize('NFC').trim();
  if (
    titleControls.test(normalized) ||
    [...normalized].length < 1 ||
    [...normalized].length > 200
  ) {
    throw new Error('Invalid title');
  }
  return normalized;
}

export function normalizeAppointmentDescription(value: string | null): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new Error('Invalid description');
  assertNoUnpairedSurrogates(value);
  const normalized = value.replace(/\r\n?/g, '\n').normalize('NFC');
  if (normalized.includes('\0') || [...normalized].length > 10_000) {
    throw new Error('Invalid description');
  }
  return normalized === '' ? null : normalized;
}

function validateEndpoint(endpoint: ZonedEndpoint, label: string): ZonedEndpoint {
  if (!endpoint || typeof endpoint !== 'object') throw new Error(`Invalid ${label}`);
  const date = localDate.exec(endpoint.localDate);
  const time = localTime.exec(endpoint.localTime);
  if (!date || !time) throw new Error(`Invalid ${label} local time`);
  assertSafeInteger(endpoint.offsetSeconds, `${label} offset`);
  assertSafeInteger(endpoint.instantUtcMs, `${label} instant`);
  if (Math.abs(endpoint.offsetSeconds) > 86_400) throw new Error(`Invalid ${label} offset`);

  const year = Number(date[1]);
  const month = Number(date[2]);
  const day = Number(date[3]);
  const hour = Number(time[1]);
  const minute = Number(time[2]);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, 0, 0);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    calendar.getUTCHours() !== hour ||
    calendar.getUTCMinutes() !== minute
  ) {
    throw new Error(`Invalid ${label} local time`);
  }
  if (calendar.getTime() - endpoint.offsetSeconds * 1000 !== endpoint.instantUtcMs) {
    throw new Error(`Inconsistent ${label} instant`);
  }
  return endpoint;
}

/** Validates a saved snapshot without re-resolving it under today's IANA rules. */
export function validateStoredAppointment(value: Appointment): Appointment {
  if (!value || typeof value !== 'object') throw new Error('Invalid appointment');
  if (typeof value.id !== 'string' || !uuidV4.test(value.id)) throw new Error('Invalid UUIDv4');
  if (value.profileKey !== 'work' && value.profileKey !== 'personal') {
    throw new Error('Invalid profile');
  }
  if (
    typeof value.timeZoneId !== 'string' ||
    value.timeZoneId.length < 1 ||
    value.timeZoneId.length > 128 ||
    !zoneShape.test(value.timeZoneId)
  ) {
    throw new Error('Invalid saved time-zone ID');
  }
  const title = normalizeAppointmentTitle(value.title);
  const description = normalizeAppointmentDescription(value.description);
  const start = validateEndpoint(value.start, 'start');
  const end = validateEndpoint(value.end, 'end');
  if (end.instantUtcMs <= start.instantUtcMs) throw new Error('Invalid appointment duration');
  assertSafeInteger(value.createdAtUtcMs, 'creation timestamp');
  assertSafeInteger(value.modifiedAtUtcMs, 'modification timestamp');
  if (value.modifiedAtUtcMs < value.createdAtUtcMs) throw new Error('Invalid timestamp order');
  assertSafeInteger(value.revision, 'revision');
  if (value.revision < 1) throw new Error('Invalid revision');
  if (value.deletedAtUtcMs !== null) {
    assertSafeInteger(value.deletedAtUtcMs, 'deletion timestamp');
    if (value.deletedAtUtcMs < value.createdAtUtcMs) throw new Error('Invalid deletion timestamp');
  }
  return { ...value, title, description, start, end };
}
