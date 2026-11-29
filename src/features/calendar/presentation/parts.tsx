import React from 'react';
import { Pressable, View } from 'react-native';
import { fmt, monthGrid, parseDay, todayKey, addMonths, timeLabel } from '../../../core/dates';
import type { CalEvent } from '../../../core/types';
import { useApp } from '../../../state/AppState';
import { AppText, Empty } from '../../../ui/primitives';

export type CellVariant = 'dots' | 'lines' | 'count';

export function groupByDay(events: CalEvent[]): Record<string, CalEvent[]> {
  const out: Record<string, CalEvent[]> = {};
  for (const e of events) (out[e.day] ||= []).push(e);
  return out;
}

export function MonthGrid({
  anchor,
  selected,
  byDay,
  variant,
  onSelect,
}: {
  anchor: string;
  selected: string;
  byDay: Record<string, CalEvent[]>;
  variant: CellVariant;
  onSelect: (k: string) => void;
}) {
  const { theme, settings, t } = useApp();
  const today = todayKey();
  const weeks = monthGrid(anchor);
  const head = weeks[0]!.map((c) => fmt(settings.lang, c.key, { weekday: 'short' }));
  const cellH = variant === 'lines' ? 76 : variant === 'count' ? 48 : 54;
  const bordered = variant !== 'dots';
  return (
    <View accessibilityRole="summary" style={{ gap: 0 }}>
      <View style={{ flexDirection: 'row' }}>
        {head.map((h, i) => (
          <View key={i} style={{ flex: 1, paddingVertical: 6, alignItems: 'center' }}>
            <AppText variant="small" style={{ color: theme.muted }}>
              {h}
            </AppText>
          </View>
        ))}
      </View>
      {weeks.map((w, wi) => (
        <View key={wi} style={{ flexDirection: 'row' }}>
          {w.map((c) => {
            const evs = byDay[c.key] ?? [];
            const isSel = c.key === selected;
            const isToday = c.key === today;
            return (
              <Pressable
                key={c.key}
                onPress={() => onSelect(c.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSel }}
                accessibilityLabel={`${fmt(settings.lang, c.key, { day: 'numeric', month: 'long' })}, ${evs.length} ${t('calendar')}`}
                style={{
                  flex: 1,
                  height: cellH,
                  padding: 3,
                  alignItems: variant === 'lines' ? 'stretch' : 'center',
                  borderWidth: bordered ? 0.5 : 0,
                  borderColor: theme.line,
                  backgroundColor: isSel && bordered ? theme.surfaceAlt : 'transparent',
                  opacity: c.inMonth ? 1 : 0.4,
                }}
              >
                <View
                  style={{
                    minWidth: 28,
                    height: 28,
                    borderRadius: variant === 'dots' ? 14 : theme.radius,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isSel && variant === 'dots' ? theme.accent : 'transparent',
                    borderWidth: isToday ? 1.5 : 0,
                    borderColor: theme.accent,
                    alignSelf: variant === 'lines' ? 'flex-start' : 'center',
                  }}
                >
                  <AppText
                    variant="small"
                    style={{
                      color: isSel && variant === 'dots' ? theme.onAccent : theme.text,
                      fontWeight: isToday || isSel ? '700' : '400',
                    }}
                  >
                    {c.date}
                  </AppText>
                </View>
                {variant === 'dots' && evs.length > 0 && (
                  <View style={{ flexDirection: 'row', gap: 3, marginTop: 3 }}>
                    {evs.slice(0, 3).map((e) => (
                      <View
                        key={e.id}
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 3,
                          backgroundColor: e.color || theme.accent,
                        }}
                      />
                    ))}
                  </View>
                )}
                {variant === 'lines' &&
                  evs.slice(0, 2).map((e) => (
                    <View
                      key={e.id}
                      style={{ borderBottomWidth: 1, borderColor: e.color || theme.accent }}
                    >
                      <AppText variant="small" numberOfLines={1} style={{ fontSize: 10 }}>
                        {e.title}
                      </AppText>
                    </View>
                  ))}
                {variant === 'count' && evs.length > 0 && (
                  <AppText variant="small" style={{ color: theme.accent, fontWeight: '700' }}>
                    {evs.length}
                  </AppText>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function DayList({
  day,
  events,
  variant,
  onEdit,
}: {
  day: string;
  events: CalEvent[];
  variant: 'thin' | 'ruled' | 'compact';
  onEdit: (e: CalEvent) => void;
}) {
  const { theme, settings, t } = useApp();
  return (
    <View style={{ gap: variant === 'compact' ? 2 : 4 }}>
      <AppText variant="heading" accessibilityRole="header" style={{ marginVertical: 6 }}>
        {fmt(settings.lang, day, { weekday: 'long', day: 'numeric', month: 'long' })}
      </AppText>
      {events.length === 0 && <Empty text={t('noEvents')} />}
      {events.map((e) => (
        <Pressable
          key={e.id}
          accessibilityRole="button"
          accessibilityLabel={`${timeLabel(e, t('allDay'))} ${e.title}`}
          onPress={() => onEdit(e)}
          style={{
            flexDirection: 'row',
            gap: 12,
            minHeight: variant === 'compact' ? 36 : 48,
            alignItems: 'center',
            borderBottomWidth: variant === 'thin' ? 0 : 1,
            borderColor: theme.line,
            paddingVertical: variant === 'compact' ? 4 : 8,
            backgroundColor: variant === 'compact' ? theme.surfaceAlt : 'transparent',
            paddingHorizontal: variant === 'compact' ? 8 : 0,
            borderRadius: variant === 'compact' ? theme.radius : 0,
          }}
        >
          <AppText style={{ width: 56, color: theme.muted }}>
            {timeLabel(e, t('allDay')).slice(0, 8)}
          </AppText>
          <View
            style={{
              width: 4,
              alignSelf: 'stretch',
              borderRadius: 2,
              backgroundColor: e.color || theme.accent,
            }}
          />
          <View style={{ flex: 1 }}>
            <AppText numberOfLines={1}>{e.title}</AppText>
            {e.location ? (
              <AppText variant="small" style={{ color: theme.muted }} numberOfLines={1}>
                {e.location}
              </AppText>
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function YearView({
  anchor,
  onPick,
}: {
  anchor: string;
  onPick: (monthKey: string) => void;
}) {
  const { theme, settings } = useApp();
  const year = parseDay(anchor).getFullYear();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {Array.from({ length: 12 }, (_, m) => {
        const key = `${year}-${String(m + 1).padStart(2, '0')}-01`;
        return (
          <Pressable
            key={m}
            accessibilityRole="button"
            onPress={() => onPick(key)}
            style={{
              width: '31%',
              minHeight: 64,
              borderWidth: 1,
              borderColor: theme.line,
              borderRadius: theme.radius,
              padding: 10,
              justifyContent: 'center',
            }}
          >
            <AppText>{fmt(settings.lang, key, { month: 'long' })}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function WeekView({
  days,
  byDay,
  onEdit,
}: {
  days: string[];
  byDay: Record<string, CalEvent[]>;
  onEdit: (e: CalEvent) => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      {days.map((d) => (
        <DayList key={d} day={d} events={byDay[d] ?? []} variant="thin" onEdit={onEdit} />
      ))}
    </View>
  );
}

export { addMonths };
