import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LANGUAGE_IDS } from '../features/settings/domain/language';
import { useLanguageSelection } from '../features/settings/presentation/LanguageProvider';
import { translateUi } from './i18n';

const labels = { en: 'English', de: 'Deutsch', tr: 'Türkçe' } as const;
const palette = {
  modern: { ink: '#244332', muted: '#596E60', line: '#D6E4D8', selected: '#E4F2E8' },
  planner: { ink: '#584431', muted: '#806D59', line: '#DFD1BD', selected: '#F4EBDD' },
  workspace: { ink: '#233B55', muted: '#5C6D80', line: '#D8E1ED', selected: '#E8F0F9' },
} as const;

export function LanguageChoices({ identity }: { identity: keyof typeof palette }) {
  const { language, selectLanguage, error } = useLanguageSelection();
  const colors = palette[identity];
  const message =
    error === 'load'
      ? 'Could not load your language preference.'
      : error === 'invalid'
        ? 'The saved language is unknown. English is shown; the saved value was not changed.'
        : error === 'save'
          ? 'Could not save your language preference.'
          : null;
  return (
    <View>
      <View style={styles.choices} accessibilityLabel={translateUi(language, 'Display language')}>
        {LANGUAGE_IDS.map((id) => (
          <Pressable
            key={id}
            testID={`language-${id}`}
            accessibilityRole="radio"
            accessibilityLabel={labels[id]}
            accessibilityHint={translateUi(language, 'Change the app language')}
            accessibilityState={{ selected: language === id }}
            onPress={() => void selectLanguage(id)}
            style={[
              styles.choice,
              { borderColor: colors.line },
              language === id && { backgroundColor: colors.selected },
            ]}
          >
            <Text
              style={{
                color: language === id ? colors.ink : colors.muted,
                fontWeight: language === id ? '700' : '400',
              }}
            >
              {labels[id]}
            </Text>
          </Pressable>
        ))}
      </View>
      {message ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {translateUi(language, message)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  choice: {
    minHeight: 44,
    minWidth: 88,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  error: { color: '#A33737', fontSize: 13, marginTop: 6 },
});
