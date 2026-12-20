import { Stack } from 'expo-router';

import { sqliteDesignPreferenceRepository } from '../features/settings/infrastructure/sqlite-design-preference';
import { DesignProvider } from '../features/settings/presentation/DesignProvider';
import { LanguageProvider } from '../features/settings/presentation/LanguageProvider';
import { sqliteLanguagePreferenceRepository } from '../features/settings/infrastructure/sqlite-language-preference';
import { RootNotesProvider } from '../features/notes/presentation/RootNotesProvider';
import { StorageOwnershipGate, WebStorageReadinessGate } from '../storage/StorageOwnershipGate';
import { RecoveryGate } from '../storage/RecoveryGate';
import { notesDependencies } from '../composition/notes-dependencies';
import { LiveMaintenanceGate } from '../storage/LiveMaintenanceGate';
import { DateLifecycleProvider } from '../composition/DateLifecycleProvider';

export default function RootLayout() {
  return (
    <StorageOwnershipGate>
      <RecoveryGate>
        <RootNotesProvider dependencies={notesDependencies}>
          <LiveMaintenanceGate>
            <DesignProvider repository={sqliteDesignPreferenceRepository}>
              <LanguageProvider repository={sqliteLanguagePreferenceRepository}>
                <WebStorageReadinessGate>
                  <DateLifecycleProvider>
                    <Stack screenOptions={{ headerShown: false }} />
                  </DateLifecycleProvider>
                </WebStorageReadinessGate>
              </LanguageProvider>
            </DesignProvider>
          </LiveMaintenanceGate>
        </RootNotesProvider>
      </RecoveryGate>
    </StorageOwnershipGate>
  );
}
