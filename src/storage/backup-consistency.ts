import { Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { isDesignId } from '../features/settings/domain/design';
import { readRawDesignPreference } from '../features/settings/infrastructure/sqlite-design-preference';
import { backupAdmission } from './backup-admission';
import { featureDatabase } from './feature-database';
import { getWebStorageOwnershipController } from './web-storage-ownership';

type ReadDatabase = Pick<SQLiteDatabase, 'getFirstAsync' | 'getAllAsync' | 'getEachAsync'>;
type Admission = typeof backupAdmission;
type FeatureRunner = Pick<typeof featureDatabase, 'runForConsistency'>;

export type BackupConsistencyOwner = {
  isOwned(): boolean;
  subscribe(listener: () => void): () => void;
};

export function createBackupConsistencyCoordinator(deps: {
  admission: Admission;
  feature: FeatureRunner;
  readSettings(): Promise<string | null>;
  owner: BackupConsistencyOwner;
}) {
  return {
    async withConsistentRead<T>(
      read: (
        database: ReadDatabase,
        designPreference: string | null,
        signal: AbortSignal,
      ) => Promise<T>,
      signal?: AbortSignal,
    ): Promise<T> {
      const interrupted = new AbortController();
      const assertActive = () => {
        if (signal?.aborted || interrupted.signal.aborted)
          throw new Error('Backup consistency cancelled');
        if (!deps.owner.isOwned()) throw new Error('Backup storage ownership lost');
      };
      assertActive();
      const barrier = deps.admission.begin();
      let unsubscribe: () => void = () => undefined;
      const onAbort = () => interrupted.abort();
      try {
        unsubscribe = deps.owner.subscribe(() => {
          if (!deps.owner.isOwned()) interrupted.abort();
        });
        signal?.addEventListener('abort', onAbort, { once: true });
        assertActive();
        // Wait for *every* participant to settle before releasing the admission barrier.
        const flushes = await Promise.allSettled(
          barrier.participants.map((participant) => participant.flushAndVerify()),
        );
        const failedFlush = flushes.find((result) => result.status === 'rejected');
        if (failedFlush?.status === 'rejected') throw failedFlush.reason;
        barrier.assertParticipants();
        assertActive();
        await deps.admission.drainSettings();
        barrier.freeze();
        assertActive();
        const designPreference = await deps.readSettings();
        if (designPreference !== null && !isDesignId(designPreference))
          throw new Error('Invalid stored design preference');
        assertActive();

        const value = await deps.feature.runForConsistency(async (database) => {
          let captured!: T;
          await database.withTransactionAsync(async () => {
            assertActive();
            captured = await read(database, designPreference, interrupted.signal);
            assertActive();
          });
          return captured;
        });
        barrier.assertParticipants();
        assertActive();
        return value;
      } finally {
        signal?.removeEventListener('abort', onAbort);
        unsubscribe();
        barrier.release();
      }
    },
  };
}

function currentOwner(): BackupConsistencyOwner {
  if (Platform.OS !== 'web') return { isOwned: () => true, subscribe: () => () => undefined };
  if (typeof window === 'undefined')
    return { isOwned: () => false, subscribe: () => () => undefined };
  const controller = getWebStorageOwnershipController();
  return {
    isOwned: () => controller.getSnapshot() === 'owned',
    subscribe: (listener) => controller.subscribe(listener),
  };
}

/** No export bytes or file handling; callers provide a read-only snapshot probe. */
export const backupConsistency = createBackupConsistencyCoordinator({
  admission: backupAdmission,
  feature: featureDatabase,
  readSettings: readRawDesignPreference,
  owner: currentOwner(),
});
