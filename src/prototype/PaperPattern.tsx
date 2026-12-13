import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import type { PaperStyle } from './types';

/** Decorative lines only; note content remains a separate accessible control. */
export function PaperPattern({ style, color }: { style: PaperStyle; color: string }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  if (style === 'blank') return null;
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) =>
      current.width === width && current.height === height ? current : { width, height },
    );
  };
  const lines = (length: number, first: number) =>
    Array.from(
      { length: Math.max(0, Math.ceil((length - first) / 30)) },
      (_, index) => first + index * 30,
    );
  return (
    <View
      testID="paper-pattern"
      pointerEvents="none"
      onLayout={onLayout}
      style={StyleSheet.absoluteFill}
    >
      {lines(size.height, 52).map((top) => (
        <View
          key={`horizontal-${top}`}
          testID="paper-horizontal-line"
          style={[styles.horizontal, { top, backgroundColor: color }]}
        />
      ))}
      {style === 'grid'
        ? lines(size.width, 26).map((left) => (
            <View
              key={`vertical-${left}`}
              testID="paper-vertical-line"
              style={[styles.vertical, { left, backgroundColor: color }]}
            />
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  horizontal: { position: 'absolute', left: 0, right: 0, height: 1 },
  vertical: { position: 'absolute', top: 0, bottom: 0, width: 1 },
});
