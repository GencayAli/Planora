/** Disposable verification bridge. It must never be imported by a normal application route. */
import type { SQLiteDatabase } from 'expo-sqlite';
import { type BackupAdmissionController } from '../../src/storage/backup-admission';
import { readBackupSnapshot } from '../../src/storage/backup-export';
import type { CurrentDataIdentity } from '../../src/storage/pre-restore-handoff';
import {
  createRecoveryService,
  digestBackupRows,
  readRecoveryRecord,
} from '../../src/storage/restore-recovery';
import type { LiveMaintenanceController } from '../../src/storage/live-maintenance';
import { createSyntheticRestore, type SyntheticRestoreDeps } from '../phase6c2c1/synthetic-restore';
import { createRestoreConfirmationHarness } from '../phase6c2c2b/restore-confirmation';

type SelectedFile = Pick<File, 'size' | 'arrayBuffer'>;
type Handoff = Parameters<ReturnType<typeof createRestoreConfirmationHarness>['prepare']>[0];

export function createAtomicRestoreBridge(deps: {
  restore: Omit<SyntheticRestoreDeps, 'authorizeFinal' | 'withExclusiveFeature'> & {
    withExclusiveFeature: NonNullable<SyntheticRestoreDeps['withExclusiveFeature']>;
  };
  admission: BackupAdmissionController;
  readSelected(file: SelectedFile): Promise<Uint8Array>;
  newConfirmationId(): string;
  maintenance?: Pick<LiveMaintenanceController, 'run' | 'epoch'>;
}) {
  let activeIdentity: CurrentDataIdentity | undefined;
  const confirmation = createRestoreConfirmationHarness({
    owner: deps.restore.owner,
    readSelected: deps.readSelected,
    now: deps.restore.now,
    newOperationId: deps.newConfirmationId,
    async withFrozenGate(run) {
      if (deps.admission.getPhase() !== 'frozen' || !activeIdentity)
        throw new Error('Final gate requires the restore engine frozen barrier');
      await deps.restore.checkpoint?.('afterConsumption');
      return run(activeIdentity);
    },
  });

  return {
    async prepare(handoff: Handoff, protectionFile: SelectedFile, targetFile: SelectedFile) {
      const generation = deps.maintenance?.epoch.getGeneration();
      const session = await confirmation.prepare(handoff, protectionFile, targetFile);
      if (deps.maintenance && deps.maintenance.epoch.getGeneration() !== generation) {
        session.cancel();
        throw new Error('Restore lifecycle generation changed during confirmation');
      }
      let started = false;
      const restore = createSyntheticRestore({
        ...deps.restore,
        admission: deps.admission,
        async authorizeFinal(current, engineTargetBytes) {
          if (deps.maintenance && deps.maintenance.epoch.getGeneration() !== generation)
            throw new Error('Restore lifecycle generation changed before final authorization');
          activeIdentity = current;
          try {
            await session.verifyFinalGate(async (confirmedTargetBytes) => {
              if (
                confirmedTargetBytes.length !== engineTargetBytes.length ||
                confirmedTargetBytes.some((byte, index) => byte !== engineTargetBytes[index])
              )
                throw new Error('Restore engine target differs from confirmed target');
              await deps.restore.checkpoint?.('afterFinalValidation');
            });
          } finally {
            activeIdentity = undefined;
          }
        },
      });
      return {
        record: session.record,
        review: session.review,
        cancel: session.cancel,
        async execute(signal?: AbortSignal) {
          if (started) throw new Error('Restore attempt already started');
          started = true;
          try {
            if (deps.maintenance && deps.maintenance.epoch.getGeneration() !== generation)
              throw new Error('Restore lifecycle generation changed before execution');
            if (session.record().validity !== 'confirmed')
              throw new Error('Restore confirmation is not available');
            const bytes = await deps.readSelected(targetFile);
            if (!deps.maintenance) return await restore(bytes, signal);
            if (deps.maintenance.epoch.getGeneration() !== generation)
              throw new Error('Restore lifecycle generation changed before maintenance');
            const targetIdentity = session.record();
            let priorOperationId: string | null = null;
            let entryPair:
              { rowsSha256: string; setting: string | null; schema: number } | undefined;
            let completed: Awaited<ReturnType<typeof restore>> | undefined;
            const readPair = async (db: SQLiteDatabase) => {
              const snapshot = await readBackupSnapshot(db);
              const setting = await deps.restore.readSettings();
              return {
                rowsSha256: await digestBackupRows(snapshot.rows),
                setting,
                schema: snapshot.sourceSchemaVersion,
              };
            };
            return await deps.maintenance.run(
              async (db, reservation) => {
                priorOperationId = (await readRecoveryRecord(db))?.operation_id ?? null;
                entryPair = await readPair(db);
                completed = await restore(bytes, signal, {
                  database: db,
                  assertParticipants: reservation.assertParticipants,
                });
                return completed;
              },
              async (db) => {
                const record = await readRecoveryRecord(db);
                const pair = await readPair(db);
                if (
                  !completed ||
                  record?.phase !== 'FINALIZED' ||
                  record.operation_id !== completed.operationId ||
                  record.backup_file_sha256 !== targetIdentity.targetFileSha256 ||
                  pair.schema !== 4 ||
                  pair.rowsSha256 !== completed.targetRowsSha256 ||
                  pair.setting !== record.target_design_value
                )
                  throw new Error('Integrated restore terminal verification failed');
              },
              signal,
              async (db) => {
                const recover = createRecoveryService({
                  runFeature: (operation) => operation(db),
                  readSettings: deps.restore.readSettings,
                  writeSettings: deps.restore.writeSettings,
                  assertOwner: () => {
                    if (!deps.restore.owner.isOwned())
                      throw new Error('Integrated recovery ownership lost');
                  },
                  now: deps.restore.now,
                });
                await recover();
                const record = await readRecoveryRecord(db);
                const pair = await readPair(db);
                if (!record || record.operation_id === priorOperationId) {
                  if (
                    !entryPair ||
                    pair.schema !== entryPair.schema ||
                    pair.rowsSha256 !== entryPair.rowsSha256 ||
                    pair.setting !== entryPair.setting
                  )
                    throw new Error('Original pair could not be verified');
                  return;
                }
                if (record.backup_file_sha256 !== targetIdentity.targetFileSha256)
                  throw new Error('Recovery target differs from confirmation');
                const expectedRows =
                  record.phase === 'ABORTED'
                    ? record.original_rows_sha256
                    : record.phase === 'FINALIZED'
                      ? record.target_rows_sha256
                      : null;
                const expectedSetting =
                  record.phase === 'ABORTED'
                    ? record.prior_design_value
                    : record.phase === 'FINALIZED'
                      ? record.target_design_value
                      : null;
                if (
                  !expectedRows ||
                  pair.schema !== 4 ||
                  pair.rowsSha256 !== expectedRows ||
                  pair.setting !== expectedSetting
                )
                  throw new Error('Integrated recovery terminal pair could not be verified');
              },
            );
          } catch (error) {
            session.cancel();
            throw error;
          }
        },
      };
    },
  };
}
