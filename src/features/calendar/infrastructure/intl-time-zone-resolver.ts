import type { LocalEndpoint, TimeZoneResolver } from '../application/appointment-repository';
import type { ZonedEndpoint } from '../domain/appointment';

function localEpoch(localDate: string, localTime: string): number {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(localTime);
  if (!date || !time) throw new Error('Invalid local time');
  const year = Number(date[1]);
  const month = Number(date[2]);
  const day = Number(date[3]);
  const hour = Number(time[1]);
  const minute = Number(time[2]);
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, day);
  utc.setUTCHours(hour, minute, 0, 0);
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day)
    throw new Error('Invalid local date');
  return utc.getTime();
}

function partsAt(formatter: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  const date = new Date(0);
  date.setUTCFullYear(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  date.setUTCHours(Number(parts.hour), Number(parts.minute), Number(parts.second), 0);
  return date.getTime();
}

/** Web IANA resolver. Native conformance is intentionally unverified. */
export class IntlTimeZoneResolver implements TimeZoneResolver {
  possibleEndpoints(timeZoneId: string, endpoint: LocalEndpoint): ZonedEndpoint[] {
    if (typeof timeZoneId !== 'string') throw new Error('Invalid time-zone ID');
    const local = localEpoch(endpoint.localDate, endpoint.localTime);
    let formatter: Intl.DateTimeFormat;
    try {
      formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: timeZoneId,
        calendar: 'gregory',
        numberingSystem: 'latn',
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      throw new Error('Unrecognized time-zone ID');
    }
    const offsets = new Set<number>();
    for (let hour = -48; hour <= 48; hour += 1) {
      const sample = local + hour * 3_600_000;
      const offsetMs = partsAt(formatter, sample) - sample;
      if (Number.isInteger(offsetMs / 1000)) offsets.add(offsetMs / 1000);
    }
    const endpoints: ZonedEndpoint[] = [];
    for (const offsetSeconds of offsets) {
      const instantUtcMs = local - offsetSeconds * 1000;
      if (partsAt(formatter, instantUtcMs) === local) {
        endpoints.push({
          localDate: endpoint.localDate,
          localTime: endpoint.localTime,
          offsetSeconds,
          instantUtcMs,
        });
      }
    }
    return endpoints.sort((a, b) => a.instantUtcMs - b.instantUtcMs);
  }
}
