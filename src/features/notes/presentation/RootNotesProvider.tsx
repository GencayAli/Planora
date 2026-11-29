import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { AppState, Platform } from 'react-native';

import type { NotesDependencies } from '../application/notes';
import {
  createNotesDraftCoordinator,
  type NotesDraftCoordinator,
} from '../application/notes-draft-coordinator';
import { backupAdmission, type BackupAdmissionController } from '../../../storage/backup-admission';
import { getWebStorageOwnershipController } from '../../../storage/web-storage-ownership';

const Context = createContext<NotesDraftCoordinator | null>(null);

export function RootNotesProvider({
  children,
  dependencies,
  admission = backupAdmission,
  ownsStorage,
}: PropsWithChildren<{
  dependencies: NotesDependencies;
  admission?: BackupAdmissionController;
  ownsStorage?: () => boolean;
}>) {
  const [coordinator] = useState(() =>
    createNotesDraftCoordinator(
      dependencies,
      admission,
      undefined,
      ownsStorage ??
        (() =>
          Platform.OS !== 'web' ||
          (typeof window !== 'undefined' &&
            getWebStorageOwnershipController().getSnapshot() === 'owned')),
    ),
  );
  const registration = useRef(0);
  useEffect(() => {
    const epoch = ++registration.current;
    const stillCurrent = () => registration.current === epoch;
    const unregister = admission.registerNotes(coordinator);
    return () => {
      unregister();
      queueMicrotask(() => {
        if (stillCurrent()) coordinator.dispose();
      });
    };
  }, [admission, coordinator]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') void coordinator.flush();
    });
    return () => subscription.remove();
  }, [coordinator]);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void coordinator.flush();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, [coordinator]);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const warnOnClose = (event: BeforeUnloadEvent) => {
      if (!coordinator.hasUnresolvedDraft()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnOnClose);
    return () => window.removeEventListener('beforeunload', warnOnClose);
  }, [coordinator]);
  return <Context.Provider value={coordinator}>{children}</Context.Provider>;
}

export function useRootNotesCoordinator() {
  return useContext(Context);
}
