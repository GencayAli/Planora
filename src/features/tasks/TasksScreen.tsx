import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { isDayKey, todayKey } from '../../core/dates';
import type { ProfileKind, Task } from '../../core/types';
import { listTasks, saveTask, setTaskDone, softDelete } from '../../db/repos';
import { useApp, useLoad } from '../../state/AppState';
import { AppText, Btn, Chip, ConfirmDelete, Empty, Field, Row, Sheet } from '../../ui/primitives';

type ListId = 'today' | 'planned' | 'important' | 'completed' | 'all';
const LISTS: {
  id: ListId;
  key: 'listToday' | 'listPlanned' | 'listImportant' | 'listCompleted' | 'listAll';
}[] = [
  { id: 'today', key: 'listToday' },
  { id: 'planned', key: 'listPlanned' },
  { id: 'important', key: 'listImportant' },
  { id: 'completed', key: 'listCompleted' },
  { id: 'all', key: 'listAll' },
];

function filterTasks(tasks: Task[], list: ListId): Task[] {
  const today = todayKey();
  switch (list) {
    case 'today':
      return tasks.filter((x) => !x.doneAt && x.dueDay !== null && x.dueDay <= today);
    case 'planned':
      return tasks.filter((x) => !x.doneAt && x.dueDay !== null);
    case 'important':
      return tasks.filter((x) => !x.doneAt && x.priority === 2);
    case 'completed':
      return tasks.filter((x) => !!x.doneAt);
    default:
      return tasks;
  }
}

export function TasksScreen() {
  const { settings, theme, layout, t, bump } = useApp();
  const [list, setList] = useState<ListId>('today');
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState<Task | null>(null);
  const tasks = useLoad(() => listTasks(settings.scope), [settings.scope], [] as Task[]);
  const shown = useMemo(() => filterTasks(tasks, list), [tasks, list]);
  const design = settings.design;
  const sidebar = design === 'workspace' && layout !== 'phone';

  async function quickAdd() {
    const title = draft.trim();
    if (!title) return;
    const profile: ProfileKind = settings.scope === 'all' ? 'personal' : settings.scope;
    // Yalnızca başlık yeterli; "Bugün" listesindeyken tarih otomatik bugün olur.
    await saveTask({
      profile,
      title,
      description: '',
      dueDay: list === 'today' ? todayKey() : null,
      priority: list === 'important' ? 2 : 0,
      doneAt: null,
    });
    setDraft('');
    bump();
  }

  const toggle = async (x: Task) => {
    await setTaskDone(x.id, !x.doneAt);
    bump();
  };

  const listPicker = sidebar ? (
    <View style={{ width: 200, gap: 4 }}>
      {LISTS.map((l) => {
        const count = filterTasks(tasks, l.id).length;
        const sel = list === l.id;
        return (
          <Pressable
            key={l.id}
            accessibilityRole="button"
            accessibilityState={{ selected: sel }}
            onPress={() => setList(l.id)}
            style={{
              minHeight: 40,
              paddingHorizontal: 10,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderRadius: theme.radius,
              backgroundColor: sel ? theme.surfaceAlt : 'transparent',
              borderWidth: sel ? 1 : 0,
              borderColor: theme.accent,
            }}
          >
            <AppText style={{ fontWeight: sel ? '700' : '400' }}>{t(l.key)}</AppText>
            <AppText variant="small" style={{ color: theme.muted }}>
              {count}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  ) : (
    <Row>
      {LISTS.map((l) => (
        <Chip key={l.id} label={t(l.key)} selected={list === l.id} onPress={() => setList(l.id)} />
      ))}
    </Row>
  );

  // Workspace: son tarihe göre gruplanmış; diğerleri: sade düz liste.
  const groups: { label: string; items: Task[] }[] =
    design === 'workspace'
      ? Object.entries(
          shown.reduce<Record<string, Task[]>>((acc, x) => {
            (acc[x.dueDay ?? '—'] ||= []).push(x);
            return acc;
          }, {}),
        )
          .sort(([a], [b]) => (a === '—' ? 1 : b === '—' ? -1 : a.localeCompare(b)))
          .map(([label, items]) => ({ label, items }))
      : [{ label: '', items: shown }];

  const listBody = (
    <View style={{ flex: 1, gap: 10 }}>
      <TextInput
        accessibilityLabel={t('taskPlaceholder')}
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={quickAdd}
        returnKeyType="done"
        placeholder={`+ ${t('taskPlaceholder')}`}
        placeholderTextColor={theme.muted}
        style={{
          minHeight: 48,
          borderBottomWidth: design === 'elegant' ? 1 : 0,
          borderWidth: design === 'elegant' ? 0 : 1,
          borderColor: theme.line,
          borderRadius: theme.radius,
          paddingHorizontal: 12,
          color: theme.text,
          fontSize: theme.base,
          fontFamily: theme.fontFamily,
          backgroundColor: theme.surface,
        }}
      />
      {shown.length === 0 && <Empty text={t('noTasks')} />}
      {groups.map((g) => (
        <View key={g.label}>
          {g.label !== '' && (
            <AppText variant="small" style={{ color: theme.muted, marginVertical: 4 }}>
              {g.label === '—' ? '' : g.label}
            </AppText>
          )}
          {g.items.map((x) => (
            <View
              key={x.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                minHeight: design === 'workspace' ? 40 : 52,
                borderBottomWidth: design === 'minimal' ? 0 : 1,
                borderColor: theme.line,
              }}
            >
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !!x.doneAt }}
                accessibilityLabel={x.title}
                onPress={() => toggle(x)}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <AppText style={{ fontSize: theme.base * 1.4 }}>{x.doneAt ? '✓' : '○'}</AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t('edit')} ${x.title}`}
                onPress={() => setEdit(x)}
                style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
              >
                <AppText
                  style={{
                    textDecorationLine: x.doneAt ? 'line-through' : 'none',
                    color: x.doneAt ? theme.muted : theme.text,
                  }}
                  numberOfLines={1}
                >
                  {x.priority === 2 ? '! ' : ''}
                  {x.title}
                </AppText>
                {x.dueDay ? (
                  <AppText variant="small" style={{ color: theme.muted }}>
                    {x.dueDay}
                  </AppText>
                ) : null}
              </Pressable>
            </View>
          ))}
        </View>
      ))}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: theme.gap, gap: 12, paddingBottom: 80 }}>
        <AppText variant="title" accessibilityRole="header">
          {t('tasks')}
        </AppText>
        {sidebar ? (
          <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
            {listPicker}
            {listBody}
          </View>
        ) : (
          <>
            {listPicker}
            {listBody}
          </>
        )}
      </ScrollView>
      {edit && <TaskSheet task={edit} onClose={() => setEdit(null)} />}
    </View>
  );
}

function TaskSheet({ task, onClose }: { task: Task; onClose: () => void }) {
  const { t, bump } = useApp();
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description);
  const [due, setDue] = useState(task.dueDay ?? '');
  const [prio, setPrio] = useState<0 | 1 | 2>(task.priority);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);

  async function save() {
    if (!title.trim()) return setErr(t('titleRequired'));
    if (due.trim() !== '' && !isDayKey(due.trim())) return setErr(t('invalidDate'));
    await saveTask({
      ...task,
      title: title.trim(),
      description: desc,
      dueDay: due.trim() || null,
      priority: prio,
    });
    bump();
    onClose();
  }
  async function del() {
    await softDelete('task', task.id);
    bump();
    onClose();
  }

  return (
    <Sheet visible title={t('edit')} onClose={onClose}>
      <Field label={t('title')} value={title} onChangeText={setTitle} />
      <Field label={t('dueDate')} value={due} onChangeText={setDue} />
      <Row>
        <Chip label={t('prioNormal')} selected={prio === 0} onPress={() => setPrio(0)} />
        <Chip label={t('prioMedium')} selected={prio === 1} onPress={() => setPrio(1)} />
        <Chip label={t('prioHigh')} selected={prio === 2} onPress={() => setPrio(2)} />
      </Row>
      <Field label={t('description')} value={desc} onChangeText={setDesc} multiline />
      {err ? <AppText style={{ color: '#B3261E' }}>{err}</AppText> : null}
      <Row style={{ justifyContent: 'space-between' }}>
        <Btn label={t('delete')} kind="danger" onPress={() => setConfirm(true)} />
        <Row>
          <Btn label={t('cancel')} kind="ghost" onPress={onClose} />
          <Btn label={t('save')} onPress={save} />
        </Row>
      </Row>
      <ConfirmDelete visible={confirm} onCancel={() => setConfirm(false)} onConfirm={del} />
    </Sheet>
  );
}
