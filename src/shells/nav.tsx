import React from 'react';
import { Pressable, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import type { Key } from '../core/i18n';
import type { ProfileScope } from '../core/types';
import { useApp } from '../state/AppState';
import { AppText } from '../ui/primitives';

export const NAV: { path: '/' | '/calendar' | '/notes' | '/tasks' | '/settings'; key: Key }[] = [
  { path: '/', key: 'home' },
  { path: '/calendar', key: 'calendar' },
  { path: '/notes', key: 'notes' },
  { path: '/tasks', key: 'tasks' },
  { path: '/settings', key: 'settings' },
];

export function useActive(): string {
  const p = usePathname();
  return NAV.find((n) => n.path !== '/' && p.startsWith(n.path))?.path ?? '/';
}

export function go(path: (typeof NAV)[number]['path']) {
  router.navigate(path);
}

/** Küçük profil seçici (PRO-03/04): seçili olan ✓ ve kalın yazıyla da belli. */
export function ScopeSwitch({ light }: { light?: boolean }) {
  const { settings, setScope, t, theme } = useApp();
  const items: [ProfileScope, string][] = [
    ['all', t('all')],
    ['work', t('work')],
    ['personal', t('personal')],
  ];
  return (
    <View style={{ flexDirection: 'row', gap: 2 }}>
      {items.map(([s, label]) => {
        const sel = settings.scope === s;
        return (
          <Pressable
            key={s}
            accessibilityRole="button"
            accessibilityState={{ selected: sel }}
            accessibilityLabel={`${t('profile')}: ${label}`}
            onPress={() => setScope(s)}
            style={{
              minHeight: 44,
              minWidth: 44,
              paddingHorizontal: 8,
              justifyContent: 'center',
              alignItems: 'center',
              borderBottomWidth: 2,
              borderColor: sel ? (light ? '#FFFFFF' : theme.accent) : 'transparent',
            }}
          >
            <AppText
              variant="small"
              style={{ color: light ? '#FFFFFF' : theme.text, fontWeight: sel ? '700' : '400' }}
            >
              {sel ? '✓ ' : ''}
              {label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
