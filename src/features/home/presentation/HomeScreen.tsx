import React, { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { addDays, fmt, timeLabel, todayKey } from '../../../core/dates';
import type { CalEvent, Page, ProfileKind, Task } from '../../../core/types';
import { listEvents, listTasks, recentPages, saveTask } from '../../../db/repos';
import { useApp, useLoad } from '../../../state/AppState';
import { AppText, Btn, Empty, Row } from '../../../ui/primitives';
import { useWidgets, type WidgetId } from '../../../state/widgets';

export function HomeScreen() {
  const { settings, theme, layout, t, bump } = useApp();
  const today = todayKey();
  const [draft, setDraft] = useState('');
  const [prefs, savePrefs] = useWidgets();
  const events = useLoad(
    () => listEvents(today, addDays(today, 14), settings.scope),
    [today, settings.scope],
    [] as CalEvent[],
  );
  const tasks = useLoad(() => listTasks(settings.scope), [settings.scope], [] as Task[]);
  const recent = useLoad(() => recentPages(settings.scope, 5), [settings.scope], [] as Page[]);
  const design = settings.design;

  const open = tasks.filter((x) => !x.doneAt);
  const todayTasks = open.filter((x) => x.dueDay !== null && x.dueDay <= today);
  const important = open.filter((x) => x.priority === 2);

  async function quickAdd() {
    const title = draft.trim();
    if (!title) return;
    const profile: ProfileKind = settings.scope === 'all' ? 'personal' : settings.scope;
    await saveTask({ profile, title, description: '', dueDay: today, priority: 0, doneAt: null });
    setDraft('');
    bump();
  }

  const titleOf: Record<WidgetId, string> = {
    upcoming: t('upcoming'),
    tasks: t('todayTasks'),
    important: t('importantTasks'),
    recent: t('recentNotes'),
  };

  const body = (id: WidgetId): React.ReactNode => {
    if (id === 'upcoming') {
      if (events.length === 0) return <Empty text={t('noEvents')} />;
      return events.slice(0, 5).map((e) => (
        <Pressable
          key={e.id}
          accessibilityRole="button"
          onPress={() => router.navigate('/calendar')}
          style={{ minHeight: 40, justifyContent: 'center' }}
        >
          <AppText numberOfLines={1}>{e.title}</AppText>
          <AppText variant="small" style={{ color: theme.muted }}>
            {fmt(settings.lang, e.day, { weekday: 'short', day: 'numeric', month: 'short' })} ·{' '}
            {timeLabel(e, t('allDay'))}
          </AppText>
        </Pressable>
      ));
    }
    if (id === 'tasks')
      return todayTasks.length === 0 ? (
        <Empty text={t('nothingToday')} />
      ) : (
        todayTasks.slice(0, 5).map((x) => (
          <AppText key={x.id} numberOfLines={1} style={{ minHeight: 32 }}>
            ○ {x.title}
          </AppText>
        ))
      );
    if (id === 'important')
      return important.length === 0 ? (
        <Empty text={t('noTasks')} />
      ) : (
        important.slice(0, 5).map((x) => (
          <AppText key={x.id} numberOfLines={1} style={{ minHeight: 32 }}>
            ! {x.title}
          </AppText>
        ))
      );
    return recent.length === 0 ? (
      <Empty text={t('noRecent')} />
    ) : (
      recent.map((p) => (
        <AppText key={p.id} numberOfLines={1} style={{ minHeight: 32 }}>
          {p.title || t('untitled')}
        </AppText>
      ))
    );
  };

  const visible = prefs.filter((w) => w.visible);
  const dateHeader = fmt(settings.lang, today, { weekday: 'long', day: 'numeric', month: 'long' });

  const quick = (
    <TextInput
      accessibilityLabel={t('quickAdd')}
      value={draft}
      onChangeText={setDraft}
      onSubmitEditing={quickAdd}
      returnKeyType="done"
      placeholder={`+ ${t('taskPlaceholder')}`}
      placeholderTextColor={theme.muted}
      style={{
        minHeight: 48,
        borderWidth: 1,
        borderColor: theme.line,
        borderRadius: theme.radius,
        paddingHorizontal: 12,
        color: theme.text,
        fontSize: theme.base,
        fontFamily: theme.fontFamily,
        backgroundColor: theme.surface,
      }}
    />
  );

  let content: React.ReactNode;
  if (design === 'minimal') {
    content = (
      <View style={{ gap: 20, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <AppText variant="title" accessibilityRole="header">
          {dateHeader}
        </AppText>
        {quick}
        {visible.map((w) => (
          <View key={w.id} style={{ gap: 4 }}>
            <AppText variant="heading" accessibilityRole="header">
              {titleOf[w.id]}
            </AppText>
            {body(w.id)}
          </View>
        ))}
      </View>
    );
  } else if (design === 'elegant') {
    content = (
      <View style={{ gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 14,
            borderBottomWidth: 2,
            borderColor: theme.accent,
            paddingBottom: 8,
          }}
        >
          <AppText style={{ fontSize: 56, lineHeight: 60, color: theme.accent }}>
            {new Date().getDate()}
          </AppText>
          <AppText variant="heading" style={{ flex: 1, paddingBottom: 6 }}>
            {dateHeader}
          </AppText>
        </View>
        {quick}
        {visible.map((w) => (
          <View
            key={w.id}
            style={{
              backgroundColor: theme.surface,
              borderWidth: 1,
              borderColor: theme.line,
              padding: 12,
              gap: 4,
            }}
          >
            <AppText variant="heading" accessibilityRole="header" style={{ color: theme.accent }}>
              {titleOf[w.id]}
            </AppText>
            {body(w.id)}
          </View>
        ))}
      </View>
    );
  } else {
    const cols = layout === 'desktop' ? 3 : layout === 'tablet' ? 2 : 1;
    content = (
      <View style={{ gap: 10 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
            {dateHeader}
          </AppText>
        </Row>
        {quick}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {visible.map((w) => (
            <View
              key={w.id}
              style={{
                width: cols === 1 ? '100%' : cols === 2 ? '48.8%' : '32.3%',
                backgroundColor: theme.surface,
                borderRadius: theme.radius,
                borderWidth: 1,
                borderColor: theme.line,
                padding: 10,
                gap: 2,
              }}
            >
              <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                <AppText variant="heading" accessibilityRole="header">
                  {titleOf[w.id]}
                </AppText>
                <Btn
                  label="×"
                  kind="ghost"
                  onPress={() =>
                    savePrefs(prefs.map((p) => (p.id === w.id ? { ...p, visible: false } : p)))
                  }
                  style={{ minWidth: 44, paddingHorizontal: 0 }}
                />
              </Row>
              {body(w.id)}
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: theme.gap, paddingBottom: 40 }}>
      {content}
    </ScrollView>
  );
}
