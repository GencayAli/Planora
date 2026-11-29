import React from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../state/AppState';
import { AppText } from '../ui/primitives';
import { NAV, ScopeSwitch, go, useActive } from './nav';

/** Modern Minimal: telefonda alt çubuk, geniş ekranda ince sol ray. Çerçeve yok. */
export function MinimalShell({ children }: { children: React.ReactNode }) {
  const { theme, layout, t } = useApp();
  const active = useActive();
  const rail = layout !== 'phone';
  const items = NAV.map((n) => {
    const sel = active === n.path;
    return (
      <Pressable
        key={n.path}
        accessibilityRole="tab"
        accessibilityState={{ selected: sel }}
        onPress={() => go(n.path)}
        style={{
          flex: rail ? undefined : 1,
          minHeight: 52,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: 6,
          borderTopWidth: !rail && sel ? 2 : 0,
          borderColor: theme.accent,
        }}
      >
        <AppText
          variant="small"
          style={{ color: sel ? theme.accent : theme.muted, fontWeight: sel ? '700' : '400' }}
        >
          {t(n.key)}
        </AppText>
      </Pressable>
    );
  });
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.bg, flexDirection: rail ? 'row' : 'column' }}
    >
      {rail && (
        <View style={{ width: 96, paddingTop: 12, borderRightWidth: 1, borderColor: theme.line }}>
          {items}
        </View>
      )}
      <View style={{ flex: 1 }}>
        <View style={{ alignItems: 'flex-end', paddingHorizontal: 8 }}>
          <ScopeSwitch />
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
      {!rail && (
        <View
          accessibilityRole="tablist"
          style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: theme.line }}
        >
          {items}
        </View>
      )}
    </SafeAreaView>
  );
}
