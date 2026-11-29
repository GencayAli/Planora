import Storage from 'expo-sqlite/kv-store';

import { backupAdmission } from '../../../storage/backup-admission';
import type { DesignPreferenceRepository } from '../application/design-preferences';
import type { DesignId } from '../domain/design';

const DESIGN_KEY = 'planora.settings.design.v1';

export const sqliteDesignPreferenceRepository: DesignPreferenceRepository = {
  read: () => Storage.getItem(DESIGN_KEY),
  write: (design: DesignId) =>
    backupAdmission.runSettingsWrite(() => Storage.setItem(DESIGN_KEY, design)),
};

/** Presence-aware read for a quiesced backup; never substitutes the design default. */
export const readRawDesignPreference = () => Storage.getItem(DESIGN_KEY);

/** Privileged startup recovery only; normal Settings writes still use admission. */
export async function writeRawDesignPreferenceForRecovery(state: {
  present: boolean;
  value: string | null;
}): Promise<void> {
  if (
    (state.present &&
      !['modern-minimal', 'elegant-planner', 'digital-workspace'].includes(state.value ?? '')) ||
    (!state.present && state.value !== null)
  )
    throw new Error('Invalid recovery design preference');
  if (state.present) await Storage.setItem(DESIGN_KEY, state.value!);
  else await Storage.removeItem(DESIGN_KEY);
  const readback = await Storage.getItem(DESIGN_KEY);
  if (readback !== state.value) throw new Error('Recovery Settings readback mismatch');
}
