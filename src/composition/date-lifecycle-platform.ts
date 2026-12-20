import { AppState, Platform } from 'react-native';

import { createIntlDateProjector, type DateLifecycleDependencies } from '../core/date-lifecycle';

type WebDocument = Pick<Document, 'visibilityState'> & {
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
};

type WebWindow = {
  addEventListener(type: 'focus', listener: () => void): void;
  removeEventListener(type: 'focus', listener: () => void): void;
};

type NativeAppState = {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
  addEventListener(type: 'focus', listener: () => void): { remove(): void };
};

export type DateLifecycleEnvironment =
  | { platform: 'web'; document?: WebDocument; window?: WebWindow }
  | { platform: 'native'; appState: NativeAppState };

export function createDateLifecycleEventSource(environment: DateLifecycleEnvironment) {
  return {
    subscribe(listener: () => void) {
      if (environment.platform === 'web') {
        const doc = environment.document;
        const win = environment.window;
        const onVisible = () => {
          if (doc?.visibilityState === 'visible') listener();
        };
        doc?.addEventListener('visibilitychange', onVisible);
        win?.addEventListener('focus', listener);
        return () => {
          doc?.removeEventListener('visibilitychange', onVisible);
          win?.removeEventListener('focus', listener);
        };
      }
      const state = environment.appState.addEventListener('change', (next) => {
        if (next === 'active') listener();
      });
      const focus = environment.appState.addEventListener('focus', listener);
      return () => {
        state.remove();
        focus.remove();
      };
    },
  };
}

export function createSystemDateLifecycleDependencies(): DateLifecycleDependencies {
  const environment: DateLifecycleEnvironment =
    Platform.OS === 'web'
      ? {
          platform: 'web',
          document: typeof document === 'undefined' ? undefined : document,
          window: typeof window === 'undefined' ? undefined : window,
        }
      : { platform: 'native', appState: AppState };
  return {
    clock: { nowUtcMs: () => Date.now() },
    zone: { zoneId: () => Intl.DateTimeFormat().resolvedOptions().timeZone },
    projector: createIntlDateProjector(),
    scheduler: {
      set: (callback, delayMs) => setTimeout(callback, delayMs),
      clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    events: createDateLifecycleEventSource(environment),
  };
}
