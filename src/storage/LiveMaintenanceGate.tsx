import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PropsWithChildren, ReactNode } from 'react';
import { Platform } from 'react-native';

import { useRootNotesCoordinator } from '../features/notes/presentation/RootNotesProvider';
import { backupAdmission } from './backup-admission';
import { featureDatabase } from './feature-database';
import {
  createLiveMaintenanceController,
  type LiveMaintenanceController,
} from './live-maintenance';
import { StorageNotice } from './StorageNotice';
import { getWebStorageOwnershipController } from './web-storage-ownership';

const Context = createContext<LiveMaintenanceController | null>(null);

export function LiveMaintenanceGate({ children }: PropsWithChildren) {
  const notes = useRootNotesCoordinator();
  if (!notes) throw new Error('Live maintenance requires root Notes ownership');
  const [controller] = useState(() => {
    let acknowledgeHide: (() => void) | null = null;
    const owner =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? getWebStorageOwnershipController()
        : null;
    const maintenance = createLiveMaintenanceController({
      admission: backupAdmission,
      feature: featureDatabase,
      owner: {
        isOwned: () => !owner || owner.getSnapshot() === 'owned',
        subscribe: (listener) => owner?.subscribe(listener) ?? (() => undefined),
      },
      hide: () =>
        new Promise<void>((resolve) => {
          acknowledgeHide = resolve;
        }),
      invalidateNotes: () => notes.invalidateAfterMaintenance(),
    });
    return {
      maintenance,
      acknowledge: () => {
        const resolve = acknowledgeHide;
        acknowledgeHide = null;
        resolve?.();
      },
    };
  });
  const snapshot = useSyncExternalStore(
    controller.maintenance.subscribe,
    controller.maintenance.getSnapshot,
    controller.maintenance.getSnapshot,
  );
  useLayoutEffect(() => {
    if (snapshot.phase === 'hidden') controller.acknowledge();
  }, [controller, snapshot.phase]);
  useEffect(() => {
    if (snapshot.phase === 'blocked') controller.acknowledge();
  }, [controller, snapshot.phase]);
  let content: ReactNode;
  if (snapshot.phase === 'blocked')
    content = (
      <StorageNotice message="Planora maintenance could not verify storage. Data access is paused." />
    );
  else if (snapshot.phase !== 'normal' && snapshot.phase !== 'quiescing')
    content = <StorageNotice message="Planora maintenance is in progress. Please wait." />;
  else
    content = (
      <Context.Provider value={controller.maintenance} key={snapshot.generation}>
        {children}
      </Context.Provider>
    );
  return <>{content}</>;
}

export function useLiveMaintenance() {
  const value = useContext(Context);
  if (!value) throw new Error('Normal routes require live maintenance context');
  return value;
}

export function useOptionalLiveMaintenance() {
  return useContext(Context);
}
