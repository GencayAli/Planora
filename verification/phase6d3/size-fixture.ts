import { exportBackupBytes } from '../../src/storage/backup-export';
import { featureDatabase } from '../../src/storage/feature-database';
import { CANDIDATE_MAX_BYTES } from './backup-only-controller';

const notebook = '00000000-0000-4000-8000-00000000d301';
const section = '00000000-0000-4000-8000-00000000d302';
const page = (index: number) =>
  `00000000-0000-4000-8000-${(0xd303 + index).toString(16).padStart(12, '0')}`;
const maxPageBytes = 1_048_576;

/** Disposable-profile fixture only; no production import references this module. */
export async function prepareExactMiB(sizeMiB: 1 | 3 | 5): Promise<number> {
  const targetBytes = sizeMiB * 1_048_576;
  await featureDatabase.run((db) =>
    db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR IGNORE INTO notes_notebooks
         (id,title,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
         VALUES (?, 'Synthetic size notebook', 0, 1, 1, 1, NULL)`,
        notebook,
      );
      await db.runAsync(
        `INSERT OR IGNORE INTO notes_sections
         (id,notebook_id,title,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
         VALUES (?, ?, 'Synthetic size section', 0, 1, 1, 1, NULL)`,
        section,
        notebook,
      );
      for (let index = 0; index < 6; index++) {
        await db.runAsync(
          `INSERT OR IGNORE INTO notes_pages
           (id,section_id,title,content_text,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
           VALUES (?, ?, ?, '', ?, 1, 1, 1, NULL)`,
          page(index),
          section,
          `Synthetic size page ${index + 1}`,
          index,
        );
        await db.runAsync('UPDATE notes_pages SET content_text = ? WHERE id = ?', '', page(index));
      }
    }),
  );
  const base = (await exportBackupBytes()).length;
  let remaining = targetBytes - base;
  if (remaining < 0 || remaining > 6 * maxPageBytes)
    throw new Error('Disposable fixture cannot fit exact 5 MiB');
  await featureDatabase.run((db) =>
    db.withTransactionAsync(async () => {
      for (let index = 0; index < 6; index++) {
        const length = Math.min(maxPageBytes, remaining);
        remaining -= length;
        await db.runAsync(
          'UPDATE notes_pages SET content_text = ? WHERE id = ?',
          'x'.repeat(length),
          page(index),
        );
      }
    }),
  );
  if (remaining !== 0) throw new Error('Could not fill exact fixture');
  const exact = await exportBackupBytes(undefined, targetBytes);
  if (exact.length !== targetBytes) throw new Error('Exact size fixture mismatch');
  return exact.length;
}

export async function prepareExactFiveMiB(): Promise<number> {
  return prepareExactMiB(5);
}

export async function addOneByteToFixture(): Promise<void> {
  await featureDatabase.run((db) =>
    db.runAsync(
      'UPDATE notes_pages SET content_text = content_text || ? WHERE id = ?',
      'x',
      page(5),
    ),
  );
  const bytes = await exportBackupBytes();
  if (bytes.length !== CANDIDATE_MAX_BYTES + 1) throw new Error('5 MiB plus one fixture mismatch');
}
