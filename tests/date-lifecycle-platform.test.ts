import {
  createDateLifecycleEventSource,
  type DateLifecycleEnvironment,
} from '../src/composition/date-lifecycle-platform';

it('rechecks Web foreground and visibility transitions and removes both listeners', () => {
  const documentHandlers = new Set<() => void>();
  const windowHandlers = new Set<() => void>();
  const doc = {
    visibilityState: 'hidden' as DocumentVisibilityState,
    addEventListener: (_type: 'visibilitychange', listener: () => void) => {
      documentHandlers.add(listener);
    },
    removeEventListener: (_type: 'visibilitychange', listener: () => void) => {
      documentHandlers.delete(listener);
    },
  };
  const win = {
    addEventListener: (_type: 'focus', listener: () => void) => {
      windowHandlers.add(listener);
    },
    removeEventListener: (_type: 'focus', listener: () => void) => {
      windowHandlers.delete(listener);
    },
  };
  let notifications = 0;
  const stop = createDateLifecycleEventSource({
    platform: 'web',
    document: doc,
    window: win,
  }).subscribe(() => notifications++);
  for (const listener of documentHandlers) listener();
  expect(notifications).toBe(0);
  doc.visibilityState = 'visible';
  for (const listener of documentHandlers) listener();
  for (const listener of windowHandlers) listener();
  expect(notifications).toBe(2);
  stop();
  expect(documentHandlers.size).toBe(0);
  expect(windowHandlers.size).toBe(0);
});

it('rechecks native active and focus events but ignores background events', () => {
  const handlers = new Map<string, Set<(state?: string) => void>>();
  const appState = {
    addEventListener(type: string, listener: (state?: string) => void) {
      const current = handlers.get(type) ?? new Set<(state?: string) => void>();
      current.add(listener);
      handlers.set(type, current);
      return { remove: () => current.delete(listener) };
    },
  } as Extract<DateLifecycleEnvironment, { platform: 'native' }>['appState'];
  let notifications = 0;
  const stop = createDateLifecycleEventSource({ platform: 'native', appState }).subscribe(
    () => notifications++,
  );
  for (const listener of handlers.get('change') ?? []) listener('background');
  expect(notifications).toBe(0);
  for (const listener of handlers.get('change') ?? []) listener('active');
  for (const listener of handlers.get('focus') ?? []) listener();
  expect(notifications).toBe(2);
  stop();
  expect(handlers.get('change')?.size).toBe(0);
  expect(handlers.get('focus')?.size).toBe(0);
});
