export type DateSnapshot = Readonly<{
  nowUtcMs: number;
  zoneId: string;
  localDate: string;
  monthKey: string;
  revision: number;
}>;

export type DateLifecycleDependencies = {
  clock: { nowUtcMs(): number };
  zone: { zoneId(): string };
  projector: { localDateAt(instantUtcMs: number, zoneId: string): string };
  scheduler: {
    set(callback: () => void, delayMs: number): unknown;
    clear(handle: unknown): void;
  };
  events: { subscribe(listener: () => void): () => void };
};

const SEARCH_STEP_MS = 15 * 60_000;
const SEARCH_HORIZON_MS = 72 * 60 * 60_000;
const HEARTBEAT_MS = 5 * 60_000;
const MAX_TIMER_MS = 2_147_483_647;

export function createIntlDateProjector(): DateLifecycleDependencies['projector'] {
  let cachedZone = '';
  let formatter: Intl.DateTimeFormat | null = null;
  return {
    localDateAt(instantUtcMs, zoneId) {
      if (!Number.isFinite(instantUtcMs)) throw new Error('Invalid clock instant');
      if (!zoneId) throw new Error('A valid IANA time zone is required');
      if (zoneId !== cachedZone || !formatter) {
        formatter = new Intl.DateTimeFormat('en-GB', {
          timeZone: zoneId,
          calendar: 'gregory',
          numberingSystem: 'latn',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        });
        cachedZone = zoneId;
      }
      const parts = Object.fromEntries(
        formatter.formatToParts(new Date(instantUtcMs)).map((part) => [part.type, part.value]),
      );
      return `${parts.year}-${parts.month}-${parts.day}`;
    },
  };
}

/** Finds the next civil-date change in the selected zone, including short and skipped days. */
export function nextLocalDateTransition(
  nowUtcMs: number,
  zoneId: string,
  localDate: string,
  projector: DateLifecycleDependencies['projector'],
): number {
  let previous = nowUtcMs;
  const end = nowUtcMs + SEARCH_HORIZON_MS;
  for (let probe = nowUtcMs + SEARCH_STEP_MS; probe <= end; probe += SEARCH_STEP_MS) {
    if (projector.localDateAt(probe, zoneId) !== localDate) {
      let low = previous;
      let high = probe;
      while (high - low > 1) {
        const middle = low + Math.floor((high - low) / 2);
        if (projector.localDateAt(middle, zoneId) === localDate) low = middle;
        else high = middle;
      }
      return high;
    }
    previous = probe;
  }
  return end;
}

export function createDateLifecycle(deps: DateLifecycleDependencies) {
  const sample = () => {
    const nowUtcMs = deps.clock.nowUtcMs();
    const zoneId = deps.zone.zoneId();
    const localDate = deps.projector.localDateAt(nowUtcMs, zoneId);
    return { nowUtcMs, zoneId, localDate, monthKey: localDate.slice(0, 7) };
  };
  let snapshot: DateSnapshot = { ...sample(), revision: 0 };
  let nextBoundary: number | null = null;
  let active = false;
  let timer: unknown;
  let timerArmed = false;
  let generation = 0;
  let unsubscribeEvents: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const clearTimer = () => {
    generation++;
    if (timerArmed) deps.scheduler.clear(timer);
    timerArmed = false;
  };
  const schedule = (nowUtcMs: number) => {
    clearTimer();
    if (!active || nextBoundary === null) return;
    const delay = Math.max(1, Math.min(HEARTBEAT_MS, nextBoundary - nowUtcMs, MAX_TIMER_MS));
    const currentGeneration = generation;
    timer = deps.scheduler.set(() => {
      if (!active || generation !== currentGeneration) return;
      timerArmed = false;
      reconcile();
    }, delay);
    timerArmed = true;
  };
  const reconcile = () => {
    if (!active) return;
    const current = sample();
    const changed = current.localDate !== snapshot.localDate || current.zoneId !== snapshot.zoneId;
    if (changed) {
      snapshot = { ...current, revision: snapshot.revision + 1 };
      nextBoundary = null;
      for (const listener of listeners) listener();
    }
    if (nextBoundary === null || current.nowUtcMs >= nextBoundary) {
      nextBoundary = nextLocalDateTransition(
        current.nowUtcMs,
        current.zoneId,
        current.localDate,
        deps.projector,
      );
    }
    schedule(current.nowUtcMs);
  };
  const start = () => {
    if (active) return () => stop();
    active = true;
    try {
      unsubscribeEvents = deps.events.subscribe(reconcile);
      reconcile();
      return () => stop();
    } catch (error) {
      stop();
      throw error;
    }
  };
  const stop = () => {
    if (!active) return;
    active = false;
    clearTimer();
    unsubscribeEvents?.();
    unsubscribeEvents = null;
    nextBoundary = null;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start,
    stop,
    reconcile,
  };
}

export type DateLifecycle = ReturnType<typeof createDateLifecycle>;
