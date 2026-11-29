import { DatabaseSync } from 'node:sqlite';

import { migrateCalendarDatabase } from '../src/features/calendar/infrastructure/calendar-schema';
import { migrateNotesDatabase } from '../src/features/notes/infrastructure/notes-schema';
import { migrateTasksDatabase } from '../src/features/tasks/infrastructure/tasks-schema';
import { migrateFeatureDatabase } from '../src/storage/feature-database-schema';
import {
  BACKUP_DATASETS,
  BACKUP_DATASET_NAMES,
  createBackupPayload,
  encodeBackup,
  verifyBackupDocument,
  type BackupRows,
} from '../src/storage/backup-format';
import { readBackupSnapshot } from '../src/storage/backup-export';
import { validateBackupForRestore } from '../src/storage/backup-validate';

jest.mock('expo-crypto', () => {
  const { createHash: hash } = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: async (_algorithm: string, input: Uint8Array) => {
      const bytes = hash('sha256').update(input).digest();
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
});

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const stamp = { createdAtUtcMs: '1', modifiedAtUtcMs: '2', revision: '2' };

function fixture(): BackupRows {
  const calendar = (n: number, deleted: boolean) => ({
    id: id(n),
    title: `Calendar ${n}`,
    description: null,
    profileKey: 'work',
    timeZoneId: 'Europe/Berlin',
    startLocalDate: '2026-11-22',
    startLocalTime: '09:00',
    startOffsetSeconds: '3600',
    startUtcMs: '9007199254740993',
    endLocalDate: '2026-11-22',
    endLocalTime: '10:00',
    endOffsetSeconds: '3600',
    endUtcMs: '9007199254740994',
    ...stamp,
    deletedAtUtcMs: deleted ? '2' : null,
  });
  const notebook = (n: number, deleted: boolean) => ({
    id: id(n),
    title: `Notebook ${n}`,
    position: String(n),
    ...stamp,
    deletedAtUtcMs: deleted ? '2' : null,
  });
  const section = (n: number, deleted: boolean) => ({
    id: id(n),
    notebookId: id(n - 2),
    title: `Section ${n}`,
    position: String(n),
    ...stamp,
    deletedAtUtcMs: deleted ? '2' : null,
  });
  const page = (n: number, deleted: boolean) => ({
    id: id(n),
    sectionId: id(n - 2),
    title: `Page ${n}`,
    contentText: `Synthetic Notes — café 😀 ${n}\nSecond line`,
    position: String(n),
    ...stamp,
    deletedAtUtcMs: deleted ? '2' : null,
  });
  const task = (n: number, deleted: boolean) => ({
    id: id(n),
    title: `Task ${n}`,
    description: 'Synthetic task',
    profileKey: 'personal',
    dueLocalDate: null,
    priority: '2',
    completedAtUtcMs: null,
    sortOrder: String(n),
    ...stamp,
    deletedAtUtcMs: deleted ? '2' : null,
  });
  return {
    calendarAppointments: [calendar(1, false), calendar(2, true)],
    notesNotebooks: [notebook(3, false), notebook(4, true)],
    notesSections: [section(5, false), section(6, true)],
    notesPages: [page(7, false), page(8, true)],
    tasksItems: [task(9, false), task(10, true)],
  };
}

function adapter(db: DatabaseSync) {
  return {
    getFirstAsync: async <T>(sql: string) => (db.prepare(sql).get() as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string) => db.prepare(sql).all() as T[],
    getEachAsync: async function* <T>(sql: string) {
      for (const row of db.prepare(sql).iterate()) yield row as T;
    },
    execAsync: async (sql: string) => db.exec(sql),
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        await task();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function seed(db: DatabaseSync, rows: BackupRows): void {
  for (const name of BACKUP_DATASET_NAMES) {
    const { table, columns } = BACKUP_DATASETS[name];
    const statement = db.prepare(
      `INSERT INTO ${table} (${columns.map(([sql]) => sql).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    );
    for (const row of rows[name])
      statement.run(
        ...columns.map(([, key, kind]) =>
          row[key] === null ? null : kind === 'integer' ? BigInt(row[key]!) : row[key]!,
        ),
      );
  }
}

describe('v1 source-schema compatibility', () => {
  it.each([3, 4] as const)(
    'reads physical schema %i from a disposable SQLite fixture',
    async (version) => {
      const db = new DatabaseSync(':memory:');
      try {
        db.exec('PRAGMA foreign_keys = ON');
        if (version === 3) {
          await migrateCalendarDatabase(adapter(db) as never);
          await migrateNotesDatabase(adapter(db) as never);
          await migrateTasksDatabase(adapter(db) as never);
        } else await migrateFeatureDatabase(adapter(db) as never);
        const rows = fixture();
        seed(db, rows);
        const settings = 'digital-workspace';
        const before = await readBackupSnapshot(adapter(db) as never);
        const captured = await readBackupSnapshot(adapter(db) as never);
        expect(captured.sourceSchemaVersion).toBe(version);
        expect(captured.rows).toEqual(rows);
        const bytes = await encodeBackup(
          createBackupPayload(captured.rows, 'digital-workspace', 42, version),
        );
        const payload = await verifyBackupDocument(bytes);
        const preview = await validateBackupForRestore(bytes);
        expect(payload.sourceSchemaVersion).toBe(version);
        expect(payload.datasets).toEqual(rows);
        expect(preview.sourceSchemaVersion).toBe(version);
        expect(preview.settingsDesignPreference).toEqual({
          present: true,
          value: 'digital-workspace',
        });
        expect(Object.values(preview.counts)).toEqual([2, 2, 2, 2, 2]);
        expect(Object.values(preview.deletedCounts)).toEqual([1, 1, 1, 1, 1]);
        expect(new TextDecoder().decode(bytes)).not.toContain('restore_recovery');
        await expect(readBackupSnapshot(adapter(db) as never, undefined, 64)).rejects.toThrow(
          'pre-restore size limit',
        );
        await expect(
          encodeBackup(createBackupPayload(captured.rows, settings, 42, version), bytes.length - 1),
        ).rejects.toThrow('pre-restore size limit');
        expect(
          await encodeBackup(
            createBackupPayload(captured.rows, settings, 42, version),
            bytes.length,
          ),
        ).toEqual(bytes);
        expect(await readBackupSnapshot(adapter(db) as never)).toEqual(before);
        expect(settings).toBe('digital-workspace');
        if (version === 4) expect(db.prepare('SELECT * FROM restore_recovery').all()).toEqual([]);
        db.exec('CREATE TABLE unexpected_backup_object (id INTEGER)');
        await expect(readBackupSnapshot(adapter(db) as never)).rejects.toThrow('schema catalog');
        db.exec('DROP TABLE unexpected_backup_object');
        if (version === 4) {
          db.exec('DROP TABLE restore_recovery');
          await expect(readBackupSnapshot(adapter(db) as never)).rejects.toThrow('schema catalog');
        }
      } finally {
        db.close();
      }
    },
  );

  it('retains canonical source-4 vector and rejects metadata, wrong digest, and unsupported sources', async () => {
    const empty: BackupRows = {
      calendarAppointments: [],
      notesNotebooks: [],
      notesSections: [],
      notesPages: [],
      tasksItems: [],
    };
    const bytes = await encodeBackup(createBackupPayload(empty, null, 0, 4));
    expect(bytes.length).toBe(470);
    expect(new TextDecoder().decode(bytes)).toContain(
      '"hex":"5632457dbeab8a978f6d1f2a11131aea8a72b2914b4398e0e54d80d7da6b5c86"',
    );
    await expect(validateBackupForRestore(bytes)).resolves.toMatchObject({
      sourceSchemaVersion: 4,
    });
    const text = new TextDecoder().decode(bytes);
    await expect(
      validateBackupForRestore(
        new TextEncoder().encode(
          text.replace('"sourceSchemaVersion":4', '"sourceSchemaVersion":3'),
        ),
      ),
    ).rejects.toThrow('digest');
    for (const source of [2, 5]) {
      const changed = text.replace('"sourceSchemaVersion":4', `"sourceSchemaVersion":${source}`);
      await expect(validateBackupForRestore(new TextEncoder().encode(changed))).rejects.toThrow(
        'Unsupported',
      );
    }
    const unexpected = text.replace('"counts":', '"restore_recovery":[],"counts":');
    await expect(validateBackupForRestore(new TextEncoder().encode(unexpected))).rejects.toThrow();
  });

  it('matches the documented deleted Calendar and Unicode source-4 vector', async () => {
    const rows: BackupRows = {
      calendarAppointments: [
        {
          id: id(1),
          title: 'Café ☕',
          description: null,
          profileKey: 'work',
          timeZoneId: 'Europe/Berlin',
          startLocalDate: '2026-01-01',
          startLocalTime: '09:00',
          startOffsetSeconds: '3600',
          startUtcMs: '1767254400000',
          endLocalDate: '2026-01-01',
          endLocalTime: '10:00',
          endOffsetSeconds: '3600',
          endUtcMs: '1767258000000',
          createdAtUtcMs: '1',
          modifiedAtUtcMs: '3',
          revision: '2',
          deletedAtUtcMs: '3',
        },
      ],
      notesNotebooks: [],
      notesSections: [],
      notesPages: [],
      tasksItems: [],
    };
    const bytes = await encodeBackup(createBackupPayload(rows, 'elegant-planner', 4, 4));
    expect(bytes.length).toBe(910);
    expect(new TextDecoder().decode(bytes)).toContain(
      '"hex":"34304b50b0e53464629b2fea2266582bca15123ce2d1b5725f6b890d2b455b96"',
    );
    await expect(validateBackupForRestore(bytes)).resolves.toMatchObject({
      sourceSchemaVersion: 4,
    });
  });
});
