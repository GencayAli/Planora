import { useEffect } from 'react';

import Index from '../../src/app/index';
import { backupConsistency } from '../../src/storage/backup-consistency';
import { backupAdmission } from '../../src/storage/backup-admission';
import { featureDatabase } from '../../src/storage/feature-database';
import {
  readRawDesignPreference,
  sqliteDesignPreferenceRepository,
} from '../../src/features/settings/infrastructure/sqlite-design-preference';

export default function ConsistencyProbe() {
  useEffect(() => {
    let releaseHeld: (() => void) | undefined;
    let heldStatus = 'idle';
    const snapshot = () =>
      backupConsistency.withConsistentRead(async (db, designPreference) => {
        const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
        const notebooks = await db.getFirstAsync<{ count: number }>(
          'SELECT count(*) AS count FROM notes_notebooks',
        );
        const page = await db.getFirstAsync<{ content_text: string }>(
          'SELECT content_text FROM notes_pages ORDER BY id LIMIT 1',
        );
        const tasks = await db.getFirstAsync<{ count: number }>(
          'SELECT count(*) AS count FROM tasks_items',
        );
        const calendar = await db.getFirstAsync<{ count: number }>(
          'SELECT count(*) AS count FROM calendar_appointments',
        );
        return {
          version: version?.user_version,
          designPreference,
          notebooks: notebooks?.count,
          pageContent: page?.content_text ?? null,
          tasks: tasks?.count,
          calendar: calendar?.count,
        };
      });
    const api = {
      snapshot,
      startHeld() {
        heldStatus = 'starting';
        void backupConsistency
          .withConsistentRead(async () => {
            heldStatus = 'held';
            await new Promise<void>((resolve) => {
              releaseHeld = resolve;
            });
            return true;
          })
          .then(
            () => {
              heldStatus = 'done';
            },
            (error) => {
              heldStatus = `error: ${String(error)}`;
            },
          );
      },
      heldStatus: () => heldStatus,
      releaseHeld: () => releaseHeld?.(),
      async settingDuringHeld() {
        try {
          await sqliteDesignPreferenceRepository.write('elegant-planner');
          return 'unexpected success';
        } catch (error) {
          return String(error);
        }
      },
      rawSetting: readRawDesignPreference,
      seedFeatureRows: () =>
        featureDatabase.run(async (db) => {
          const created = 1795250000000;
          await db.withTransactionAsync(async () => {
            await db.runAsync(
              `INSERT INTO calendar_appointments
                (id,title,description,profile_key,time_zone_id,start_local_date,start_local_time,
                 start_offset_seconds,start_utc_ms,end_local_date,end_local_time,end_offset_seconds,
                 end_utc_ms,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
              '123e4567-e89b-42d3-a456-426614174001',
              'Synthetic schedule',
              null,
              'work',
              'UTC',
              '2026-11-21',
              '10:00',
              0,
              1795255200000,
              '2026-11-21',
              '11:00',
              0,
              1795258800000,
              created,
              created,
              1,
              null,
            );
            await db.runAsync(
              `INSERT INTO tasks_items
                (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
                 sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
              '123e4567-e89b-42d3-a456-426614174002',
              'Synthetic task',
              '',
              'personal',
              null,
              0,
              null,
              0,
              created,
              created,
              1,
              null,
            );
          });
        }),
      async featureWriteDuringHeld() {
        try {
          await featureDatabase.run(async (db) =>
            db.runAsync('UPDATE tasks_items SET title = title'),
          );
          return 'unexpected success';
        } catch (error) {
          return String(error);
        }
      },
      failingParticipant() {
        return backupAdmission.registerNotes({
          freezeEdits: () => undefined,
          flushAndVerify: async () => {
            throw new Error('synthetic autosave failure');
          },
          resumeEdits: () => undefined,
        });
      },
    };
    const registry = window as unknown as { __phase6b1?: typeof api };
    registry.__phase6b1 = api;
    return () => {
      releaseHeld?.();
      delete registry.__phase6b1;
    };
  }, []);
  return <Index initialScreen="notes" />;
}
