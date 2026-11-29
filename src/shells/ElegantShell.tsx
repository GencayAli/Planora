import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fmt, todayKey } from '../core/dates';
import { useApp } from '../state/AppState';
import { AppText } from '../ui/primitives';
import { NAV, ScopeSwitch, go, useActive } from './nav';

/** Elegant Planner: ajanda başlığı + üstte defter sekmeleri; içerik "kağıt" üzerinde. */
export function ElegantShell({ children }: { children: React.ReactNode }) {
  const { theme, settings, layout, t } = useApp();
  const active = useActive();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: theme.gap,
          paddingTop: 8,
        }}
      >
        <AppText variant="muted" numberOfLines={1} style={{ flex: 1, fontStyle: 'italic' }}>
          {fmt(settings.lang, todayKey(), {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </AppText>
        <ScopeSwitch />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: theme.gap, gap: 4, alignItems: 'flex-end' }}
        accessibilityRole="tablist"
      >
        {NAV.map((n) => {
          const sel = active === n.path;
          return (
            <Pressable
              key={n.path}
              accessibilityRole="tab"
              accessibilityState={{ selected: sel }}
              onPress={() => go(n.path)}
              style={{
                minHeight: sel ? 46 : 40,
                paddingHorizontal: layout === 'phone' ? 12 : 22,
                justifyContent: 'center',
                backgroundColor: sel ? theme.surface : theme.surfaceAlt,
                borderTopLeftRadius: 8,
                borderTopRightRadius: 8,
                borderWidth: 1,
                borderBottomWidth: 0,
                borderColor: theme.line,
              }}
            >
              <AppText
                style={{ color: sel ? theme.accent : theme.muted, fontWeight: sel ? '700' : '400' }}
              >
                {t(n.key)}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
      <View
        style={{
          flex: 1,
          backgroundColor: theme.surface,
          borderTopWidth: 1,
          borderColor: theme.line,
          marginHorizontal: layout === 'phone' ? 0 : theme.gap,
        }}
      >
        {children}
      </View>
    </SafeAreaView>
  );
}
