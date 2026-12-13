import { useEffect, useSyncExternalStore } from 'react';
import type { PropsWithChildren } from 'react';
import { Platform } from 'react-native';

import { useDesignSelection } from '../features/settings/presentation/DesignProvider';
import { useLanguageSelection } from '../features/settings/presentation/LanguageProvider';
import {
  getWebStorageOwnershipController,
  requestWebStorageLock,
  webStorageLockAvailable,
} from './web-storage-ownership';
import { StorageNotice } from './StorageNotice';

export { StorageNotice } from './StorageNotice';

function WebStorageOwnershipGate({ children }: PropsWithChildren) {
  const controller = getWebStorageOwnershipController();
  const status = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    () => 'waiting',
  );

  useEffect(() => {
    controller.start(webStorageLockAvailable() ? requestWebStorageLock : undefined);
  }, [controller]);

  if (status === 'owned') return children;
  if (status === 'waiting') {
    return (
      <StorageNotice message="Planora is open in another tab. This tab is waiting to protect your data." />
    );
  }
  return <StorageNotice message="Planora storage is unavailable. Your data was not opened." />;
}

export function StorageOwnershipGate({ children }: PropsWithChildren) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    // Static web rendering must also avoid mounting SQLite consumers.
    if (Platform.OS === 'web') {
      return (
        <StorageNotice message="Planora is open in another tab. This tab is waiting to protect your data." />
      );
    }
    return children;
  }
  return <WebStorageOwnershipGate>{children}</WebStorageOwnershipGate>;
}

export function WebStorageReadinessGate({ children }: PropsWithChildren) {
  const { ready, error } = useDesignSelection();
  const { language, ready: languageReady } = useLanguageSelection();
  if (Platform.OS !== 'web') return children;
  if (!ready)
    return (
      <StorageNotice
        message="Opening Planora storage…"
        language={languageReady ? language : undefined}
      />
    );
  if (error)
    return (
      <StorageNotice
        message="Planora storage could not be opened. Your data was not changed."
        language={languageReady ? language : undefined}
      />
    );
  return children;
}
