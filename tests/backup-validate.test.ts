import { createHash } from 'node:crypto';

import {
  createBackupPayload,
  encodeBackup,
  type BackupPayload,
  type BackupRows,
} from '../src/storage/backup-format';
import {
  RESTORE_PREVIEW_MAX_BYTES,
  validateBackupForRestore,
} from '../src/storage/backup-validate';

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

const book = '00000000-0000-4000-8000-000000000001';
const section = '00000000-0000-4000-8000-000000000002';
const page = '00000000-0000-4000-8000-000000000003';
const calendar = '00000000-0000-4000-8000-000000000004';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function fixture(): BackupRows {
  return {
    calendarAppointments: [
      {
        id: calendar,
        title: 'Calendar',
        description: null,
        profileKey: 'work',
        timeZoneId: 'Europe/Berlin',
        startLocalDate: '2026-11-21',
        startLocalTime: '09:00',
        startOffsetSeconds: '3600',
        startUtcMs: '9007199254740993',
        endLocalDate: '2026-11-21',
        endLocalTime: '10:00',
        endOffsetSeconds: '3600',
        endUtcMs: '9007199254740994',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '3',
        revision: '2',
        deletedAtUtcMs: '3',
      },
    ],
    notesNotebooks: [
      {
        id: book,
        title: 'Notebook',
        position: '5',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '3',
        revision: '2',
        deletedAtUtcMs: '3',
      },
    ],
    notesSections: [
      {
        id: section,
        notebookId: book,
        title: 'Section',
        position: '7',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '3',
        revision: '2',
        deletedAtUtcMs: '3',
      },
    ],
    notesPages: [
      {
        id: page,
        sectionId: section,
        title: 'Page',
        contentText: 'Sensitive synthetic 😀',
        position: '9',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '3',
        revision: '2',
        deletedAtUtcMs: '3',
      },
    ],
    tasksItems: [
      {
        id: 'legacy-task-1',
        title: 'First task',
        description: 'Synthetic',
        profileKey: 'personal',
        dueLocalDate: '2024-02-29',
        priority: '2',
        completedAtUtcMs: '5',
        sortOrder: '7',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '5',
        revision: '3',
        deletedAtUtcMs: null,
      },
      {
        id: 'legacy-task-2',
        title: 'Second task',
        description: '',
        profileKey: 'work',
        dueLocalDate: null,
        priority: '0',
        completedAtUtcMs: null,
        sortOrder: '7',
        createdAtUtcMs: '1',
        modifiedAtUtcMs: '1',
        revision: '1',
        deletedAtUtcMs: null,
      },
    ],
  };
}

type Document = BackupPayload & { digest: { algorithm: string; hex: string } };
function resign(document: Document): Uint8Array {
  const { digest: _digest, ...payload } = document;
  const text = JSON.stringify(payload);
  const hex = createHash('sha256').update(encoder.encode(text)).digest('hex');
  return encoder.encode(`${text.slice(0, -1)},"digest":{"algorithm":"SHA-256","hex":"${hex}"}}`);
}
async function mutate(change: (document: Document) => void): Promise<Uint8Array> {
  const original = await encodeBackup(createBackupPayload(fixture(), 'elegant-planner', 42));
  const document = JSON.parse(decoder.decode(original)) as Document;
  change(document);
  return resign(document);
}

describe('read-only restore validation and preview', () => {
  it('validates a complete export and previews exact counts, tombstones, Settings, size, and date', async () => {
    const bytes = await encodeBackup(createBackupPayload(fixture(), 'elegant-planner', 42));
    const preview = await validateBackupForRestore(bytes);
    expect(preview).toEqual({
      createdAtUtcMs: 42,
      createdAtUtcIso: '1970-01-01T00:00:00.042Z',
      formatVersion: 1,
      sourceSchemaVersion: 3,
      backupBytes: bytes.length,
      counts: {
        calendarAppointments: 1,
        notesNotebooks: 1,
        notesSections: 1,
        notesPages: 1,
        tasksItems: 2,
      },
      deletedCounts: {
        calendarAppointments: 1,
        notesNotebooks: 1,
        notesSections: 1,
        notesPages: 1,
        tasksItems: 0,
      },
      settingsDesignPreference: { present: true, value: 'elegant-planner' },
      integrityVerified: true,
      hiddenActiveNotes: 0,
    });
    expect(JSON.stringify(preview)).not.toContain('Sensitive synthetic');
    expect(Object.isFrozen(preview)).toBe(true);
  });

  it('accepts schema-valid legacy Calendar and Task IDs, tied Task order, and hidden active Notes descendants', async () => {
    const rows = fixture();
    rows.calendarAppointments[0]!.id = 'x'.repeat(36);
    rows.notesSections[0]!.deletedAtUtcMs = null;
    rows.notesPages[0]!.deletedAtUtcMs = null;
    const bytes = await encodeBackup(createBackupPayload(rows, null, 1));
    const preview = await validateBackupForRestore(bytes);
    expect(preview.hiddenActiveNotes).toBe(2);
    expect(preview.settingsDesignPreference).toEqual({ present: false, value: null });
    expect(preview.deletedCounts.notesSections).toBe(0);
  });

  it('rejects missing or wrongly typed values in each of the 53 persisted fields', async () => {
    const datasets = [
      'calendarAppointments',
      'notesNotebooks',
      'notesSections',
      'notesPages',
      'tasksItems',
    ] as const;
    let checked = 0;
    for (const name of datasets) {
      const row = fixture()[name][0]!;
      for (const key of Object.keys(row)) {
        await expect(
          validateBackupForRestore(
            await mutate((doc) => {
              delete doc.datasets[name][0]![key];
            }),
          ),
        ).rejects.toThrow();
        await expect(
          validateBackupForRestore(
            await mutate((doc) => {
              doc.datasets[name][0]![key] = true as never;
            }),
          ),
        ).rejects.toThrow();
        checked++;
      }
    }
    expect(checked).toBe(53);
  });

  it('rejects unsupported, malformed, truncated, oversized, nested, and polluted inputs', async () => {
    const valid = await encodeBackup(createBackupPayload(fixture(), null, 1));
    await expect(validateBackupForRestore(valid.slice(0, -8))).rejects.toThrow();
    await expect(validateBackupForRestore(encoder.encode('not JSON'))).rejects.toThrow();
    await expect(validateBackupForRestore(new Uint8Array([0x7b, 0xff, 0x7d]))).rejects.toThrow();
    await expect(
      validateBackupForRestore(new Uint8Array(RESTORE_PREVIEW_MAX_BYTES + 1)),
    ).rejects.toThrow('size limit');
    await expect(
      validateBackupForRestore(encoder.encode('['.repeat(100) + '0' + ']'.repeat(100))),
    ).rejects.toThrow('nesting');
    await expect(validateBackupForRestore(encoder.encode('{"a":1,"\\u0061":2}'))).rejects.toThrow(
      'duplicate JSON key',
    );
    await expect(
      validateBackupForRestore(
        encoder.encode(
          decoder
            .decode(valid)
            .replace('"formatVersion":1,', '"formatVersion":1,"formatVersion":1,'),
        ),
      ),
    ).rejects.toThrow('duplicate JSON key');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.formatVersion = 2 as never;
        }),
      ),
    ).rejects.toThrow('Unsupported');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.sourceSchemaVersion = 5 as never;
        }),
      ),
    ).rejects.toThrow('Unsupported');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.settings.designPreference.value = 'unsafe';
        }),
      ),
    ).rejects.toThrow();
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          (doc as Document & { unexpected?: string }).unexpected = 'x';
        }),
      ),
    ).rejects.toThrow();
    const payloadText = decoder.decode(valid).slice(0, -107);
    const pollutedPayload = `${payloadText},"__proto__":{"polluted":true}}`;
    const hex = createHash('sha256').update(encoder.encode(pollutedPayload)).digest('hex');
    const polluted = encoder.encode(
      `${pollutedPayload.slice(0, -1)},"digest":{"algorithm":"SHA-256","hex":"${hex}"}}`,
    );
    await expect(validateBackupForRestore(polluted)).rejects.toThrow();
    expect((Object.prototype as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('rejects corrupted digests, duplicate IDs, invalid references, and invalid SQLite constraints', async () => {
    const valid = await encodeBackup(createBackupPayload(fixture(), null, 1));
    const corrupted = encoder.encode(decoder.decode(valid).replace('First task', 'F1rst task'));
    await expect(validateBackupForRestore(corrupted)).rejects.toThrow('digest');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.tasksItems[1]!.id = doc.datasets.tasksItems[0]!.id!;
        }),
      ),
    ).rejects.toThrow('Duplicate');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.notesSections[0]!.notebookId = calendar;
        }),
      ),
    ).rejects.toThrow('reference');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.notesPages[0]!.sectionId = calendar;
        }),
      ),
    ).rejects.toThrow('reference');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.calendarAppointments[0]!.startUtcMs = '9223372036854775808';
        }),
      ),
    ).rejects.toThrow();
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.notesNotebooks[0]!.position = '-1';
        }),
      ),
    ).rejects.toThrow('position');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.tasksItems[0]!.dueLocalDate = '2024-02-30';
        }),
      ),
    ).rejects.toThrow('dueLocalDate');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.calendarAppointments[0]!.timeZoneId = '';
        }),
      ),
    ).rejects.toThrow('timeZoneId');
    await expect(
      validateBackupForRestore(
        await mutate((doc) => {
          doc.datasets.notesPages[0]!.id = 'not-a-uuid';
        }),
      ),
    ).rejects.toThrow('page.id');
  });

  it('rejects active Notes position collisions but permits tombstone collisions and Task order ties', async () => {
    const rows = fixture();
    rows.notesNotebooks.push({
      ...rows.notesNotebooks[0]!,
      id: '00000000-0000-4000-8000-000000000010',
    });
    await expect(
      validateBackupForRestore(await encodeBackup(createBackupPayload(rows, null, 1))),
    ).resolves.toBeDefined();
    rows.notesNotebooks[0]!.deletedAtUtcMs = null;
    rows.notesNotebooks[1]!.deletedAtUtcMs = null;
    await expect(
      validateBackupForRestore(await encodeBackup(createBackupPayload(rows, null, 1))),
    ).rejects.toThrow('position');
  });

  it('accepts exactly 10 MiB of valid input and rejects one additional byte before parsing', async () => {
    const rows = fixture();
    rows.notesPages = Array.from({ length: 10 }, (_, index) => ({
      ...rows.notesPages[0]!,
      id: `00000000-0000-4000-8000-${(index + 1).toString(16).padStart(12, '0')}`,
      position: String(index),
      contentText: '',
    }));
    const base = (await encodeBackup(createBackupPayload(rows, null, 1))).length;
    let remaining = RESTORE_PREVIEW_MAX_BYTES - base;
    for (const row of rows.notesPages) {
      const length = Math.min(1_048_576, remaining);
      row.contentText = 'x'.repeat(length);
      remaining -= length;
    }
    expect(remaining).toBe(0);
    const exact = await encodeBackup(createBackupPayload(rows, null, 1));
    expect(exact.length).toBe(RESTORE_PREVIEW_MAX_BYTES);
    await expect(validateBackupForRestore(exact)).resolves.toMatchObject({
      backupBytes: RESTORE_PREVIEW_MAX_BYTES,
    });
    const tooLarge = new Uint8Array(exact.length + 1);
    tooLarge.set(exact);
    await expect(validateBackupForRestore(tooLarge)).rejects.toThrow('size limit');
  });
});
