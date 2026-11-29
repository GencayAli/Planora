import { Platform } from 'react-native';

import {
  readRawDesignPreference,
  writeRawDesignPreferenceForRecovery,
} from '../features/settings/infrastructure/sqlite-design-preference';
import { backupAdmission } from './backup-admission';
import { featureDatabase } from './feature-database';
import { createRecoveryService } from './restore-recovery';
import { getWebStorageOwnershipController } from './web-storage-ownership';

export type StartupRecoveryStatus = 'pending' | 'ready' | 'failed';

export function createStartupRecoveryController(deps: {
  begin(): { release(): void };
  recover(): Promise<unknown>;
}) {
  let status: StartupRecoveryStatus = 'pending';
  let started = false;
  const listeners = new Set<() => void>();
  const setStatus = (next: StartupRecoveryStatus) => {
    status = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      let hold: { release(): void };
      try {
        hold = deps.begin();
      } catch {
        setStatus('failed');
        return;
      }
      void deps.recover().then(
        () => {
          hold.release();
          setStatus('ready');
        },
        () => setStatus('failed'),
      );
    },
  };
}

const recoverAtStartup = createRecoveryService({
  runFeature: (operation) => featureDatabase.runForConsistency(operation),
  readSettings: readRawDesignPreference,
  writeSettings: writeRawDesignPreferenceForRecovery,
  assertOwner: () => {
    if (
      Platform.OS === 'web' &&
      (typeof window === 'undefined' ||
        getWebStorageOwnershipController().getSnapshot() !== 'owned')
    )
      throw new Error('Recovery storage ownership lost');
  },
  now: Date.now,
});

export const startupRecovery = createStartupRecoveryController({
  begin: () => backupAdmission.beginStartupRecovery(),
  recover: recoverAtStartup,
});
