import type { CalendarView, UtcInterval } from '../application/calendar-view';

const pad = (value: number) => String(value).padStart(2, '0');

function dateFormatter(zone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function dateAt(formatter: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Projects the visible month into UTC segments, including midnight zone changes. */
export class IntlCalendarView implements CalendarView {
  month(monthKey: string, zone: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) throw new Error('Invalid calendar month');
    const formatter = dateFormatter(zone);
    const first = new Date(`${monthKey}-01T00:00:00Z`);
    if (Number.isNaN(first.getTime())) throw new Error('Invalid calendar month');
    const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
    const year = first.getUTCFullYear();
    const month = first.getUTCMonth() + 1;
    const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dates = Array.from(
      { length: count },
      (_, index) => `${year}-${pad(month)}-${pad(index + 1)}`,
    );
    const query = {
      startUtcMs: first.getTime() - 48 * 3_600_000,
      endUtcMs: next.getTime() + 48 * 3_600_000,
    };
    const intervals = new Map<string, UtcInterval[]>(dates.map((date) => [date, []]));
    const step = 15 * 60_000;
    let segmentStart = query.startUtcMs;
    let previous = dateAt(formatter, segmentStart);
    const append = (date: string, startUtcMs: number, endUtcMs: number) => {
      intervals.get(date)?.push({ startUtcMs, endUtcMs });
    };
    for (let cursor = query.startUtcMs + step; cursor <= query.endUtcMs + step; cursor += step) {
      const sample = Math.min(cursor, query.endUtcMs);
      const current = dateAt(formatter, sample);
      if (current !== previous) {
        let low = sample - step;
        let high = sample;
        while (high - low > 1) {
          const middle = low + Math.floor((high - low) / 2);
          if (dateAt(formatter, middle) === previous) low = middle;
          else high = middle;
        }
        append(previous, segmentStart, high);
        segmentStart = high;
        previous = current;
      }
      if (sample === query.endUtcMs) break;
    }
    append(previous, segmentStart, query.endUtcMs);
    return { dates, query, intervals };
  }

  timeAt(instantUtcMs: number, zoneId: string): string {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: zoneId,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(instantUtcMs));
  }
}
