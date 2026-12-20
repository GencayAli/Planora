import { act, render } from '@testing-library/react-native';

import { DateLifecycleProvider, useDateSnapshot } from '../src/composition/DateLifecycleProvider';
import { createIntlDateProjector } from '../src/core/date-lifecycle';

it('owns one stable root source and publishes only a changed date', async () => {
  let now = Date.parse('2026-06-01T10:00:00Z');
  let event: (() => void) | null = null;
  let subscriptions = 0;
  let removals = 0;
  let nextTimer = 0;
  const timers = new Map<number, () => void>();
  const dependencies = {
    clock: { nowUtcMs: () => now },
    zone: { zoneId: () => 'UTC' },
    projector: createIntlDateProjector(),
    scheduler: {
      set: (callback: () => void) => {
        const id = ++nextTimer;
        timers.set(id, callback);
        return id;
      },
      clear: (handle: unknown) => {
        timers.delete(handle as number);
      },
    },
    events: {
      subscribe: (listener: () => void) => {
        subscriptions++;
        event = listener;
        return () => {
          removals++;
          event = null;
        };
      },
    },
  };
  const seen: string[] = [];
  function Probe() {
    seen.push(useDateSnapshot().localDate);
    return null;
  }
  const view = await render(
    <DateLifecycleProvider dependencies={dependencies}>
      <Probe />
    </DateLifecycleProvider>,
  );
  expect(subscriptions).toBe(1);
  expect(timers.size).toBe(1);
  now = Date.parse('2026-06-01T12:00:00Z');
  await act(async () => event?.());
  expect(seen).toEqual(['2026-06-01']);
  now = Date.parse('2026-06-02T00:01:00Z');
  await act(async () => event?.());
  expect(seen).toEqual(['2026-06-01', '2026-06-02']);
  await view.unmount();
  expect(removals).toBe(1);
  expect(timers.size).toBe(0);
});
