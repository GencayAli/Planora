import { StyleSheet, View } from 'react-native';

import type { PaperStyle } from './types';

/** Decorative lines only; note content remains a separate accessible control. */
export function PaperPattern({ style, color }: { style: PaperStyle; color: string }) {
  if (style === 'blank') return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: 12 }, (_, index) => (
        <View
          key={`horizontal-${index}`}
          style={[styles.horizontal, { top: 52 + index * 30, backgroundColor: color }]}
        />
      ))}
      {style === 'grid'
        ? Array.from({ length: 12 }, (_, index) => (
            <View
              key={`vertical-${index}`}
              style={[styles.vertical, { left: 26 + index * 30, backgroundColor: color }]}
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
