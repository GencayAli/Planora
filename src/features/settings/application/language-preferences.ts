import { DEFAULT_LANGUAGE, isLanguageId, type LanguageId } from '../domain/language';

export interface LanguagePreferenceRepository {
  read(): Promise<unknown>;
  write(language: LanguageId): Promise<void>;
}

export function createLanguagePreferences(repository: LanguagePreferenceRepository) {
  return {
    async load(): Promise<{ language: LanguageId; invalidStoredValue: boolean }> {
      const stored = await repository.read();
      return {
        language: isLanguageId(stored) ? stored : DEFAULT_LANGUAGE,
        invalidStoredValue: stored !== null && stored !== undefined && !isLanguageId(stored),
      };
    },
    select(language: LanguageId): Promise<void> {
      return repository.write(language);
    },
  };
}
