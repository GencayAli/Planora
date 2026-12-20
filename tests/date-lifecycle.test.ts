import {
  createDateLifecycle,
  createIntlDateProjector,
  nextLocalDateTransition,
} from '../src/core/date-lifecycle';

const at = (iso: string) => Date.parse(iso);
const projector = createIntlDateProjector();

function fixture(initial: string, initialZone = 'UTC') {
  let now = at(initial);
  let zone = initialZone;
  let notify: (() => void) | null = null;
  let subscriptions = 0;
  let removals = 0;
  let nextId = 0;
  const timers = new Map<number, { callback: () => void; delayMs: number }>();
  const lifecycle = createDateLifecycle({
    clock: { nowUtcMs: () => now },
    zone: { zoneId: () => zone },
    projector,
    scheduler: {
      set(callback, delayMs) {
        const id = ++nextId;
        timers.set(id, { callback, delayMs });
        return id;
      },
      clear(handle) {
        timers.delete(handle as number);
      },
    },
    events: {
      subscribe(listener) {
        subscriptions++;
        notify = listener;
        return () => {
          removals++;
          notify = null;
        };
      },
    },
  });
  return {
    lifecycle,
    timers,
    setNow: (iso: string) => {
      now = at(iso);
    },
    setZone: (id: string) => {
      zone = id;
    },
    notify: () => notify?.(),
    takeTimer: () => {
      const first = timers.entries().next().value;
      if (!first) throw new Error('Expected a pending date timer');
      timers.delete(first[0]);
      return first[1];
    },
    counts: () => ({ subscriptions, removals }),
  };
}

function boundary(now: string, zone: string) {
  const instant = at(now);
  return nextLocalDateTransition(instant, zone, projector.localDateAt(instant, zone), projector);
}

describe('shared date lifecycle', () => {
  it('finds month, year and leap-day boundaries without adding a fixed day', () => {
    expect(boundary('2026-01-31T23:40:00Z', 'UTC')).toBe(at('2026-02-01T00:00:00Z'));
    expect(boundary('2026-12-31T23:40:00Z', 'UTC')).toBe(at('2027-01-01T00:00:00Z'));
    expect(boundary('2028-02-28T23:40:00Z', 'UTC')).toBe(at('2028-02-29T00:00:00Z'));
    expect(boundary('2028-02-29T23:40:00Z', 'UTC')).toBe(at('2028-03-01T00:00:00Z'));
  });

  it('finds the 23-hour and 25-hour Berlin days across daylight saving', () => {
    expect(boundary('2026-03-29T00:00:00Z', 'Europe/Berlin')).toBe(at('2026-03-29T22:00:00Z'));
    expect(boundary('2026-10-25T00:00:00Z', 'Europe/Berlin')).toBe(at('2026-10-25T23:00:00Z'));
  });

  it('handles a skipped civil date in the selected IANA zone', () => {
    expect(boundary('2011-12-30T09:00:00Z', 'Pacific/Apia')).toBe(at('2011-12-30T10:00:00Z'));
    expect(projector.localDateAt(at('2011-12-30T10:00:00Z'), 'Pacific/Apia')).toBe('2011-12-31');
  });

  it('publishes midnight once and advances month/year without editing stored values', () => {
    const f = fixture('2026-12-31T23:59:00Z');
    const observed: string[] = [];
    f.lifecycle.subscribe(() => observed.push(f.lifecycle.getSnapshot().localDate));
    f.lifecycle.start();
    f.setNow('2027-01-01T00:00:00Z');
    f.takeTimer().callback();
    expect(f.lifecycle.getSnapshot()).toMatchObject({
      localDate: '2027-01-01',
      monthKey: '2027-01',
      zoneId: 'UTC',
      revision: 1,
    });
    expect(observed).toEqual(['2027-01-01']);
    f.lifecycle.stop();
  });

  it('reconciles delayed timers and simulated sleep against the actual clock', () => {
    const f = fixture('2026-01-01T23:58:00Z');
    f.lifecycle.start();
    const delayed = f.takeTimer().callback;
    f.setNow('2026-01-04T08:00:00Z');
    delayed();
    expect(f.lifecycle.getSnapshot().localDate).toBe('2026-01-04');
    expect(f.lifecycle.getSnapshot().revision).toBe(1);
    expect(f.timers.size).toBe(1);
    f.lifecycle.stop();
  });

  it('handles forward and backward system-clock changes on lifecycle notifications', () => {
    const f = fixture('2026-06-01T10:00:00Z');
    f.lifecycle.start();
    f.setNow('2026-06-03T10:00:00Z');
    f.notify();
    expect(f.lifecycle.getSnapshot()).toMatchObject({ localDate: '2026-06-03', revision: 1 });
    f.setNow('2026-05-31T10:00:00Z');
    f.notify();
    expect(f.lifecycle.getSnapshot()).toMatchObject({ localDate: '2026-05-31', revision: 2 });
    f.lifecycle.stop();
  });

  it('publishes a zone change even when the local date stays the same', () => {
    const f = fixture('2026-06-01T12:00:00Z');
    f.lifecycle.start();
    f.setZone('Europe/Berlin');
    f.notify();
    expect(f.lifecycle.getSnapshot()).toMatchObject({
      localDate: '2026-06-01',
      zoneId: 'Europe/Berlin',
      revision: 1,
    });
    f.setZone('Pacific/Honolulu');
    f.setNow('2026-06-01T05:00:00Z');
    f.notify();
    expect(f.lifecycle.getSnapshot()).toMatchObject({
      localDate: '2026-05-31',
      monthKey: '2026-05',
      revision: 2,
    });
    f.lifecycle.stop();
  });

  it('uses a bounded heartbeat without publishing continuous renders', () => {
    const f = fixture('2026-06-01T08:00:00Z');
    let publications = 0;
    f.lifecycle.subscribe(() => publications++);
    f.lifecycle.start();
    expect(f.takeTimer().delayMs).toBe(5 * 60_000);
    f.setNow('2026-06-01T08:05:00Z');
    f.lifecycle.reconcile();
    f.notify();
    f.notify();
    expect(f.lifecycle.getSnapshot().revision).toBe(0);
    expect(publications).toBe(0);
    expect(f.timers.size).toBe(1);
    f.lifecycle.stop();
  });

  it('keeps one event subscription and clears timers and listeners on stop', () => {
    const f = fixture('2026-06-01T08:00:00Z');
    f.lifecycle.start();
    f.lifecycle.start();
    expect(f.counts()).toEqual({ subscriptions: 1, removals: 0 });
    expect(f.timers.size).toBe(1);
    f.lifecycle.stop();
    f.lifecycle.stop();
    expect(f.counts()).toEqual({ subscriptions: 1, removals: 1 });
    expect(f.timers.size).toBe(0);
  });

  it('rejects callbacks retired by reschedule or owner disposal', () => {
    const f = fixture('2026-06-01T08:00:00Z');
    f.lifecycle.start();
    const retired = f.takeTimer().callback;
    f.setNow('2026-06-02T08:00:00Z');
    f.notify();
    expect(f.lifecycle.getSnapshot().revision).toBe(1);
    retired();
    expect(f.lifecycle.getSnapshot().revision).toBe(1);
    expect(f.timers.size).toBe(1);
    const stopped = f.takeTimer().callback;
    f.lifecycle.stop();
    f.setNow('2026-06-03T08:00:00Z');
    stopped();
    expect(f.lifecycle.getSnapshot().revision).toBe(1);
    expect(f.timers.size).toBe(0);
  });

  it('reconciles offline without fetch, storage or database dependencies', () => {
    const f = fixture('2026-06-01T23:59:00Z');
    const previousFetch = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error('Network access was attempted');
    };
    try {
      f.lifecycle.start();
      f.setNow('2026-06-02T00:01:00Z');
      f.notify();
      expect(f.lifecycle.getSnapshot().localDate).toBe('2026-06-02');
      f.lifecycle.stop();
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});
