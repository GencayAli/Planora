import type { SQLiteDatabase } from 'expo-sqlite';

import { createBackupAdmissionController } from '../src/storage/backup-admission';
import { createLiveMaintenanceController } from '../src/storage/live-maintenance';
import { leaseFeatureRunner, StaleOperationError } from '../src/storage/operation-epoch';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function fixture(
  options: {
    flush?: () => Promise<void>;
    hide?: () => Promise<void>;
    exclusive?: () => Promise<string>;
    verify?: () => Promise<void>;
    invalidate?: () => void;
  } = {},
) {
  const admission = createBackupAdmissionController();
  const events: string[] = [];
  let owned = true;
  const ownerListeners = new Set<() => void>();
  const participant = {
    freezeEdits: () => events.push('notes frozen'),
    flushAndVerify: async () => {
      events.push('notes flush');
      await options.flush?.();
    },
    resumeEdits: () => events.push('notes resumed'),
  };
  const unregister = admission.registerNotes(participant);
  const feature = {
    runForConsistency: async <T>(operation: (db: SQLiteDatabase) => Promise<T>) => {
      events.push('fifo');
      return operation({} as SQLiteDatabase);
    },
  };
  const controller = createLiveMaintenanceController({
    admission,
    feature,
    owner: {
      isOwned: () => owned,
      subscribe(listener: () => void) {
        ownerListeners.add(listener);
        return () => ownerListeners.delete(listener);
      },
    },
    hide: async () => {
      events.push('hidden');
      await options.hide?.();
    },
    invalidateNotes: () => {
      events.push('notes invalidated');
      options.invalidate?.();
    },
  });
  return {
    admission,
    controller,
    events,
    unregister,
    loseOwner() {
      owned = false;
      ownerListeners.forEach((listener) => listener());
    },
    operation: async () => {
      events.push('exclusive');
      return (await options.exclusive?.()) ?? 'verified';
    },
    verify: async () => {
      events.push('verified');
      await options.verify?.();
    },
  };
}

it('closes admission, drains Notes and Settings, hides routes before FIFO, and retires old leases', async () => {
  const flush = deferred<void>();
  const hide = deferred<void>();
  const settings = deferred<void>();
  const f = fixture({ flush: () => flush.promise, hide: () => hide.promise });
  const pending = f.admission.runSettingsWrite(() => settings.promise);
  const old = f.controller.epoch.lease();
  const run = f.controller.run(f.operation, f.verify);
  expect(f.controller.getSnapshot().phase).toBe('quiescing');
  expect(() => old.assertCurrent()).toThrow(StaleOperationError);
  expect(f.admission.getPhase()).toBe('quiescing');
  expect(() => f.controller.epoch.lease()).toThrow(StaleOperationError);
  await expect(f.admission.admitFeature(async () => 'late')).rejects.toThrow();
  await expect(f.admission.runSettingsWrite(async () => undefined)).rejects.toThrow();
  flush.resolve();
  await Promise.resolve();
  // The pre-existing Settings queue is drained by the barrier; new writes are refused.
  settings.resolve();
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(f.controller.getSnapshot().phase).toBe('hidden');
  expect(f.events).not.toContain('fifo');
  hide.resolve();
  await expect(run).resolves.toBe('verified');
  expect(f.events.indexOf('hidden')).toBeLessThan(f.events.indexOf('fifo'));
  expect(f.events.indexOf('exclusive')).toBeLessThan(f.events.indexOf('verified'));
  expect(f.events.indexOf('fifo')).toBeLessThan(f.events.indexOf('notes invalidated'));
  expect(f.controller.getSnapshot().phase).toBe('normal');
  expect(f.controller.getSnapshot().generation).toBeGreaterThan(0);
  expect(() => old.assertCurrent()).toThrow(StaleOperationError);
  expect(() => f.controller.epoch.lease().assertCurrent()).not.toThrow();
  f.unregister();
});

it('keeps the original view available and retains Notes when entry flush fails', async () => {
  const f = fixture({
    flush: async () => {
      throw new Error('unsaved draft');
    },
  });
  const old = f.controller.epoch.lease();
  await expect(f.controller.run(f.operation, f.verify)).rejects.toThrow('unsaved draft');
  expect(f.controller.getSnapshot().phase).toBe('normal');
  expect(f.admission.getPhase()).toBe('idle');
  expect(f.events).not.toContain('hidden');
  expect(f.events).not.toContain('fifo');
  expect(() => old.assertCurrent()).not.toThrow();
  f.unregister();
});

it('remounts a fresh generation after a pre-execution hide failure', async () => {
  const f = fixture({
    hide: async () => {
      throw new Error('hide acknowledgement failed');
    },
  });
  const old = f.controller.epoch.lease();
  await expect(f.controller.run(f.operation, f.verify)).rejects.toThrow('hide acknowledgement');
  expect(f.controller.getSnapshot().phase).toBe('normal');
  expect(f.admission.getPhase()).toBe('idle');
  expect(f.events).not.toContain('fifo');
  expect(() => old.assertCurrent()).toThrow(StaleOperationError);
  expect(() => f.controller.epoch.lease().assertCurrent()).not.toThrow();
  f.unregister();
});

it('drains a failed prior Settings write and aborts before exclusive maintenance', async () => {
  const f = fixture();
  await expect(
    f.admission.runSettingsWrite(async () => {
      throw new Error('synthetic Settings failure');
    }),
  ).rejects.toThrow('synthetic Settings failure');
  await expect(f.controller.run(f.operation, f.verify)).rejects.toThrow('Settings write failed');
  expect(f.controller.getSnapshot().phase).toBe('normal');
  expect(f.events).not.toContain('fifo');
  f.unregister();
});

it('waits for an admitted Notes flush before honoring entry cancellation', async () => {
  const flushing = deferred<void>();
  const f = fixture({ flush: () => flushing.promise });
  const cancellation = new AbortController();
  const run = f.controller.run(f.operation, f.verify, cancellation.signal);
  cancellation.abort();
  expect(f.admission.getPhase()).toBe('quiescing');
  flushing.resolve();
  await expect(run).rejects.toThrow('Maintenance cancelled');
  expect(f.controller.getSnapshot().phase).toBe('normal');
  expect(f.admission.getPhase()).toBe('idle');
  expect(f.events).not.toContain('fifo');
  f.unregister();
});

it('blocks access after an uncertain exclusive failure or invalidation failure', async () => {
  for (const options of [
    {
      exclusive: async () => {
        throw new Error('uncertain operation');
      },
    },
    {
      invalidate: () => {
        throw new Error('invalidation failed');
      },
    },
    {
      verify: async () => {
        throw new Error('verification failed');
      },
    },
  ]) {
    const f = fixture(options);
    await expect(f.controller.run(f.operation, f.verify)).rejects.toThrow();
    expect(f.controller.getSnapshot().phase).toBe('blocked');
    expect(f.admission.getPhase()).toBe('frozen');
    expect(() => f.controller.epoch.lease()).toThrow(StaleOperationError);
    f.unregister();
  }
});

it('remounts after an exclusive failure only when recovery attests a verified terminal pair', async () => {
  const f = fixture({
    exclusive: async () => {
      throw new Error('synthetic restore rejected');
    },
  });
  await expect(
    f.controller.run(f.operation, f.verify, undefined, async () => {
      f.events.push('terminal pair verified');
    }),
  ).rejects.toThrow('synthetic restore rejected');
  expect(f.events.indexOf('exclusive')).toBeLessThan(f.events.indexOf('terminal pair verified'));
  expect(f.events.indexOf('terminal pair verified')).toBeLessThan(
    f.events.indexOf('notes invalidated'),
  );
  expect(f.controller.getSnapshot().phase).toBe('normal');
  expect(f.admission.getPhase()).toBe('idle');
  f.unregister();
});

it('blocks on ownership loss and rejects a delayed old feature command after release', async () => {
  const gate = deferred<void>();
  const f = fixture({ hide: () => gate.promise });
  const old = f.controller.epoch.lease();
  const fakeRunner = {
    run: async <T>(operation: (db: SQLiteDatabase) => Promise<T>) =>
      operation({} as SQLiteDatabase),
  };
  const leased = leaseFeatureRunner(fakeRunner, old);
  const run = f.controller.run(f.operation, f.verify);
  await Promise.resolve();
  await Promise.resolve();
  f.loseOwner();
  await expect(run).rejects.toThrow('ownership lost');
  expect(f.controller.getSnapshot().phase).toBe('blocked');
  expect(() => leased.run(async () => 'late')).toThrow(StaleOperationError);
  f.unregister();
});

it('keeps routes blocked when maintenance release fails', async () => {
  const base = createBackupAdmissionController();
  base.registerNotes({
    freezeEdits: () => undefined,
    flushAndVerify: async () => undefined,
    resumeEdits: () => undefined,
  });
  const controller = createLiveMaintenanceController({
    admission: {
      begin: () => {
        const hold = base.begin();
        return {
          ...hold,
          release: () => {
            throw new Error('release failed');
          },
        };
      },
      drainSettings: () => base.drainSettings(),
    },
    feature: {
      runForConsistency: async <T>(operation: (db: SQLiteDatabase) => Promise<T>) =>
        operation({} as SQLiteDatabase),
    },
    owner: { isOwned: () => true, subscribe: () => () => undefined },
    hide: async () => undefined,
    invalidateNotes: () => undefined,
  });
  await expect(
    controller.run(
      async () => 'done',
      async () => undefined,
    ),
  ).rejects.toThrow('release failed');
  expect(controller.getSnapshot().phase).toBe('blocked');
  expect(base.getPhase()).toBe('frozen');
});
