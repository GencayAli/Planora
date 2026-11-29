import { useEffect, useRef, useState } from 'react';

import Index from '../../src/app/index';
import {
  DesignProvider,
  useDesignSelection,
} from '../../src/features/settings/presentation/DesignProvider';
import type { DesignId } from '../../src/features/settings/domain/design';
import {
  readRawDesignPreference,
  sqliteDesignPreferenceRepository,
  writeRawDesignPreferenceForRecovery,
} from '../../src/features/settings/infrastructure/sqlite-design-preference';
import { backupAdmission } from '../../src/storage/backup-admission';
import {
  createBackupPayload,
  encodeBackup,
  verifyBackupDocument,
} from '../../src/storage/backup-format';
import { readBackupSnapshot } from '../../src/storage/backup-export';
import { createWebPreRestoreHandoff } from '../../src/storage/pre-restore-handoff';
import { readSelectedWebBackup } from '../../src/storage/web-backup-file';
import { validateBackupForRestore } from '../../src/storage/backup-validate';
import { featureDatabase } from '../../src/storage/feature-database';
import { digestBackupRows, readRecoveryRecord } from '../../src/storage/restore-recovery';
import { getWebStorageOwnershipController } from '../../src/storage/web-storage-ownership';
import { createSyntheticRestore, type SyntheticRestoreDeps } from './synthetic-restore';
import { createAtomicRestoreBridge } from '../phase6c2c2c/atomic-restore-bridge';
import type { LiveMaintenanceController } from '../../src/storage/live-maintenance';

const artifactDatabaseName = 'planora-phase6c2c1-artifact';

function openArtifact(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(artifactDatabaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function preserveAndReadBack(bytes: Uint8Array): Promise<Uint8Array> {
  const db = await openArtifact();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('files', 'readwrite');
      transaction.objectStore('files').put(bytes, 'before');
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
  // Reopen the independent test artifact store and read in a new transaction.
  const reopened = await openArtifact();
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      const request = reopened.transaction('files', 'readonly').objectStore('files').get('before');
      request.onsuccess = () => resolve(new Uint8Array(request.result));
      request.onerror = () => reject(request.error);
    });
  } finally {
    reopened.close();
  }
}

function SyntheticUi({
  onDesign,
  onUnmount,
}: {
  onDesign: (
    value: { design: DesignId; selectDesign(value: DesignId): Promise<void> } | null,
  ) => void;
  onUnmount(): void;
}) {
  const state = useDesignSelection();
  const onUnmountRef = useRef(onUnmount);
  useEffect(() => {
    onUnmountRef.current = onUnmount;
  }, [onUnmount]);
  useEffect(() => {
    onDesign(state);
    return () => onDesign(null);
  }, [onDesign, state]);
  useEffect(() => () => onUnmountRef.current(), []);
  return <Index initialScreen="notes" />;
}

export default function SyntheticRestoreProbe({
  maintenance,
  rootHosted = false,
  controlsVisible = true,
}: {
  maintenance?: LiveMaintenanceController;
  rootHosted?: boolean;
  controlsVisible?: boolean;
} = {}) {
  const [visible, setVisible] = useState(true);
  const [generation, setGeneration] = useState(0);
  const designRef = useRef<{
    design: DesignId;
    selectDesign(value: DesignId): Promise<void>;
  } | null>(null);
  const unmountedRef = useRef<(() => void) | null>(null);
  const acceptRef = useRef<(() => void) | null>(null);
  const cancelReviewRef = useRef<(() => void) | null>(null);
  const [disclosure, setDisclosure] = useState<string | null>(null);
  useEffect(() => {
    const ownership = getWebStorageOwnershipController();
    const now = () =>
      (window as unknown as { __phase6c2c2cNow?: number }).__phase6c2c2cNow ?? Date.now();
    const restoreDeps: SyntheticRestoreDeps = {
      admission: backupAdmission,
      runFeature: (operation) => featureDatabase.runForConsistency(operation),
      withExclusiveFeature: (operation) => featureDatabase.runForConsistency(operation),
      readSettings: readRawDesignPreference,
      writeSettings: writeRawDesignPreferenceForRecovery,
      owner: {
        isOwned: () => ownership.getSnapshot() === 'owned',
        subscribe: (listener) => ownership.subscribe(listener),
      },
      artifact: { preserveAndReadBack },
      hideApplication: () =>
        new Promise<void>((resolve) => {
          unmountedRef.current = resolve;
          setVisible(false);
        }),
      showFreshApplication: async () => {
        setGeneration((value) => value + 1);
        setVisible(true);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      },
      newOperationId: () => crypto.randomUUID(),
      now,
      checkpoint: async (point) => {
        const controls = window as unknown as {
          __phase6c2c1Hold?: string;
          __phase6c2c1Reached?: string;
          __phase6c2c1LastPoint?: string;
          __phase6c2c1Throw?: string;
          __phase6c2c1AllowRelease?: boolean;
          __phase6c2c1Release?: () => void;
        };
        controls.__phase6c2c1LastPoint = point;
        if (controls.__phase6c2c1Throw === point) throw new Error(`Injected ${point}`);
        if (controls.__phase6c2c1Hold === point) {
          controls.__phase6c2c1Reached = point;
          if (controls.__phase6c2c1AllowRelease)
            await new Promise<void>((resolve) => {
              controls.__phase6c2c1Release = resolve;
            });
          else await new Promise<void>(() => {});
        }
      },
    };
    const restore = createSyntheticRestore(restoreDeps);
    const bridge = createAtomicRestoreBridge({
      admission: backupAdmission,
      restore: { ...restoreDeps, withExclusiveFeature: restoreDeps.withExclusiveFeature! },
      readSelected: readSelectedWebBackup,
      newConfirmationId: () => crypto.randomUUID(),
      maintenance,
    });
    let handoff: Awaited<
      ReturnType<ReturnType<typeof createWebPreRestoreHandoff>['begin']>
    > | null = null;
    let bridgeSession: Awaited<ReturnType<typeof bridge.prepare>> | null = null;
    const api = {
      maintenanceState: () => maintenance?.getSnapshot() ?? null,
      captureRootLease: () => maintenance?.epoch.lease(),
      async beginHandoff() {
        handoff?.dispose();
        handoff = await createWebPreRestoreHandoff().begin();
      },
      requestDownload() {
        if (!handoff) throw new Error('No handoff');
        handoff.requestDelivery();
      },
      async verifyProtection() {
        const file = document.querySelector<HTMLInputElement>(
          '[data-testid="bridge-protection-file"]',
        )?.files?.[0];
        if (!handoff || !file) throw new Error('No selected protection file');
        return handoff.verifyReselectedFile(file);
      },
      async prepareConfirmation() {
        const protection = document.querySelector<HTMLInputElement>(
          '[data-testid="bridge-protection-file"]',
        )?.files?.[0];
        const target = document.querySelector<HTMLInputElement>(
          '[data-testid="bridge-target-file"]',
        )?.files?.[0];
        if (!handoff || !protection || !target) throw new Error('Both files required');
        bridgeSession = await bridge.prepare(handoff, protection, target);
        return bridgeSession.record();
      },
      async reviewConfirmation() {
        if (!bridgeSession) throw new Error('No confirmation');
        await bridgeSession.review(async (text, accept) => {
          setDisclosure(text);
          await new Promise<void>((resolve) => {
            acceptRef.current = () => {
              accept();
              resolve();
            };
            cancelReviewRef.current = resolve;
          });
          acceptRef.current = null;
          cancelReviewRef.current = null;
          setDisclosure(null);
        });
        return bridgeSession.record();
      },
      cancelConfirmation() {
        bridgeSession?.cancel();
        acceptRef.current = null;
        cancelReviewRef.current?.();
        cancelReviewRef.current = null;
        setDisclosure(null);
      },
      confirmationRecord() {
        return bridgeSession?.record() ?? null;
      },
      async executeBridge() {
        if (!bridgeSession) throw new Error('No confirmation');
        return bridgeSession.execute();
      },
      async seed() {
        await featureDatabase.run((db) =>
          db.withTransactionAsync(async () => {
            await db.execAsync(`INSERT INTO calendar_appointments
            (id,title,description,profile_key,time_zone_id,start_local_date,start_local_time,
             start_offset_seconds,start_utc_ms,end_local_date,end_local_time,end_offset_seconds,
             end_utc_ms,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('00000000-0000-4000-8000-000000000001','Original calendar','Stored details',
              'work','Europe/Berlin','2026-11-22','09:00',3600,9007199254740993,
              '2026-11-22','10:00',3600,9007199254740994,1,2,2,2);
            INSERT INTO tasks_items (id,title,description,profile_key,priority,sort_order,
              created_at_utc_ms,modified_at_utc_ms,revision)
            VALUES ('original-task','Original task','', 'personal',0,7,1,1,1);
            INSERT INTO tasks_items (id,title,description,profile_key,priority,sort_order,
              created_at_utc_ms,modified_at_utc_ms,revision)
            VALUES ('removed-task','Removed task','', 'work',0,8,1,1,1)`);
          }),
        );
        await sqliteDesignPreferenceRepository.write('elegant-planner');
      },
      async seedFull() {
        await api.seed();
        await featureDatabase.run((db) =>
          db.withTransactionAsync(async () => {
            await db.execAsync(`
              INSERT INTO notes_notebooks VALUES
                ('00000000-0000-4000-8000-000000000011','Original notebook',0,1,2,2,NULL);
              INSERT INTO notes_sections VALUES
                ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000011','Original section',0,1,2,2,NULL);
              INSERT INTO notes_pages VALUES
                ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000012','Original page','Original Unicode 😀',0,1,2,2,NULL);
              INSERT INTO notes_pages VALUES
                ('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000012','Deleted page','Retained tombstone',0,1,2,2,2);
              UPDATE tasks_items SET deleted_at_utc_ms=2, modified_at_utc_ms=2, revision=2
                WHERE id='removed-task';
            `);
          }),
        );
      },
      async setCurrentBackupSize(goal: number) {
        if (![5_242_880, 9_437_184, 10_485_760].includes(goal))
          throw new Error('Unsupported synthetic size');
        const ids = Array.from({ length: 10 }, (_, index) => `sized-task-${index}`);
        const initialLength = Math.floor((goal - 4_000) / ids.length);
        const lengths = ids.map(() => initialLength);
        await featureDatabase.run((db) =>
          db.withTransactionAsync(async () => {
            await db.runAsync("DELETE FROM tasks_items WHERE id LIKE 'sized-task-%'");
            for (const [index, id] of ids.entries())
              await db.runAsync(
                `INSERT INTO tasks_items
                  (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
                   sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
                id,
                `Sized task ${index}`,
                'x'.repeat(initialLength),
                'work',
                null,
                0,
                null,
                100 + index,
                1,
                1,
                1,
                null,
              );
          }),
        );
        const measure = async () => {
          const snapshot = await featureDatabase.run((db) => readBackupSnapshot(db));
          return (
            await encodeBackup(
              createBackupPayload(
                snapshot.rows,
                await readRawDesignPreference(),
                Date.now(),
                snapshot.sourceSchemaVersion,
              ),
            )
          ).length;
        };
        let delta = goal - (await measure());
        for (let index = 0; index < lengths.length; index++) {
          const room = delta > 0 ? 1_048_576 - lengths[index]! : -lengths[index]!;
          const step = delta > 0 ? Math.min(delta, room) : Math.max(delta, room);
          lengths[index] += step;
          delta -= step;
          if (delta === 0) break;
        }
        if (delta !== 0) throw new Error('Synthetic size cannot be represented');
        await featureDatabase.run((db) =>
          db.withTransactionAsync(async () => {
            for (const [index, id] of ids.entries())
              await db.runAsync(
                'UPDATE tasks_items SET description = ? WHERE id = ?',
                'x'.repeat(lengths[index]!),
                id,
              );
          }),
        );
        const measured = await measure();
        if (measured !== goal) throw new Error(`Synthetic backup measured ${measured}`);
        return measured;
      },
      async createTarget(source: 3 | 4, label = 'Target') {
        const current = await featureDatabase.run(async (db) => readBackupSnapshot(db));
        const target = structuredClone(current.rows);
        target.calendarAppointments[0]!.title = `${label} calendar`;
        if (target.notesNotebooks[0]) target.notesNotebooks[0].title = `${label} notebook`;
        if (target.notesSections[0]) target.notesSections[0].title = `${label} section`;
        if (target.notesPages[0]) {
          target.notesPages[0].title = `${label} page`;
          target.notesPages[0].contentText = `${label} Unicode 😀\nRestored`;
        }
        target.tasksItems = [
          { ...target.tasksItems[0]!, id: `${label.toLowerCase()}-task`, title: `${label} task` },
        ];
        return encodeBackup(createBackupPayload(target, 'digital-workspace', 42, source));
      },
      async createTargetFull(
        source: 3 | 4 = 4,
        label = 'Restored',
        design: DesignId = 'digital-workspace',
      ) {
        const current = await featureDatabase.run((db) => readBackupSnapshot(db));
        const target = structuredClone(current.rows);
        target.calendarAppointments[0]!.title = `${label} calendar`;
        target.notesNotebooks[0]!.title = `${label} notebook`;
        target.notesSections[0]!.title = `${label} section`;
        target.notesPages.find((page) => page.deletedAtUtcMs === null)!.contentText =
          `${label} Unicode 😀\nContent`;
        target.tasksItems.find((task) => task.deletedAtUtcMs === null)!.title = `${label} task`;
        (window as unknown as { __integratedTargetRows?: typeof target }).__integratedTargetRows =
          target;
        return encodeBackup(createBackupPayload(target, design, 42, source));
      },
      async restore(source: 3 | 4, label = 'Target') {
        const bytes = await api.createTarget(source, label);
        return restore(bytes);
      },
      async state() {
        const current = await featureDatabase.run(async (db) => ({
          snapshot: await readBackupSnapshot(db),
          recovery: await readRecoveryRecord(db),
        }));
        const artifact = await preserveReadOnly();
        const artifactPayload = artifact ? await verifyBackupDocument(artifact) : null;
        return {
          source: current.snapshot.sourceSchemaVersion,
          rows: current.snapshot.rows,
          rowsSha256: await digestBackupRows(current.snapshot.rows),
          phase: current.recovery?.phase ?? null,
          setting: await readRawDesignPreference(),
          currentDesign: designRef.current?.design ?? null,
          artifact: artifactPayload,
          artifactRowsSha256: artifactPayload
            ? await digestBackupRows(artifactPayload.datasets)
            : null,
        };
      },
      async selectDesign(design: DesignId) {
        if (!designRef.current) throw new Error('Design provider not ready');
        await designRef.current.selectDesign(design);
        return designRef.current?.design;
      },
      async validateArtifact() {
        const artifact = await preserveReadOnly();
        return artifact ? validateBackupForRestore(artifact) : null;
      },
      async invalidInput() {
        return restore(new TextEncoder().encode('{')).then(
          () => 'unexpected success',
          (error) => String(error),
        );
      },
    };
    async function preserveReadOnly(): Promise<Uint8Array | null> {
      try {
        const db = await openArtifact();
        try {
          return await new Promise<Uint8Array | null>((resolve, reject) => {
            const request = db.transaction('files', 'readonly').objectStore('files').get('before');
            request.onsuccess = () =>
              resolve(request.result ? new Uint8Array(request.result) : null);
            request.onerror = () => reject(request.error);
          });
        } finally {
          db.close();
        }
      } catch {
        return null;
      }
    }
    const registry = window as unknown as { __phase6c2c1?: typeof api };
    registry.__phase6c2c1 = api;
    return () => {
      handoff?.dispose();
      bridgeSession?.cancel();
      delete registry.__phase6c2c1;
    };
  }, [maintenance]);
  return visible && controlsVisible ? (
    <>
      <button
        data-testid="bridge-download"
        onClick={() =>
          (
            window as never as { __phase6c2c1: { requestDownload(): void } }
          ).__phase6c2c1.requestDownload()
        }
      >
        Download protection backup
      </button>
      <input data-testid="bridge-protection-file" type="file" />
      <input data-testid="bridge-target-file" type="file" />
      {disclosure && (
        <div role="dialog">
          <p>{disclosure}</p>
          <button data-testid="bridge-confirm" onClick={() => acceptRef.current?.()}>
            Confirm replacement
          </button>
        </div>
      )}
      {!rootHosted && (
        <DesignProvider key={generation} repository={sqliteDesignPreferenceRepository}>
          <SyntheticUi
            onDesign={(value) => {
              designRef.current = value;
            }}
            onUnmount={() => {
              unmountedRef.current?.();
              unmountedRef.current = null;
            }}
          />
        </DesignProvider>
      )}
    </>
  ) : null;
}
