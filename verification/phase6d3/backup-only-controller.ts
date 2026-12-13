import * as Crypto from 'expo-crypto';

import type { RestorePreview } from '../../src/storage/backup-validate';
import { validateBackupForRestore } from '../../src/storage/backup-validate';
import { exportBackupBytes } from '../../src/storage/backup-export';
import { readSelectedWebBackup, requestWebBackupDownload } from '../../src/storage/web-backup-file';

export const CANDIDATE_MAX_BYTES = 5_242_880;

export type Phase =
  | 'idle'
  | 'generating'
  | 'generated'
  | 'download-requested'
  | 'awaiting-selection'
  | 'verifying'
  | 'verified'
  | 'verification-failed'
  | 'selection-cancelled'
  | 'download-failed'
  | 'size-exceeded'
  | 'generation-failed'
  | 'inspecting'
  | 'inspected';

export type Result = Readonly<{
  filename: string;
  preview: RestorePreview;
  sha256: string;
  kind: 'generated' | 'existing';
}>;

export type BackupErrorCode =
  'size' | 'generation' | 'download' | 'read' | 'invalid' | 'mismatch' | 'integrity';

export type Snapshot = Readonly<{
  phase: Phase;
  busy: boolean;
  generatedBytes: number | null;
  requestedFilename: string | null;
  result: Result | null;
  error: BackupErrorCode | null;
}>;

type SelectedFile = Pick<File, 'name' | 'size' | 'arrayBuffer'>;
type Deps = {
  exportBytes(): Promise<Uint8Array>;
  download(bytes: Uint8Array): { filename: string; status: 'download-requested' };
  read(file: SelectedFile): Promise<Uint8Array>;
  validate(bytes: Uint8Array): Promise<RestorePreview>;
  hash(bytes: Uint8Array): Promise<string>;
};

async function sha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, copy));
  if (digest.length !== 32) throw new Error('SHA-256 result was invalid');
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const webDeps: Deps = {
  exportBytes: () => exportBackupBytes(undefined, CANDIDATE_MAX_BYTES),
  download: requestWebBackupDownload,
  read: readSelectedWebBackup,
  validate: validateBackupForRestore,
  hash: sha256,
};

class BackupUiFailure extends Error {
  constructor(readonly code: BackupErrorCode) {
    super(code);
  }
}

function limit(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > CANDIDATE_MAX_BYTES)
    throw new BackupUiFailure('size');
}

function codeFor(error: unknown, fallback: BackupErrorCode): BackupErrorCode {
  if (error instanceof BackupUiFailure) return error.code;
  // The exporter emits this fixed message for its per-call cap. Never publish the exception.
  if (
    fallback === 'generation' &&
    error instanceof Error &&
    error.message === 'Backup exceeds pre-restore size limit'
  )
    return 'size';
  return fallback;
}

/** Ephemeral backup-only session. A result is a readback observation, never a restore receipt. */
export function createBackupOnlyController(deps: Deps = webDeps) {
  let bytes: Uint8Array | null = null;
  let busy = false;
  let state: Snapshot = Object.freeze({
    phase: 'idle',
    busy,
    generatedBytes: null,
    requestedFilename: null,
    result: null,
    error: null,
  });
  const listeners = new Set<() => void>();
  const publish = (next: Partial<Snapshot>) => {
    state = Object.freeze({ ...state, ...next });
    listeners.forEach((listener) => listener());
  };
  const start = () => {
    if (busy) return false;
    busy = true;
    publish({ busy: true });
    return true;
  };
  const finish = () => {
    busy = false;
    publish({ busy: false });
  };
  const selected = async (
    file: SelectedFile,
  ): Promise<{ bytes: Uint8Array; preview: RestorePreview; hash: string }> => {
    limit(file.size); // Before arrayBuffer allocates.
    let read: Uint8Array;
    try {
      read = await deps.read(file);
    } catch {
      throw new BackupUiFailure('read');
    }
    limit(read.byteLength);
    if (read.byteLength !== file.size) throw new BackupUiFailure('read');
    let preview: RestorePreview;
    try {
      preview = await deps.validate(read);
    } catch {
      throw new BackupUiFailure('invalid');
    }
    let hash: string;
    try {
      hash = await deps.hash(read);
    } catch {
      throw new BackupUiFailure('integrity');
    }
    return { bytes: read, preview, hash };
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async generate() {
      if (!start()) return;
      bytes = null;
      publish({
        phase: 'generating',
        error: null,
        result: null,
        generatedBytes: null,
        requestedFilename: null,
      });
      try {
        const generated = await deps.exportBytes();
        limit(generated.byteLength);
        await deps.validate(generated);
        bytes = generated;
        publish({ phase: 'generated', generatedBytes: bytes.length, requestedFilename: null });
      } catch (error) {
        const code = codeFor(error, 'generation');
        publish({
          phase: code === 'size' ? 'size-exceeded' : 'generation-failed',
          error: code,
        });
      } finally {
        finish();
      }
    },
    download() {
      if (!bytes || !start()) return;
      try {
        const request = deps.download(bytes);
        publish({
          phase: 'download-requested',
          requestedFilename: request.filename,
          error: null,
          result: null,
        });
      } catch {
        publish({ phase: 'download-failed', error: 'download' });
      } finally {
        finish();
      }
    },
    awaitSelection() {
      if (!bytes || busy) return;
      publish({ phase: 'awaiting-selection', error: null });
    },
    awaitInspection() {
      if (busy) return;
      publish({ phase: 'awaiting-selection', error: null });
    },
    cancelSelection() {
      if (busy || state.phase !== 'awaiting-selection') return;
      publish({ phase: 'selection-cancelled', error: null });
    },
    async verify(file: SelectedFile) {
      if (!bytes || !start()) return;
      publish({ phase: 'verifying', result: null, error: null });
      try {
        const readback = await selected(file);
        if (
          readback.bytes.length !== bytes.length ||
          readback.bytes.some((byte, index) => byte !== bytes![index])
        )
          throw new BackupUiFailure('mismatch');
        let originalHash: string;
        try {
          originalHash = await deps.hash(bytes);
        } catch {
          throw new BackupUiFailure('integrity');
        }
        if (readback.hash !== originalHash) throw new BackupUiFailure('integrity');
        publish({
          phase: 'verified',
          result: Object.freeze({
            filename: file.name,
            preview: readback.preview,
            sha256: readback.hash,
            kind: 'generated',
          }),
        });
      } catch (error) {
        const code = codeFor(error, 'invalid');
        publish({ phase: code === 'size' ? 'size-exceeded' : 'verification-failed', error: code });
      } finally {
        finish();
      }
    },
    async inspect(file: SelectedFile) {
      if (!start()) return;
      publish({ phase: 'inspecting', result: null, error: null });
      try {
        const inspected = await selected(file);
        publish({
          phase: 'inspected',
          result: Object.freeze({
            filename: file.name,
            preview: inspected.preview,
            sha256: inspected.hash,
            kind: 'existing',
          }),
        });
      } catch (error) {
        const code = codeFor(error, 'invalid');
        publish({ phase: code === 'size' ? 'size-exceeded' : 'verification-failed', error: code });
      } finally {
        finish();
      }
    },
    hasGenerated: () => bytes !== null,
  };
}
