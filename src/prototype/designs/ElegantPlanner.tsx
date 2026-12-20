import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DESIGN_IDS, type DesignId } from '../../features/settings/domain/design';
import { useDesignSelection } from '../../features/settings/presentation/DesignProvider';
import { calendarCells, dayLabel, monthName, monthTitle, monthYear, weekDaysFor } from '../data';
import { AppointmentEditor } from '../AppointmentEditor';
import { AppointmentDetails, CalendarFeedback, CalendarFilters } from '../CalendarInteractions';
import { NotesFlow, TasksFlow } from '../Phase1BViews';
import { prototypeTokens } from '../tokens';
import { useAppointmentFormScroll } from '../useAppointmentFormScroll';
import { TodayAction } from '../TodayAction';
import { LanguageChoices } from '../LanguageChoices';
import { NavigationTab, navigationPanelId, navigationTabId } from '../NavigationTabs';
import {
  SCREEN_IDS,
  SCREEN_LABELS,
  type PrototypeState,
  type PrototypeTask,
  type ScreenId,
} from '../types';

const { ink, muted, accent: burgundy, background: paper, surface, line } = prototypeTokens.planner;
const names: Record<DesignId, string> = {
  'modern-minimal': 'Modern Minimal',
  'elegant-planner': 'Elegant Planner',
  'digital-workspace': 'Digital Workspace',
};

function Header({ state }: { state: PrototypeState }) {
  return (
    <View style={styles.header}>
      <View>
        <Text style={styles.brand}>Planora</Text>
        <Text style={styles.masthead}>{state.t('THE PERSONAL PLANNER')}</Text>
      </View>
      <Text style={styles.headerDate}>
        {monthTitle(state.todayMonthKey, state.language).toLocaleUpperCase(state.language)}
      </Text>
      {!state.tablet ? <View style={styles.headerRule} /> : null}
    </View>
  );
}

function Nav({ state }: { state: PrototypeState }) {
  const tabs = SCREEN_IDS.map((id) => (
    <NavigationTab
      key={id}
      id={id}
      state={state}
      style={[
        styles.navItem,
        !state.tablet && styles.navItemPhone,
        !state.tablet && id === 'calendar' && styles.navItemPhoneCalendar,
        !state.tablet && id === 'notes' && styles.navItemPhoneNotes,
        !state.tablet && id === 'tasks' && styles.navItemPhoneTask,
        !state.tablet && id === 'settings' && styles.navItemPhoneLong,
        state.screen === id && styles.navActive,
      ]}
    >
      <Text style={[styles.navText, state.screen === id && styles.navTextActive]}>
        {id === 'settings' && state.language === 'de' && !state.tablet
          ? 'Einstel\u00ADlungen'
          : state.t(SCREEN_LABELS[id])}
      </Text>
    </NavigationTab>
  ));
  return state.tablet ? (
    <View style={styles.rail}>
      <Text style={styles.railCaption}>{state.t('CONTENTS')}</Text>
      <View accessibilityRole="tablist">{tabs}</View>
      <View style={styles.railBottom}>
        <Text style={styles.railBottomText}>{state.t('Make room for what matters.')}</Text>
      </View>
    </View>
  ) : (
    <View accessibilityRole="tablist" style={styles.navPhone}>
      {tabs}
    </View>
  );
}

function FolioHeader({
  chapter,
  title,
  subtitle,
  calendarHeading,
}: {
  chapter: string;
  title: string;
  subtitle?: string;
  calendarHeading?: boolean;
}) {
  return (
    <View style={styles.folioHeader}>
      <Text testID={calendarHeading ? 'calendar-page-heading' : undefined} style={styles.chapter}>
        {chapter}
      </Text>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      <View style={styles.fineRule} />
    </View>
  );
}

function AgendaEntry({ time, title, type }: { time: string; title: string; type: string }) {
  return (
    <View style={styles.agendaEntry}>
      <Text style={styles.agendaTime}>{time}</Text>
      <View style={styles.agendaStem}>
        <View style={[styles.agendaDot, type === 'personal' && styles.agendaDotPersonal]} />
      </View>
      <Text style={styles.agendaTitle}>{title}</Text>
    </View>
  );
}

function Dashboard({ state }: { state: PrototypeState }) {
  return (
    <View style={styles.page}>
      <Text style={styles.chapter}>
        {state.todayWeekday.toLocaleUpperCase(state.language)} · {state.t('TODAY')}
      </Text>
      <View style={[styles.dateHero, state.tablet && styles.dateHeroWide]}>
        <Text style={styles.dateNumber}>
          {state.todayDay}
          {state.language === 'de' ? '.' : ''}
        </Text>
        <View style={styles.dateCopy}>
          <Text style={styles.dateMonth}>{state.todayMonth}</Text>
          <Text style={styles.dateYear}>
            {state.todayWeekday} · {state.todayYear}
          </Text>
        </View>
      </View>
      <View style={styles.fineRule} />
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionLabel}>{state.t('TODAY’S AGENDA')}</Text>
        <TodayAction
          testID="today-calendar-link"
          label={state.t('Calendar')}
          focusColor={burgundy}
          onPress={() => state.setScreen('calendar')}
          style={styles.smallAction}
        >
          <Text style={styles.link}>{state.t('Calendar ↗')}</Text>
        </TodayAction>
      </View>
      {state.todayError ? (
        <Text style={styles.softText}>{state.todayError}</Text>
      ) : state.todayAppointments.length ? (
        state.todayAppointments.map((event) => <AgendaEntry key={event.id} {...event} />)
      ) : (
        <Text style={styles.softText}>{state.t('An open day in your planner.')}</Text>
      )}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionLabel}>{state.t('TO DO')}</Text>
        <TodayAction
          testID="today-tasks-link"
          label={state.t('View tasks')}
          focusColor={burgundy}
          onPress={() => state.setScreen('tasks')}
          style={styles.smallAction}
        >
          <Text style={styles.link}>{state.t('View list ↗')}</Text>
        </TodayAction>
      </View>
      {state.todayTaskItems.slice(0, 2).map((task) => (
        <PlannerTask key={task.id} task={task} state={state} compact />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: state.expanded }}
        onPress={() => state.setExpanded(!state.expanded)}
        style={styles.optional}
      >
        <Text style={styles.link}>
          {state.expanded ? '−' : '+'} {state.t(state.expanded ? 'Hide' : 'Show')}{' '}
          {state.t('the week ahead')}
        </Text>
      </Pressable>
      {state.expanded ? (
        <Text style={styles.softText}>
          {state.t('Weekly overview is a preview. Open Calendar for appointments.')}
        </Text>
      ) : null}
    </View>
  );
}

function Calendar({ state }: { state: PrototypeState }) {
  const selected = state.appointmentsForDay(state.selectedDay);
  return (
    <View style={styles.page}>
      <FolioHeader
        chapter={state.t('CHAPTER 02 · CALENDAR')}
        title={monthName(state.visibleMonthKey, state.language)}
        calendarHeading
      />
      <View style={styles.monthTop}>
        <Text style={styles.monthYear}>{monthYear(state.visibleMonthKey)}</Text>
        <View style={styles.monthActions}>
          <Pressable
            testID="month-prev"
            accessibilityRole="button"
            accessibilityLabel={state.t('Previous month')}
            onPress={() => state.shiftMonth(-1)}
            style={styles.monthButton}
          >
            <Text style={styles.link}>‹ {state.t('Prev')}</Text>
          </Pressable>
          <Pressable
            testID="month-next"
            accessibilityRole="button"
            accessibilityLabel={state.t('Next month')}
            onPress={() => state.shiftMonth(1)}
            style={styles.monthButton}
          >
            <Text style={styles.link}>{state.t('Next')} ›</Text>
          </Pressable>
          <Pressable
            testID="month-today"
            accessibilityRole="button"
            onPress={state.resetMonth}
            style={styles.smallAction}
          >
            <Text style={styles.link}>{state.t('Today')}</Text>
          </Pressable>
        </View>
      </View>
      <View testID="calendar-weekday-header" style={styles.weekRow}>
        {weekDaysFor(state.language).map((day) => (
          <Text key={day} style={styles.weekDay}>
            {day.slice(0, 1)}
          </Text>
        ))}
      </View>
      <View style={styles.monthGrid}>
        {calendarCells(state.visibleMonthKey).map((day, index) => (
          <View key={index} style={styles.folioCell}>
            {day ? (
              <Pressable
                testID={`day-${day}`}
                accessibilityRole="button"
                accessibilityLabel={`${dayLabel(day, state.visibleMonthKey, state.language)}${state.isCurrentDay(day) ? `, ${state.t('Today')}` : ''}`}
                accessibilityState={{ selected: state.selectedDay === day }}
                onPress={() => state.selectDate(day)}
                style={[styles.folioDay, state.selectedDay === day && styles.folioSelected]}
              >
                <Text
                  style={[
                    styles.folioNumber,
                    state.isCurrentDay(day) && { textDecorationLine: 'underline' },
                    state.selectedDay === day && styles.folioSelectedText,
                  ]}
                >
                  {day}
                </Text>
                {state.appointmentsForDay(day).length ? (
                  <View
                    style={[styles.eventBar, state.selectedDay === day && styles.eventBarSelected]}
                  />
                ) : null}
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>
      <CalendarFilters state={state} identity="planner" />
      <Text style={styles.sectionLabel}>
        {dayLabel(state.selectedDay, state.visibleMonthKey, state.language).toLocaleUpperCase(
          state.language,
        )}{' '}
        · {state.t('AGENDA')}
      </Text>
      <CalendarFeedback state={state} identity="planner" />
      {selected.length ? (
        selected.map((event) => (
          <Pressable
            key={event.id}
            testID={`appointment-row-${event.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${state.t('Open')}: ${event.title}`}
            onPress={() => state.openAppointmentDetails(event.id)}
            style={{ minHeight: 44 }}
          >
            <AgendaEntry {...event} />
          </Pressable>
        ))
      ) : state.calendarLoading ? null : (
        <Text style={styles.softText}>{state.t('An open day in your planner.')}</Text>
      )}

      <AppointmentDetails state={state} identity="planner" />

      {state.appointmentEditorOpen ? (
        <AppointmentEditor state={state} identity="planner" />
      ) : (
        <Pressable
          testID="new-appointment"
          accessibilityRole="button"
          onPress={state.openAppointmentEditor}
          style={styles.smallAction}
        >
          <Text style={styles.link}>
            {selected.length ? state.t('New appointment') : state.t('Add appointment')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function Notes({ state }: { state: PrototypeState }) {
  return <NotesFlow state={state} identity="planner" />;
}

function PlannerTask({
  task,
  state,
  compact = false,
}: {
  task: PrototypeTask;
  state: PrototypeState;
  compact?: boolean;
}) {
  const checked = state.completedTaskIds.includes(task.id);
  return (
    <View style={styles.plannerTask}>
      <Pressable
        testID={`task-${task.id}`}
        accessibilityRole="checkbox"
        accessibilityLabel={task.title}
        accessibilityState={{ checked }}
        onPress={() => state.toggleTask(task.id)}
        style={styles.taskToggle}
      >
        <View style={[styles.taskBox, checked && styles.taskBoxChecked]}>
          {checked ? <Text style={styles.taskTick}>✓</Text> : null}
        </View>
        <View style={styles.taskCopy}>
          <Text style={[styles.taskTitle, checked && styles.taskDone]}>{task.title}</Text>
          <Text style={styles.softText}>{task.detail}</Text>
        </View>
      </Pressable>
      {!compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${state.t('Edit')}: ${task.title}`}
          onPress={() => state.startTaskEdit(task.id)}
          style={styles.smallAction}
        >
          <Text style={styles.link}>{state.t('Edit')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Tasks({ state }: { state: PrototypeState }) {
  return <TasksFlow state={state} identity="planner" />;
}

function Settings({ state }: { state: PrototypeState }) {
  const { design, selectDesign, error } = useDesignSelection();
  return (
    <View style={styles.page}>
      <FolioHeader chapter={state.t('CHAPTER 05 · SETTINGS')} title={state.t('Your planner')} />
      <Text style={styles.sectionLabel}>{state.t('GENERAL')}</Text>
      <View style={styles.settingRow}>
        <Text style={styles.settingName}>{state.t('Start view')}</Text>
        <Text style={styles.softText}>{state.t('Today · preview only')}</Text>
      </View>
      <Text style={styles.sectionLabel}>{state.t('APPEARANCE')}</Text>
      <Text style={styles.softText}>{state.t('Application design')}</Text>
      {DESIGN_IDS.map((id, index) => (
        <Pressable
          key={id}
          testID={`design-${id}`}
          accessibilityRole="radio"
          accessibilityLabel={state.t(names[id])}
          accessibilityState={{ selected: design === id }}
          onPress={() => void selectDesign(id)}
          style={[styles.designRow, design === id && styles.designRowActive]}
        >
          <Text style={styles.designIndex}>0{index + 1}</Text>
          <View style={styles.designCopy}>
            <Text style={styles.designTitle}>{state.t(names[id])}</Text>
            <Text style={styles.softText}>
              {id === 'modern-minimal'
                ? state.t('Bright and open')
                : id === 'elegant-planner'
                  ? state.t('Warm and editorial')
                  : state.t('Focused and structured')}
            </Text>
          </View>
          <Text style={styles.designCheck}>{design === id ? '✓' : '○'}</Text>
        </Pressable>
      ))}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {state.t(error)}
        </Text>
      ) : null}
      <Text style={styles.sectionLabel}>{state.t('LANGUAGE')}</Text>
      <Text style={styles.settingName}>{state.t('Display language')}</Text>
      <LanguageChoices identity="planner" />
      <Text style={styles.sectionLabel}>{state.t('PROFILES')}</Text>
      <View style={styles.settingRow}>
        <Text style={styles.settingName}>{state.t('Profile view')}</Text>
        <Text style={styles.softText}>{state.t('All · preview only')}</Text>
      </View>
      <Text style={styles.sectionLabel}>{state.t('DATA & PRIVACY')}</Text>
      <View style={styles.settingRow}>
        <Text style={styles.settingName}>{state.t('Data controls')}</Text>
        <Text style={styles.softText}>{state.t('Preview only')}</Text>
      </View>
    </View>
  );
}

const screens: Record<ScreenId, (props: { state: PrototypeState }) => React.JSX.Element> = {
  dashboard: Dashboard,
  calendar: Calendar,
  notes: Notes,
  tasks: Tasks,
  settings: Settings,
};

export function ElegantPlanner({ state }: { state: PrototypeState }) {
  const Screen = screens[state.screen];
  const { scrollRef, scrollToForm } = useAppointmentFormScroll(
    state.screen,
    state.appointmentEditorOpen,
  );
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.frame}>
        <Header state={state} />
        <View style={[styles.body, state.tablet && styles.bodyWide]}>
          <Nav state={state} />
          <ScrollView
            nativeID={navigationPanelId}
            role="tabpanel"
            aria-labelledby={navigationTabId(state.screen)}
            ref={scrollRef}
            onContentSizeChange={scrollToForm}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
          >
            <Screen state={state} />
          </ScrollView>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: paper },
  frame: { flex: 1 },
  body: { flex: 1 },
  bodyWide: { flexDirection: 'row' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 56 },
  page: { width: '100%', maxWidth: 900, alignSelf: 'center', paddingTop: 22 },
  header: {
    minHeight: 92,
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 11,
    backgroundColor: surface,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  brand: { fontFamily: 'Georgia', fontSize: 28, color: ink, fontWeight: '700' },
  masthead: { color: muted, fontSize: 10, letterSpacing: 2.1, marginTop: 3 },
  headerDate: { color: muted, fontSize: 11, letterSpacing: 1.2, fontWeight: '700' },
  headerRule: { height: 1, backgroundColor: '#C9BDA9', width: '100%', marginTop: 10 },
  rail: {
    width: 205,
    backgroundColor: surface,
    paddingTop: 28,
    paddingHorizontal: 15,
    borderRightWidth: 1,
    borderColor: '#D9CEBC',
  },
  railCaption: { color: muted, fontSize: 10, letterSpacing: 1.8, marginLeft: 12, marginBottom: 20 },
  railBottom: { marginTop: 'auto', borderTopWidth: 1, borderColor: '#D9CEBC', padding: 12 },
  railBottomText: { color: muted, fontFamily: 'Georgia', fontSize: 13, fontStyle: 'italic' },
  navPhone: {
    backgroundColor: surface,
    borderBottomWidth: 1,
    borderColor: '#D9CEBC',
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 6,
  },
  navItem: {
    minHeight: prototypeTokens.control.minimumTarget,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderColor: 'transparent',
  },
  navItemPhone: {
    flexBasis: 52,
    flexGrow: 1,
    minWidth: 52,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  navItemPhoneCalendar: { flexBasis: 68, minWidth: 68 },
  navItemPhoneNotes: { flexBasis: 62, minWidth: 62 },
  navItemPhoneTask: { flexBasis: 76, minWidth: 76 },
  navItemPhoneLong: { flexBasis: 90, minWidth: 90 },
  navActive: { borderColor: burgundy },
  navText: { color: muted, fontSize: 13, maxWidth: '100%', textAlign: 'center', flexShrink: 1 },
  navTextActive: { color: ink, fontWeight: '700' },
  chapter: { color: burgundy, fontSize: 10, fontWeight: '800', letterSpacing: 1.8 },
  title: { fontFamily: 'Georgia', color: ink, fontSize: 35, lineHeight: 43, marginTop: 10 },
  subtitle: { color: muted, fontSize: 15, marginTop: 8 },
  fineRule: { height: 1, backgroundColor: '#CFC3B0', marginTop: 22, marginBottom: 22 },
  folioHeader: { marginBottom: 4 },
  softText: { color: muted, fontSize: 13, lineHeight: 20 },
  sectionLabel: {
    color: burgundy,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginTop: 25,
    marginBottom: 10,
  },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { color: burgundy, fontSize: 13, fontWeight: '700' },
  smallAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  monthActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  monthButton: { minWidth: 54, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dateHero: { flexDirection: 'row', alignItems: 'flex-end', gap: 16, marginTop: 8 },
  dateHeroWide: { marginTop: 24 },
  dateNumber: { fontFamily: 'Georgia', color: ink, fontSize: 104, lineHeight: 105 },
  dateCopy: { paddingBottom: 13 },
  dateMonth: { fontFamily: 'Georgia', color: ink, fontSize: 29 },
  dateYear: { color: muted, fontSize: 14, marginTop: 5 },
  agendaEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    borderBottomWidth: 1,
    borderColor: line,
  },
  agendaTime: { width: 54, color: muted, fontSize: 13 },
  agendaStem: {
    width: 20,
    height: 30,
    borderLeftWidth: 1,
    borderColor: '#CDBEAA',
    justifyContent: 'center',
  },
  agendaDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: burgundy, marginLeft: -4 },
  agendaDotPersonal: { backgroundColor: '#9A9B70' },
  agendaTitle: { color: ink, fontFamily: 'Georgia', fontSize: 17, flex: 1 },
  optional: { paddingVertical: 18 },
  monthTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  monthYear: { fontFamily: 'Georgia', fontSize: 17, color: ink },
  weekRow: {
    flexDirection: 'row',
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: line,
    paddingBottom: 10,
  },
  weekDay: {
    width: '14.2857%',
    color: muted,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', borderLeftWidth: 1, borderColor: line },
  folioCell: {
    width: '14.2857%',
    height: 46,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: line,
  },
  folioDay: { flex: 1, paddingTop: 5, alignItems: 'center' },
  folioSelected: { backgroundColor: '#EFE2D6' },
  folioNumber: { color: ink, fontFamily: 'Georgia', fontSize: 15 },
  folioSelectedText: { color: burgundy, fontWeight: '700' },
  eventBar: { width: 18, height: 3, borderRadius: 2, backgroundColor: '#A9AF87', marginTop: 4 },
  eventBarSelected: { backgroundColor: burgundy },
  bookRow: {
    flexDirection: 'row',
    minHeight: 82,
    borderBottomWidth: 1,
    borderColor: line,
    alignItems: 'center',
    gap: 14,
  },
  bookSpine: { width: 8, height: 53, borderRadius: 2 },
  bookIndex: { color: muted, fontFamily: 'Georgia', fontSize: 15 },
  bookCopy: { flex: 1 },
  bookTitle: { color: ink, fontFamily: 'Georgia', fontSize: 19 },
  bookArrow: { color: burgundy, fontSize: 20 },
  pageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: line,
    paddingVertical: 15,
  },
  pageRowTitle: { fontFamily: 'Georgia', fontSize: 16, color: ink },
  pageRowDate: { color: muted, fontSize: 12 },
  previewInput: {
    minHeight: 48,
    borderBottomWidth: 1,
    borderColor: line,
    color: ink,
    fontFamily: 'Georgia',
    fontSize: 18,
    paddingHorizontal: 6,
  },
  editorChapter: { marginTop: 14 },
  editorTools: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#D9CEBC',
    paddingVertical: 4,
    marginTop: 12,
    marginBottom: 8,
  },
  editorTool: {
    minHeight: prototypeTokens.control.minimumTarget,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  editorToolActive: { borderBottomWidth: 2, borderColor: burgundy },
  editorToolText: { color: muted, fontSize: 12 },
  editorToolTextActive: { color: ink, fontWeight: '700' },
  paperOptions: { flexDirection: 'row', gap: 12, marginBottom: 4 },
  paperOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  paperOptionActive: { borderBottomWidth: 2, borderColor: burgundy },
  saveStatus: { color: muted, fontSize: 12, marginBottom: 8 },
  paper: {
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: '#E7DAC7',
    minHeight: 405,
    padding: 24,
    overflow: 'hidden',
  },
  paperDate: { color: burgundy, fontSize: 10, letterSpacing: 1.4 },
  paperTitle: { fontFamily: 'Georgia', color: ink, fontSize: 24, marginTop: 14, marginBottom: 18 },
  paperInput: { color: ink, fontFamily: 'Georgia', fontSize: 17, lineHeight: 32, minHeight: 245 },
  paperInk: { minHeight: 240, alignItems: 'center', justifyContent: 'center', gap: 28 },
  paperMark: { width: 140, height: 3, backgroundColor: burgundy, transform: [{ rotate: '-5deg' }] },
  taskDate: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 3 },
  taskDateNumber: { fontFamily: 'Georgia', fontSize: 52, color: ink },
  taskDateDay: { color: burgundy, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  plannerTask: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderBottomWidth: 1,
    borderColor: line,
    minHeight: 68,
  },
  taskToggle: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 13 },
  addTask: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  taskComposer: { paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: line },
  composerActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 16 },
  taskBox: {
    width: 21,
    height: 21,
    borderWidth: 1.5,
    borderColor: '#A99B88',
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskBoxChecked: { backgroundColor: burgundy, borderColor: burgundy },
  taskTick: { color: '#FFFFFF', fontSize: 14 },
  taskCopy: { flex: 1 },
  taskTitle: { color: ink, fontFamily: 'Georgia', fontSize: 16 },
  taskDone: { textDecorationLine: 'line-through', color: muted },
  taskFoot: {
    color: muted,
    fontFamily: 'Georgia',
    fontStyle: 'italic',
    fontSize: 15,
    marginTop: 28,
  },
  designRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderColor: '#D9CEBC',
    minHeight: 74,
    gap: 14,
  },
  designRowActive: { backgroundColor: '#F6EDE3' },
  designIndex: { color: burgundy, fontFamily: 'Georgia', fontSize: 16, width: 30, marginLeft: 8 },
  designCopy: { flex: 1 },
  designTitle: { color: ink, fontFamily: 'Georgia', fontSize: 18 },
  designCheck: { color: burgundy, fontSize: 19, marginRight: 12 },
  settingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: line,
    paddingVertical: 16,
  },
  settingName: { color: ink, fontSize: 14 },
  error: { color: '#A33A2B', marginTop: 10 },
});
