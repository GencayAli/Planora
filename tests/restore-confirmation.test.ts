import { createBackupAdmissionController } from '../src/storage/backup-admission';
import { createBackupPayload, encodeBackup, type BackupRows } from '../src/storage/backup-format';
import { RESTORE_PREVIEW_MAX_BYTES } from '../src/storage/backup-validate';
import {
  createPreRestoreHandoff,
  type CurrentDataIdentity,
} from '../src/storage/pre-restore-handoff';
import { digestBackupRows } from '../src/storage/restore-recovery';
import { readSelectedWebBackup } from '../src/storage/web-backup-file';
import {
  CONFIRMATION_LIFETIME_MS,
  REPLACEMENT_DISCLOSURE,
  createRestoreConfirmationHarness,
} from '../verification/phase6c2c2b/restore-confirmation';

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

function file(initial: Uint8Array) {
  let bytes = initial;
  return {
    get size() {
      return bytes.length;
    },
    arrayBuffer: async () => bytes.slice().buffer,
    change(next: Uint8Array) {
      bytes = next;
    },
  };
}

async function setup() {
  const currentBytes = await encodeBackup(createBackupPayload(rows, 'elegant-planner', 1, 4));
  const targetBytes = await encodeBackup(createBackupPayload(rows, 'digital-workspace', 2, 3));
  const protection = file(currentBytes);
  const target = file(targetBytes);
  let now = 1_000;
  let owned = true;
  let identity: CurrentDataIdentity = {
    sourceSchemaVersion: 4,
    rowsSha256: await digestBackupRows(rows),
    designPreference: { present: true, value: 'elegant-planner' },
  };
  const listeners = new Set<() => void>();
  const owner = {
    isOwned: () => owned,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const admission = createBackupAdmissionController();
  let pending = false;
  let pendingChangesRows = false;
  let flushes = 0;
  let frozenDuringUse = false;
  admission.registerNotes({
    freezeEdits: () => {
      frozenDuringUse = true;
    },
    async flushAndVerify() {
      flushes++;
      if (pending && pendingChangesRows)
        identity = { ...identity, rowsSha256: 'flushed-notes-edit' };
      pending = false;
    },
    resumeEdits: () => {
      frozenDuringUse = false;
    },
  });
  const handoff = await createPreRestoreHandoff({
    owner,
    exportCurrent: async () => currentBytes,
    currentIdentity: async () => identity,
    requestDownload: () => undefined,
    readSelected: readSelectedWebBackup,
    newExportId: () => 'synthetic-export',
  }).begin();
  handoff.requestDelivery();
  await handoff.verifyReselectedFile(protection);
  const confirmation = createRestoreConfirmationHarness({
    owner,
    readSelected: readSelectedWebBackup,
    now: () => now,
    newOperationId: () => 'synthetic-operation',
    async withFrozenGate(run) {
      if (!owned) throw new Error('Ownership lost');
      const barrier = admission.begin();
      try {
        await Promise.all(barrier.participants.map((participant) => participant.flushAndVerify()));
        barrier.assertParticipants();
        await admission.drainSettings();
        barrier.freeze();
        return await run(identity);
      } finally {
        barrier.release();
      }
    },
  });
  const prepare = () => confirmation.prepare(handoff, protection, target);
  return {
    prepare,
    protection,
    target,
    currentBytes,
    targetBytes,
    handoff,
    admission,
    get flushes() {
      return flushes;
    },
    get frozenDuringUse() {
      return frozenDuringUse;
    },
    setPending() {
      pending = true;
    },
    setPendingNoteChange() {
      pending = true;
      pendingChangesRows = true;
    },
    get pending() {
      return pending;
    },
    changeRows(label: string) {
      identity = { ...identity, rowsSha256: label };
    },
    changeSettings(value: string) {
      identity = { ...identity, designPreference: { present: true, value } };
    },
    advance(ms: number) {
      now += ms;
    },
    loseOwnership() {
      owned = false;
      listeners.forEach((listener) => listener());
    },
  };
}

async function accept(session: Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['prepare']>>) {
  await session.review(async (text, confirm) => {
    expect(text).toBe(REPLACEMENT_DISCLOSURE);
    confirm();
  });
}

describe('isolated restore confirmation and final gate', () => {
  it('binds A, B and C, discloses full replacement, and consumes one use under the barrier', async () => {
    const h = await setup();
    const session = await h.prepare();
    expect(session.record()).toMatchObject({
      validity: 'pending',
      userConfirmed: false,
      protectionExportId: 'synthetic-export',
      targetSourceSchemaVersion: 3,
      replacementScope: 'all-calendar-notes-tasks-and-design-preference',
    });
    expect(JSON.stringify(session.record())).not.toContain('datasets');
    await accept(session);
    let uses = 0;
    await session.verifyFinalGate(async (bytes) => {
      expect(h.frozenDuringUse).toBe(true);
      expect(bytes).toEqual(h.targetBytes);
      uses++;
    });
    expect(uses).toBe(1);
    expect(session.record()).toMatchObject({ validity: 'consumed', userConfirmed: true });
    await expect(
      session.verifyFinalGate(async () => {
        uses++;
      }),
    ).rejects.toThrow('not available');
    expect(uses).toBe(1);
  });

  it('does not infer consent from file selection, delivery, or readback', async () => {
    const h = await setup();
    const session = await h.prepare();
    await expect(session.verifyFinalGate(async () => undefined)).rejects.toThrow('not available');
    await session.review(async () => undefined);
    expect(session.record().validity).toBe('invalid');
  });

  it('rejects a changed protection backup before and after confirmation', async () => {
    const h = await setup();
    const wrong = await encodeBackup(createBackupPayload(rows, 'modern-minimal', 9, 4));
    h.protection.change(wrong);
    await expect(h.prepare()).rejects.toThrow('Protection backup identity changed');
    h.protection.change(h.currentBytes);
    const session = await h.prepare();
    await accept(session);
    h.protection.change(wrong);
    await expect(session.verifyFinalGate(async () => undefined)).rejects.toThrow(
      'Protection backup identity changed',
    );
    expect(session.record().validity).toBe('invalid');
  });

  it('rejects a changed target file before final use', async () => {
    const h = await setup();
    const session = await h.prepare();
    await accept(session);
    h.target.change(await encodeBackup(createBackupPayload(rows, 'modern-minimal', 3, 3)));
    await expect(session.verifyFinalGate(async () => undefined)).rejects.toThrow(
      'Target backup identity changed',
    );
  });

  it('rejects corrupt and oversized target files before confirmation or allocation', async () => {
    const h = await setup();
    const corrupt = h.targetBytes.slice();
    corrupt[corrupt.length - 2] = 0x30;
    h.target.change(corrupt);
    await expect(h.prepare()).rejects.toThrow();
    let allocated = false;
    h.target.change(h.targetBytes);
    const tooLarge = {
      size: RESTORE_PREVIEW_MAX_BYTES + 1,
      async arrayBuffer() {
        allocated = true;
        return new ArrayBuffer(0);
      },
    };
    await expect(
      createRestoreConfirmationHarness({
        owner: { isOwned: () => true, subscribe: () => () => undefined },
        readSelected: readSelectedWebBackup,
        withFrozenGate: async (run) =>
          run({
            sourceSchemaVersion: 4,
            rowsSha256: '',
            designPreference: { present: false, value: null },
          }),
        now: () => 1,
        newOperationId: () => 'test',
      }).prepare(h.handoff, h.protection, tooLarge),
    ).rejects.toThrow('size limit');
    expect(allocated).toBe(false);
  });

  it.each(['Calendar', 'Notes', 'Tasks', 'offline'])(
    'invalidates on %s current-data change',
    async (kind) => {
      const h = await setup();
      const session = await h.prepare();
      await accept(session);
      h.changeRows(`changed-${kind}`);
      await expect(session.verifyFinalGate(async () => undefined)).rejects.toThrow(
        'Final gate identity changed',
      );
      expect(session.record().validity).toBe('invalid');
    },
  );

  it('invalidates on Settings change and flushes pending Notes before final read', async () => {
    const h = await setup();
    h.setPending();
    const session = await h.prepare();
    await accept(session);
    await session.verifyFinalGate(async () => {
      expect(h.pending).toBe(false);
    });
    expect(h.flushes).toBe(1);
    const second = await h.prepare();
    await accept(second);
    h.changeSettings('modern-minimal');
    await expect(second.verifyFinalGate(async () => undefined)).rejects.toThrow(
      'Final gate identity changed',
    );
  });

  it('rejects a Notes autosave that changes the snapshot during final quiescence', async () => {
    const h = await setup();
    const session = await h.prepare();
    await accept(session);
    h.setPendingNoteChange();
    await expect(session.verifyFinalGate(async () => undefined)).rejects.toThrow(
      'Final gate identity changed',
    );
    expect(h.flushes).toBe(1);
  });

  it('blocks normal feature and Settings writes throughout final use', async () => {
    const h = await setup();
    const session = await h.prepare();
    await accept(session);
    await session.verifyFinalGate(async () => {
      await expect(h.admission.admitFeature(async () => undefined)).rejects.toThrow('in progress');
      await expect(h.admission.runSettingsWrite(async () => undefined)).rejects.toThrow(
        'in progress',
      );
    });
  });

  it('expires, cancels, and consumes failed attempts', async () => {
    const h = await setup();
    const expired = await h.prepare();
    await accept(expired);
    h.advance(CONFIRMATION_LIFETIME_MS);
    await expect(expired.verifyFinalGate(async () => undefined)).rejects.toThrow('expired');
    const canceled = await h.prepare();
    await accept(canceled);
    canceled.cancel();
    await expect(canceled.verifyFinalGate(async () => undefined)).rejects.toThrow('not available');
    const failed = await h.prepare();
    await accept(failed);
    await expect(
      failed.verifyFinalGate(async () => {
        throw new Error('simulated failure');
      }),
    ).rejects.toThrow('simulated failure');
    await expect(failed.verifyFinalGate(async () => undefined)).rejects.toThrow('not available');
  });

  it('invalidates on ownership loss, reload, restart, and two-tab handoff', async () => {
    const h = await setup();
    const session = await h.prepare();
    await accept(session);
    h.loseOwnership(); // Owner tab close; a new tab does not inherit in-memory state.
    expect(session.record().validity).toBe('invalid');
    await expect(session.verifyFinalGate(async () => undefined)).rejects.toThrow('ownership');
    h.handoff.dispose(); // Reload/restart discard the session in the old document.
    await expect(h.prepare()).rejects.toThrow('ownership');
  });

  it('rejects ownership loss while the final use callback is in progress', async () => {
    const h = await setup();
    const session = await h.prepare();
    await accept(session);
    await expect(
      session.verifyFinalGate(async () => {
        h.loseOwnership();
      }),
    ).rejects.toThrow('ownership changed during use');
    expect(session.record().validity).toBe('invalid');
  });
});
