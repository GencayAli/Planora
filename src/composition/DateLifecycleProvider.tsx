import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { PropsWithChildren } from 'react';

import {
  createDateLifecycle,
  type DateLifecycle,
  type DateLifecycleDependencies,
} from '../core/date-lifecycle';
import { createSystemDateLifecycleDependencies } from './date-lifecycle-platform';

const Context = createContext<DateLifecycle | null>(null);

export function DateLifecycleProvider({
  children,
  dependencies,
}: PropsWithChildren<{ dependencies?: DateLifecycleDependencies }>) {
  const [lifecycle] = useState(() =>
    createDateLifecycle(dependencies ?? createSystemDateLifecycleDependencies()),
  );
  useEffect(() => lifecycle.start(), [lifecycle]);
  return <Context.Provider value={lifecycle}>{children}</Context.Provider>;
}

export function useDateLifecycle() {
  const lifecycle = useContext(Context);
  if (!lifecycle) throw new Error('Date lifecycle requires its root provider');
  return lifecycle;
}

/** Phase 7A-2.2 consumers will subscribe here instead of sampling separate clocks. */
export function useDateSnapshot() {
  const lifecycle = useDateLifecycle();
  return useSyncExternalStore(lifecycle.subscribe, lifecycle.getSnapshot, lifecycle.getSnapshot);
}
