import * as Crypto from 'expo-crypto';

import { backupConsistency } from './backup-consistency';
import { exportBackupBytes, readBackupSnapshot } from './backup-export';
import { type BackupSourceSchemaVersion, verifyBackupDocument } from './backup-format';
import { RESTORE_PREVIEW_MAX_BYTES, validateBackupForRestore } from './backup-validate';
import { digestBackupRows } from './restore-recovery';
import { getWebStorageOwnershipController } from './web-storage-ownership';
import { readSelectedWebBackup, requestWebBackupDownload } from './web-backup-file';

export type CurrentDataIdentity = Readonly<{
  sourceSchemaVersion: BackupSourceSchemaVersion;
  rowsSha256: string;
  designPreference: Readonly<{ present: boolean; value: string | null }>;
}>;

export type HandoffReceipt = Readonly<{
  exportId: string;
  exportFileSha256: string;
  exportPayloadSha256: string;
  verifiedReadbackSha256: string;
  backupBytes: number;
  verificationResult: 'exact-file-verified';
  currentData: CurrentDataIdentity;
}>;

type Owner = { isOwned(): boolean; subscribe(listener: () => void): () => void };

async function sha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, copy));
  if (digest.length !== 32) throw new Error('Invalid handoff SHA-256');
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sameIdentity(left: CurrentDataIdentity, right: CurrentDataIdentity): boolean {
  return (
    left.sourceSchemaVersion === right.sourceSchemaVersion &&
    left.rowsSha256 === right.rowsSha256 &&
    left.designPreference.present === right.designPreference.present &&
    left.designPreference.value === right.designPreference.value
  );
}

/** A receipt is evidence of one readback, never authorization to replace data. */
export function createPreRestoreHandoff(deps: {
  owner: Owner;
  exportCurrent(): Promise<Uint8Array>;
  currentIdentity(): Promise<CurrentDataIdentity>;
  requestDownload(bytes: Uint8Array): void;
  readSelected(file: Pick<File, 'size' | 'arrayBuffer'>): Promise<Uint8Array>;
  newExportId(): string;
}) {
  return {
    async begin() {
      if (!deps.owner.isOwned()) throw new Error('Backup handoff requires storage ownership');
      let invalid = false;
      let exported: Uint8Array | undefined;
      let receipt: HandoffReceipt | undefined;
      let deliveryRequested = false;
      const unsubscribe = deps.owner.subscribe(() => {
        if (!deps.owner.isOwned()) invalid = true;
      });
      const assertLive = () => {
        if (invalid || !deps.owner.isOwned()) throw new Error('Backup handoff ownership changed');
      };
      const dispose = () => {
        invalid = true;
        exported = undefined;
        receipt = undefined;
        unsubscribe();
      };
      try {
        exported = await deps.exportCurrent();
        assertLive();
        if (!(exported instanceof Uint8Array) || exported.length > RESTORE_PREVIEW_MAX_BYTES)
          throw new Error('Current backup exceeds pre-restore size limit');
        await validateBackupForRestore(exported);
        const payload = await verifyBackupDocument(exported);
        const currentData: CurrentDataIdentity = Object.freeze({
          sourceSchemaVersion: payload.sourceSchemaVersion,
          rowsSha256: await digestBackupRows(payload.datasets),
          designPreference: Object.freeze({ ...payload.settings.designPreference }),
        });
        const exportFileSha256 = await sha256(exported);
        const exportPayloadSha256 = await sha256(new TextEncoder().encode(JSON.stringify(payload)));
        const exportId = deps.newExportId();
        assertLive();
        return {
          requestDelivery() {
            assertLive();
            if (deliveryRequested || !exported)
              throw new Error('Backup delivery already requested');
            deps.requestDownload(exported);
            deliveryRequested = true; // A request is not evidence of a completed save.
          },
          async verifyReselectedFile(
            file: Pick<File, 'size' | 'arrayBuffer'>,
          ): Promise<HandoffReceipt> {
            assertLive();
            if (!deliveryRequested || !exported)
              throw new Error('Backup delivery must be requested before readback');
            const selected = await deps.readSelected(file);
            assertLive();
            if (selected.length !== exported.length)
              throw new Error('Selected backup byte length mismatch');
            await validateBackupForRestore(selected);
            const verifiedReadbackSha256 = await sha256(selected);
            if (
              verifiedReadbackSha256 !== exportFileSha256 ||
              selected.some((byte, index) => byte !== exported![index])
            )
              throw new Error('Selected backup does not match exported bytes');
            const now = await deps.currentIdentity();
            assertLive();
            if (!sameIdentity(currentData, now)) {
              dispose();
              throw new Error('Current application data changed after export');
            }
            receipt = Object.freeze({
              exportId,
              exportFileSha256,
              exportPayloadSha256,
              verifiedReadbackSha256,
              backupBytes: selected.length,
              verificationResult: 'exact-file-verified' as const,
              currentData,
            });
            exported = undefined;
            return receipt;
          },
          async assertCurrentUnchanged(): Promise<HandoffReceipt> {
            assertLive();
            if (!receipt) throw new Error('No verified backup handoff');
            const now = await deps.currentIdentity();
            assertLive();
            if (!sameIdentity(receipt.currentData, now)) {
              dispose();
              throw new Error('Current application data changed after readback');
            }
            return receipt;
          },
          /** Synchronous liveness check for a caller already holding a frozen data barrier. */
          assertReceiptLive(): HandoffReceipt {
            assertLive();
            if (!receipt) throw new Error('No verified backup handoff');
            return receipt;
          },
          dispose,
        };
      } catch (error) {
        dispose();
        throw error;
      }
    },
  };
}

async function currentWebIdentity(): Promise<CurrentDataIdentity> {
  const snapshot = await backupConsistency.withConsistentRead(async (db, design, signal) => ({
    ...(await readBackupSnapshot(db, signal, RESTORE_PREVIEW_MAX_BYTES)),
    design,
  }));
  return Object.freeze({
    sourceSchemaVersion: snapshot.sourceSchemaVersion,
    rowsSha256: await digestBackupRows(snapshot.rows),
    designPreference: Object.freeze({
      present: snapshot.design !== null,
      value: snapshot.design,
    }),
  });
}

/** No route calls this. A future reviewed UI may compose it on Web. */
export function createWebPreRestoreHandoff() {
  const owner = getWebStorageOwnershipController();
  return createPreRestoreHandoff({
    owner: {
      isOwned: () => owner.getSnapshot() === 'owned',
      subscribe: (listener) => owner.subscribe(listener),
    },
    exportCurrent: () => exportBackupBytes(undefined, RESTORE_PREVIEW_MAX_BYTES),
    currentIdentity: currentWebIdentity,
    requestDownload: requestWebBackupDownload,
    readSelected: readSelectedWebBackup,
    newExportId: () => crypto.randomUUID(),
  });
}
