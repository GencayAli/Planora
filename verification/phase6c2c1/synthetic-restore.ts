/** Test-only restore engine. No production module or route imports this file. */
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  BACKUP_DATASETS,
  BACKUP_DATASET_NAMES,
  createBackupPayload,
  encodeBackup,
  verifyBackupDocument,
  type BackupRows,
} from '../../src/storage/backup-format';
import { readBackupSnapshot } from '../../src/storage/backup-export';
import type { CurrentDataIdentity } from '../../src/storage/pre-restore-handoff';
import {
  validateBackupForRestore,
  RESTORE_PREVIEW_MAX_BYTES,
} from '../../src/storage/backup-validate';
import type { BackupAdmissionController } from '../../src/storage/backup-admission';
import {
  createRecoveryService,
  digestBackupRows,
  insertPreparedRecovery,
  markCommittedInTransaction,
  readRecoveryRecord,
  type RawDesignState,
  type RecoveryPhase,
  type RecoveryRecord,
} from '../../src/storage/restore-recovery';

type Database = Pick<
  SQLiteDatabase,
  | 'getAllAsync'
  | 'getFirstAsync'
  | 'getEachAsync'
  | 'runAsync'
  | 'withTransactionAsync'
  | 'isInTransactionAsync'
>;
type Checkpoint =
  | 'afterConsumption'
  | 'afterFinalValidation'
  | 'beforePrepared'
  | 'afterPrepared'
  | 'afterSettings'
  | 'duringReplacement'
  | 'beforeReceipt'
  | 'afterReceiptBeforeCommit'
  | 'afterCommitted'
  | 'duringFinalization'
  | 'afterFinalized';

export type SyntheticRestoreDeps = {
  admission: BackupAdmissionController;
  runFeature<T>(operation: (db: Database) => Promise<T>): Promise<T>;
  /** Optional test-only FIFO reservation after Notes and Settings quiescence. */
  withExclusiveFeature?<T>(operation: (db: Database) => Promise<T>): Promise<T>;
  readSettings(): Promise<string | null>;
  writeSettings(state: RawDesignState): Promise<void>;
  owner: { isOwned(): boolean; subscribe(listener: () => void): () => void };
  artifact: { preserveAndReadBack(bytes: Uint8Array): Promise<Uint8Array> };
  hideApplication(): Promise<void>;
  showFreshApplication(): Promise<void>;
  newOperationId(): string;
  now(): number;
  checkpoint?(point: Checkpoint): Promise<void>;
  /** Verification-only final authorization while this engine holds its frozen barrier. */
  authorizeFinal?(current: CurrentDataIdentity, targetBytes: Uint8Array): Promise<void>;
};

/** Supplied only by the root maintenance gate in an isolated test build. */
export type ExternalMaintenanceReservation = {
  database: Database;
  assertParticipants(): void;
};

async function sha256(bytes: Uint8Array): Promise<string> {
  const input = new Uint8Array(bytes.length);
  input.set(bytes);
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, input));
  if (digest.length !== 32) throw new Error('Invalid SHA-256 length');
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function replaceUserRows(
  db: Database,
  target: BackupRows,
  assertActive: () => void,
  checkpoint: (point: Checkpoint) => Promise<void>,
): Promise<void> {
  for (const name of [
    'notesPages',
    'notesSections',
    'notesNotebooks',
    'calendarAppointments',
    'tasksItems',
  ] as const) {
    assertActive();
    await db.runAsync(`DELETE FROM ${BACKUP_DATASETS[name].table}`);
  }
  await checkpoint('duringReplacement');
  for (const name of BACKUP_DATASET_NAMES) {
    const { table, columns } = BACKUP_DATASETS[name];
    const sql = `INSERT INTO ${table} (${columns.map(([column]) => column).join(', ')}) VALUES (${columns.map(([, , kind]) => (kind === 'integer' ? 'CAST(? AS INTEGER)' : '?')).join(', ')})`;
    for (const row of target[name]) {
      assertActive();
      const values = columns.map(([, key]) => {
        const value = row[key];
        if (value === undefined) throw new Error(`Missing restore value: ${name}.${key}`);
        return value;
      });
      await db.runAsync(sql, ...values);
    }
  }
  if ((await db.getAllAsync('PRAGMA foreign_key_check')).length)
    throw new Error('Restore foreign key check failed');
  const integrity = await db.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check');
  if (integrity?.integrity_check !== 'ok') throw new Error('Restore integrity check failed');
}

export function createSyntheticRestore(deps: SyntheticRestoreDeps) {
  const assertOwned = () => {
    if (!deps.owner.isOwned()) throw new Error('Synthetic restore ownership lost');
  };
  const checkpoint = (point: Checkpoint) => deps.checkpoint?.(point) ?? Promise.resolve();

  return async function restoreSyntheticBytes(
    input: Uint8Array,
    signal?: AbortSignal,
    maintenance?: ExternalMaintenanceReservation,
  ): Promise<{
    phase: 'FINALIZED';
    operationId: string;
    originalRowsSha256: string;
    targetRowsSha256: string;
  }> {
    if (!(input instanceof Uint8Array)) throw new Error('Synthetic restore requires byte input');
    assertOwned();
    if (signal?.aborted) throw new Error('Synthetic restore cancelled');
    const bytes = input.slice();
    const initial = await validateBackupForRestore(bytes);
    const initialFileSha = await sha256(bytes);
    const target = await verifyBackupDocument(bytes);
    if (maintenance && deps.admission.getPhase() !== 'frozen')
      throw new Error('Root maintenance admission is not frozen');
    let heldDatabase: Database | undefined = maintenance?.database;
    const runFeature = <T>(operation: (db: Database) => Promise<T>): Promise<T> =>
      heldDatabase ? operation(heldDatabase) : deps.runFeature(operation);
    const recover = createRecoveryService({
      runFeature,
      readSettings: deps.readSettings,
      writeSettings: deps.writeSettings,
      assertOwner: assertOwned,
      now: deps.now,
    });
    const interrupted = new AbortController();
    const onAbort = () => interrupted.abort();
    let hidden = false;
    let prepared = false;
    let settled = false;
    const assertActive = () => {
      if (signal?.aborted || interrupted.signal.aborted)
        throw new Error('Synthetic restore cancelled');
      assertOwned();
    };
    const barrier = maintenance
      ? {
          participants: [],
          assertParticipants: maintenance.assertParticipants,
          freeze: () => undefined,
          release: () => undefined,
        }
      : deps.admission.begin();
    let unsubscribe: () => void = () => undefined;
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      unsubscribe = deps.owner.subscribe(() => {
        if (!deps.owner.isOwned()) interrupted.abort();
      });
      if (!maintenance) {
        const flushed = await Promise.allSettled(
          barrier.participants.map((participant) => participant.flushAndVerify()),
        );
        const failed = flushed.find((result) => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
      }
      barrier.assertParticipants();
      assertActive();
      if (!maintenance) {
        await deps.admission.drainSettings();
        barrier.freeze();
      }
      assertActive();

      const executeFrozen = async () => {
        const priorValue = await deps.readSettings();
        if (
          priorValue !== null &&
          !['modern-minimal', 'elegant-planner', 'digital-workspace'].includes(priorValue)
        )
          throw new Error('Invalid prior Settings value');
        const snapshot = await runFeature(async (db) => {
          let captured!: Awaited<ReturnType<typeof readBackupSnapshot>>;
          await db.withTransactionAsync(async () => {
            const current = await readRecoveryRecord(db);
            if (current && current.phase !== 'ABORTED' && current.phase !== 'FINALIZED')
              throw new Error('Unresolved recovery operation');
            captured = await readBackupSnapshot(db);
          });
          return captured;
        });
        if (snapshot.sourceSchemaVersion !== 4) throw new Error('Restore target must be schema 4');
        const currentPayload = createBackupPayload(snapshot.rows, priorValue, deps.now(), 4);
        const currentBytes = await encodeBackup(currentPayload);
        if (currentBytes.length > RESTORE_PREVIEW_MAX_BYTES)
          throw new Error('Current backup exceeds 10 MiB restore gate');
        await validateBackupForRestore(currentBytes);
        const heldBytes = await deps.artifact.preserveAndReadBack(currentBytes);
        if (
          !(heldBytes instanceof Uint8Array) ||
          heldBytes.length !== currentBytes.length ||
          heldBytes.some((byte, index) => byte !== currentBytes[index]) ||
          (await sha256(heldBytes)) !== (await sha256(currentBytes))
        )
          throw new Error('Pre-restore artifact readback mismatch');
        await validateBackupForRestore(heldBytes);
        assertActive();

        // Revalidate the same detached bytes immediately before the first durable mutation.
        const repeated = await validateBackupForRestore(bytes);
        if (
          repeated.backupBytes !== initial.backupBytes ||
          repeated.sourceSchemaVersion !== initial.sourceSchemaVersion ||
          (await sha256(bytes)) !== initialFileSha
        )
          throw new Error('Target backup changed before restore');
        const revalidated = await verifyBackupDocument(bytes);
        const originalRowsSha256 = await digestBackupRows(snapshot.rows);
        const targetRowsSha256 = await digestBackupRows(revalidated.datasets);
        const payloadSha = await sha256(new TextEncoder().encode(JSON.stringify(revalidated)));
        await checkpoint('beforePrepared');
        assertActive();
        barrier.assertParticipants();
        hidden = true;
        if (!maintenance) await deps.hideApplication();
        if (deps.authorizeFinal) {
          barrier.assertParticipants();
          assertActive();
          await deps.authorizeFinal(
            {
              sourceSchemaVersion: snapshot.sourceSchemaVersion,
              rowsSha256: originalRowsSha256,
              designPreference: { present: priorValue !== null, value: priorValue },
            },
            bytes,
          );
          barrier.assertParticipants();
          assertActive();
        }
        const operationId = deps.newOperationId();
        const now = deps.now();
        const record: Omit<
          RecoveryRecord,
          'slot' | 'phase' | 'committed_at_utc_ms' | 'closed_at_utc_ms'
        > = {
          protocol_version: 1,
          operation_id: operationId,
          backup_file_sha256: initialFileSha,
          backup_payload_sha256: payloadSha,
          backup_byte_length: bytes.length,
          backup_format_version: 1,
          source_schema_version: target.sourceSchemaVersion,
          target_schema_version: 4,
          backup_created_at_utc_ms: target.createdAtUtcMs,
          prior_design_present: priorValue === null ? 0 : 1,
          prior_design_value: priorValue,
          target_design_present: target.settings.designPreference.present ? 1 : 0,
          target_design_value: target.settings.designPreference.value,
          rowset_digest_version: 1,
          original_rows_sha256: originalRowsSha256,
          target_rows_sha256: targetRowsSha256,
          target_calendar_appointments_count: target.datasets.calendarAppointments.length,
          target_notes_notebooks_count: target.datasets.notesNotebooks.length,
          target_notes_sections_count: target.datasets.notesSections.length,
          target_notes_pages_count: target.datasets.notesPages.length,
          target_tasks_items_count: target.datasets.tasksItems.length,
          prepared_at_utc_ms: now,
        };
        prepared = true; // A failed readback may follow a durable PREPARED commit.
        await runFeature((db) => insertPreparedRecovery(db, record));
        await checkpoint('afterPrepared');
        assertActive();
        const targetSetting = target.settings.designPreference;
        await deps.writeSettings(targetSetting);
        const readback = await deps.readSettings();
        if (readback !== targetSetting.value || (readback !== null) !== targetSetting.present)
          throw new Error('Target Settings readback mismatch');
        await checkpoint('afterSettings');
        assertActive();

        await runFeature((db) =>
          db.withTransactionAsync(async () => {
            await replaceUserRows(db, revalidated.datasets, assertActive, checkpoint);
            const captured = await readBackupSnapshot(db);
            if (
              (await digestBackupRows(captured.rows)) !== targetRowsSha256 ||
              BACKUP_DATASET_NAMES.some(
                (name) => captured.rows[name].length !== target.datasets[name].length,
              )
            )
              throw new Error('Target rowset verification failed');
            await checkpoint('beforeReceipt');
            assertActive();
            await markCommittedInTransaction(db, operationId, deps.now());
            await checkpoint('afterReceiptBeforeCommit');
            assertActive();
          }),
        );
        await checkpoint('afterCommitted');
        assertActive();
        await checkpoint('duringFinalization');
        if ((await recover()) !== 'FINALIZED') throw new Error('Restore did not finalize');
        await checkpoint('afterFinalized');
        settled = true;
        if (!maintenance) {
          barrier.release();
          await deps.showFreshApplication();
        }
        return { phase: 'FINALIZED' as const, operationId, originalRowsSha256, targetRowsSha256 };
      };
      if (maintenance || !deps.withExclusiveFeature) return await executeFrozen();
      return await deps.withExclusiveFeature(async (db) => {
        heldDatabase = db;
        try {
          return await executeFrozen();
        } finally {
          heldDatabase = undefined;
        }
      });
    } catch (error) {
      if (prepared && deps.owner.isOwned()) {
        try {
          const phase: RecoveryPhase | null = await recover();
          settled = phase === null || phase === 'ABORTED' || phase === 'FINALIZED';
        } catch {
          // Keep the held barrier and hidden application for the next startup.
        }
      } else if (!prepared && deps.owner.isOwned()) settled = true;
      if (settled) {
        if (!maintenance) {
          barrier.release();
          if (hidden) await deps.showFreshApplication();
        }
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      unsubscribe();
      heldDatabase = undefined;
      // An unresolved durable phase deliberately retains the admission barrier.
    }
  };
}
