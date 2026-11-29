import { useState, type ReactNode } from 'react';
import { Pressable } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

export function TodayAction({
  label,
  onPress,
  focusColor,
  style,
  testID,
  children,
}: {
  label: string;
  onPress: () => void;
  focusColor: string;
  style?: StyleProp<ViewStyle>;
  testID: string;
  children: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        {
          minWidth: 44,
          minHeight: 44,
          paddingHorizontal: 6,
          justifyContent: 'center',
          borderWidth: 2,
          borderRadius: 4,
          borderColor: focused ? focusColor : 'transparent',
        },
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}
