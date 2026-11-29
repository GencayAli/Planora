import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../state/AppState';
import { NAVY } from '../theme/tokens';
import { AppText, Sheet } from '../ui/primitives';
import { NAV, ScopeSwitch, go, useActive } from './nav';

/** Digital Workspace: lacivert yan ray (geniş ekran) veya başlık + menü (telefon). */
export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const { theme, layout, t } = useApp();
  const active = useActive();
  const [menu, setMenu] = useState(false);
  const current = NAV.find((n) => n.path === active) ?? NAV[0]!;

  if (layout === 'phone') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
        <View
          style={{
            backgroundColor: NAVY,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 4,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('more')}
            onPress={() => setMenu(true)}
            style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          >
            <AppText style={{ color: '#fff', fontSize: 22 }}>☰</AppText>
          </Pressable>
          <AppText accessibilityRole="header" style={{ color: '#fff', fontWeight: '700', flex: 1 }}>
            {t(current.key)}
          </AppText>
          <ScopeSwitch light />
        </View>
        <View style={{ flex: 1 }}>{children}</View>
        <Sheet visible={menu} title="Planora" onClose={() => setMenu(false)}>
          {NAV.map((n) => (
            <Pressable
              key={n.path}
              accessibilityRole="button"
              accessibilityState={{ selected: active === n.path }}
              onPress={() => {
                setMenu(false);
                go(n.path);
              }}
              style={{
                minHeight: 48,
                justifyContent: 'center',
                paddingHorizontal: 8,
                borderLeftWidth: 3,
                borderColor: active === n.path ? theme.accent : 'transparent',
              }}
            >
              <AppText style={{ fontWeight: active === n.path ? '700' : '400' }}>
                {t(n.key)}
              </AppText>
            </Pressable>
          ))}
        </Sheet>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg, flexDirection: 'row' }}>
      <View
        style={{ width: layout === 'desktop' ? 200 : 140, backgroundColor: NAVY, paddingTop: 12 }}
      >
        <AppText
          variant="heading"
          style={{ color: '#fff', paddingHorizontal: 14, paddingBottom: 12 }}
        >
          Planora
        </AppText>
        {NAV.map((n) => {
          const sel = active === n.path;
          return (
            <Pressable
              key={n.path}
              accessibilityRole="tab"
              accessibilityState={{ selected: sel }}
              onPress={() => go(n.path)}
              style={{
                minHeight: 44,
                justifyContent: 'center',
                paddingHorizontal: 14,
                backgroundColor: sel ? '#1E3260' : 'transparent',
                borderLeftWidth: 3,
                borderColor: sel ? '#6FA0FF' : 'transparent',
              }}
            >
              <AppText style={{ color: '#fff', fontWeight: sel ? '700' : '400' }}>
                {t(n.key)}
              </AppText>
            </Pressable>
          );
        })}
        <View style={{ marginTop: 'auto', padding: 8 }}>
          <ScopeSwitch light />
        </View>
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </SafeAreaView>
  );
}
