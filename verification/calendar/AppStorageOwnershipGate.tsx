// Temporary verification-only gate around the normal Settings composition.
import { useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { Text } from 'react-native';

export function AppStorageOwnershipGate({ children }: PropsWithChildren) {
  const [status, setStatus] = useState('waiting');
  useEffect(() => {
    let active = true;
    let release: (() => void) | undefined;
    if (typeof navigator.locks?.request !== 'function') {
      queueMicrotask(() => {
        if (active) setStatus('unsupported');
      });
      return;
    }
    navigator.locks
      .request('phase2b1b-all-expo-sqlite', { mode: 'exclusive' }, async () => {
        if (!active) return;
        setStatus('held');
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .catch((error) => {
        if (active) setStatus(`error: ${String(error)}`);
      });
    return () => {
      active = false;
      release?.();
    };
  }, []);
  return status === 'held' ? children : <Text testID="ownership-state">{status}</Text>;
}
