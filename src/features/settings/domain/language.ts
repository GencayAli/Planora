export const LANGUAGE_IDS = ['en', 'de', 'tr'] as const;
export type LanguageId = (typeof LANGUAGE_IDS)[number];
export const DEFAULT_LANGUAGE: LanguageId = 'en';

export function isLanguageId(value: unknown): value is LanguageId {
  return LANGUAGE_IDS.some((id) => id === value);
}
