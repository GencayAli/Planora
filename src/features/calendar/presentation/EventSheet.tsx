import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { isDayKey, minToText, textToMin } from '../../../core/dates';
import type { CalEvent, ProfileKind } from '../../../core/types';
import { recentPages, saveEvent, softDelete } from '../../../db/repos';
import { useApp, useLoad } from '../../../state/AppState';
import { AppText, Btn, Chip, ConfirmDelete, Field, Row, Sheet } from '../../../ui/primitives';

interface Props {
  visible: boolean;
  event?: CalEvent;
  day: string;
  onClose: () => void;
}

export function EventSheet({ visible, event, day, onClose }: Props) {
  const { t } = useApp();
  return (
    <Sheet visible={visible} title={event ? t('editEvent') : t('newEvent')} onClose={onClose}>
      {visible ? <EventForm event={event} day={day} onClose={onClose} /> : null}
    </Sheet>
  );
}

function EventForm({
  event,
  day,
  onClose,
}: {
  event?: CalEvent;
  day: string;
  onClose: () => void;
}) {
  const { t, theme, settings, bump } = useApp();
  const defaultProfile: ProfileKind = settings.scope === 'all' ? 'personal' : settings.scope;
  const [title, setTitle] = useState(event?.title ?? '');
  const [date, setDate] = useState(event?.day ?? day);
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [start, setStart] = useState(event?.startMin != null ? minToText(event.startMin) : '09:00');
  const [end, setEnd] = useState(event?.endMin != null ? minToText(event.endMin) : '10:00');
  const [advanced, setAdvanced] = useState(false); // CAL-19: başlangıçta kapalı
  const [description, setDescription] = useState(event?.description ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [reminder, setReminder] = useState(
    event?.reminderMin != null ? String(event.reminderMin) : '',
  );
  const [category, setCategory] = useState(event?.category ?? '');
  const [color, setColor] = useState(event?.color ?? '');
  const [profile, setProfile] = useState<ProfileKind>(event?.profile ?? defaultProfile);
  const [pageId, setPageId] = useState<string | null>(event?.pageId ?? null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const pages = useLoad(() => recentPages('all', 8), [], []);

  async function onSave() {
    if (!title.trim()) return setError(t('titleRequired'));
    if (!isDayKey(date)) return setError(t('invalidDate'));
    let startMin: number | null = null;
    let endMin: number | null = null;
    if (!allDay) {
      startMin = textToMin(start);
      endMin = textToMin(end);
      if (startMin === null || endMin === null) return setError(t('invalidTime'));
      if (endMin < startMin) endMin = startMin;
    }
    const rem = reminder.trim() === '' ? null : Number(reminder);
    try {
      await saveEvent({
        id: event?.id,
        profile,
        title: title.trim(),
        day: date,
        allDay,
        startMin,
        endMin,
        description,
        location,
        reminderMin: rem !== null && Number.isFinite(rem) ? rem : null,
        category,
        color,
        pageId,
      });
      bump();
      onClose();
    } catch {
      setError(t('dbError'));
    }
  }

  async function onDelete() {
    if (!event) return;
    await softDelete('event', event.id);
    bump();
    onClose();
  }

  return (
    <View style={{ gap: 12 }}>
      <Field label={t('title')} value={title} onChangeText={setTitle} autoFocus />
      <Field label={t('date')} value={date} onChangeText={setDate} />
      <Row>
        <Chip label={t('allDay')} selected={allDay} onPress={() => setAllDay(!allDay)} />
      </Row>
      {!allDay && (
        <Row style={{ flexWrap: 'nowrap' }}>
          <View style={{ flex: 1 }}>
            <Field label={t('start')} value={start} onChangeText={setStart} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('end')} value={end} onChangeText={setEnd} />
          </View>
        </Row>
      )}
      {error ? (
        <AppText style={{ color: theme.danger }} accessibilityRole="text">
          {error}
        </AppText>
      ) : null}

      <Btn
        label={advanced ? t('less') : t('more')}
        kind="ghost"
        onPress={() => setAdvanced(!advanced)}
      />
      {advanced && (
        <View style={{ gap: 12 }}>
          <Field
            label={t('description')}
            value={description}
            onChangeText={setDescription}
            multiline
          />
          <Field label={t('location')} value={location} onChangeText={setLocation} />
          <Field label={t('reminder')} value={reminder} onChangeText={setReminder} />
          <Field label={t('category')} value={category} onChangeText={setCategory} />
          <AppText variant="small" style={{ color: theme.muted }}>
            {t('color')}
          </AppText>
          <Row>
            {theme.eventColors.map((c, i) => (
              <Pressable
                key={c}
                accessibilityRole="button"
                accessibilityLabel={`${t('color')} ${i + 1}`}
                accessibilityState={{ selected: color === c }}
                onPress={() => setColor(color === c ? '' : c)}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: theme.radius,
                  backgroundColor: c,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <AppText style={{ color: '#fff' }}>{color === c ? '✓' : ''}</AppText>
              </Pressable>
            ))}
          </Row>
          <AppText variant="small" style={{ color: theme.muted }}>
            {t('profile')}
          </AppText>
          <Row>
            <Chip
              label={t('work')}
              selected={profile === 'work'}
              onPress={() => setProfile('work')}
            />
            <Chip
              label={t('personal')}
              selected={profile === 'personal'}
              onPress={() => setProfile('personal')}
            />
          </Row>
          {pages.length > 0 && (
            <>
              <AppText variant="small" style={{ color: theme.muted }}>
                {t('linkedNote')}
              </AppText>
              <Row>
                {pages.map((p) => (
                  <Chip
                    key={p.id}
                    label={p.title || t('untitled')}
                    selected={pageId === p.id}
                    onPress={() => setPageId(pageId === p.id ? null : p.id)}
                  />
                ))}
              </Row>
            </>
          )}
        </View>
      )}

      <Row style={{ justifyContent: 'space-between' }}>
        {event ? (
          <Btn label={t('delete')} kind="danger" onPress={() => setConfirm(true)} />
        ) : (
          <View />
        )}
        <Row>
          <Btn label={t('cancel')} kind="ghost" onPress={onClose} />
          <Btn label={t('save')} onPress={onSave} />
        </Row>
      </Row>
      <ConfirmDelete visible={confirm} onCancel={() => setConfirm(false)} onConfirm={onDelete} />
    </View>
  );
}
