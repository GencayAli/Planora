import {
  BACKUP_DATASETS,
  BACKUP_DATASET_NAMES,
  BACKUP_MAX_BYTES,
  createBackupPayload,
  encodeBackup,
  isSqliteIntegerText,
  verifyBackupDocument,
  type BackupRows,
} from '../src/storage/backup-format';
import { readBackupRows } from '../src/storage/backup-export';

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

const id1 = '00000000-0000-4000-8000-000000000001';
const id2 = '00000000-0000-4000-8000-000000000002';
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

function emptyRows(): BackupRows {
  return {
    calendarAppointments: [],
    notesNotebooks: [],
    notesSections: [],
    notesPages: [],
    tasksItems: [],
  };
}

function fullRows(): BackupRows {
  return {
    calendarAppointments: [
      {
        id: id1,
        title: 'Café ☕',
        description: null,
        profileKey: 'work',
        timeZoneId: 'Europe/Berlin',
        startLocalDate: '2026-01-01',
        startLocalTime: '09:00',
        startOffsetSeconds: '3600',
        startUtcMs: '9223372036854775000',
        endLocalDate: '2026-01-01',
        endLocalTime: '10:00',
        endOffsetSeconds: '3600',
        endUtcMs: '9223372036854775807',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '3',
        revision: '2',
        deletedAtUtcMs: '3',
      },
      {
        id: id2,
        title: 'Personal',
        description: '',
        profileKey: 'personal',
        timeZoneId: 'UTC',
        startLocalDate: '2026-01-02',
        startLocalTime: '08:00',
        startOffsetSeconds: '0',
        startUtcMs: '100',
        endLocalDate: '2026-01-02',
        endLocalTime: '09:00',
        endOffsetSeconds: '0',
        endUtcMs: '200',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '1',
        revision: '1',
        deletedAtUtcMs: null,
      },
    ],
    notesNotebooks: [
      {
        id: id1,
        title: 'Notebook',
        position: '7',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '2',
        revision: '2',
        deletedAtUtcMs: '2',
      },
    ],
    notesSections: [
      {
        id: id1,
        notebookId: id1,
        title: 'Section',
        position: '8',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '2',
        revision: '2',
        deletedAtUtcMs: '2',
      },
    ],
    notesPages: [
      {
        id: id1,
        sectionId: id1,
        title: 'Page',
        contentText: 'Line 1\nLine 2 😀',
        position: '9',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '2',
        revision: '2',
        deletedAtUtcMs: '2',
      },
    ],
    tasksItems: [
      {
        id: id1,
        title: 'Task',
        description: 'Text',
        profileKey: 'personal',
        dueLocalDate: null,
        priority: '2',
        completedAtUtcMs: '5',
        sortOrder: '900',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '5',
        revision: '4',
        deletedAtUtcMs: null,
      },
    ],
  };
}

describe('v1 backup contract', () => {
  it('covers exactly 53 persisted columns in the five approved tables', () => {
    expect(BACKUP_DATASET_NAMES).toEqual([
      'calendarAppointments',
      'notesNotebooks',
      'notesSections',
      'notesPages',
      'tasksItems',
    ]);
    expect(BACKUP_DATASET_NAMES.map((name) => BACKUP_DATASETS[name].columns.length)).toEqual([
      17, 7, 8, 9, 12,
    ]);
    expect(
      BACKUP_DATASET_NAMES.reduce((sum, name) => sum + BACKUP_DATASETS[name].columns.length, 0),
    ).toBe(53);
  });

  it('matches both documented canonical SHA-256 vectors byte for byte', async () => {
    const empty = await encodeBackup(createBackupPayload(emptyRows(), null, 0));
    const emptyText = decode(empty);
    expect(empty.length).toBe(470);
    expect(emptyText).toBe(
      '{"format":"planora-backup","formatVersion":1,"sourceSchemaVersion":3,"createdAtUtcMs":0,"datasets":{"calendarAppointments":[],"notesNotebooks":[],"notesSections":[],"notesPages":[],"tasksItems":[]},"settings":{"designPreference":{"present":false,"value":null}},"counts":{"calendarAppointments":0,"notesNotebooks":0,"notesSections":0,"notesPages":0,"tasksItems":0},"digest":{"algorithm":"SHA-256","hex":"1cb174963333381a1a6e93b5944a45601d8591811adafe6e32e6756b4154831f"}}',
    );
    await expect(verifyBackupDocument(empty)).resolves.toEqual(
      createBackupPayload(emptyRows(), null, 0),
    );

    const rows = emptyRows();
    rows.calendarAppointments = [
      {
        id: id1,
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
    ];
    const encoded = await encodeBackup(createBackupPayload(rows, 'elegant-planner', 4));
    expect(encoded.length).toBe(910);
    expect(
      decode(encoded).endsWith(
        '"hex":"38a07d58ed8edbba36d24b6ffaae9695fdccd84f0891b70ce0cc8987f712155c"}}',
      ),
    ).toBe(true);
    await expect(verifyBackupDocument(encoded)).resolves.toBeDefined();
  });

  it('preserves all fields, tombstones, Unicode, order values, and signed 64-bit integers', async () => {
    const rows = fullRows();
    rows.calendarAppointments.reverse();
    const payload = createBackupPayload(rows, 'digital-workspace', 42);
    const bytes = await encodeBackup(payload);
    const decoded = await verifyBackupDocument(bytes);
    expect(decoded).toEqual(payload);
    expect(decoded.datasets.calendarAppointments.map((row) => row.id)).toEqual([id1, id2]);
    expect(decoded.datasets.calendarAppointments[0]?.startUtcMs).toBe('9223372036854775000');
    expect(decoded.datasets.notesPages[0]?.contentText).toBe('Line 1\nLine 2 😀');
    expect(decoded.datasets.tasksItems[0]?.sortOrder).toBe('900');
    expect(decoded.datasets.notesNotebooks[0]?.deletedAtUtcMs).toBe('2');
  });

  it('uses UTF-8 ID byte ordering and preserves a large Notes page without truncation', async () => {
    const rows = fullRows();
    rows.notesPages[0]!.contentText = '🎼'.repeat(250_000);
    rows.tasksItems = [
      { ...rows.tasksItems[0]!, id: '\u{10000}' },
      { ...rows.tasksItems[0]!, id: '\ue000' },
    ];
    const bytes = await encodeBackup(createBackupPayload(rows, null, 10));
    const payload = await verifyBackupDocument(bytes);
    expect(payload.datasets.notesPages[0]?.contentText).toBe('🎼'.repeat(250_000));
    expect(payload.datasets.tasksItems.map((row) => row.id)).toEqual(['\ue000', '\u{10000}']);
    expect(bytes.length).toBeGreaterThan(1_000_000);
  });

  it('rejects unsafe integer representations, malformed Unicode, tampering, and size overflow', async () => {
    expect(isSqliteIntegerText('9223372036854775807')).toBe(true);
    expect(isSqliteIntegerText('-9223372036854775808')).toBe(true);
    for (const invalid of ['9223372036854775808', '-9223372036854775809', '-0', '01', '1e3', 1])
      expect(isSqliteIntegerText(invalid)).toBe(false);
    const rows = fullRows();
    rows.notesPages[0]!.contentText = '\ud800';
    expect(() => createBackupPayload(rows, null, 0)).toThrow('surrogate');
    const valid = await encodeBackup(createBackupPayload(fullRows(), null, 0));
    const corrupted = new TextEncoder().encode(
      decode(valid).replace('"title":"Notebook"', '"title":"N0tebook"'),
    );
    await expect(verifyBackupDocument(corrupted)).rejects.toThrow('digest');
    await expect(
      encodeBackup(createBackupPayload(fullRows(), null, 0), valid.length - 1),
    ).rejects.toThrow('limit');
    expect(valid.length).toBeLessThan(BACKUP_MAX_BYTES);
  });

  it('rejects schema mismatch and verifies integer text extraction without number decoding', async () => {
    const fixture = fullRows();
    const tableToName = Object.fromEntries(
      BACKUP_DATASET_NAMES.map((name) => [BACKUP_DATASETS[name].table, name]),
    );
    const db = {
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql === 'PRAGMA user_version') return { user_version: 3 };
        if (sql === 'PRAGMA integrity_check') return { integrity_check: 'ok' };
        const table = sql.match(/FROM (\w+)$/)?.[1];
        return { count_text: String(fixture[tableToName[table!] as keyof BackupRows].length) };
      }),
      getAllAsync: jest.fn(async (sql: string) => {
        if (sql === 'PRAGMA foreign_key_check') return [];
        if (sql.includes('sqlite_master'))
          return [
            'calendar_appointments',
            'idx_calendar_active_end_start',
            'idx_calendar_active_profile_end_start',
            'idx_calendar_active_start',
            'notes_notebooks',
            'notes_sections',
            'notes_pages',
            'idx_notes_notebooks_active_position',
            'idx_notes_sections_active_position',
            'idx_notes_pages_active_position',
            'idx_notes_pages_active_recent',
            'tasks_items',
            'idx_tasks_active_order',
            'idx_tasks_active_profile_order',
            'idx_tasks_active_due',
            'idx_tasks_active_completed',
          ].map((name) => ({ name, type: name.startsWith('idx_') ? 'index' : 'table' }));
        const table = sql.match(/PRAGMA table_info\((\w+)\)/)?.[1];
        const name = tableToName[table!] as keyof BackupRows;
        return BACKUP_DATASETS[name].columns.map(([column, , kind]) => ({
          name: column,
          type: kind === 'integer' ? 'INTEGER' : 'TEXT',
        }));
      }),
      getEachAsync: jest.fn(async function* (sql: string) {
        const table = sql.match(/FROM (\w+) ORDER BY/)?.[1];
        yield* fixture[tableToName[table!] as keyof BackupRows];
      }),
    };
    expect(await readBackupRows(db as never)).toEqual(
      createBackupPayload(fixture, null, 0).datasets,
    );
    const query = db.getEachAsync.mock.calls[0]![0];
    expect(query).toContain('CAST(start_utc_ms AS TEXT) AS "startUtcMs"');
    expect(query).not.toContain('deleted_at_utc_ms IS NULL');
    db.getAllAsync.mockImplementation(async () => []);
    await expect(readBackupRows(db as never)).rejects.toThrow('schema catalog mismatch');
  });

  it('rejects a rounded bridge value, a count mismatch, SQLite failure, and unsupported schema', async () => {
    const rows = fullRows();
    const tableToName = Object.fromEntries(
      BACKUP_DATASET_NAMES.map((name) => [BACKUP_DATASETS[name].table, name]),
    );
    const db = {
      getFirstAsync: jest.fn(async (sql: string) => {
        if (sql === 'PRAGMA user_version') return { user_version: 3 };
        if (sql === 'PRAGMA integrity_check') return { integrity_check: 'ok' };
        const table = sql.match(/FROM (\w+)$/)?.[1];
        return { count_text: String(rows[tableToName[table!] as keyof BackupRows].length) };
      }),
      getAllAsync: jest.fn(async (sql: string) => {
        if (sql === 'PRAGMA foreign_key_check') return [];
        if (sql.includes('sqlite_master'))
          return [
            'calendar_appointments',
            'idx_calendar_active_end_start',
            'idx_calendar_active_profile_end_start',
            'idx_calendar_active_start',
            'notes_notebooks',
            'notes_sections',
            'notes_pages',
            'idx_notes_notebooks_active_position',
            'idx_notes_sections_active_position',
            'idx_notes_pages_active_position',
            'idx_notes_pages_active_recent',
            'tasks_items',
            'idx_tasks_active_order',
            'idx_tasks_active_profile_order',
            'idx_tasks_active_due',
            'idx_tasks_active_completed',
          ].map((name) => ({ name, type: name.startsWith('idx_') ? 'index' : 'table' }));
        const table = sql.match(/PRAGMA table_info\((\w+)\)/)?.[1];
        const name = tableToName[table!] as keyof BackupRows;
        return BACKUP_DATASETS[name].columns.map(([column, , kind]) => ({
          name: column,
          type: kind === 'integer' ? 'INTEGER' : 'TEXT',
        }));
      }),
      getEachAsync: jest.fn(async function* (sql: string) {
        const table = sql.match(/FROM (\w+) ORDER BY/)?.[1];
        yield* rows[tableToName[table!] as keyof BackupRows];
      }),
    };
    rows.calendarAppointments[0]!.startUtcMs = 9_007_199_254_740_992 as never;
    await expect(readBackupRows(db as never)).rejects.toThrow('startUtcMs');
    rows.calendarAppointments[0]!.startUtcMs = '9223372036854775000';
    db.getFirstAsync.mockImplementationOnce(async () => ({ user_version: 5 }));
    await expect(readBackupRows(db as never)).rejects.toThrow('schema version');
    db.getEachAsync.mockImplementationOnce(async function* () {
      throw new Error('SQLite read failed');
    });
    await expect(readBackupRows(db as never)).rejects.toThrow('SQLite read failed');
    db.getFirstAsync.mockImplementation(async (sql: string) => {
      if (sql === 'PRAGMA user_version') return { user_version: 3 };
      if (sql === 'PRAGMA integrity_check') return { integrity_check: 'ok' };
      return { count_text: '999' };
    });
    await expect(readBackupRows(db as never)).rejects.toThrow('row count changed');
  });
});
