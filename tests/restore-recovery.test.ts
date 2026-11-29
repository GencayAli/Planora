import { DatabaseSync } from 'node:sqlite';

import { migrateCalendarDatabase } from '../src/features/calendar/infrastructure/calendar-schema';
import { migrateNotesDatabase } from '../src/features/notes/infrastructure/notes-schema';
import { migrateTasksDatabase } from '../src/features/tasks/infrastructure/tasks-schema';
import { readBackupSnapshot } from '../src/storage/backup-export';
import { migrateFeatureDatabase } from '../src/storage/feature-database-schema';
import {
  createRecoveryService,
  digestBackupRows,
  insertPreparedRecovery,
  markCommittedInTransaction,
  readRecoveryRecord,
  type RecoveryRecord,
} from '../src/storage/restore-recovery';
import { createStartupRecoveryController } from '../src/storage/startup-recovery';

jest.mock('expo-crypto', () => {
  const { createHash } = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: async (_algorithm: string, input: Uint8Array) => {
      const bytes = createHash('sha256').update(input).digest();
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
});

function adapter(db: DatabaseSync) {
  let inTransaction = false;
  return {
    getFirstAsync: async <T>(sql: string) => (db.prepare(sql).get() as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string) => db.prepare(sql).all() as T[],
    getEachAsync: async function* <T>(sql: string) {
      for (const row of db.prepare(sql).iterate()) yield row as T;
    },
    execAsync: async (sql: string) => db.exec(sql),
    runAsync: async (sql: string, ...values: unknown[]) => db.prepare(sql).run(...(values as [])),
    isInTransactionAsync: async () => inTransaction,
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN IMMEDIATE');
      inTransaction = true;
      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        inTransaction = false;
      }
    },
  };
}

async function version3(db: DatabaseSync) {
  const port = adapter(db);
  db.exec('PRAGMA foreign_keys = ON');
  await migrateCalendarDatabase(port as never);
  await migrateNotesDatabase(port as never);
  await migrateTasksDatabase(port as never);
}

function seed(db: DatabaseSync) {
  db.exec(`INSERT INTO calendar_appointments
    (id,title,profile_key,time_zone_id,start_local_date,start_local_time,start_offset_seconds,
     start_utc_ms,end_local_date,end_local_time,end_offset_seconds,end_utc_ms,
     created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
    VALUES ('00000000-0000-4000-8000-000000000001','Synthetic','work','Europe/Berlin',
      '2026-11-22','09:00',3600,9007199254740993,'2026-11-22','10:00',3600,
      9007199254740994,1,2,2,2);
    INSERT INTO notes_notebooks
      (id,title,position,created_at_utc_ms,modified_at_utc_ms,revision)
      VALUES ('00000000-0000-4000-8000-000000000002','Notebook',0,1,1,1);
    INSERT INTO notes_sections
      (id,notebook_id,title,position,created_at_utc_ms,modified_at_utc_ms,revision)
      VALUES ('00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000002','Section',0,1,1,1);
    INSERT INTO notes_pages
      (id,section_id,title,content_text,position,created_at_utc_ms,modified_at_utc_ms,revision)
      VALUES ('00000000-0000-4000-8000-000000000004',
      '00000000-0000-4000-8000-000000000003','Page','Unicode 😀',0,1,1,1);
    INSERT INTO tasks_items
      (id,title,description,profile_key,priority,sort_order,created_at_utc_ms,
       modified_at_utc_ms,revision)
      VALUES ('synthetic-task','Original','', 'personal',0,0,1,1,1)`);
}

async function prepared(
  db: DatabaseSync,
  port: ReturnType<typeof adapter>,
  targetTitle = 'Target',
) {
  const original = (await readBackupSnapshot(port as never)).rows;
  const target = structuredClone(original);
  target.tasksItems[0]!.title = targetTitle;
  const input: Omit<RecoveryRecord, 'slot' | 'phase' | 'committed_at_utc_ms' | 'closed_at_utc_ms'> =
    {
      protocol_version: 1,
      operation_id: '00000000-0000-4000-8000-000000000099',
      backup_file_sha256: 'a'.repeat(64),
      backup_payload_sha256: 'b'.repeat(64),
      backup_byte_length: 1000,
      backup_format_version: 1,
      source_schema_version: 3,
      target_schema_version: 4,
      backup_created_at_utc_ms: 10,
      prior_design_present: 0,
      prior_design_value: null,
      target_design_present: 1,
      target_design_value: 'digital-workspace',
      rowset_digest_version: 1,
      original_rows_sha256: await digestBackupRows(original),
      target_rows_sha256: await digestBackupRows(target),
      target_calendar_appointments_count: 1,
      target_notes_notebooks_count: 1,
      target_notes_sections_count: 1,
      target_notes_pages_count: 1,
      target_tasks_items_count: 1,
      prepared_at_utc_ms: 20,
    };
  await insertPreparedRecovery(port as never, input);
  expect((await readRecoveryRecord(port as never))?.phase).toBe('PREPARED');
  return input;
}

function service(
  port: ReturnType<typeof adapter>,
  settings: { value: string | null },
  options?: {
    failWrite?: boolean;
    failRead?: boolean;
    readbackMismatch?: boolean;
  },
) {
  return createRecoveryService({
    runFeature: (operation) => operation(port as never),
    readSettings: async () => {
      if (options?.failRead) throw new Error('Injected Settings read failure');
      return options?.readbackMismatch ? 'modern-minimal' : settings.value;
    },
    writeSettings: async (state) => {
      if (options?.failWrite) throw new Error('Injected Settings write failure');
      settings.value = state.value;
    },
    assertOwner: () => undefined,
    now: () => 40,
  });
}

describe('durable recovery infrastructure', () => {
  it('migrates v3 to v4 atomically without changing five user tables or their rows', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await version3(db);
      seed(db);
      const before = await readBackupSnapshot(adapter(db) as never);
      const definitions = db
        .prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name")
        .all();
      const failing = adapter(db);
      const execute = failing.execAsync;
      failing.execAsync = async (sql: string) => {
        await execute(sql);
        if (sql.includes('CREATE TABLE restore_recovery'))
          throw new Error('Injected migration interruption');
      };
      await expect(migrateFeatureDatabase(failing as never)).rejects.toThrow(
        'migration interruption',
      );
      expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 3 });
      expect(
        db.prepare("SELECT name FROM sqlite_master WHERE name = 'restore_recovery'").get(),
      ).toBeUndefined();
      await migrateFeatureDatabase(adapter(db) as never);
      expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 4 });
      expect((await readBackupSnapshot(adapter(db) as never)).rows).toEqual(before.rows);
      const after = db
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name <> 'restore_recovery' ORDER BY name",
        )
        .all();
      expect(after).toEqual(definitions);
      await migrateFeatureDatabase(adapter(db) as never);
      db.exec('DROP TABLE restore_recovery; CREATE TABLE restore_recovery (slot INTEGER)');
      await expect(migrateFeatureDatabase(adapter(db) as never)).rejects.toThrow(
        'definition mismatch',
      );
    } finally {
      db.close();
    }
  });

  it('repairs PREPARED Settings, preserves original rows, and ignores a later Settings change', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await version3(db);
      seed(db);
      await migrateFeatureDatabase(adapter(db) as never);
      const port = adapter(db);
      await prepared(db, port);
      const settings = { value: 'digital-workspace' as string | null };
      expect(await service(port, settings)()).toBe('ABORTED');
      expect(settings.value).toBeNull();
      expect((await readRecoveryRecord(port as never))?.phase).toBe('ABORTED');
      settings.value = 'elegant-planner';
      expect(await service(port, settings)()).toBe('ABORTED');
      expect(settings.value).toBe('elegant-planner');
      expect(db.prepare('SELECT title FROM tasks_items').get()).toMatchObject({
        title: 'Original',
      });
    } finally {
      db.close();
    }
  });

  it('commits the receipt with a feature mutation and recovers COMMITTED idempotently', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await version3(db);
      seed(db);
      await migrateFeatureDatabase(adapter(db) as never);
      const port = adapter(db);
      const input = await prepared(db, port);
      await expect(
        markCommittedInTransaction(port as never, input.operation_id, 30),
      ).rejects.toThrow('requires transaction');
      await expect(
        port.withTransactionAsync(async () => {
          db.exec("UPDATE tasks_items SET title = 'Target'");
          await markCommittedInTransaction(port as never, input.operation_id, 30);
          throw new Error('Injected transaction interruption');
        }),
      ).rejects.toThrow('transaction interruption');
      expect(db.prepare('SELECT title FROM tasks_items').get()).toMatchObject({
        title: 'Original',
      });
      expect((await readRecoveryRecord(port as never))?.phase).toBe('PREPARED');
      await port.withTransactionAsync(async () => {
        db.exec("UPDATE tasks_items SET title = 'Target'");
        await markCommittedInTransaction(port as never, input.operation_id, 30);
      });
      const settings = { value: null as string | null };
      expect(await service(port, settings)()).toBe('FINALIZED');
      expect(settings.value).toBe('digital-workspace');
      expect((await readRecoveryRecord(port as never))?.phase).toBe('FINALIZED');
      settings.value = 'modern-minimal';
      expect(await service(port, settings)()).toBe('FINALIZED');
      expect(settings.value).toBe('modern-minimal');
    } finally {
      db.close();
    }
  });

  it('keeps failed write, readback, and terminal update retryable', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await version3(db);
      seed(db);
      await migrateFeatureDatabase(adapter(db) as never);
      const port = adapter(db);
      await prepared(db, port);
      const settings = { value: 'digital-workspace' as string | null };
      await expect(service(port, settings, { failWrite: true })()).rejects.toThrow('write failure');
      await expect(service(port, settings, { failRead: true })()).rejects.toThrow('read failure');
      await expect(service(port, settings, { readbackMismatch: true })()).rejects.toThrow(
        'readback mismatch',
      );
      expect((await readRecoveryRecord(port as never))?.phase).toBe('PREPARED');
      const failedClose = {
        ...port,
        runAsync: async (sql: string, ...values: unknown[]) => {
          if (sql.includes('closed_at_utc_ms = ?')) throw new Error('Injected cleanup failure');
          return port.runAsync(sql, ...values);
        },
      };
      await expect(service(failedClose, settings)()).rejects.toThrow('cleanup failure');
      expect((await readRecoveryRecord(port as never))?.phase).toBe('PREPARED');
      expect(await service(port, settings)()).toBe('ABORTED');
    } finally {
      db.close();
    }
  });

  it('blocks startup on invalid recovery metadata or rowset mismatch', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      await version3(db);
      seed(db);
      await migrateFeatureDatabase(adapter(db) as never);
      const port = adapter(db);
      await prepared(db, port);
      db.exec("UPDATE restore_recovery SET backup_file_sha256 = 'bad'");
      await expect(service(port, { value: null })()).rejects.toThrow('metadata');
      db.exec(`UPDATE restore_recovery SET backup_file_sha256 = '${'a'.repeat(64)}'`);
      db.exec("UPDATE tasks_items SET title = 'Unexpected'");
      await expect(service(port, { value: null })()).rejects.toThrow('rowset digest');
      expect((await readRecoveryRecord(port as never))?.phase).toBe('PREPARED');
    } finally {
      db.close();
    }
  });

  it('holds the startup admission until recovery succeeds and remains blocked on failure', async () => {
    let release = 0;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const controller = createStartupRecoveryController({
      begin: () => ({
        release: () => {
          release++;
        },
      }),
      recover: () => pending,
    });
    controller.start();
    expect(controller.getSnapshot()).toBe('pending');
    expect(release).toBe(0);
    finish();
    await pending;
    await Promise.resolve();
    expect(controller.getSnapshot()).toBe('ready');
    expect(release).toBe(1);
    const failed = createStartupRecoveryController({
      begin: () => ({
        release: () => {
          release++;
        },
      }),
      recover: async () => {
        throw new Error('Injected recovery failure');
      },
    });
    failed.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(failed.getSnapshot()).toBe('failed');
    expect(release).toBe(1);
  });
});
