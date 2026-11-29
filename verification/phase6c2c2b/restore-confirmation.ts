/** Isolated verification contract. No production route or restore engine imports this module. */
import * as Crypto from 'expo-crypto';

import { verifyBackupDocument } from '../../src/storage/backup-format';
import {
  RESTORE_PREVIEW_MAX_BYTES,
  validateBackupForRestore,
} from '../../src/storage/backup-validate';
import type { CurrentDataIdentity, HandoffReceipt } from '../../src/storage/pre-restore-handoff';

export const REPLACEMENT_DISCLOSURE =
  'Restoring this backup will replace all current Calendar, Notes, and Tasks data and the saved Settings preference.';
export const CONFIRMATION_LIFETIME_MS = 60_000;

type SelectedFile = Pick<File, 'size' | 'arrayBuffer'>;
type Owner = { isOwned(): boolean; subscribe(listener: () => void): () => void };
type Handoff = {
  assertCurrentUnchanged(): Promise<HandoffReceipt>;
  assertReceiptLive(): HandoffReceipt;
};
type State = 'pending' | 'confirmed' | 'consumed' | 'invalid';

export type ConfirmationRecord = Readonly<{
  operationId: string;
  currentData: CurrentDataIdentity;
  protectionExportId: string;
  protectionFileSha256: string;
  protectionPayloadSha256: string;
  protectionBytes: number;
  handoffResult: 'exact-file-verified';
  targetFileSha256: string;
  targetPayloadSha256: string;
  targetBytes: number;
  targetSourceSchemaVersion: 3 | 4;
  replacementScope: 'all-calendar-notes-tasks-and-design-preference';
  expiresAtMs: number;
  userConfirmed: boolean;
  validity: State;
}>;

async function sha256(bytes: Uint8Array): Promise<string> {
  const input = bytes.slice();
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, input));
  if (digest.length !== 32) throw new Error('Invalid SHA-256 result');
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sameCurrent(a: CurrentDataIdentity, b: CurrentDataIdentity): boolean {
  return (
    a.sourceSchemaVersion === b.sourceSchemaVersion &&
    a.rowsSha256 === b.rowsSha256 &&
    a.designPreference.present === b.designPreference.present &&
    a.designPreference.value === b.designPreference.value
  );
}

function sameReceipt(a: HandoffReceipt, b: HandoffReceipt): boolean {
  return (
    a === b &&
    a.verificationResult === 'exact-file-verified' &&
    a.exportFileSha256 === a.verifiedReadbackSha256 &&
    sameCurrent(a.currentData, b.currentData)
  );
}

export function createRestoreConfirmationHarness(deps: {
  owner: Owner;
  readSelected(file: SelectedFile): Promise<Uint8Array>;
  /** The callback must run under the same exclusive owner, admission barrier and feature FIFO. */
  withFrozenGate<T>(run: (current: CurrentDataIdentity) => Promise<T>): Promise<T>;
  now(): number;
  newOperationId(): string;
}) {
  return {
    async prepare(handoff: Handoff, protectionFile: SelectedFile, targetFile: SelectedFile) {
      if (!deps.owner.isOwned()) throw new Error('Storage ownership required');
      const receipt = await handoff.assertCurrentUnchanged();
      if (!sameReceipt(receipt, handoff.assertReceiptLive())) throw new Error('Handoff changed');
      const protection = await deps.readSelected(protectionFile);
      await validateBackupForRestore(protection);
      if (
        protection.length !== receipt.backupBytes ||
        (await sha256(protection)) !== receipt.exportFileSha256
      )
        throw new Error('Protection backup identity changed');
      const selected = await deps.readSelected(targetFile);
      if (selected.length > RESTORE_PREVIEW_MAX_BYTES) throw new Error('Target backup too large');
      const targetBytes = selected.slice();
      const preview = await validateBackupForRestore(targetBytes);
      const payload = await verifyBackupDocument(targetBytes);
      const targetFileSha256 = await sha256(targetBytes);
      const targetPayloadSha256 = await sha256(new TextEncoder().encode(JSON.stringify(payload)));
      if (!deps.owner.isOwned() || !sameReceipt(receipt, handoff.assertReceiptLive()))
        throw new Error('Handoff ownership changed');
      const createdAt = deps.now();
      if (!Number.isSafeInteger(createdAt) || createdAt < 0)
        throw new Error('Invalid confirmation clock');
      let state: State = 'pending';
      let userConfirmed = false;
      const unsubscribe = deps.owner.subscribe(() => {
        if (!deps.owner.isOwned()) state = 'invalid';
      });
      const invalidate = () => {
        state = 'invalid';
        unsubscribe();
      };
      const assertValid = () => {
        if (!deps.owner.isOwned() || deps.now() >= createdAt + CONFIRMATION_LIFETIME_MS) {
          invalidate();
          throw new Error('Confirmation expired or ownership lost');
        }
        if (state !== 'confirmed') throw new Error('Confirmation is not available');
      };
      const base = Object.freeze({
        operationId: deps.newOperationId(),
        currentData: Object.freeze({
          sourceSchemaVersion: receipt.currentData.sourceSchemaVersion,
          rowsSha256: receipt.currentData.rowsSha256,
          designPreference: Object.freeze({ ...receipt.currentData.designPreference }),
        }),
        protectionExportId: receipt.exportId,
        protectionFileSha256: receipt.exportFileSha256,
        protectionPayloadSha256: receipt.exportPayloadSha256,
        protectionBytes: receipt.backupBytes,
        handoffResult: receipt.verificationResult,
        targetFileSha256,
        targetPayloadSha256,
        targetBytes: targetBytes.length,
        targetSourceSchemaVersion: preview.sourceSchemaVersion,
        replacementScope: 'all-calendar-notes-tasks-and-design-preference' as const,
        expiresAtMs: createdAt + CONFIRMATION_LIFETIME_MS,
      });
      const record = (): ConfirmationRecord => {
        if (deps.now() >= base.expiresAtMs && state !== 'consumed') invalidate();
        return Object.freeze({ ...base, userConfirmed, validity: state });
      };
      return {
        record,
        disclosure: REPLACEMENT_DISCLOSURE,
        /** The accept capability exists only during this review callback. */
        async review(present: (text: string, accept: () => void) => Promise<void>) {
          if (state !== 'pending') throw new Error('Confirmation review unavailable');
          let accepted = false;
          let open = true;
          try {
            await present(REPLACEMENT_DISCLOSURE, () => {
              if (!open) throw new Error('Consent action is no longer active');
              accepted = true;
            });
            open = false;
            if (state !== 'pending') throw new Error('Confirmation review invalidated');
            if (!accepted) {
              invalidate();
              return;
            }
            if (!deps.owner.isOwned() || deps.now() >= base.expiresAtMs) {
              invalidate();
              throw new Error('Confirmation expired or ownership lost');
            }
            userConfirmed = true;
            state = 'confirmed';
          } catch (error) {
            open = false;
            invalidate();
            throw error;
          }
        },
        cancel() {
          if (state !== 'consumed') invalidate();
        },
        /** Test-only use callback stays inside the frozen critical section; no reusable grant escapes. */
        async verifyFinalGate(testOnlyUse: (validatedTarget: Uint8Array) => Promise<void>) {
          assertValid();
          state = 'consumed'; // Consume before the first await, including failed attempts.
          try {
            await deps.withFrozenGate(async (current) => {
              if (
                !deps.owner.isOwned() ||
                deps.now() >= base.expiresAtMs ||
                !sameCurrent(current, base.currentData) ||
                !sameReceipt(receipt, handoff.assertReceiptLive())
              )
                throw new Error('Final gate identity changed');
              const held = await deps.readSelected(protectionFile);
              await validateBackupForRestore(held);
              if (
                held.length !== base.protectionBytes ||
                (await sha256(held)) !== base.protectionFileSha256
              )
                throw new Error('Protection backup identity changed');
              const repeated = await validateBackupForRestore(targetBytes);
              const selectedAgain = await deps.readSelected(targetFile);
              if (
                repeated.backupBytes !== base.targetBytes ||
                repeated.sourceSchemaVersion !== base.targetSourceSchemaVersion ||
                (await sha256(targetBytes)) !== base.targetFileSha256 ||
                selectedAgain.length !== base.targetBytes ||
                (await sha256(selectedAgain)) !== base.targetFileSha256
              )
                throw new Error('Target backup identity changed');
              if (!deps.owner.isOwned() || deps.now() >= base.expiresAtMs)
                throw new Error('Final gate ownership or time changed');
              await testOnlyUse(targetBytes);
              if (state !== 'consumed' || !deps.owner.isOwned())
                throw new Error('Final gate ownership changed during use');
            });
          } catch (error) {
            invalidate();
            throw error;
          } finally {
            unsubscribe();
          }
        },
      };
    },
  };
}
