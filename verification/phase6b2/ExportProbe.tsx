import { useEffect } from 'react';

import Index from '../../src/app/index';
import { exportBackupBytes } from '../../src/storage/backup-export';
import { verifyBackupDocument } from '../../src/storage/backup-format';
import { featureDatabase } from '../../src/storage/feature-database';

const calendarId = '123e4567-e89b-42d3-a456-426614174001';
const taskId = '123e4567-e89b-42d3-a456-426614174002';

export default function ExportProbe() {
  useEffect(() => {
    const api = {
      async seed() {
        await featureDatabase.run(async (db) => {
          await db.withTransactionAsync(async () => {
            await db.execAsync(`INSERT INTO calendar_appointments
              (id,title,description,profile_key,time_zone_id,start_local_date,start_local_time,
               start_offset_seconds,start_utc_ms,end_local_date,end_local_time,end_offset_seconds,
               end_utc_ms,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
              VALUES ('${calendarId}','Synthetic 64 bit',NULL,'work','Europe/Berlin',
                '2026-11-21','10:00',3600,9007199254740993,
                '2026-11-21','11:00',3600,9007199254740994,1,2,3,2);
              INSERT INTO tasks_items
              (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
               sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
              VALUES ('${taskId}','Synthetic task','Text','personal',NULL,2,NULL,17,1,1,1,NULL);`);
          });
        });
      },
      async integerBridge() {
        return featureDatabase.run(async (db) => {
          const row = await db.getFirstAsync<{ numeric: number | bigint; exact: string }>(
            `SELECT start_utc_ms AS numeric, CAST(start_utc_ms AS TEXT) AS exact
             FROM calendar_appointments WHERE id = ?`,
            calendarId,
          );
          return {
            numeric: String(row?.numeric),
            numericType: typeof row?.numeric,
            exact: row?.exact,
          };
        });
      },
      async exportSummary() {
        const bytes = await exportBackupBytes();
        const payload = await verifyBackupDocument(bytes);
        const text = new TextDecoder().decode(bytes);
        return {
          length: bytes.length,
          digest: JSON.parse(text).digest.hex,
          counts: payload.counts,
          design: payload.settings.designPreference,
          calendar: payload.datasets.calendarAppointments[0],
          task: payload.datasets.tasksItems[0],
          page: payload.datasets.notesPages[0],
        };
      },
      rawState() {
        return featureDatabase.run(async (db) => {
          const calendar = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM calendar_appointments',
          );
          const tasks = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM tasks_items',
          );
          const pages = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM notes_pages',
          );
          return { calendar: calendar?.count, tasks: tasks?.count, pages: pages?.count };
        });
      },
    };
    const registry = window as unknown as { __phase6b2?: typeof api };
    registry.__phase6b2 = api;
    return () => {
      delete registry.__phase6b2;
    };
  }, []);
  return <Index initialScreen="notes" />;
}
