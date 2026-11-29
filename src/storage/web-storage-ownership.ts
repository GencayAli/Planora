export type StorageOwnershipStatus = 'waiting' | 'owned' | 'unavailable' | 'failed';

type LockRequest = (hold: () => Promise<never>) => Promise<unknown>;

export function createStorageOwnershipController() {
  let status: StorageOwnershipStatus = 'waiting';
  let started = false;
  const listeners = new Set<() => void>();

  const setStatus = (next: StorageOwnershipStatus) => {
    if (status === next) return;
    status = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(request: LockRequest | undefined) {
      if (started) return;
      started = true;
      if (!request) {
        setStatus('unavailable');
        return;
      }

      try {
        // The callback never settles while this document is alive. React unmounts,
        // including development remounts, cannot release an active SQLite worker.
        Promise.resolve(
          request(async () => {
            setStatus('owned');
            return new Promise<never>(() => {});
          }),
        ).then(
          () => setStatus('failed'),
          () => setStatus('failed'),
        );
      } catch {
        setStatus('failed');
      }
    },
  };
}

export type StorageOwnershipController = ReturnType<typeof createStorageOwnershipController>;

const controllerKey = Symbol.for('planora.webSqliteStorageOwnership.v1');
const lockName = 'planora.webSqliteStorage.v1';

export function getWebStorageOwnershipController(): StorageOwnershipController {
  const registry = window as unknown as Record<symbol, StorageOwnershipController | undefined>;
  return (registry[controllerKey] ??= createStorageOwnershipController());
}

export function requestWebStorageLock(hold: () => Promise<never>): Promise<unknown> {
  return navigator.locks.request(lockName, { mode: 'exclusive' }, hold);
}

export function webStorageLockAvailable(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function';
}
