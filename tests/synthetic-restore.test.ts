import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  BACKUP_DATASETS,
  BACKUP_DATASET_NAMES,
  createBackupPayload,
  encodeBackup,
  verifyBackupDocument,
  type BackupRows,
} from '../src/storage/backup-format';
import { readBackupSnapshot } from '../src/storage/backup-export';
import { validateBackupForRestore } from '../src/storage/backup-validate';
import { createBackupAdmissionController } from '../src/storage/backup-admission';
import { createFeatureDatabaseCoordinator } from '../src/storage/feature-database';
import { migrateFeatureDatabase } from '../src/storage/feature-database-schema';
import {
  createRecoveryService,
  digestBackupRows,
  readRecoveryRecord,
} from '../src/storage/restore-recovery';
import { createSyntheticRestore } from '../verification/phase6c2c1/synthetic-restore';

jest.mock('expo-crypto', () => {
  const { createHash: hash } = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: async (_algorithm: string, input: Uint8Array) => {
      const bytes = hash('sha256').update(input).digest();
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const common = { createdAtUtcMs: '1', modifiedAtUtcMs: '2', revision: '2' };
function rows(prefix: string): BackupRows {
  return {
    calendarAppointments: [
      {
        id: id(1),
        title: `${prefix} appointment`,
        description: 'Exact details',
        profileKey: 'work',
        timeZoneId: 'Europe/Berlin',
        startLocalDate: '2026-11-22',
        startLocalTime: '09:00',
        startOffsetSeconds: '3600',
        startUtcMs: '9007199254740993',
        endLocalDate: '2026-11-22',
        endLocalTime: '10:00',
        endOffsetSeconds: '3600',
        endUtcMs: '9007199254740994',
        ...common,
        deletedAtUtcMs: '2',
      },
    ],
    notesNotebooks: [
      { id: id(2), title: `${prefix} notebook`, position: '1', ...common, deletedAtUtcMs: null },
    ],
    notesSections: [
      {
        id: id(3),
        notebookId: id(2),
        title: `${prefix} section`,
        position: '2',
        ...common,
        deletedAtUtcMs: null,
      },
    ],
    notesPages: [
      {
        id: id(4),
        sectionId: id(3),
        title: `${prefix} page`,
        contentText: `${prefix} notes 😀\nSecond line`,
        position: '3',
        ...common,
        deletedAtUtcMs: null,
      },
    ],
    tasksItems: [
      {
        id: 'historical-task-id',
        title: `${prefix} task`,
        description: 'Stored task',
        profileKey: 'personal',
        dueLocalDate: '2024-02-29',
        priority: '2',
        completedAtUtcMs: '2',
        sortOrder: '9007199254740991',
        ...common,
        deletedAtUtcMs: null,
      },
    ],
  };
}

function adapter(db: DatabaseSync) {
  let inTransaction = false;
  return {
    getFirstAsync: async <T>(sql: string) => (db.prepare(sql).get() as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string) => db.prepare(sql).all() as T[],
    getEachAsync: async function* <T>(sql: string) {
      for (const row of db.prepare(sql).iterate()) yield row as T;
    },
    runAsync: async (sql: string, ...args: unknown[]) => db.prepare(sql).run(...(args as [])),
    execAsync: async (sql: string) => db.exec(sql),
    isInTransactionAsync: async () => inTransaction,
    closeAsync: async () => undefined,
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN IMMEDIATE');
      inTransaction = true;
      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        inTransaction = false;
      }
    },
  };
}
function insertRows(db: DatabaseSync, dataset: BackupRows) {
  for (const name of BACKUP_DATASET_NAMES) {
    const { table, columns } = BACKUP_DATASETS[name];
    const sql = `INSERT INTO ${table} (${columns.map(([column]) => column).join(', ')}) VALUES (${columns.map(([, , kind]) => (kind === 'integer' ? 'CAST(? AS INTEGER)' : '?')).join(', ')})`;
    for (const row of dataset[name])
      db.prepare(sql).run(...(columns.map(([, key]) => row[key]) as []));
  }
}

async function harness() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const port = adapter(db);
  await migrateFeatureDatabase(port as never);
  insertRows(db, rows('Original'));
  const directory = mkdtempSync(join(tmpdir(), 'planora-synthetic-restore-'));
  const artifactPath = join(directory, 'before.json');
  const admission = createBackupAdmissionController();
  const coordinator = createFeatureDatabaseCoordinator(
    async () => port as unknown as SQLiteDatabase,
  );
  let setting: string | null = 'modern-minimal';
  let owned = true;
  let hidden = false;
  let fresh = 0;
  let artifactFailure = false;
  let artifactCorruption = false;
  let settingsFailure = false;
  let settingsReadbackMismatch = false;
  let checkpoint: string | null = null;
  let crashAt: string | null = null;
  let cancelAt: string | null = null;
  let cancelController: AbortController | null = null;
  let observer: ((point: string) => Promise<void>) | null = null;
  let nextId = 100;
  const listener = new Set<() => void>();
  const owner = {
    isOwned: () => owned,
    subscribe(callback: () => void) {
      listener.add(callback);
      return () => listener.delete(callback);
    },
  };
  let flushed = 0;
  admission.registerNotes({
    freezeEdits: () => undefined,
    flushAndVerify: async () => {
      flushed++;
    },
    resumeEdits: () => undefined,
  });
  const runFeature = <T>(operation: (database: typeof port) => Promise<T>) =>
    coordinator.run(operation as never);
  const readSettings = async () =>
    settingsReadbackMismatch && setting === 'digital-workspace' ? 'elegant-planner' : setting;
  const writeSettings = async (state: { value: string | null }) => {
    if (settingsFailure) throw new Error('Injected Settings failure');
    setting = state.value;
  };
  const restore = createSyntheticRestore({
    admission,
    runFeature: runFeature as never,
    readSettings,
    writeSettings,
    owner,
    artifact: {
      preserveAndReadBack: async (bytes) => {
        if (artifactFailure) throw new Error('Injected artifact failure');
        writeFileSync(artifactPath, bytes);
        const readback = new Uint8Array(readFileSync(artifactPath));
        if (artifactCorruption) readback[0] = 0;
        return readback;
      },
    },
    hideApplication: async () => {
      hidden = true;
    },
    showFreshApplication: async () => {
      hidden = false;
      fresh++;
    },
    newOperationId: () => id(nextId++),
    now: () => 100,
    checkpoint: async (point) => {
      if (point === cancelAt) cancelController?.abort();
      if (observer) await observer(point);
      if (point === crashAt) {
        owned = false;
        listener.forEach((notify) => notify());
        throw new Error(`Injected owner loss at ${point}`);
      }
      if (point === checkpoint) throw new Error(`Injected ${point}`);
    },
  });
  const startupRecover = createRecoveryService({
    runFeature: runFeature as never,
    readSettings,
    writeSettings,
    assertOwner: () => {
      if (!owned) throw new Error('Not owner');
    },
    now: () => 110,
  });
  const dispose = () => {
    db.close();
    const actual = realpathSync(directory);
    if (!actual.startsWith(realpathSync(tmpdir()) + sep)) throw new Error('Unsafe cleanup path');
    rmSync(actual, { recursive: true, force: true });
  };
  return {
    db,
    port,
    restore,
    startupRecover,
    owner,
    admission,
    artifactPath,
    dispose,
    setting: () => setting,
    setSetting: (value: string | null) => {
      setting = value;
    },
    setArtifactFailure: () => {
      artifactFailure = true;
    },
    setArtifactCorruption: () => {
      artifactCorruption = true;
    },
    setSettingsFailure: (value: boolean) => {
      settingsFailure = value;
    },
    setSettingsReadbackMismatch: (value: boolean) => {
      settingsReadbackMismatch = value;
    },
    setCancelAt: (point: string, controller: AbortController) => {
      cancelAt = point;
      cancelController = controller;
    },
    clearCancellation: () => {
      cancelAt = null;
      cancelController = null;
    },
    setObserver: (callback: (point: string) => Promise<void>) => {
      observer = callback;
    },
    setCheckpoint: (value: string) => {
      checkpoint = value;
    },
    setCrash: (value: string) => {
      crashAt = value;
    },
    regainOwner: () => {
      owned = true;
      listener.forEach((notify) => notify());
    },
    hidden: () => hidden,
    fresh: () => fresh,
    flushed: () => flushed,
  };
}

describe('test-only synthetic atomic restore', () => {
  it.each([3, 4] as const)(
    'restores source-schema %i with all five datasets and verified independent backup',
    async (version) => {
      const h = await harness();
      try {
        const target = rows('Target');
        target.notesPages[0]!.deletedAtUtcMs = '2';
        target.tasksItems[0]!.id = 'target-task-id';
        const bytes = await encodeBackup(
          createBackupPayload(target, 'digital-workspace', 42, version),
        );
        const result = await h.restore(bytes);
        expect(result.phase).toBe('FINALIZED');
        expect((await readBackupSnapshot(h.port as never)).rows).toEqual(target);
        expect(h.setting()).toBe('digital-workspace');
        expect((await readRecoveryRecord(h.port as never))?.phase).toBe('FINALIZED');
        const currentBackup = new Uint8Array(readFileSync(h.artifactPath));
        expect((await validateBackupForRestore(currentBackup)).sourceSchemaVersion).toBe(4);
        const originalPayload = await verifyBackupDocument(currentBackup);
        expect(result.originalRowsSha256).toBe(await digestBackupRows(originalPayload.datasets));
        expect(result.targetRowsSha256).toBe(await digestBackupRows(target));
        expect(result.originalRowsSha256).not.toBe(result.targetRowsSha256);
        expect(createHash('sha256').update(currentBackup).digest('hex').length).toBe(64);
        expect(new TextDecoder().decode(currentBackup)).not.toContain('restore_recovery');
        expect(h.flushed()).toBe(1);
        expect(h.fresh()).toBe(1);
        expect(h.hidden()).toBe(false);
        expect(h.admission.getPhase()).toBe('idle');
      } finally {
        h.dispose();
      }
    },
  );

  it('does not prepare or change data when artifact readback fails', async () => {
    const h = await harness();
    try {
      h.setArtifactFailure();
      const before = await readBackupSnapshot(h.port as never);
      const bytes = await encodeBackup(createBackupPayload(rows('Target'), null, 42, 4));
      await expect(h.restore(bytes)).rejects.toThrow('artifact failure');
      expect(await readBackupSnapshot(h.port as never)).toEqual(before);
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.setting()).toBe('modern-minimal');
      expect(h.admission.getPhase()).toBe('idle');
    } finally {
      h.dispose();
    }
  });

  it('rejects a corrupted independently stored backup before PREPARED', async () => {
    const h = await harness();
    try {
      h.setArtifactCorruption();
      const before = await readBackupSnapshot(h.port as never);
      const bytes = await encodeBackup(createBackupPayload(rows('Target'), null, 42, 3));
      await expect(h.restore(bytes)).rejects.toThrow('artifact readback mismatch');
      expect(await readBackupSnapshot(h.port as never)).toEqual(before);
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.admission.getPhase()).toBe('idle');
    } finally {
      h.dispose();
    }
  });

  it.each([
    ['beforePrepared', 'Original', 'modern-minimal', null],
    ['afterPrepared', 'Original', 'modern-minimal', 'ABORTED'],
    ['afterSettings', 'Original', 'modern-minimal', 'ABORTED'],
    ['duringReplacement', 'Original', 'modern-minimal', 'ABORTED'],
    ['beforeReceipt', 'Original', 'modern-minimal', 'ABORTED'],
    ['afterReceiptBeforeCommit', 'Original', 'modern-minimal', 'ABORTED'],
    ['afterCommitted', 'Target', 'digital-workspace', 'FINALIZED'],
    ['duringFinalization', 'Target', 'digital-workspace', 'FINALIZED'],
    ['afterFinalized', 'Target', 'digital-workspace', 'FINALIZED'],
  ] as const)(
    'handles controlled %s interruption without partial success',
    async (point, title, design, phase) => {
      const h = await harness();
      try {
        h.setCheckpoint(point);
        const bytes = await encodeBackup(
          createBackupPayload(rows('Target'), 'digital-workspace', 42, 4),
        );
        await expect(h.restore(bytes)).rejects.toThrow(`Injected ${point}`);
        expect((await readBackupSnapshot(h.port as never)).rows.tasksItems[0]?.title).toBe(
          `${title} task`,
        );
        expect(h.setting()).toBe(design);
        expect((await readRecoveryRecord(h.port as never))?.phase ?? null).toBe(phase);
        expect(h.admission.getPhase()).toBe('idle');
        expect(await h.startupRecover()).toBe(phase);
      } finally {
        h.dispose();
      }
    },
  );

  it.each([
    'afterPrepared',
    'afterSettings',
    'afterReceiptBeforeCommit',
    'afterCommitted',
  ] as const)('recovers after simulated owner loss at %s on a new startup', async (point) => {
    const h = await harness();
    try {
      h.setCrash(point);
      const bytes = await encodeBackup(
        createBackupPayload(rows('Target'), 'digital-workspace', 42, 4),
      );
      await expect(h.restore(bytes)).rejects.toThrow('owner loss');
      expect(h.hidden()).toBe(true);
      expect(h.admission.getPhase()).toBe('frozen');
      h.regainOwner();
      const expected = point === 'afterCommitted' ? 'FINALIZED' : 'ABORTED';
      expect(await h.startupRecover()).toBe(expected);
      expect((await readRecoveryRecord(h.port as never))?.phase).toBe(expected);
      expect(await h.startupRecover()).toBe(expected);
    } finally {
      h.dispose();
    }
  });

  it('rejects invalid input, cancellation, and failed Settings before replacement', async () => {
    const h = await harness();
    try {
      await expect(h.restore(new TextEncoder().encode('{'))).rejects.toThrow();
      const bytes = await encodeBackup(
        createBackupPayload(rows('Target'), 'digital-workspace', 42, 4),
      );
      const abort = new AbortController();
      abort.abort();
      await expect(h.restore(bytes, abort.signal)).rejects.toThrow('cancelled');
      h.setSettingsFailure(true);
      await expect(h.restore(bytes)).rejects.toThrow('Settings failure');
      expect((await readRecoveryRecord(h.port as never))?.phase).toBe('PREPARED');
      expect(h.hidden()).toBe(true);
      expect(h.admission.getPhase()).toBe('frozen');
      h.setSettingsFailure(false);
      expect(await h.startupRecover()).toBe('ABORTED');
    } finally {
      h.dispose();
    }
  });

  it('cancels after PREPARED and verifies Settings readback before any replacement', async () => {
    const h = await harness();
    try {
      const bytes = await encodeBackup(
        createBackupPayload(rows('Target'), 'digital-workspace', 42, 4),
      );
      const abort = new AbortController();
      h.setCancelAt('afterPrepared', abort);
      await expect(h.restore(bytes, abort.signal)).rejects.toThrow('cancelled');
      expect((await readRecoveryRecord(h.port as never))?.phase).toBe('ABORTED');
      expect((await readBackupSnapshot(h.port as never)).rows).toEqual(rows('Original'));
      h.clearCancellation();
      h.setSettingsReadbackMismatch(true);
      await expect(h.restore(bytes)).rejects.toThrow('readback mismatch');
      expect((await readRecoveryRecord(h.port as never))?.phase).toBe('ABORTED');
      expect(h.setting()).toBe('modern-minimal');
    } finally {
      h.dispose();
    }
  });

  it('rolls back a synthetic SQLite quota failure and blocks stale writes while frozen', async () => {
    const h = await harness();
    try {
      let checkedBarrier = false;
      h.setObserver(async (point) => {
        if (point !== 'afterSettings') return;
        expect(h.admission.isEditBlocked()).toBe(true);
        await expect(h.admission.admitFeature(async () => undefined)).rejects.toThrow(
          'Backup consistency',
        );
        await expect(h.admission.runSettingsWrite(async () => undefined)).rejects.toThrow(
          'Backup consistency',
        );
        checkedBarrier = true;
      });
      const originalRun = h.port.runAsync;
      h.port.runAsync = async (sql: string, ...args: unknown[]) => {
        if (sql.startsWith('INSERT INTO notes_pages'))
          throw new Error('SQLITE_FULL synthetic quota');
        return originalRun(sql, ...args);
      };
      const bytes = await encodeBackup(
        createBackupPayload(rows('Target'), 'digital-workspace', 42, 4),
      );
      await expect(h.restore(bytes)).rejects.toThrow('SQLITE_FULL');
      expect(checkedBarrier).toBe(true);
      expect((await readBackupSnapshot(h.port as never)).rows).toEqual(rows('Original'));
      expect((await readRecoveryRecord(h.port as never))?.phase).toBe('ABORTED');
      expect(h.setting()).toBe('modern-minimal');
      expect(h.admission.getPhase()).toBe('idle');
    } finally {
      h.dispose();
    }
  });
});
