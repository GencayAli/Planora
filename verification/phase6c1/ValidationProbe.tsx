import { useEffect } from 'react';

import Index from '../../src/app/index';
import { backupConsistency } from '../../src/storage/backup-consistency';
import { exportBackupBytes, readBackupRows } from '../../src/storage/backup-export';
import {
  validateBackupForRestore,
  RESTORE_PREVIEW_MAX_BYTES,
} from '../../src/storage/backup-validate';
import { featureDatabase } from '../../src/storage/feature-database';
import {
  readRawDesignPreference,
  sqliteDesignPreferenceRepository,
} from '../../src/features/settings/infrastructure/sqlite-design-preference';

const notebook = '00000000-0000-4000-8000-000000000101';
const section = '00000000-0000-4000-8000-000000000102';
const pageId = (index: number) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
const oneMiB = 1_048_576;

export default function ValidationProbe() {
  useEffect(() => {
    const api = {
      async seed() {
        await featureDatabase.run(async (db) =>
          db.withTransactionAsync(async () => {
            await db.execAsync(`INSERT INTO calendar_appointments
            (id,title,description,profile_key,time_zone_id,start_local_date,start_local_time,
             start_offset_seconds,start_utc_ms,end_local_date,end_local_time,end_offset_seconds,
             end_utc_ms,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('00000000-0000-4000-8000-000000000103','Synthetic calendar',NULL,
              'work','Europe/Berlin','2026-11-21','10:00',3600,100,
              '2026-11-21','11:00',3600,200,1,2,2,2);
            INSERT INTO tasks_items
            (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
             sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('legacy-synthetic-task','Synthetic task','', 'personal',NULL,0,NULL,7,1,1,1,NULL);
            INSERT INTO notes_notebooks
            (id,title,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('${notebook}','Synthetic notebook',0,1,1,1,NULL);
            INSERT INTO notes_sections
            (id,notebook_id,title,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('${section}','${notebook}','Synthetic section',0,1,1,1,NULL);`);
            for (let index = 1; index <= 10; index++)
              await db.runAsync(
                `INSERT INTO notes_pages
              (id,section_id,title,content_text,position,created_at_utc_ms,
               modified_at_utc_ms,revision,deleted_at_utc_ms)
              VALUES (?, ?, ?, '', ?, 1, 2, 2, ?)`,
                pageId(index),
                section,
                `Synthetic page ${index}`,
                index,
                index % 3 === 0 ? 2 : null,
              );
          }),
        );
        await sqliteDesignPreferenceRepository.write('digital-workspace');
        const base = (await exportBackupBytes()).length;
        let remaining = RESTORE_PREVIEW_MAX_BYTES - base;
        await featureDatabase.run(async (db) =>
          db.withTransactionAsync(async () => {
            for (let index = 1; index <= 10; index++) {
              const length = Math.min(oneMiB, remaining);
              remaining -= length;
              await db.runAsync(
                'UPDATE notes_pages SET content_text = ? WHERE id = ?',
                'x'.repeat(length),
                pageId(index),
              );
            }
          }),
        );
        if (remaining !== 0) throw new Error('Could not construct exact 10 MiB fixture');
      },
      async fingerprint() {
        const stable = await backupConsistency.withConsistentRead(async (db, design, signal) =>
          JSON.stringify({ rows: await readBackupRows(db, signal), design }),
        );
        const digest = new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable)),
        );
        return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      },
      async preview() {
        const before = await api.fingerprint();
        const bytes = await exportBackupBytes();
        const start = performance.now();
        const result = await validateBackupForRestore(bytes);
        const validationMs = performance.now() - start;
        const after = await api.fingerprint();
        return {
          result,
          validationMs,
          unchanged: before === after,
          noteContentExposed: JSON.stringify(result).includes('x'.repeat(100)),
        };
      },
      async invalidInput() {
        const before = await api.fingerprint();
        const malformed = await validateBackupForRestore(new TextEncoder().encode('{')).then(
          () => 'unexpected success',
          (error) => String(error),
        );
        const oversized = await validateBackupForRestore(
          new Uint8Array(RESTORE_PREVIEW_MAX_BYTES + 1),
        ).then(
          () => 'unexpected success',
          (error) => String(error),
        );
        const after = await api.fingerprint();
        return { malformed, oversized, unchanged: before === after };
      },
      rawSetting: readRawDesignPreference,
      async counts() {
        return featureDatabase.run(async (db) => {
          const pages = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM notes_pages',
          );
          const calendar = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM calendar_appointments',
          );
          const tasks = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM tasks_items',
          );
          return { pages: pages?.count, calendar: calendar?.count, tasks: tasks?.count };
        });
      },
    };
    const registry = window as unknown as { __phase6c1?: typeof api };
    registry.__phase6c1 = api;
    return () => {
      delete registry.__phase6c1;
    };
  }, []);
  return <Index initialScreen="notes" />;
}
