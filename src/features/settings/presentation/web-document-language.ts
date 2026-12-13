import { Platform } from 'react-native';

import type { LanguageId } from '../domain/language';

export function syncWebDocumentLanguage(
  language: LanguageId,
  platform = Platform.OS,
  root?: { lang: string },
) {
  if (platform !== 'web') return;
  const documentRoot = root ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (documentRoot) documentRoot.lang = language;
}
