import { RESTORE_PREVIEW_MAX_BYTES } from './backup-validate';

export type BackupDownloadRequest = Readonly<{
  filename: string;
  status: 'download-requested';
}>;

/** A new unpredictable name for every attempt, including identical bytes in one millisecond. */
export function createBackupDownloadFilename(): string {
  const webCrypto = globalThis.crypto;
  if (!webCrypto) throw new Error('Secure backup filename generation is unavailable');
  let identifier: string;
  if (typeof webCrypto.randomUUID === 'function') {
    identifier = webCrypto.randomUUID();
  } else if (typeof webCrypto.getRandomValues === 'function') {
    const random = new Uint8Array(16);
    webCrypto.getRandomValues(random);
    identifier = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } else {
    throw new Error('Secure backup filename generation is unavailable');
  }
  const timestamp = new Date().toISOString().replace(/[-:.]/g, '');
  return `Planora_Backup_${timestamp}_${identifier}.json`;
}

/** Requests a browser download. The caller must separately reselect and verify the saved file. */
export function requestWebBackupDownload(bytes: Uint8Array): BackupDownloadRequest {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    throw new Error('Web backup download is unavailable');
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length === 0 ||
    bytes.length > RESTORE_PREVIEW_MAX_BYTES
  )
    throw new Error('Backup exceeds pre-restore size limit');
  const filename = createBackupDownloadFilename();
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: 'application/json' }));
  let requested = false;
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.appendChild(link);
    try {
      link.click();
      requested = true;
    } finally {
      link.remove();
    }
  } finally {
    if (requested) {
      // The delay permits browser download handling; it is not proof of saved bytes.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else {
      URL.revokeObjectURL(url);
    }
  }
  return Object.freeze({ filename, status: 'download-requested' as const });
}

/** File must come from a user selection; reject size before allocating its bytes. */
export async function readSelectedWebBackup(
  file: Pick<File, 'size' | 'arrayBuffer'>,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(file.size) || file.size === 0 || file.size > RESTORE_PREVIEW_MAX_BYTES)
    throw new Error('Selected backup exceeds pre-restore size limit');
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength !== file.size || buffer.byteLength > RESTORE_PREVIEW_MAX_BYTES)
    throw new Error('Selected backup byte length changed');
  return new Uint8Array(buffer);
}
