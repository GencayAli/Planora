import type { SQLiteDatabase } from 'expo-sqlite';

import { backupAdmission } from './backup-admission';
import { featureDatabase } from './feature-database';
import { createOperationEpoch } from './operation-epoch';

export type MaintenancePhase =
  'normal' | 'quiescing' | 'hidden' | 'executing' | 'remounting' | 'blocked';

type Admission = Pick<typeof backupAdmission, 'begin' | 'drainSettings'>;
type Feature = Pick<typeof featureDatabase, 'runForConsistency'>;
export type MaintenanceReservation = Readonly<{ assertParticipants(): void }>;

/** Private root lifecycle. The callback is supplied only by isolated verification in this phase. */
export function createLiveMaintenanceController(deps: {
  admission: Admission;
  feature: Feature;
  owner: { isOwned(): boolean; subscribe(listener: () => void): () => void };
  hide(): Promise<void>;
  invalidateNotes(): void;
}) {
  const epoch = createOperationEpoch();
  const listeners = new Set<() => void>();
  let phase: MaintenancePhase = 'normal';
  let snapshot: { phase: MaintenancePhase; generation: number } = {
    phase,
    generation: epoch.getGeneration(),
  };
  const setPhase = (next: MaintenancePhase) => {
    phase = next;
    snapshot = { phase, generation: epoch.getGeneration() };
    listeners.forEach((listener) => listener());
  };
  const assertOwner = () => {
    if (!deps.owner.isOwned()) throw new Error('Maintenance storage ownership lost');
  };
  return {
    epoch,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The isolated callback uses the one reserved connection through terminal verification. */
    async run<T>(
      operation: (database: SQLiteDatabase, reservation: MaintenanceReservation) => Promise<T>,
      verify: (database: SQLiteDatabase) => Promise<void>,
      signal?: AbortSignal,
      recoverFailure?: (database: SQLiteDatabase, error: unknown) => Promise<void>,
    ): Promise<T> {
      if (phase !== 'normal') throw new Error('Maintenance already active');
      if (signal?.aborted) throw new Error('Maintenance cancelled');
      assertOwner();
      let hold: ReturnType<Admission['begin']> | undefined;
      let exclusive = false;
      let ownerLost = false;
      let retiredForHide = false;
      let verifiedFailure = false;
      let failure: unknown;
      let rejectOwnerLoss!: (reason: Error) => void;
      const ownerLoss = new Promise<never>((_resolve, reject) => {
        rejectOwnerLoss = reject;
      });
      const whileOwned = <V>(work: Promise<V>): Promise<V> => Promise.race([work, ownerLoss]);
      const unsubscribe = deps.owner.subscribe(() => {
        if (!deps.owner.isOwned()) {
          ownerLost = true;
          epoch.invalidate();
          setPhase('blocked');
          rejectOwnerLoss(new Error('Maintenance storage ownership lost'));
        }
      });
      const assertEntry = () => {
        assertOwner();
        if (signal?.aborted) throw new Error('Maintenance cancelled');
      };
      try {
        hold = deps.admission.begin();
        epoch.close();
        setPhase('quiescing');
        const results = await whileOwned(
          Promise.allSettled(hold.participants.map((participant) => participant.flushAndVerify())),
        );
        const failed = results.find((result) => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
        hold.assertParticipants();
        assertEntry();
        await whileOwned(deps.admission.drainSettings());
        assertEntry();
        hold.freeze();
        assertEntry();
        epoch.retireAll();
        retiredForHide = true;
        setPhase('hidden');
        await whileOwned(deps.hide());
        assertEntry();
        exclusive = true;
        setPhase('executing');
        const outcome = await whileOwned(
          deps.feature.runForConsistency(async (database) => {
            try {
              assertOwner();
              const value = await operation(database, {
                assertParticipants: () => hold!.assertParticipants(),
              });
              assertOwner();
              await verify(database);
              assertOwner();
              return { kind: 'success' as const, value };
            } catch (error) {
              if (!recoverFailure) throw error;
              await recoverFailure(database, error);
              assertOwner();
              hold!.assertParticipants();
              return { kind: 'verified-failure' as const, error };
            }
          }),
        );
        hold.assertParticipants();
        assertOwner();
        epoch.invalidate();
        deps.invalidateNotes();
        setPhase('remounting');
        hold.release();
        hold = undefined;
        epoch.open();
        setPhase('normal');
        if (outcome.kind === 'success') return outcome.value;
        verifiedFailure = true;
        failure = outcome.error;
      } catch (error) {
        if (ownerLost || !deps.owner.isOwned() || exclusive) {
          epoch.invalidate();
          setPhase('blocked');
        } else {
          try {
            if (retiredForHide) epoch.invalidate();
            hold?.release();
            hold = undefined;
            epoch.open();
            setPhase('normal');
          } catch {
            epoch.invalidate();
            setPhase('blocked');
          }
        }
        throw error;
      } finally {
        unsubscribe();
      }
      if (verifiedFailure) throw failure;
      throw new Error('Maintenance finished without an outcome');
    },
  };
}

export type LiveMaintenanceController = ReturnType<typeof createLiveMaintenanceController>;
