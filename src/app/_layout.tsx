import { Stack } from 'expo-router';

import { sqliteDesignPreferenceRepository } from '../features/settings/infrastructure/sqlite-design-preference';
import { DesignProvider } from '../features/settings/presentation/DesignProvider';
import { RootNotesProvider } from '../features/notes/presentation/RootNotesProvider';
import { StorageOwnershipGate, WebStorageReadinessGate } from '../storage/StorageOwnershipGate';
import { RecoveryGate } from '../storage/RecoveryGate';
import { notesDependencies } from '../composition/notes-dependencies';
import { LiveMaintenanceGate } from '../storage/LiveMaintenanceGate';

export default function RootLayout() {
  return (
    <StorageOwnershipGate>
      <RecoveryGate>
        <RootNotesProvider dependencies={notesDependencies}>
          <LiveMaintenanceGate>
            <DesignProvider repository={sqliteDesignPreferenceRepository}>
              <WebStorageReadinessGate>
                <Stack screenOptions={{ headerShown: false }} />
              </WebStorageReadinessGate>
            </DesignProvider>
          </LiveMaintenanceGate>
        </RootNotesProvider>
      </RecoveryGate>
    </StorageOwnershipGate>
  );
}
