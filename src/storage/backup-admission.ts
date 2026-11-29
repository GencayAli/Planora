/** A short-lived admission barrier; it never owns or opens a database connection. */
export interface NotesConsistencyParticipant {
  freezeEdits(): void;
  flushAndVerify(): Promise<void>;
  resumeEdits(): void;
}

export class BackupBusyError extends Error {
  constructor() {
    super('Backup consistency operation in progress');
  }
}

export function createBackupAdmissionController() {
  let phase: 'idle' | 'quiescing' | 'frozen' = 'idle';
  let flushAdmissionDepth = 0;
  let participantEpoch = 0;
  let settingsFailure = false;
  let settingsTail: Promise<void> = Promise.resolve();
  const participants = new Set<NotesConsistencyParticipant>();
  const pendingSettings = new Set<Promise<void>>();

  const assertParticipantEpoch = (expected: number) => {
    if (participantEpoch !== expected) throw new Error('Notes editor registration changed');
  };

  return {
    isEditBlocked: () => phase !== 'idle',
    getPhase: () => phase,
    registerNotes(participant: NotesConsistencyParticipant) {
      if (participants.has(participant)) throw new Error('Duplicate Notes consistency participant');
      participants.add(participant);
      participantEpoch++;
      if (phase !== 'idle') {
        try {
          participant.freezeEdits();
        } catch (error) {
          participants.delete(participant);
          participantEpoch++;
          throw error;
        }
      }
      return () => {
        participants.delete(participant);
        participantEpoch++;
      };
    },
    admitFeature<T>(enqueue: () => Promise<T>): Promise<T> {
      if (phase !== 'idle' && !(phase === 'quiescing' && flushAdmissionDepth > 0))
        return Promise.reject(new BackupBusyError());
      return enqueue();
    },
    invokeNotesFlush<T>(call: () => Promise<T>): Promise<T> {
      if (phase !== 'quiescing') return Promise.reject(new BackupBusyError());
      flushAdmissionDepth++;
      try {
        // Admission happens synchronously in the repository's call to featureDatabase.run.
        // The privilege ends before another event-loop task can enter.
        return call();
      } finally {
        flushAdmissionDepth--;
      }
    },
    runSettingsWrite(write: () => Promise<void>): Promise<void> {
      if (phase !== 'idle') return Promise.reject(new BackupBusyError());
      // A write admitted before quiescence remains ordered ahead of the snapshot.
      const operation = settingsTail.then(write);
      settingsTail = operation.then(
        () => undefined,
        () => undefined,
      );
      const tracked = operation.then(
        () => {
          settingsFailure = false;
        },
        (error) => {
          settingsFailure = true;
          throw error;
        },
      );
      pendingSettings.add(tracked);
      void tracked.finally(() => pendingSettings.delete(tracked)).catch(() => undefined);
      return tracked;
    },
    async drainSettings(): Promise<void> {
      while (pendingSettings.size > 0) await Promise.allSettled([...pendingSettings]);
      if (settingsFailure) throw new Error('A Settings write failed before backup');
    },
    /** Startup-only gate, before any Notes participant or normal screen mounts. */
    beginStartupRecovery(): { release(): void } {
      if (phase !== 'idle') throw new BackupBusyError();
      phase = 'frozen';
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          phase = 'idle';
        },
      };
    },
    begin(): {
      participants: readonly NotesConsistencyParticipant[];
      assertParticipants(): void;
      freeze(): void;
      release(): void;
    } {
      if (phase !== 'idle') throw new BackupBusyError();
      phase = 'quiescing';
      const registered = [...participants];
      try {
        if (registered.length === 0) throw new Error('Notes consistency participant unavailable');
        for (const participant of registered) participant.freezeEdits();
      } catch (error) {
        phase = 'idle';
        for (const participant of registered) participant.resumeEdits();
        throw error;
      }
      const epoch = participantEpoch;
      let released = false;
      return {
        participants: registered,
        assertParticipants: () => assertParticipantEpoch(epoch),
        freeze() {
          assertParticipantEpoch(epoch);
          if (phase !== 'quiescing') throw new Error('Invalid backup barrier phase');
          phase = 'frozen';
        },
        release() {
          if (released) return;
          released = true;
          phase = 'idle';
          for (const participant of participants) participant.resumeEdits();
          for (const participant of registered)
            if (!participants.has(participant)) participant.resumeEdits();
        },
      };
    },
  };
}

export type BackupAdmissionController = ReturnType<typeof createBackupAdmissionController>;
export const backupAdmission = createBackupAdmissionController();
