import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  createBackupAdmissionController,
  type NotesConsistencyParticipant,
} from '../src/storage/backup-admission';
import { SqliteAppointmentRepository } from '../src/features/calendar/infrastructure/sqlite-appointment-repository';
import { SqliteNotesRepository } from '../src/features/notes/infrastructure/sqlite-notes-repository';
import {
  createNotesDraftCoordinator,
  StaleNotesOperationError,
} from '../src/features/notes/application/notes-draft-coordinator';
import { createDesignPreferences } from '../src/features/settings/application/design-preferences';
import { SqliteTaskRepository } from '../src/features/tasks/infrastructure/sqlite-task-repository';
import { createBackupConsistencyCoordinator } from '../src/storage/backup-consistency';
import { createBackupPayload, encodeBackup, type BackupRows } from '../src/storage/backup-format';
import { readBackupSnapshot } from '../src/storage/backup-export';
import { createFeatureDatabaseCoordinator } from '../src/storage/feature-database';
import { migrateFeatureDatabase } from '../src/storage/feature-database-schema';
import { createLiveMaintenanceController } from '../src/storage/live-maintenance';
import { leaseFeatureRunner, StaleOperationError } from '../src/storage/operation-epoch';
import { createPreRestoreHandoff } from '../src/storage/pre-restore-handoff';
import { readRecoveryRecord, digestBackupRows } from '../src/storage/restore-recovery';
import { readSelectedWebBackup } from '../src/storage/web-backup-file';
import { createAtomicRestoreBridge } from '../verification/phase6c2c2c/atomic-restore-bridge';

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

const empty: BackupRows = {
  calendarAppointments: [],
  notesNotebooks: [],
  notesSections: [],
  notesPages: [],
  tasksItems: [],
};
const targetRows: BackupRows = {
  ...empty,
  tasksItems: [
    {
      id: 'synthetic-task',
      title: 'Recovered task',
      description: '',
      profileKey: 'work',
      dueLocalDate: null,
      priority: '1',
      completedAtUtcMs: null,
      sortOrder: '0',
      createdAtUtcMs: '1',
      modifiedAtUtcMs: '1',
      revision: '1',
      deletedAtUtcMs: null,
    },
  ],
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function file(bytes: Uint8Array) {
  return { size: bytes.length, arrayBuffer: async () => bytes.slice().buffer };
}

function adapter(database: DatabaseSync) {
  let transaction = false;
  return {
    getFirstAsync: async <T>(sql: string, ...values: unknown[]) =>
      (database.prepare(sql).get(...(values as [])) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, ...values: unknown[]) =>
      database.prepare(sql).all(...(values as [])) as T[],
    getEachAsync: async function* <T>(sql: string) {
      for (const row of database.prepare(sql).iterate()) yield row as T;
    },
    runAsync: async (sql: string, ...values: unknown[]) =>
      database.prepare(sql).run(...(values as [])),
    execAsync: async (sql: string) => database.exec(sql),
    closeAsync: async () => undefined,
    isInTransactionAsync: async () => transaction,
    withTransactionAsync: async (task: () => Promise<void>) => {
      database.exec('BEGIN IMMEDIATE');
      transaction = true;
      try {
        await task();
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      } finally {
        transaction = false;
      }
    },
  };
}

async function setup(
  checkpoint?: (point: string) => Promise<void>,
  integrated = false,
  seedNotes = false,
  storageCheckpoint?: (point: 'settingsPersisted' | 'recoveryReadback') => Promise<void>,
) {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  const port = adapter(database);
  await migrateFeatureDatabase(port as never);
  if (seedNotes)
    database.exec(`
      INSERT INTO notes_notebooks VALUES ('123e4567-e89b-42d3-a456-426614174000','Book',0,1,1,1,NULL);
      INSERT INTO notes_sections VALUES ('123e4567-e89b-42d3-a456-426614174001','123e4567-e89b-42d3-a456-426614174000','Section',0,1,1,1,NULL);
      INSERT INTO notes_pages VALUES ('123e4567-e89b-42d3-a456-426614174002','123e4567-e89b-42d3-a456-426614174001','Page','Before',0,1,1,1,NULL);
    `);
  const coordinator = createFeatureDatabaseCoordinator(
    async () => port as unknown as SQLiteDatabase,
  );
  const admission = createBackupAdmissionController();
  let setting: string | null = 'elegant-planner';
  let owned = true;
  let hidden = false;
  let flushed = 0;
  let flushAction: () => Promise<void> = async () => undefined;
  let invalidateNotes: () => void = () => undefined;
  let now = 100;
  let lastCheckpoint: string | null = null;
  const listeners = new Set<() => void>();
  const owner = {
    isOwned: () => owned,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  let unregisterNotes = admission.registerNotes({
    freezeEdits: () => undefined,
    flushAndVerify: async () => {
      flushed++;
      await flushAction();
    },
    resumeEdits: () => undefined,
  });
  const consistency = createBackupConsistencyCoordinator({
    admission,
    feature: { runForConsistency: (operation) => coordinator.run(operation) },
    readSettings: async () => setting,
    owner,
  });
  const current = () =>
    consistency.withConsistentRead(async (db, design) => ({
      snapshot: await readBackupSnapshot(db),
      design,
    }));
  const handoff = await createPreRestoreHandoff({
    owner,
    exportCurrent: async () => {
      const { snapshot, design } = await current();
      return encodeBackup(
        createBackupPayload(snapshot.rows, design, now, snapshot.sourceSchemaVersion),
      );
    },
    currentIdentity: async () => {
      const { snapshot, design } = await current();
      return {
        sourceSchemaVersion: snapshot.sourceSchemaVersion,
        rowsSha256: await digestBackupRows(snapshot.rows),
        designPreference: { present: design !== null, value: design },
      };
    },
    requestDownload: () => undefined,
    readSelected: readSelectedWebBackup,
    newExportId: () => 'synthetic-export',
  }).begin();
  handoff.requestDelivery();
  const initialSnapshot = await coordinator.run((db) => readBackupSnapshot(db));
  const currentBytes = await encodeBackup(
    createBackupPayload(initialSnapshot.rows, setting, now, 4),
  );
  const protection = file(currentBytes);
  await handoff.verifyReselectedFile(protection);
  const targetBytes = await encodeBackup(
    createBackupPayload(targetRows, 'digital-workspace', now, 3),
  );
  const targetFile = file(targetBytes);
  const maintenance = integrated
    ? createLiveMaintenanceController({
        admission,
        feature: { runForConsistency: (operation) => coordinator.run(operation) },
        owner,
        hide: async () => {
          hidden = true;
        },
        invalidateNotes: () => invalidateNotes(),
      })
    : undefined;
  const bridge = createAtomicRestoreBridge({
    admission,
    readSelected: readSelectedWebBackup,
    newConfirmationId: () => 'synthetic-confirmation',
    maintenance,
    restore: {
      admission,
      owner,
      runFeature: (operation) => coordinator.run(operation as never),
      withExclusiveFeature: (operation) => coordinator.run(operation as never),
      readSettings: async () => {
        if (lastCheckpoint === 'duringFinalization') await storageCheckpoint?.('recoveryReadback');
        return setting;
      },
      writeSettings: async (state) => {
        setting = state.value;
        if (lastCheckpoint === 'afterPrepared') await storageCheckpoint?.('settingsPersisted');
      },
      artifact: { preserveAndReadBack: async (bytes) => bytes.slice() },
      hideApplication: async () => {
        hidden = true;
      },
      showFreshApplication: async () => {
        hidden = false;
      },
      newOperationId: () => '00000000-0000-4000-8000-000000000099',
      now: () => now,
      checkpoint: async (point) => {
        lastCheckpoint = point;
        await checkpoint?.(point);
      },
    },
  });
  const session = await bridge.prepare(handoff, protection, targetFile);
  const accept = () =>
    session.review(async (disclosure, confirm) => {
      expect(disclosure).toContain('replace all current Calendar, Notes, and Tasks data');
      confirm();
    });
  return {
    database,
    port,
    coordinator,
    admission,
    session,
    protection,
    targetFile,
    maintenance,
    accept,
    get setting() {
      return setting;
    },
    get hidden() {
      return hidden;
    },
    get flushed() {
      return flushed;
    },
    get now() {
      return now;
    },
    advance(ms: number) {
      now += ms;
    },
    loseOwner() {
      owned = false;
      listeners.forEach((listener) => listener());
    },
    setSetting(value: string) {
      setting = value;
    },
    setFlushAction(action: () => Promise<void>) {
      flushAction = action;
    },
    setInvalidateNotes(action: () => void) {
      invalidateNotes = action;
    },
    replaceNotesParticipant(participant: NotesConsistencyParticipant) {
      unregisterNotes();
      unregisterNotes = admission.registerNotes(participant);
    },
    close() {
      unregisterNotes();
      handoff.dispose();
      database.close();
    },
  };
}

async function attachRealRootDraft(h: Awaited<ReturnType<typeof setup>>) {
  const repository = new SqliteNotesRepository({
    run: <T>(operation: (db: SQLiteDatabase) => Promise<T>) =>
      h.admission.admitFeature(() => h.coordinator.run(operation)),
  });
  const page = await repository.getPage('123e4567-e89b-42d3-a456-426614174002');
  if (!page) throw new Error('Seeded Notes page missing');
  const draft = createNotesDraftCoordinator(
    {
      repository,
      ids: { newId: () => '123e4567-e89b-42d3-a456-426614174099' },
      clock: { nowUtcMs: () => 3 },
    },
    h.admission,
    {
      now: () => 3,
      set: () => 1 as unknown as ReturnType<typeof setTimeout>,
      clear: () => undefined,
    },
  );
  h.replaceNotesParticipant(draft);
  h.setInvalidateNotes(() => draft.invalidateAfterMaintenance());
  const handle = draft.attachController();
  if (!draft.openPage(page, handle)) throw new Error('Could not open Notes draft');
  return { repository, draft, handle };
}

describe('atomic restore bridge with production admission and FIFO primitives', () => {
  it('rejects actual Calendar, Notes, Tasks, and Settings mutations at every engine checkpoint', async () => {
    let operations: [string, () => Promise<unknown>][] = [];
    const seen: string[] = [];
    const storageSeen: string[] = [];
    const invalidationChecks: Promise<void>[] = [];
    const flush = deferred();
    const flushFinished = deferred();
    const settings = deferred();
    const settingsStarted = deferred();
    let selectDesign!: ReturnType<typeof createDesignPreferences>['select'];
    let h!: Awaited<ReturnType<typeof setup>>;
    const assertStale = async () => {
      for (const [, operation] of operations)
        await expect(Promise.resolve().then(operation)).rejects.toThrow(StaleOperationError);
      await expect(selectDesign('modern-minimal')).rejects.toThrow(StaleOperationError);
      await expect(h.admission.runSettingsWrite(async () => undefined)).rejects.toThrow();
    };
    h = await setup(
      async (point) => {
        seen.push(point);
        await assertStale();
        if (point === 'beforePrepared') expect(h.session.record().validity).toBe('confirmed');
        if (
          point === 'afterConsumption' ||
          point === 'afterFinalValidation' ||
          point === 'afterPrepared'
        )
          expect(h.session.record().validity).toBe('consumed');
      },
      true,
      false,
      async (point) => {
        storageSeen.push(point);
        expect(h.maintenance!.getSnapshot().phase).toBe('executing');
        await assertStale();
      },
    );
    try {
      h.setFlushAction(async () => {
        await flush.promise;
        flushFinished.resolve();
      });
      const lease = h.maintenance!.epoch.lease();
      const settingsLease = h.maintenance!.epoch.lease();
      selectDesign = createDesignPreferences({
        read: async () => {
          settingsLease.assertCurrent();
          return h.setting;
        },
        write: (design) => {
          settingsLease.assertCurrent();
          return h.admission.runSettingsWrite(async () => h.setSetting(design));
        },
      }).select;
      const runner = leaseFeatureRunner(
        {
          run: <T>(operation: (db: SQLiteDatabase) => Promise<T>) =>
            h.admission.admitFeature(() => h.coordinator.run(operation)),
        },
        lease,
      );
      const calendar = new SqliteAppointmentRepository(runner);
      const notes = new SqliteNotesRepository(runner);
      const tasks = new SqliteTaskRepository(runner);
      const id = '123e4567-e89b-42d3-a456-426614174000';
      const other = '123e4567-e89b-42d3-a456-426614174001';
      const now = Date.UTC(2026, 10, 17, 8);
      const appointment = {
        id,
        title: 'Synthetic appointment',
        description: null,
        profileKey: 'work' as const,
        timeZoneId: 'Europe/Berlin',
        start: {
          localDate: '2026-11-17',
          localTime: '09:00',
          offsetSeconds: 3600,
          instantUtcMs: now,
        },
        end: {
          localDate: '2026-11-17',
          localTime: '10:00',
          offsetSeconds: 3600,
          instantUtcMs: now + 3600000,
        },
        createdAtUtcMs: now,
        modifiedAtUtcMs: now,
        revision: 1,
        deletedAtUtcMs: null,
      };
      const change = { id, expectedRevision: 1, nowUtcMs: now };
      const order = { expectedIds: [id], orderedIds: [id], nowUtcMs: now };
      operations = [
        ['Calendar create', () => calendar.create(appointment)],
        ['Calendar update', () => calendar.update({ ...appointment, revision: 2 }, 1)],
        ['Calendar delete', () => calendar.markDeleted(id, 1, now)],
        ['Notes create notebook', () => notes.createNotebook({ id, title: 'Book', nowUtcMs: now })],
        [
          'Notes create section',
          () =>
            notes.createSection({
              id: other,
              notebookId: id,
              title: 'Section',
              expectedNotebookRevision: 1,
              nowUtcMs: now,
            }),
        ],
        [
          'Notes create page',
          () =>
            notes.createPage({
              id: other,
              sectionId: id,
              title: 'Page',
              contentText: '',
              expectedSectionRevision: 1,
              nowUtcMs: now,
            }),
        ],
        ['Notes rename notebook', () => notes.renameNotebook({ ...change, title: 'Renamed' })],
        ['Notes rename section', () => notes.renameSection({ ...change, title: 'Renamed' })],
        ['Notes rename page', () => notes.renamePage({ ...change, title: 'Renamed' })],
        ['Notes reorder notebook', () => notes.reorderNotebooks(order)],
        [
          'Notes reorder section',
          () => notes.reorderSections({ ...order, parentId: other, expectedParentRevision: 1 }),
        ],
        [
          'Notes reorder page',
          () => notes.reorderPages({ ...order, parentId: other, expectedParentRevision: 1 }),
        ],
        [
          'Notes content update',
          () => notes.updatePageContent({ ...change, contentText: 'Edited' }),
        ],
        ['Notes delete notebook', () => notes.deleteNotebook(change)],
        ['Notes delete section', () => notes.deleteSection(change)],
        ['Notes delete page', () => notes.deletePage(change)],
        [
          'Tasks create',
          () =>
            tasks.create({
              id,
              title: 'Task',
              description: '',
              owner: 'work',
              dueLocalDate: null,
              priority: 0,
              completedAtUtcMs: null,
              createdAtUtcMs: now,
              modifiedAtUtcMs: now,
            }),
        ],
        ['Tasks update', () => tasks.update({ ...change, changes: { title: 'Edited' } })],
        ['Tasks complete', () => tasks.complete(change)],
        ['Tasks delete', () => tasks.markDeleted(change)],
      ];
      const unsubscribeInvalidation = h.maintenance!.subscribe(() => {
        if (h.maintenance!.getSnapshot().phase !== 'remounting') return;
        expect(h.maintenance!.epoch.getGeneration()).toBe(1);
        const checks = operations.map(([, operation]) =>
          expect(Promise.resolve().then(operation)).rejects.toThrow(StaleOperationError),
        );
        checks.push(expect(selectDesign('modern-minimal')).rejects.toThrow(StaleOperationError));
        checks.push(expect(h.admission.runSettingsWrite(async () => undefined)).rejects.toThrow());
        invalidationChecks.push(Promise.all(checks).then(() => undefined));
      });
      expect(await runner.run(async () => 1)).toBe(1); // Normal admission before entry.
      await h.accept();
      const priorSettings = h.admission.runSettingsWrite(async () => {
        settingsStarted.resolve();
        await settings.promise;
      });
      await settingsStarted.promise;
      const quiescing = new Promise<void>((resolve) => {
        const unsubscribe = h.maintenance!.subscribe(() => {
          if (h.maintenance!.getSnapshot().phase === 'quiescing') {
            unsubscribe();
            resolve();
          }
        });
      });
      const execution = h.session.execute();
      await quiescing;
      expect(h.admission.getPhase()).toBe('quiescing');
      for (const [, operation] of operations)
        await expect(Promise.resolve().then(operation)).rejects.toThrow(StaleOperationError);
      await expect(selectDesign('modern-minimal')).rejects.toThrow(StaleOperationError);
      flush.resolve();
      await flushFinished.promise;
      expect(h.maintenance!.getSnapshot().phase).toBe('quiescing');
      for (const [, operation] of operations)
        await expect(Promise.resolve().then(operation)).rejects.toThrow(StaleOperationError);
      await expect(selectDesign('modern-minimal')).rejects.toThrow(StaleOperationError);
      settings.resolve();
      await priorSettings;
      await execution;
      await Promise.all(invalidationChecks);
      unsubscribeInvalidation();
      expect(seen).toEqual([
        'beforePrepared',
        'afterConsumption',
        'afterFinalValidation',
        'afterPrepared',
        'afterSettings',
        'duringReplacement',
        'beforeReceipt',
        'afterReceiptBeforeCommit',
        'afterCommitted',
        'duringFinalization',
        'afterFinalized',
      ]);
      expect(storageSeen).toEqual(['settingsPersisted', 'recoveryReadback']);
      expect(invalidationChecks).toHaveLength(1);
      expect(operations).toHaveLength(20);
      for (const [, operation] of operations)
        await expect(Promise.resolve().then(operation)).rejects.toThrow(StaleOperationError);
      await expect(selectDesign('modern-minimal')).rejects.toThrow(StaleOperationError);
      expect(
        await leaseFeatureRunner(
          {
            run: <T>(operation: (db: SQLiteDatabase) => Promise<T>) =>
              h.admission.admitFeature(() => h.coordinator.run(operation)),
          },
          h.maintenance!.epoch.lease(),
        ).run(async () => 2),
      ).toBe(2);
      expect(h.maintenance!.getSnapshot()).toEqual({ phase: 'normal', generation: 1 });
      expect(h.setting).toBe('digital-workspace');
      const final = await h.coordinator.run((db) => readBackupSnapshot(db));
      expect(await digestBackupRows(final.rows)).toBe(await digestBackupRows(targetRows));
    } finally {
      h.close();
    }
  });

  it('uses the root maintenance barrier and FIFO once, then remounts verified target state', async () => {
    const points: string[] = [];
    let h!: Awaited<ReturnType<typeof setup>>;
    h = await setup(async (point) => {
      points.push(point);
      expect(h.maintenance?.getSnapshot().phase).toBe('executing');
      expect(h.admission.getPhase()).toBe('frozen');
      await expect(h.admission.admitFeature(async () => undefined)).rejects.toThrow();
    }, true);
    try {
      await h.accept();
      const old = h.maintenance!.epoch.lease();
      const result = await h.session.execute();
      expect(result.phase).toBe('FINALIZED');
      expect(h.maintenance!.getSnapshot()).toEqual({ phase: 'normal', generation: 1 });
      expect(h.admission.getPhase()).toBe('idle');
      expect(() => old.assertCurrent()).toThrow();
      expect(h.setting).toBe('digital-workspace');
      expect((await readRecoveryRecord(h.port as never))?.phase).toBe('FINALIZED');
      expect(h.database.prepare('SELECT title FROM tasks_items').get()).toMatchObject({
        title: 'Recovered task',
      });
      expect(points).toContain('afterPrepared');
      expect(points).toContain('afterFinalized');
    } finally {
      h.close();
    }
  });

  it('blocks root Notes draft edits and autosave writes across authorization and recovery transitions', async () => {
    const observed: string[] = [];
    let draft!: Awaited<ReturnType<typeof attachRealRootDraft>>['draft'];
    let handle!: Awaited<ReturnType<typeof attachRealRootDraft>>['handle'];
    const h = await setup(
      async (point) => {
        observed.push(point);
        expect(draft.edit('Stale edit', handle)).toBe(false);
        expect(await draft.flush()).toBe(true);
        expect(draft.getSnapshot().text).toBe('Before');
      },
      true,
      true,
      async (point) => {
        observed.push(point);
        expect(draft.edit('Stale edit', handle)).toBe(false);
        expect(await draft.flush()).toBe(true);
      },
    );
    try {
      ({ draft, handle } = await attachRealRootDraft(h));
      expect(draft.edit('Before', handle)).toBe(true);
      await h.accept();
      let invalidated = false;
      const unsubscribeInvalidation = h.maintenance!.subscribe(() => {
        if (h.maintenance!.getSnapshot().phase !== 'remounting') return;
        expect(() => draft.edit('After invalidation', handle)).toThrow(StaleNotesOperationError);
        invalidated = true;
      });
      const quiescing = new Promise<void>((resolve) => {
        const unsubscribe = h.maintenance!.subscribe(() => {
          if (h.maintenance!.getSnapshot().phase !== 'quiescing') return;
          unsubscribe();
          expect(draft.edit('Stale edit', handle)).toBe(false);
          resolve();
        });
      });
      const execution = h.session.execute();
      await quiescing;
      expect((await execution).phase).toBe('FINALIZED');
      expect(observed).toContain('afterConsumption');
      expect(observed).toContain('afterFinalValidation');
      expect(observed).toContain('duringFinalization');
      expect(observed).toContain('settingsPersisted');
      expect(observed).toContain('recoveryReadback');
      expect(invalidated).toBe(true);
      unsubscribeInvalidation();
      expect(() => draft.edit('After invalidation', handle)).toThrow(StaleNotesOperationError);
      const final = await h.coordinator.run((db) => readBackupSnapshot(db));
      expect(await digestBackupRows(final.rows)).toBe(await digestBackupRows(targetRows));
      expect(h.setting).toBe('digital-workspace');
      expect(h.maintenance!.getSnapshot()).toEqual({ phase: 'normal', generation: 1 });
    } finally {
      h.close();
    }
  });

  it('returns to a fresh normal generation on a verified pre-PREPARED rejection', async () => {
    const h = await setup(undefined, true);
    try {
      await h.accept();
      h.setSetting('modern-minimal');
      await expect(h.session.execute()).rejects.toThrow('Final gate identity changed');
      expect(h.maintenance!.getSnapshot()).toEqual({ phase: 'normal', generation: 1 });
      expect(h.admission.getPhase()).toBe('idle');
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.setting).toBe('modern-minimal');
      expect(h.session.record().validity).toBe('invalid');
    } finally {
      h.close();
    }
  });

  it('invalidates A when root Notes drainage changes committed page text', async () => {
    const h = await setup(undefined, true, true);
    try {
      await h.accept();
      h.setFlushAction(() =>
        h.admission.invokeNotesFlush(() =>
          h.coordinator.run(async (db) => {
            await db.runAsync(
              "UPDATE notes_pages SET content_text = 'Flushed draft', revision = 2, modified_at_utc_ms = 2 WHERE id = '123e4567-e89b-42d3-a456-426614174002'",
            );
          }),
        ),
      );
      await expect(h.session.execute()).rejects.toThrow('Final gate identity changed');
      expect(h.maintenance!.getSnapshot()).toEqual({ phase: 'normal', generation: 1 });
      expect(h.database.prepare('SELECT content_text FROM notes_pages').get()).toMatchObject({
        content_text: 'Flushed draft',
      });
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.session.record().validity).toBe('invalid');
    } finally {
      h.close();
    }
  });

  it('flushes an unmounted real Notes draft and rejects the stale confirmation', async () => {
    const h = await setup(undefined, true, true);
    try {
      await h.accept();
      const { draft, handle } = await attachRealRootDraft(h);
      expect(draft.edit('Detached pending text', handle)).toBe(true);
      handle.detach();
      await expect(h.session.execute()).rejects.toThrow('Final gate identity changed');
      expect(h.database.prepare('SELECT content_text FROM notes_pages').get()).toMatchObject({
        content_text: 'Detached pending text',
      });
      expect(draft.getSnapshot().status).toBe('saved');
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.maintenance!.getSnapshot().phase).toBe('normal');
      expect(h.session.record().validity).toBe('invalid');
    } finally {
      h.close();
    }
  });

  it('retains an unmounted failed Notes draft and stops before PREPARED', async () => {
    const h = await setup(undefined, true, true);
    try {
      await h.accept();
      const { repository, draft, handle } = await attachRealRootDraft(h);
      repository.updatePageContent = async () => {
        throw new Error('Synthetic Notes write failure');
      };
      expect(draft.edit('Retained failed text', handle)).toBe(true);
      handle.detach();
      await expect(h.session.execute()).rejects.toThrow();
      expect(h.database.prepare('SELECT content_text FROM notes_pages').get()).toMatchObject({
        content_text: 'Before',
      });
      expect(draft.getSnapshot()).toMatchObject({
        text: 'Retained failed text',
        status: 'failed',
      });
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.maintenance!.getSnapshot().phase).toBe('normal');
    } finally {
      h.close();
    }
  });

  it.each([
    'expired',
    'cancelled',
    'changed-target',
    'changed-protection',
    'changed-owner',
    'changed-generation',
  ])('rejects %s integrated authorization before PREPARED', async (caseName) => {
    const h = await setup(undefined, true);
    try {
      await h.accept();
      if (caseName === 'expired') h.advance(60_000);
      if (caseName === 'cancelled') h.session.cancel();
      if (caseName === 'changed-target')
        h.targetFile.arrayBuffer = async () => new Uint8Array([1, 2, 3]).buffer;
      if (caseName === 'changed-protection')
        h.protection.arrayBuffer = async () => new Uint8Array([1, 2, 3]).buffer;
      if (caseName === 'changed-owner') h.loseOwner();
      if (caseName === 'changed-generation')
        await h.maintenance!.run(
          async () => undefined,
          async () => undefined,
        );
      await expect(h.session.execute()).rejects.toThrow();
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.setting).toBe('elegant-planner');
      expect(h.session.record().validity).toBe('invalid');
      expect(h.maintenance!.getSnapshot().phase).toBe('normal');
    } finally {
      h.close();
    }
  });

  it.each([
    ['afterPrepared', 'ABORTED', 'elegant-planner', 0],
    ['afterCommitted', 'FINALIZED', 'digital-workspace', 1],
  ] as const)(
    'root maintenance verifies %s failure to %s before reopening',
    async (point, phase, setting, tasks) => {
      const h = await setup(async (seen) => {
        if (seen === point) throw new Error(`Injected ${point}`);
      }, true);
      try {
        await h.accept();
        await expect(h.session.execute()).rejects.toThrow(`Injected ${point}`);
        expect((await readRecoveryRecord(h.port as never))?.phase).toBe(phase);
        expect(h.maintenance!.getSnapshot()).toEqual({ phase: 'normal', generation: 1 });
        expect(h.admission.getPhase()).toBe('idle');
        expect(h.setting).toBe(setting);
        expect(h.database.prepare('SELECT count(*) AS n FROM tasks_items').get()).toMatchObject({
          n: tasks,
        });
      } finally {
        h.close();
      }
    },
  );

  it('holds the barrier from final authorization through PREPARED, COMMITTED and FINALIZED', async () => {
    const points: string[] = [];
    let h!: Awaited<ReturnType<typeof setup>>;
    h = await setup(async (point) => {
      points.push(point);
      if (
        [
          'beforePrepared',
          'afterPrepared',
          'duringReplacement',
          'beforeReceipt',
          'afterCommitted',
        ].includes(point)
      ) {
        await expect(h.admission.admitFeature(async () => undefined)).rejects.toThrow(
          'in progress',
        );
        await expect(h.admission.runSettingsWrite(async () => undefined)).rejects.toThrow(
          'in progress',
        );
      }
    });
    try {
      await h.accept();
      await h.session.execute();
      const record = await readRecoveryRecord(h.port as never);
      expect(record?.phase).toBe('FINALIZED');
      expect(h.database.prepare('SELECT title FROM tasks_items').get()).toMatchObject({
        title: 'Recovered task',
      });
      expect(h.setting).toBe('digital-workspace');
      expect(h.hidden).toBe(false);
      expect(h.session.record().validity).toBe('consumed');
      expect(points).toContain('afterPrepared');
      expect(points).toContain('afterCommitted');
      await expect(h.session.execute()).rejects.toThrow('already started');
    } finally {
      h.close();
    }
  });

  it('rejects a queued feature write that changes A before the final gate, with no PREPARED', async () => {
    const h = await setup();
    try {
      await h.accept();
      await h.admission.admitFeature(() =>
        h.coordinator.run(async (db) => {
          await db.runAsync(
            "INSERT INTO tasks_items (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms) VALUES ('queued','queued','', 'work', NULL, 0, NULL, 0, 1, 1, 1, NULL)",
          );
        }),
      );
      await expect(h.session.execute()).rejects.toThrow('Final gate identity changed');
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
      expect(h.session.record().validity).toBe('invalid');
      expect(h.setting).toBe('elegant-planner');
    } finally {
      h.close();
    }
  });

  it('drains an admitted FIFO write before snapshot and rejects the stale confirmation', async () => {
    const h = await setup();
    try {
      await h.accept();
      let release!: () => void;
      let entered!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const write = h.admission.admitFeature(() =>
        h.coordinator.run(async (db) => {
          entered();
          await held;
          await db.runAsync(
            "INSERT INTO tasks_items (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms) VALUES ('queued','queued','', 'work', NULL, 0, NULL, 0, 1, 1, 1, NULL)",
          );
        }),
      );
      await started;
      const execution = h.session.execute();
      await Promise.resolve();
      release();
      await write;
      await expect(execution).rejects.toThrow('Final gate identity changed');
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
    } finally {
      h.close();
    }
  });

  it('drains an admitted Settings write before snapshot and rejects the stale confirmation', async () => {
    const h = await setup();
    try {
      await h.accept();
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const write = h.admission.runSettingsWrite(async () => {
        await held;
        h.setSetting('modern-minimal');
      });
      const execution = h.session.execute();
      release();
      await write;
      await expect(execution).rejects.toThrow('Final gate identity changed');
      expect(h.setting).toBe('modern-minimal');
      expect(await readRecoveryRecord(h.port as never)).toBeNull();
    } finally {
      h.close();
    }
  });

  it.each([
    ['beforePrepared', null, 'elegant-planner', 0],
    ['afterPrepared', 'ABORTED', 'elegant-planner', 0],
    ['duringReplacement', 'ABORTED', 'elegant-planner', 0],
    ['beforeReceipt', 'ABORTED', 'elegant-planner', 0],
    ['afterCommitted', 'FINALIZED', 'digital-workspace', 1],
  ] as const)(
    'recovers a controlled failure at %s to one verified pair',
    async (point, phase, setting, tasks) => {
      const h = await setup(async (seen) => {
        if (seen === point) throw new Error(`Injected ${point}`);
      });
      try {
        await h.accept();
        await expect(h.session.execute()).rejects.toThrow(`Injected ${point}`);
        expect((await readRecoveryRecord(h.port as never))?.phase ?? null).toBe(phase);
        expect(h.setting).toBe(setting);
        expect(h.database.prepare('SELECT count(*) AS n FROM tasks_items').get()).toMatchObject({
          n: tasks,
        });
        expect(h.session.record().validity).toBe(
          point === 'beforePrepared' ? 'invalid' : 'consumed',
        );
        await expect(h.session.execute()).rejects.toThrow('already started');
      } finally {
        h.close();
      }
    },
  );
});
