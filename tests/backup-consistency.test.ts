import type { SQLiteDatabase } from 'expo-sqlite';

import {
  BackupBusyError,
  createBackupAdmissionController,
  type NotesConsistencyParticipant,
} from '../src/storage/backup-admission';
import { createBackupConsistencyCoordinator } from '../src/storage/backup-consistency';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function setup(flush?: NotesConsistencyParticipant['flushAndVerify']) {
  const events: string[] = [];
  const admission = createBackupAdmissionController();
  let owned = true;
  let setting = 'modern-minimal';
  const listeners = new Set<() => void>();
  const db = {
    withTransactionAsync: async (task: () => Promise<void>) => {
      events.push('begin');
      try {
        await task();
        events.push('commit');
      } catch (error) {
        events.push('rollback');
        throw error;
      }
    },
  } as SQLiteDatabase;
  const feature = {
    runForConsistency: <T>(operation: (database: SQLiteDatabase) => Promise<T>) => operation(db),
  };
  const coordinator = createBackupConsistencyCoordinator({
    admission,
    feature,
    readSettings: async () => {
      events.push('settings read');
      return setting;
    },
    owner: {
      isOwned: () => owned,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  });
  const participant: NotesConsistencyParticipant = {
    freezeEdits: () => events.push('notes frozen'),
    flushAndVerify:
      flush ??
      (async () => {
        events.push('notes flushed');
      }),
    resumeEdits: () => events.push('notes resumed'),
  };
  const unregister = admission.registerNotes(participant);
  return {
    admission,
    coordinator,
    events,
    unregister,
    setSetting: (value: string) => {
      setting = value;
    },
    loseOwnership: () => {
      owned = false;
      listeners.forEach((listener) => listener());
    },
  };
}

it('flushes Notes, drains Settings, and enters one transaction before snapshot eligibility', async () => {
  const h = setup();
  const result = await h.coordinator.withConsistentRead(async (_db, design) => {
    h.events.push(`snapshot ${design}`);
    expect(h.admission.getPhase()).toBe('frozen');
    await expect(h.admission.admitFeature(async () => undefined)).rejects.toBeInstanceOf(
      BackupBusyError,
    );
    return design;
  });
  expect(result).toBe('modern-minimal');
  expect(h.events).toEqual([
    'notes frozen',
    'notes flushed',
    'settings read',
    'begin',
    'snapshot modern-minimal',
    'commit',
    'notes resumed',
  ]);
  expect(h.admission.getPhase()).toBe('idle');
  h.unregister();
});

it('does not admit a stale Settings write across the snapshot boundary', async () => {
  const h = setup();
  const pending = deferred<void>();
  const firstWrite = h.admission.runSettingsWrite(() => pending.promise);
  const reading = h.coordinator.withConsistentRead(async (_db, design) => {
    expect(design).toBe('elegant-planner');
    return design;
  });
  await Promise.resolve();
  expect(h.admission.getPhase()).toBe('quiescing');
  await expect(
    h.admission.runSettingsWrite(async () => h.setSetting('digital-workspace')),
  ).rejects.toBeInstanceOf(BackupBusyError);
  h.setSetting('elegant-planner');
  pending.resolve();
  await firstWrite;
  expect(await reading).toBe('elegant-planner');
  expect(h.admission.getPhase()).toBe('idle');
  await h.admission.runSettingsWrite(async () => h.setSetting('digital-workspace'));
  expect(await h.coordinator.withConsistentRead(async (_db, value) => value)).toBe(
    'digital-workspace',
  );
  h.unregister();
});

it.each([
  ['failed Notes flush', async () => Promise.reject(new Error('notes conflict'))],
  ['revision conflict', async () => Promise.reject(new Error('revision conflict'))],
] as const)('releases the barrier after %s', async (_label, flush) => {
  const h = setup(flush);
  await expect(h.coordinator.withConsistentRead(async () => true)).rejects.toThrow('conflict');
  expect(h.events).not.toContain('begin');
  expect(h.admission.getPhase()).toBe('idle');
  h.unregister();
});

it('releases after Settings failure, SQLite failure, and unexpected callback error', async () => {
  const h = setup();
  await expect(
    h.admission.runSettingsWrite(async () => {
      throw new Error('Settings failed');
    }),
  ).rejects.toThrow('Settings failed');
  await expect(h.coordinator.withConsistentRead(async () => true)).rejects.toThrow(
    'Settings write failed',
  );
  expect(h.admission.getPhase()).toBe('idle');
  await h.admission.runSettingsWrite(async () => h.setSetting('modern-minimal'));
  await expect(
    h.coordinator.withConsistentRead(async () => {
      throw new Error('SQLite failed');
    }),
  ).rejects.toThrow('SQLite failed');
  expect(h.events).toContain('rollback');
  expect(h.admission.getPhase()).toBe('idle');
  expect(await h.coordinator.withConsistentRead(async () => 3)).toBe(3);
  h.unregister();
});

it('waits for an in-flight flush before releasing on cancellation or ownership loss', async () => {
  const pending = deferred<void>();
  const h = setup(() => pending.promise);
  const cancel = new AbortController();
  const reading = h.coordinator.withConsistentRead(async () => true, cancel.signal);
  cancel.abort();
  await Promise.resolve();
  expect(h.admission.getPhase()).toBe('quiescing');
  pending.resolve();
  await expect(reading).rejects.toThrow('cancelled');
  expect(h.admission.getPhase()).toBe('idle');
  const other = h.coordinator.withConsistentRead(async () => true);
  h.loseOwnership();
  await expect(other).rejects.toThrow();
  expect(h.admission.getPhase()).toBe('idle');
  h.unregister();
});

it('fails if a Notes participant changes during quiescence and never leaves the gate locked', async () => {
  const pending = deferred<void>();
  const h = setup(() => pending.promise);
  const reading = h.coordinator.withConsistentRead(async () => true);
  h.unregister();
  pending.resolve();
  await expect(reading).rejects.toThrow('registration changed');
  expect(h.admission.getPhase()).toBe('idle');
});
