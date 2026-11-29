import { RESTORE_PREVIEW_MAX_BYTES } from './backup-validate';

/** Requests a browser download. The caller must separately reselect and verify the saved file. */
export function requestWebBackupDownload(
  bytes: Uint8Array,
  filename = 'planora-before-restore.json',
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    throw new Error('Web backup download is unavailable');
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length === 0 ||
    bytes.length > RESTORE_PREVIEW_MAX_BYTES
  )
    throw new Error('Backup exceeds pre-restore size limit');
  if (!/^planora-[a-z0-9-]+\.json$/.test(filename))
    throw new Error('Invalid backup download filename');
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: 'application/json' }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
    }
  } finally {
    // The delay permits browser download handling; it is not proof of saved bytes.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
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
