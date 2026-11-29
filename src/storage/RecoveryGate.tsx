import { useEffect, useSyncExternalStore } from 'react';
import type { PropsWithChildren } from 'react';

import { StorageNotice } from './StorageOwnershipGate';
import { startupRecovery } from './startup-recovery';

/** Mounted only by the owner, before DesignProvider and every route. */
export function RecoveryGate({ children }: PropsWithChildren) {
  const status = useSyncExternalStore(
    startupRecovery.subscribe,
    startupRecovery.getSnapshot,
    () => 'pending',
  );
  useEffect(() => startupRecovery.start(), []);
  if (status === 'ready') return children;
  if (status === 'failed')
    return (
      <StorageNotice message="Planora recovery could not be completed. Your data was not opened." />
    );
  return <StorageNotice message="Checking Planora storage…" />;
}
