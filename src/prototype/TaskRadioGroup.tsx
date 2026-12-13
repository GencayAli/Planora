import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

type Option<Value extends string | number> = { value: Value; label: string };

export function TaskRadioGroup<Value extends string | number>({
  testIdPrefix,
  label,
  options,
  selected,
  onSelect,
  accent,
  muted,
}: {
  testIdPrefix: string;
  label: string;
  options: readonly Option<Value>[];
  selected: Value;
  onSelect: (value: Value) => void;
  accent: string;
  muted: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
      {options.map(({ value, label: optionLabel }, index) => {
        const checked = selected === value;
        const id = `${testIdPrefix}-${value}`;
        return (
          <Pressable
            key={value}
            testID={id}
            nativeID={id}
            accessibilityRole="radio"
            accessibilityLabel={optionLabel}
            accessibilityState={{ checked }}
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onPress={() => onSelect(value)}
            onKeyDown={(event) => {
              if (Platform.OS !== 'web') return;
              const key = (event.nativeEvent as KeyboardEvent).key;
              const nextIndex =
                key === 'Home'
                  ? 0
                  : key === 'End'
                    ? options.length - 1
                    : key === 'ArrowRight' || key === 'ArrowDown'
                      ? (index + 1) % options.length
                      : key === 'ArrowLeft' || key === 'ArrowUp'
                        ? (index - 1 + options.length) % options.length
                        : -1;
              if (nextIndex < 0) return;
              event.preventDefault();
              const next = options[nextIndex]?.value;
              if (next === undefined) return;
              onSelect(next);
              document.getElementById(`${testIdPrefix}-${next}`)?.focus();
            }}
            style={[styles.option, { borderBottomColor: checked ? accent : 'transparent' }]}
          >
            <Text style={{ color: checked ? accent : muted }}>{optionLabel}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  option: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
    borderBottomWidth: 2,
  },
});
