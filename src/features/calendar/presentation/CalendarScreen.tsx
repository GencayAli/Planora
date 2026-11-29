import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import {
  addDays,
  addMonths,
  fmt,
  monthGrid,
  parseDay,
  todayKey,
  weekDays,
} from '../../../core/dates';
import type { CalEvent } from '../../../core/types';
import { listEvents } from '../../../db/repos';
import { useApp, useLoad } from '../../../state/AppState';
import { AppText, Chip, Fab, Row } from '../../../ui/primitives';
import { EventSheet } from './EventSheet';
import { DayList, MonthGrid, WeekView, YearView, groupByDay, type CellVariant } from './parts';

type View_ = 'month' | 'week' | 'day' | 'year';

export function CalendarScreen() {
  const { settings, theme, layout, t } = useApp();
  const [anchor, setAnchor] = useState(todayKey());
  const [view, setView] = useState<View_>('month');
  const [sheet, setSheet] = useState<{ open: boolean; event?: CalEvent }>({ open: false });
  const design = settings.design;

  const [from, to] = useMemo<[string, string]>(() => {
    if (view === 'month') {
      const g = monthGrid(anchor);
      return [g[0]![0]!.key, g[5]![6]!.key];
    }
    if (view === 'week') {
      const w = weekDays(anchor);
      return [w[0]!, w[6]!];
    }
    if (view === 'day') return [anchor, anchor];
    const y = parseDay(anchor).getFullYear();
    return [`${y}-01-01`, `${y}-12-31`];
  }, [anchor, view]);

  const events = useLoad(
    () => listEvents(from, to, settings.scope),
    [from, to, settings.scope],
    [] as CalEvent[],
  );
  const byDay = useMemo(() => groupByDay(events), [events]);

  const step = (dir: 1 | -1) => {
    if (view === 'month') setAnchor(addMonths(anchor, dir));
    else if (view === 'week') setAnchor(addDays(anchor, 7 * dir));
    else if (view === 'day') setAnchor(addDays(anchor, dir));
    else setAnchor(addMonths(anchor, 12 * dir));
  };

  const title =
    view === 'month'
      ? fmt(settings.lang, anchor, { month: 'long', year: 'numeric' })
      : view === 'year'
        ? String(parseDay(anchor).getFullYear())
        : view === 'day'
          ? fmt(settings.lang, anchor, { weekday: 'long', day: 'numeric', month: 'long' })
          : `${fmt(settings.lang, from, { day: 'numeric', month: 'short' })} – ${fmt(settings.lang, to, { day: 'numeric', month: 'short' })}`;

  const variant: CellVariant =
    design === 'minimal' ? 'dots' : design === 'elegant' ? 'lines' : 'count';
  const listVariant = design === 'minimal' ? 'thin' : design === 'elegant' ? 'ruled' : 'compact';
  const dayEvents = byDay[anchor] ?? [];
  const edit = (e: CalEvent) => setSheet({ open: true, event: e });
  const split = layout !== 'phone' && view === 'month' && design !== 'minimal';

  const header = (
    <View style={{ gap: 8, marginBottom: 6 }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <AppText
          variant={design === 'workspace' ? 'heading' : 'title'}
          accessibilityRole="header"
          numberOfLines={1}
          style={{ flex: 1 }}
        >
          {title}
        </AppText>
        <Row style={{ flexWrap: 'nowrap', gap: 4 }}>
          <NavBtn label="‹" a11y="‹" onPress={() => step(-1)} />
          <NavBtn label={t('today')} a11y={t('today')} onPress={() => setAnchor(todayKey())} wide />
          <NavBtn label="›" a11y="›" onPress={() => step(1)} />
        </Row>
      </Row>
      <Row>
        {(['month', 'week', 'day', 'year'] as View_[]).map((v) => (
          <Chip
            key={v}
            label={t(
              v === 'month'
                ? 'viewMonth'
                : v === 'week'
                  ? 'viewWeek'
                  : v === 'day'
                    ? 'viewDay'
                    : 'viewYear',
            )}
            selected={view === v}
            onPress={() => setView(v)}
          />
        ))}
      </Row>
    </View>
  );

  let body: React.ReactNode;
  if (view === 'year') {
    body = (
      <YearView
        anchor={anchor}
        onPick={(k) => {
          setAnchor(k);
          setView('month');
        }}
      />
    );
  } else if (view === 'week') {
    body = <WeekView days={weekDays(anchor)} byDay={byDay} onEdit={edit} />;
  } else if (view === 'day') {
    body = <DayList day={anchor} events={dayEvents} variant={listVariant} onEdit={edit} />;
  } else if (split) {
    const panelStyle =
      design === 'elegant'
        ? { borderLeftWidth: 1, borderColor: theme.line, paddingLeft: 16 }
        : {
            backgroundColor: theme.surface,
            borderRadius: theme.radius,
            borderWidth: 1,
            borderColor: theme.line,
            padding: 10,
          };
    body = (
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
        <View style={{ flex: 3 }}>
          <MonthGrid
            anchor={anchor}
            selected={anchor}
            byDay={byDay}
            variant={variant}
            onSelect={setAnchor}
          />
        </View>
        <View style={[{ flex: 2 }, panelStyle]}>
          <DayList day={anchor} events={dayEvents} variant={listVariant} onEdit={edit} />
        </View>
      </View>
    );
  } else {
    body = (
      <View style={{ gap: 12 }}>
        <MonthGrid
          anchor={anchor}
          selected={anchor}
          byDay={byDay}
          variant={variant}
          onSelect={setAnchor}
        />
        <DayList day={anchor} events={dayEvents} variant={listVariant} onEdit={edit} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: theme.gap, paddingBottom: 96 }}>
        {header}
        {body}
      </ScrollView>
      <Fab label={t('newEvent')} onPress={() => setSheet({ open: true })} />
      <EventSheet
        visible={sheet.open}
        event={sheet.event}
        day={anchor}
        onClose={() => setSheet({ open: false })}
      />
    </View>
  );
}

function NavBtn({
  label,
  a11y,
  onPress,
  wide,
}: {
  label: string;
  a11y: string;
  onPress: () => void;
  wide?: boolean;
}) {
  const { theme } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={{
        minHeight: 44,
        minWidth: wide ? 64 : 44,
        paddingHorizontal: 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radius,
        borderWidth: 1,
        borderColor: theme.line,
      }}
    >
      <AppText>{label}</AppText>
    </Pressable>
  );
}
