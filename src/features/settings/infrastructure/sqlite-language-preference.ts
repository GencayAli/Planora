import Storage from 'expo-sqlite/kv-store';

import { backupAdmission } from '../../../storage/backup-admission';
import type { LanguagePreferenceRepository } from '../application/language-preferences';

const LANGUAGE_KEY = 'planora.settings.language.v1';

export const sqliteLanguagePreferenceRepository: LanguagePreferenceRepository = {
  read: () => Storage.getItem(LANGUAGE_KEY),
  write: (language) =>
    backupAdmission.runSettingsWrite(() => Storage.setItem(LANGUAGE_KEY, language)),
};
