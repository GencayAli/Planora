import { Text, View } from 'react-native';

import type { LanguageId } from '../features/settings/domain/language';
import { translateUi } from '../prototype/i18n';

export function noticeLanguage(documentLanguage: string | undefined): LanguageId {
  if (documentLanguage?.startsWith('de')) return 'de';
  if (documentLanguage?.startsWith('tr')) return 'tr';
  return 'en';
}

export function StorageNotice({ message, language }: { message: string; language?: LanguageId }) {
  const effective =
    language ??
    noticeLanguage(typeof document === 'undefined' ? undefined : document.documentElement.lang);
  return (
    <View
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}
      accessibilityLiveRegion="polite"
    >
      <Text style={{ maxWidth: 420, textAlign: 'center' }}>{translateUi(effective, message)}</Text>
    </View>
  );
}
