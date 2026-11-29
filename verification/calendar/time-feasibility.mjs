// Synthetic Phase 2B-1 fixture only. This is not an application resolver.
import assert from 'node:assert/strict';

const formatterFor = (zone) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

function partsAt(instant, formatter) {
  return Object.fromEntries(
    formatter.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
}

function wallMs(date, time) {
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(time, /^(?:[01]\d|2[0-3]):[0-5]\d$/);
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const value = Date.UTC(year, month - 1, day, hour, minute);
  const d = new Date(value);
  assert.equal(d.toISOString().slice(0, 10), date, 'real Gregorian date');
  return value;
}

function possibleInstants(date, time, zone) {
  const formatter = formatterFor(zone);
  const wall = wallMs(date, time);
  const offsets = new Set();
  for (let hours = -48; hours <= 48; hours += 3) {
    const instant = wall + hours * 3_600_000;
    const p = partsAt(instant, formatter);
    const displayed = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute),
      Number(p.second),
    );
    offsets.add((displayed - instant) / 1000);
  }
  return [...offsets]
    .map((offsetSeconds) => ({
      localDate: date,
      localTime: time,
      offsetSeconds,
      instantUtcMs: wall - offsetSeconds * 1000,
    }))
    .filter((candidate) => {
      const p = partsAt(candidate.instantUtcMs, formatter);
      return (
        `${p.year}-${p.month}-${p.day}` === date &&
        `${p.hour}:${p.minute}:${p.second}` === `${time}:00`
      );
    })
    .sort((a, b) => a.instantUtcMs - b.instantUtcMs);
}

function arithmeticValid(endpoint) {
  return (
    Number.isSafeInteger(endpoint.offsetSeconds) &&
    Number.isSafeInteger(endpoint.instantUtcMs) &&
    endpoint.instantUtcMs ===
      wallMs(endpoint.localDate, endpoint.localTime) - endpoint.offsetSeconds * 1000
  );
}

const unique = possibleInstants('2026-11-16', '09:00', 'Europe/Berlin');
assert.equal(unique.length, 1);
assert.equal(unique[0].offsetSeconds, 3600);
assert.equal(arithmeticValid(unique[0]), true);

assert.equal(possibleInstants('2026-03-29', '02:30', 'Europe/Berlin').length, 0);
const overlap = possibleInstants('2026-10-25', '02:30', 'Europe/Berlin');
assert.equal(overlap.length, 2);
assert.deepEqual(
  overlap.map((x) => x.offsetSeconds),
  [7200, 3600],
);
assert.equal(overlap[1].instantUtcMs - overlap[0].instantUtcMs, 3_600_000);
assert(overlap.every(arithmeticValid));
const choose = (candidates, selection) => {
  if (candidates.length === 0) throw new Error('gap');
  if (candidates.length === 1) return candidates[0];
  if (selection !== 'earlier' && selection !== 'later') throw new Error('choice required');
  return candidates[selection === 'earlier' ? 0 : 1];
};
assert.throws(() => choose(overlap), /choice required/);
assert.equal(choose(overlap, 'earlier').offsetSeconds, 7200);
assert.equal(choose(overlap, 'later').offsetSeconds, 3600);
assert.throws(() => choose(possibleInstants('2026-03-29', '02:30', 'Europe/Berlin')), /gap/);

const nightStart = possibleInstants('2026-11-16', '23:30', 'Europe/Berlin')[0];
const nightEnd = possibleInstants('2026-11-17', '00:30', 'Europe/Berlin')[0];
assert.equal(nightEnd.instantUtcMs - nightStart.instantUtcMs, 3_600_000);
assert(nightStart.instantUtcMs < Date.UTC(2026, 10, 16, 23));
assert(nightEnd.instantUtcMs > Date.UTC(2026, 10, 16, 23));

assert.equal(possibleInstants('2024-02-29', '12:00', 'UTC').length, 1);
assert.throws(() => possibleInstants('2025-02-29', '12:00', 'UTC'));
assert.throws(() => possibleInstants('2024-13-01', '12:00', 'UTC'));
assert.throws(() => possibleInstants('2024-01-01', '24:00', 'UTC'));

const saved = Object.freeze({
  ...possibleInstants('2026-11-16', '02:00', 'Europe/Berlin')[0],
  zone: 'Europe/Berlin',
});
const berlinDate = partsAt(saved.instantUtcMs, formatterFor('Europe/Berlin')).day;
const losAngelesDate = partsAt(saved.instantUtcMs, formatterFor('America/Los_Angeles')).day;
assert.notEqual(berlinDate, losAngelesDate);
assert.equal(arithmeticValid(saved), true);

// Simulate an exported endpoint resolved under an older rule set. The current
// resolver disagrees, but import preserves the arithmetic-valid snapshot.
const historical = Object.freeze({
  localDate: '2030-06-01',
  localTime: '09:00',
  offsetSeconds: 3600,
  instantUtcMs: wallMs('2030-06-01', '09:00') - 3_600_000,
  zone: 'Europe/Berlin',
});
assert.equal(arithmeticValid(historical), true);
assert.equal(
  possibleInstants(historical.localDate, historical.localTime, historical.zone).some(
    (x) => x.instantUtcMs === historical.instantUtcMs,
  ),
  false,
);
assert.equal(arithmeticValid({ ...historical, instantUtcMs: historical.instantUtcMs + 1 }), false);
assert.deepEqual(historical, {
  localDate: '2030-06-01',
  localTime: '09:00',
  offsetSeconds: 3600,
  instantUtcMs: wallMs('2030-06-01', '09:00') - 3_600_000,
  zone: 'Europe/Berlin',
});

assert.equal(possibleInstants('2011-12-30', '12:00', 'Pacific/Apia').length, 0);
console.log(
  JSON.stringify({
    result: 'PASS',
    runtime: process.version,
    cases: [
      'IANA unique',
      'DST gap',
      'DST overlap explicit candidates',
      'cross-midnight',
      'Gregorian leap date',
      'device-zone display change',
      'historical saved rule conflict',
      'arithmetic corruption',
      'skipped Samoa date',
    ],
  }),
);
