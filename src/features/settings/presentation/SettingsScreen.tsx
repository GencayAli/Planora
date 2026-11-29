import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { DesignId, Lang, ProfileScope } from '../../../core/types';
import { listTrash, restore } from '../../../db/repos';
import { useApp, useLoad } from '../../../state/AppState';
import { useWidgets } from '../../../state/widgets';
import { AppText, Btn, Chip, Divider, Row } from '../../../ui/primitives';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <AppText variant="heading" accessibilityRole="header">
        {title}
      </AppText>
      {children}
      <Divider />
    </View>
  );
}

export function SettingsScreen() {
  const { settings, theme, t, setDesign, setLang, setScope, bump } = useApp();
  const [prefs, savePrefs] = useWidgets();
  const trash = useLoad(() => listTrash(), [], []);

  const designs: { id: DesignId; name: string; desc: string }[] = [
    { id: 'minimal', name: t('designMinimal'), desc: t('descMinimal') },
    { id: 'elegant', name: t('designElegant'), desc: t('descElegant') },
    { id: 'workspace', name: t('designWorkspace'), desc: t('descWorkspace') },
  ];
  const widgetName = {
    upcoming: t('upcoming'),
    tasks: t('todayTasks'),
    important: t('importantTasks'),
    recent: t('recentNotes'),
  } as const;
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= prefs.length) return;
    const next = [...prefs];
    const first = next[i];
    const second = next[j];
    if (!first || !second) return;
    next[i] = second;
    next[j] = first;
    savePrefs(next);
  };

  return (
    <ScrollView
      contentContainerStyle={{
        padding: theme.gap,
        gap: 18,
        paddingBottom: 60,
        maxWidth: 720,
        width: '100%',
        alignSelf: 'center',
      }}
    >
      <AppText variant="title" accessibilityRole="header">
        {t('settings')}
      </AppText>

      <Section title={t('appearance')}>
        {designs.map((d) => {
          const sel = settings.design === d.id;
          return (
            <Pressable
              key={d.id}
              accessibilityRole="button"
              accessibilityState={{ selected: sel }}
              onPress={() => setDesign(d.id)}
              style={{
                minHeight: 64,
                padding: 12,
                borderRadius: theme.radius,
                borderWidth: sel ? 2 : 1,
                borderColor: sel ? theme.accent : theme.line,
                backgroundColor: theme.surface,
              }}
            >
              <AppText style={{ fontWeight: '700' }}>
                {sel ? '✓ ' : ''}
                {d.name}
              </AppText>
              <AppText variant="muted">{d.desc}</AppText>
            </Pressable>
          );
        })}
      </Section>

      <Section title={t('language')}>
        <Row>
          {(
            [
              ['de', 'Deutsch'],
              ['en', 'English'],
              ['tr', 'Türkçe'],
            ] as [Lang, string][]
          ).map(([l, n]) => (
            <Chip key={l} label={n} selected={settings.lang === l} onPress={() => setLang(l)} />
          ))}
        </Row>
      </Section>

      <Section title={t('profiles')}>
        <Row>
          {(
            [
              ['all', t('all')],
              ['work', t('work')],
              ['personal', t('personal')],
            ] as [ProfileScope, string][]
          ).map(([s, n]) => (
            <Chip key={s} label={n} selected={settings.scope === s} onPress={() => setScope(s)} />
          ))}
        </Row>
      </Section>

      <Section title={`${t('home')} · ${t('panels')}`}>
        {prefs.map((w, i) => (
          <Row key={w.id} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <AppText style={{ flex: 1 }}>{widgetName[w.id]}</AppText>
            <Chip
              label={w.visible ? t('hidePanel') : t('showPanel')}
              selected={w.visible}
              onPress={() =>
                savePrefs(prefs.map((p) => (p.id === w.id ? { ...p, visible: !p.visible } : p)))
              }
            />
            <Btn
              label="↑"
              kind="ghost"
              onPress={() => move(i, -1)}
              style={{ minWidth: 44, paddingHorizontal: 0 }}
            />
            <Btn
              label="↓"
              kind="ghost"
              onPress={() => move(i, 1)}
              style={{ minWidth: 44, paddingHorizontal: 0 }}
            />
          </Row>
        ))}
      </Section>

      <Section title={t('privacy')}>
        <AppText variant="muted">{t('privacyText')}</AppText>
      </Section>

      <Section title={t('trash')}>
        <AppText variant="muted">{t('trashHint')}</AppText>
        {trash.length === 0 && <AppText variant="muted">{t('trashEmpty')}</AppText>}
        {trash.map((it) => (
          <Row
            key={`${it.kind}-${it.id}`}
            style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}
          >
            <AppText numberOfLines={1} style={{ flex: 1 }}>
              {it.label || t('untitled')}
            </AppText>
            <Btn
              label={t('restore')}
              kind="ghost"
              onPress={async () => {
                await restore(it.kind, it.id);
                bump();
              }}
            />
          </Row>
        ))}
      </Section>

      <Section title={t('advanced')}>
        <AppText variant="muted">Planora 2.0 · SQLite</AppText>
      </Section>
    </ScrollView>
  );
}
