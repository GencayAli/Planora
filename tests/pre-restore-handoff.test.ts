import { createBackupPayload, encodeBackup, type BackupRows } from '../src/storage/backup-format';
import {
  createPreRestoreHandoff,
  type CurrentDataIdentity,
} from '../src/storage/pre-restore-handoff';
import { readSelectedWebBackup } from '../src/storage/web-backup-file';
import { digestBackupRows } from '../src/storage/restore-recovery';
import { RESTORE_PREVIEW_MAX_BYTES } from '../src/storage/backup-validate';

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

const rows: BackupRows = {
  calendarAppointments: [],
  notesNotebooks: [],
  notesSections: [],
  notesPages: [],
  tasksItems: [],
};

function selected(bytes: Uint8Array) {
  return {
    size: bytes.length,
    arrayBuffer: async () => bytes.slice().buffer,
  };
}

async function harness() {
  const bytes = await encodeBackup(createBackupPayload(rows, 'elegant-planner', 42, 4));
  let identity: CurrentDataIdentity = {
    sourceSchemaVersion: 4,
    rowsSha256: await digestBackupRows(rows),
    designPreference: { present: true, value: 'elegant-planner' },
  };
  let owned = true;
  let requested = 0;
  let listener: (() => void) | undefined;
  const coordinator = createPreRestoreHandoff({
    owner: {
      isOwned: () => owned,
      subscribe: (next) => {
        listener = next;
        return () => {
          listener = undefined;
        };
      },
    },
    exportCurrent: async () => bytes,
    currentIdentity: async () => identity,
    requestDownload: (value) => {
      expect(value).toEqual(bytes);
      requested++;
    },
    readSelected: readSelectedWebBackup,
    newExportId: () => 'synthetic-export-1',
  });
  return {
    bytes,
    coordinator,
    get requested() {
      return requested;
    },
    change(next: CurrentDataIdentity) {
      identity = next;
    },
    loseOwnership() {
      owned = false;
      listener?.();
    },
  };
}

describe('pre-restore handoff foundation', () => {
  it('does not turn a canceled in-memory handoff into a verified receipt', async () => {
    const h = await harness();
    const session = await h.coordinator.begin();
    session.requestDelivery();
    session.dispose();
    await expect(session.verifyReselectedFile(selected(h.bytes))).rejects.toThrow(
      'ownership changed',
    );
  });

  it('requires delivery, exact user-selected readback, and a current snapshot', async () => {
    const h = await harness();
    const session = await h.coordinator.begin();
    await expect(session.verifyReselectedFile(selected(h.bytes))).rejects.toThrow('delivery');
    session.requestDelivery();
    expect(h.requested).toBe(1);
    const receipt = await session.verifyReselectedFile(selected(h.bytes));
    expect(receipt).toMatchObject({
      exportId: 'synthetic-export-1',
      backupBytes: h.bytes.length,
      verificationResult: 'exact-file-verified',
      currentData: { sourceSchemaVersion: 4, designPreference: { value: 'elegant-planner' } },
    });
    expect(receipt.exportFileSha256).toBe(receipt.verifiedReadbackSha256);
    expect(receipt.exportPayloadSha256).toHaveLength(64);
    expect(await session.assertCurrentUnchanged()).toBe(receipt);
    session.dispose();
    await expect(session.assertCurrentUnchanged()).rejects.toThrow('ownership changed');
  });

  it('rejects wrong, altered, corrupt, and oversized selected files', async () => {
    const h = await harness();
    const session = await h.coordinator.begin();
    session.requestDelivery();
    const other = await encodeBackup(createBackupPayload(rows, 'elegant-planner', 43, 4));
    await expect(session.verifyReselectedFile(selected(other))).rejects.toThrow('does not match');
    await expect(session.verifyReselectedFile(selected(h.bytes.slice(0, -1)))).rejects.toThrow(
      'byte length mismatch',
    );
    const corrupt = h.bytes.slice();
    corrupt[corrupt.length - 5] = 0x30;
    await expect(session.verifyReselectedFile(selected(corrupt))).rejects.toThrow();
    const allocation = jest.fn(async () => new ArrayBuffer(0));
    await expect(
      session.verifyReselectedFile({
        size: RESTORE_PREVIEW_MAX_BYTES + 1,
        arrayBuffer: allocation,
      }),
    ).rejects.toThrow('size limit');
    expect(allocation).not.toHaveBeenCalled();
    expect((await session.verifyReselectedFile(selected(h.bytes))).verificationResult).toBe(
      'exact-file-verified',
    );
  });

  it.each(['Calendar', 'Notes', 'Tasks', 'Settings'])(
    'rejects a changed %s current-data identity',
    async (kind) => {
      const h = await harness();
      const session = await h.coordinator.begin();
      session.requestDelivery();
      h.change({
        sourceSchemaVersion: 4,
        rowsSha256: kind === 'Settings' ? await digestBackupRows(rows) : `changed-${kind}`,
        designPreference: {
          present: true,
          value: kind === 'Settings' ? 'digital-workspace' : 'elegant-planner',
        },
      });
      await expect(session.verifyReselectedFile(selected(h.bytes))).rejects.toThrow(
        'Current application data changed',
      );
    },
  );

  it('rechecks after readback and invalidates on ownership loss', async () => {
    const h = await harness();
    const session = await h.coordinator.begin();
    session.requestDelivery();
    await session.verifyReselectedFile(selected(h.bytes));
    h.change({
      sourceSchemaVersion: 4,
      rowsSha256: 'offline-write',
      designPreference: { present: true, value: 'elegant-planner' },
    });
    await expect(session.assertCurrentUnchanged()).rejects.toThrow('changed');
    const next = await h.coordinator.begin();
    h.loseOwnership();
    expect(() => next.requestDelivery()).toThrow('ownership changed');
  });

  it('rejects an exported current backup over the provisional limit', async () => {
    const h = await harness();
    const coordinator = createPreRestoreHandoff({
      owner: { isOwned: () => true, subscribe: () => () => undefined },
      exportCurrent: async () => new Uint8Array(RESTORE_PREVIEW_MAX_BYTES + 1),
      currentIdentity: async () => ({
        sourceSchemaVersion: 4,
        rowsSha256: 'not-used',
        designPreference: { present: false, value: null },
      }),
      requestDownload: () => undefined,
      readSelected: readSelectedWebBackup,
      newExportId: () => 'oversize',
    });
    expect(h.bytes.length).toBeLessThan(RESTORE_PREVIEW_MAX_BYTES);
    await expect(coordinator.begin()).rejects.toThrow('size limit');
  });
});
