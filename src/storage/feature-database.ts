import { openDatabaseAsync } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateFeatureDatabase } from './feature-database-schema';
import { backupAdmission } from './backup-admission';

/** Historical filename retained to preserve existing Calendar records. */
export const FEATURE_DATABASE_NAME = 'planora-calendar.db';

/** One physical feature-data connection and FIFO for Calendar, Notes, and future exports. */
export function createFeatureDatabaseCoordinator(
  open: () => Promise<SQLiteDatabase> = () => openDatabaseAsync(FEATURE_DATABASE_NAME),
  migrate: (db: SQLiteDatabase) => Promise<void> = migrateFeatureDatabase,
) {
  let connection: Promise<SQLiteDatabase> | undefined;
  let tail: Promise<void> = Promise.resolve();

  const getConnection = () => {
    connection ??= (async () => {
      const db = await open();
      try {
        await db.execAsync('PRAGMA foreign_keys = ON');
        const foreignKeys = await db.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys');
        if (foreignKeys?.foreign_keys !== 1) throw new Error('Foreign keys unavailable');
        const encoding = await db.getFirstAsync<{ encoding: string }>('PRAGMA encoding');
        if (encoding?.encoding.toUpperCase() !== 'UTF-8')
          throw new Error('Feature database is not UTF-8');
        await migrate(db);
        return db;
      } catch (error) {
        await db.closeAsync().catch(() => undefined);
        throw error;
      }
    })();
    return connection;
  };

  return {
    run<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
      const result = tail.then(async () => operation(await getConnection()));
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };
}

const sharedCoordinator = createFeatureDatabaseCoordinator();

export const featureDatabase = {
  run<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
    return backupAdmission.admitFeature(() => sharedCoordinator.run(operation));
  },
  /** The consistency coordinator alone enters the already-owned FIFO after quiescence. */
  runForConsistency<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
    return sharedCoordinator.run(operation);
  },
};
