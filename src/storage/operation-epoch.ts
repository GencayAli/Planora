/** A route captures one lease before it starts any asynchronous command. */
import type { SQLiteDatabase } from 'expo-sqlite';

export class StaleOperationError extends Error {
  constructor() {
    super('This application view is no longer current');
  }
}

export interface OperationLease {
  assertCurrent(): void;
  retire(): void;
}

export function createOperationEpoch() {
  let generation = 0;
  let accepting = true;
  const leases = new Set<OperationLease>();
  const retireAll = () => {
    accepting = false;
    for (const lease of [...leases]) lease.retire();
  };
  return {
    getGeneration: () => generation,
    isAccepting: () => accepting,
    close() {
      if (!accepting) throw new StaleOperationError();
      accepting = false;
    },
    open() {
      accepting = true;
    },
    lease(): OperationLease {
      if (!accepting) throw new StaleOperationError();
      const captured = generation;
      let retired = false;
      const lease: OperationLease = {
        assertCurrent() {
          if (retired || !accepting || captured !== generation) throw new StaleOperationError();
        },
        retire() {
          retired = true;
          leases.delete(lease);
        },
      };
      leases.add(lease);
      return lease;
    },
    retireAll,
    invalidate() {
      retireAll();
      generation++;
    },
  };
}

export type OperationEpoch = ReturnType<typeof createOperationEpoch>;

export function leaseFeatureRunner(
  runner: { run<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> },
  lease: OperationLease,
): { run<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> } {
  return {
    run<T>(operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
      lease.assertCurrent();
      return runner.run(operation);
    },
  };
}
