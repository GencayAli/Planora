import { useEffect } from 'react';

import Index from '../../src/app/index';
import {
  sqliteDesignPreferenceRepository,
  readRawDesignPreference,
  writeRawDesignPreferenceForRecovery,
} from '../../src/features/settings/infrastructure/sqlite-design-preference';
import { createBackupPayload, encodeBackup } from '../../src/storage/backup-format';
import { readBackupSnapshot, exportBackupBytes } from '../../src/storage/backup-export';
import { validateBackupForRestore } from '../../src/storage/backup-validate';
import { featureDatabase } from '../../src/storage/feature-database';
import {
  digestBackupRows,
  insertPreparedRecovery,
  markCommittedInTransaction,
  readRecoveryRecord,
} from '../../src/storage/restore-recovery';

export default function RecoveryProbe() {
  useEffect(() => {
    let operationId: string | null = null;
    const api = {
      async seed() {
        await featureDatabase.run(async (db) =>
          db.withTransactionAsync(async () => {
            await db.execAsync(`INSERT INTO calendar_appointments
            (id,title,profile_key,time_zone_id,start_local_date,start_local_time,start_offset_seconds,
             start_utc_ms,end_local_date,end_local_time,end_offset_seconds,end_utc_ms,
             created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('00000000-0000-4000-8000-000000000001','Synthetic calendar','work','Europe/Berlin',
              '2026-11-22','09:00',3600,9007199254740993,'2026-11-22','10:00',3600,
              9007199254740994,1,2,2,2);
            INSERT INTO notes_notebooks (id,title,position,created_at_utc_ms,modified_at_utc_ms,revision)
              VALUES ('00000000-0000-4000-8000-000000000002','Synthetic notebook',0,1,1,1);
            INSERT INTO notes_sections (id,notebook_id,title,position,created_at_utc_ms,modified_at_utc_ms,revision)
              VALUES ('00000000-0000-4000-8000-000000000003',
              '00000000-0000-4000-8000-000000000002','Synthetic section',0,1,1,1);
            INSERT INTO notes_pages (id,section_id,title,content_text,position,created_at_utc_ms,modified_at_utc_ms,revision)
              VALUES ('00000000-0000-4000-8000-000000000004',
              '00000000-0000-4000-8000-000000000003','Synthetic page','Unicode 😀',0,1,1,1);
            INSERT INTO tasks_items (id,title,description,profile_key,priority,sort_order,
              created_at_utc_ms,modified_at_utc_ms,revision)
              VALUES ('synthetic-task','Original','', 'personal',0,0,1,1,1)`);
          }),
        );
        await sqliteDesignPreferenceRepository.write('digital-workspace');
      },
      async state() {
        const feature = await featureDatabase.run(async (db) => ({
          version: (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))
            ?.user_version,
          phase: (await readRecoveryRecord(db))?.phase ?? null,
          task:
            (await db.getFirstAsync<{ title: string }>('SELECT title FROM tasks_items'))?.title ??
            null,
        }));
        return { ...feature, design: await readRawDesignPreference() };
      },
      async exportSummary() {
        const bytes = await exportBackupBytes();
        const preview = await validateBackupForRestore(bytes);
        const text = new TextDecoder().decode(bytes);
        return {
          preview,
          recoveryMetadataInFile: text.includes('restore_recovery'),
          exactInteger: text.includes('9007199254740993'),
        };
      },
      async validateSyntheticV3() {
        const rows = await featureDatabase.run(async (db) => (await readBackupSnapshot(db)).rows);
        const bytes = await encodeBackup(createBackupPayload(rows, 'digital-workspace', 42, 3));
        return (await validateBackupForRestore(bytes)).sourceSchemaVersion;
      },
      async setSyntheticDesign(value: string | null) {
        await writeRawDesignPreferenceForRecovery({ present: value !== null, value });
        return readRawDesignPreference();
      },
      async prepare(writeTargetSetting: boolean, targetTitle = 'Target') {
        const prior = await readRawDesignPreference();
        const snapshot = await featureDatabase.run(async (db) => readBackupSnapshot(db));
        const target = structuredClone(snapshot.rows);
        target.tasksItems[0]!.title = targetTitle;
        operationId = crypto.randomUUID();
        const now = Date.now();
        const originalDigest = await digestBackupRows(snapshot.rows);
        const targetDigest = await digestBackupRows(target);
        await featureDatabase.run((db) =>
          insertPreparedRecovery(db, {
            protocol_version: 1,
            operation_id: operationId!,
            backup_file_sha256: 'a'.repeat(64),
            backup_payload_sha256: 'b'.repeat(64),
            backup_byte_length: 1000,
            backup_format_version: 1,
            source_schema_version: 3,
            target_schema_version: 4,
            backup_created_at_utc_ms: now,
            prior_design_present: prior === null ? 0 : 1,
            prior_design_value: prior,
            target_design_present: 1,
            target_design_value: 'elegant-planner',
            rowset_digest_version: 1,
            original_rows_sha256: originalDigest,
            target_rows_sha256: targetDigest,
            target_calendar_appointments_count: target.calendarAppointments.length,
            target_notes_notebooks_count: target.notesNotebooks.length,
            target_notes_sections_count: target.notesSections.length,
            target_notes_pages_count: target.notesPages.length,
            target_tasks_items_count: target.tasksItems.length,
            prepared_at_utc_ms: now,
          }),
        );
        if (writeTargetSetting)
          await writeRawDesignPreferenceForRecovery({ present: true, value: 'elegant-planner' });
        return api.state();
      },
      async commit() {
        if (!operationId) throw new Error('No synthetic operation');
        await featureDatabase.run((db) =>
          db.withTransactionAsync(async () => {
            await db.runAsync(
              "UPDATE tasks_items SET title = 'Target' WHERE id = 'synthetic-task'",
            );
            await markCommittedInTransaction(db, operationId!, Date.now());
          }),
        );
        return api.state();
      },
      interruptTransaction() {
        if (!operationId) throw new Error('No synthetic operation');
        const currentOperation = operationId;
        void featureDatabase.run((db) =>
          db.withTransactionAsync(async () => {
            await db.runAsync(
              "UPDATE tasks_items SET title = 'TransactionTarget' WHERE id = 'synthetic-task'",
            );
            await markCommittedInTransaction(db, currentOperation, Date.now());
            (window as unknown as { __phase6c2b2TxReady?: boolean }).__phase6c2b2TxReady = true;
            await new Promise<void>(() => {});
          }),
        );
      },
      async corrupt() {
        await featureDatabase.run((db) =>
          db.runAsync("UPDATE restore_recovery SET backup_file_sha256 = 'bad'"),
        );
      },
    };
    const registry = window as unknown as { __phase6c2b2?: typeof api };
    registry.__phase6c2b2 = api;
    return () => {
      delete registry.__phase6c2b2;
    };
  }, []);
  return <Index initialScreen="notes" />;
}
