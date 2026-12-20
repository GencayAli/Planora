import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DESIGN_IDS, type DesignId } from '../../features/settings/domain/design';
import { useDesignSelection } from '../../features/settings/presentation/DesignProvider';
import { calendarCells, dayLabel, dayMonthLabel, monthTitle, weekDaysFor } from '../data';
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

const { accent: green, background, ink, muted, surface, line } = prototypeTokens.modern;
const names: Record<DesignId, string> = {
  'modern-minimal': 'Modern Minimal',
  'elegant-planner': 'Elegant Planner',
  'digital-workspace': 'Digital Workspace',
};
const icons: Record<ScreenId, string> = {
  dashboard: '◌',
  calendar: '▦',
  notes: '▤',
  tasks: '✓',
  settings: '⚙',
};

function Nav({ state }: { state: PrototypeState }) {
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.nav, state.wide ? styles.navWide : styles.navPhone]}
    >
      {state.wide ? (
        <Text aria-hidden style={styles.navBrand}>
          P.
        </Text>
      ) : null}
      {SCREEN_IDS.map((id) => (
        <NavigationTab
          key={id}
          id={id}
          state={state}
          style={[
            styles.navItem,
            state.wide && styles.navItemWide,
            !state.wide && id === 'settings' && styles.navItemPhoneLong,
            state.screen === id && styles.navActive,
          ]}
        >
          <Text style={[styles.navIcon, state.screen === id && styles.navActiveText]}>
            {icons[id]}
          </Text>
          <Text style={[styles.navText, state.screen === id && styles.navActiveText]}>
            {state.t(SCREEN_LABELS[id])}
          </Text>
        </NavigationTab>
      ))}
    </View>
  );
}

function Header() {
  return (
    <View style={styles.header}>
      <Text style={styles.brand}>Planora</Text>
    </View>
  );
}

function SectionTitle({
  title,
  action,
  onAction,
  testID,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  testID?: string;
}) {
  return (
    <View style={styles.sectionTitle}>
      <Text style={styles.sectionHeading}>{title}</Text>
      {action ? (
        <TodayAction
          testID={testID ?? 'today-action'}
          label={action}
          onPress={onAction ?? (() => undefined)}
          focusColor={green}
        >
          <Text style={styles.textAction}>{action}</Text>
        </TodayAction>
      ) : null}
    </View>
  );
}

function EventLine({ time, title, type }: { time: string; title: string; type: string }) {
  return (
    <View style={styles.eventLine}>
      <Text style={styles.eventTime}>{time}</Text>
      <View style={[styles.eventAccent, type === 'personal' && styles.eventAccentPersonal]} />
      <Text style={styles.eventTitle}>{title}</Text>
    </View>
  );
}

function Dashboard({ state }: { state: PrototypeState }) {
  return (
    <View style={styles.screen}>
      <Text style={styles.eyebrow}>
        {state.t('TODAY')} · {state.todayWeekday.toLocaleUpperCase(state.language)}
      </Text>
      <Text style={styles.hero}>{state.todayLabel}</Text>
      <SectionTitle
        title={state.t('Up next')}
        action={state.t('Calendar')}
        testID="today-calendar-link"
        onAction={() => state.setScreen('calendar')}
      />
      {state.todayError ? (
        <Text style={styles.empty}>{state.todayError}</Text>
      ) : state.todayAppointments.length ? (
        state.todayAppointments.map((event) => <EventLine key={event.id} {...event} />)
      ) : (
        <Text style={styles.empty}>{state.t('Nothing planned today.')}</Text>
      )}
      <SectionTitle
        title={state.t('To do')}
        action={state.t('All tasks')}
        testID="today-tasks-link"
        onAction={() => state.setScreen('tasks')}
      />
      {state.todayTaskItems.slice(0, 2).map((task) => (
        <TaskLine key={task.id} task={task} state={state} compact />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: state.expanded }}
        onPress={() => state.setExpanded(!state.expanded)}
        style={styles.expand}
      >
        <Text style={styles.textAction}>
          {state.t(state.expanded ? 'Hide later this week' : 'Show later this week')}
          {state.expanded ? '−' : '+'}
        </Text>
      </Pressable>
      {state.expanded ? (
        <Text style={styles.secondaryText}>
          {state.t('Weekly overview is a preview. Open Calendar for appointments.')}
        </Text>
      ) : null}
    </View>
  );
}

function Calendar({ state }: { state: PrototypeState }) {
  const dayEvents = state.appointmentsForDay(state.selectedDay);
  return (
    <View style={styles.screen}>
      <Text testID="calendar-page-heading" style={styles.eyebrow}>
        {state.t('CALENDAR')}
      </Text>
      <View style={styles.titleRow}>
        <Text style={styles.title}>{monthTitle(state.visibleMonthKey, state.language)}</Text>
        <View style={styles.monthActions}>
          <Pressable
            testID="month-prev"
            accessibilityRole="button"
            accessibilityLabel={state.t('Previous month')}
            onPress={() => state.shiftMonth(-1)}
            style={styles.monthButton}
          >
            <Text style={styles.textAction}>‹ {state.t('Prev')}</Text>
          </Pressable>
          <Pressable
            testID="month-next"
            accessibilityRole="button"
            accessibilityLabel={state.t('Next month')}
            onPress={() => state.shiftMonth(1)}
            style={styles.monthButton}
          >
            <Text style={styles.textAction}>{state.t('Next')} ›</Text>
          </Pressable>
          <Pressable
            testID="month-today"
            accessibilityRole="button"
            onPress={state.resetMonth}
            style={styles.monthToday}
          >
            <Text style={styles.textAction}>{state.t('Today')}</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.calendar}>
        <View testID="calendar-weekday-header" style={styles.weekRow}>
          {weekDaysFor(state.language).map((day) => (
            <Text key={day} style={styles.weekDay}>
              {day}
            </Text>
          ))}
        </View>
        <View style={styles.dayGrid}>
          {calendarCells(state.visibleMonthKey).map((day, index) => (
            <View key={index} style={styles.dayCell}>
              {day ? (
                <Pressable
                  testID={`day-${day}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${dayLabel(day, state.visibleMonthKey, state.language)}${state.isCurrentDay(day) ? `, ${state.t('Today')}` : ''}`}
                  accessibilityState={{ selected: state.selectedDay === day }}
                  onPress={() => state.selectDate(day)}
                  style={[styles.dayButton, state.selectedDay === day && styles.selectedDay]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      state.isCurrentDay(day) && { textDecorationLine: 'underline' },
                      state.selectedDay === day && styles.selectedDayText,
                    ]}
                  >
                    {day}
                  </Text>
                  {state.appointmentsForDay(day).length ? (
                    <View style={[styles.dot, state.selectedDay === day && styles.dotSelected]} />
                  ) : null}
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      </View>
      <CalendarFilters state={state} identity="modern" />
      <SectionTitle
        title={dayMonthLabel(state.selectedDay, state.visibleMonthKey, state.language)}
      />
      <CalendarFeedback state={state} identity="modern" />
      {dayEvents.length ? (
        dayEvents.map((event) => (
          <Pressable
            key={event.id}
            testID={`appointment-row-${event.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${state.t('Open')}: ${event.title}`}
            onPress={() => state.openAppointmentDetails(event.id)}
            style={{ minHeight: 44 }}
          >
            <EventLine {...event} />
          </Pressable>
        ))
      ) : state.calendarLoading ? null : (
        <Text style={styles.empty}>{state.t('Nothing planned. Enjoy the space.')}</Text>
      )}

      <AppointmentDetails state={state} identity="modern" />

      {state.appointmentEditorOpen ? (
        <AppointmentEditor state={state} identity="modern" />
      ) : (
        <Pressable
          testID="new-appointment"
          accessibilityRole="button"
          onPress={state.openAppointmentEditor}
          style={styles.monthToday}
        >
          <Text style={styles.textAction}>
            {dayEvents.length ? state.t('New appointment') : state.t('Add appointment')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function Notes({ state }: { state: PrototypeState }) {
  return <NotesFlow state={state} identity="modern" />;
}

function TaskLine({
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
    <View style={styles.taskLine}>
      <Pressable
        testID={`task-${task.id}`}
        accessibilityRole="checkbox"
        accessibilityLabel={task.title}
        accessibilityState={{ checked }}
        onPress={() => state.toggleTask(task.id)}
        style={styles.taskToggle}
      >
        <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
          {checked ? <Text style={styles.checkmark}>✓</Text> : null}
        </View>
        <View style={styles.taskCopy}>
          <Text style={[styles.taskTitle, checked && styles.taskDone]}>{task.title}</Text>
          {!compact ? <Text style={styles.secondaryText}>{task.detail}</Text> : null}
        </View>
      </Pressable>
      {!compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${state.t('Edit')}: ${task.title}`}
          onPress={() => state.startTaskEdit(task.id)}
          style={styles.editAction}
        >
          <Text style={styles.textAction}>{state.t('Edit')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Tasks({ state }: { state: PrototypeState }) {
  return <TasksFlow state={state} identity="modern" />;
}

function Settings({ state }: { state: PrototypeState }) {
  const { design, selectDesign, error } = useDesignSelection();
  return (
    <View style={styles.screen}>
      <Text style={styles.eyebrow}>{state.t('SETTINGS')}</Text>
      <Text style={styles.title}>{state.t('Settings')}</Text>
      <SectionTitle title={state.t('General')} />
      <View style={styles.settingLine}>
        <Text style={styles.settingLabel}>{state.t('Start view')}</Text>
        <Text style={styles.secondaryText}>{state.t('Today · preview only')}</Text>
      </View>
      <SectionTitle title={state.t('Appearance')} />
      <Text style={styles.secondaryText}>{state.t('Application design')}</Text>
      <View style={styles.designList}>
        {DESIGN_IDS.map((id) => (
          <Pressable
            key={id}
            testID={`design-${id}`}
            accessibilityRole="radio"
            accessibilityLabel={state.t(names[id])}
            accessibilityState={{ selected: design === id }}
            onPress={() => void selectDesign(id)}
            style={[styles.designOption, design === id && styles.designSelected]}
          >
            <View
              style={[
                styles.designSwatch,
                {
                  backgroundColor:
                    id === 'modern-minimal'
                      ? '#D8EEE2'
                      : id === 'elegant-planner'
                        ? '#EEE2CC'
                        : '#DDE8F5',
                },
              ]}
            />
            <View style={styles.designCopy}>
              <Text style={styles.designName}>{state.t(names[id])}</Text>
              <Text style={styles.secondaryText}>
                {id === 'modern-minimal'
                  ? state.t('Open and uncluttered')
                  : id === 'elegant-planner'
                    ? state.t('Warm and reflective')
                    : state.t('Structured and focused')}
              </Text>
            </View>
            {design === id ? <Text style={styles.selectedMark}>✓</Text> : null}
          </Pressable>
        ))}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {state.t(error)}
        </Text>
      ) : null}
      <SectionTitle title={state.t('Language')} />
      <Text style={styles.settingLabel}>{state.t('Display language')}</Text>
      <LanguageChoices identity="modern" />
      <SectionTitle title={state.t('Profiles')} />
      <View style={styles.settingLine}>
        <Text style={styles.settingLabel}>{state.t('Profile view')}</Text>
        <Text style={styles.secondaryText}>{state.t('All · preview only')}</Text>
      </View>
      <SectionTitle title={state.t('Data & Privacy')} />
      <View style={styles.settingLine}>
        <Text style={styles.settingLabel}>{state.t('Data controls')}</Text>
        <Text style={styles.secondaryText}>{state.t('Preview only')}</Text>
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

export function ModernMinimal({ state }: { state: PrototypeState }) {
  const Screen = screens[state.screen];
  const { scrollRef, scrollToForm } = useAppointmentFormScroll(
    state.screen,
    state.appointmentEditorOpen,
  );
  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.frame, state.wide && styles.frameWide]}>
        {state.wide ? <Nav state={state} /> : null}
        <View style={styles.main}>
          <Header />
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
          {!state.wide ? <Nav state={state} /> : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: background },
  frame: { flex: 1 },
  frameWide: { flexDirection: 'row' },
  main: { flex: 1, minWidth: 0 },
  header: {
    minHeight: 64,
    paddingHorizontal: 24,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: background,
  },
  brand: { fontSize: 22, fontWeight: '800', color: ink, letterSpacing: -0.6 },
  headerSub: { fontSize: 12, color: muted, marginTop: 3 },
  profile: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E4F2E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileText: { color: green, fontWeight: '700', fontSize: 13 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 46 },
  screen: { width: '100%', maxWidth: 820, alignSelf: 'center', paddingTop: 20 },
  eyebrow: { color: green, fontSize: 11, fontWeight: '800', letterSpacing: 1.7, marginBottom: 12 },
  hero: { color: ink, fontSize: 38, fontWeight: '700', letterSpacing: -1.4 },
  lead: { color: muted, fontSize: 16, lineHeight: 24, marginTop: 8, marginBottom: 24 },
  title: { color: ink, fontSize: 30, fontWeight: '700', letterSpacing: -1 },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },
  stats: {
    flexDirection: 'row',
    gap: 28,
    paddingVertical: 18,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#DDE8DF',
    marginBottom: 24,
  },
  statNumber: { fontSize: 22, color: ink, fontWeight: '700' },
  statLabel: { fontSize: 13, color: muted, fontWeight: '400' },
  sectionTitle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 22,
    marginBottom: 10,
    gap: 16,
  },
  sectionHeading: { color: ink, fontSize: 19, fontWeight: '700' },
  textAction: { color: green, fontSize: 14, fontWeight: '700' },
  primaryAction: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 10,
    backgroundColor: green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  monthActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  monthButton: { minWidth: 60, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  monthToday: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  secondaryText: { color: muted, fontSize: 13, lineHeight: 19 },
  empty: { color: muted, fontSize: 15, paddingVertical: 20 },
  eventLine: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderBottomWidth: 1,
    borderColor: line,
    gap: 12,
    paddingVertical: 8,
  },
  eventTime: { color: muted, width: 44, fontSize: 13, lineHeight: 19 },
  eventAccent: { width: 3, height: 25, borderRadius: 2, backgroundColor: green },
  eventAccentPersonal: { backgroundColor: '#D49A69' },
  eventTitle: { color: ink, fontSize: 15, lineHeight: 21, fontWeight: '600', flex: 1 },
  expand: { paddingVertical: 18 },
  calendar: { paddingTop: 12 },
  weekRow: { flexDirection: 'row', marginBottom: 8 },
  weekDay: {
    width: '14.2857%',
    textAlign: 'center',
    color: muted,
    fontSize: 11,
    fontWeight: '700',
  },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: { width: '14.2857%', height: 48, alignItems: 'center', justifyContent: 'center' },
  dayButton: {
    width: prototypeTokens.control.minimumTarget,
    height: prototypeTokens.control.minimumTarget,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedDay: { backgroundColor: green },
  dayText: { color: ink, fontSize: 14 },
  selectedDayText: { color: '#FFFFFF', fontWeight: '700' },
  dot: {
    position: 'absolute',
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: green,
  },
  dotSelected: { backgroundColor: '#FFFFFF' },
  notebookGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 3 },
  notebook: {
    minWidth: 145,
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: 16,
    padding: 18,
    minHeight: 145,
    justifyContent: 'space-between',
  },
  notebookIcon: { fontSize: 25, color: ink },
  notebookTitle: { fontSize: 17, color: ink, fontWeight: '700' },
  notebookDetail: { fontSize: 12, color: '#52665B' },
  recentLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: line,
  },
  recentGlyph: {
    width: 38,
    height: 44,
    borderRadius: 8,
    backgroundColor: '#EEF4EE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentGlyphText: { color: green, fontSize: 20 },
  recentCopy: { flex: 1 },
  recentTitle: { color: ink, fontSize: 15, fontWeight: '600' },
  recentDate: { color: muted, fontSize: 12 },
  subPageTitle: { marginTop: 24, marginBottom: 10 },
  hierarchyRow: {
    minHeight: 64,
    marginTop: 24,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: line,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewInput: {
    minHeight: 46,
    marginTop: 18,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 8,
    backgroundColor: surface,
    color: ink,
    fontSize: 15,
  },
  editorBreadcrumb: { marginTop: 24 },
  toolbar: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', paddingVertical: 16 },
  tool: {
    minHeight: prototypeTokens.control.minimumTarget,
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderRadius: 9,
    backgroundColor: '#EBF2EC',
  },
  toolActive: { backgroundColor: green },
  toolText: { color: ink, fontSize: 13, fontWeight: '600' },
  toolTextActive: { color: '#FFFFFF' },
  paperOptions: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  paperOption: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 8 },
  paperOptionActive: { backgroundColor: '#E4F2E8' },
  saveStatus: { color: muted, fontSize: 12, marginBottom: 8 },
  canvas: {
    backgroundColor: surface,
    borderRadius: 16,
    minHeight: 380,
    padding: 24,
    marginTop: 4,
    overflow: 'hidden',
  },
  canvasHeading: { fontSize: 23, color: ink, fontWeight: '700' },
  canvasDate: { color: muted, fontSize: 11, letterSpacing: 1.2, marginTop: 8, marginBottom: 24 },
  canvasInput: { color: ink, fontSize: 16, lineHeight: 27, minHeight: 240 },
  inkArea: { minHeight: 250, justifyContent: 'center', alignItems: 'center', gap: 24 },
  inkStroke: {
    width: 160,
    height: 4,
    borderRadius: 4,
    backgroundColor: green,
    transform: [{ rotate: '-8deg' }],
  },
  taskLine: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderColor: line,
    paddingVertical: 8,
  },
  taskToggle: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  editAction: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  taskComposer: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: '#EEF5EF' },
  composerActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#82A58D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: green, borderColor: green },
  checkmark: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  taskCopy: { flex: 1 },
  taskTitle: { color: ink, fontSize: 15, fontWeight: '600' },
  taskDone: { color: muted, textDecorationLine: 'line-through' },
  priority: { color: green, fontSize: 11, fontWeight: '700' },
  designList: { gap: 10 },
  designOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderWidth: 1,
    borderColor: '#E0EAE2',
    borderRadius: 12,
    gap: 13,
  },
  designSelected: { borderColor: green, backgroundColor: '#F1F8F2' },
  designSwatch: { width: 42, height: 42, borderRadius: 10 },
  designCopy: { flex: 1 },
  designName: { color: ink, fontSize: 15, fontWeight: '700' },
  selectedMark: { color: green, fontSize: 18, fontWeight: '700' },
  settingLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderColor: line,
  },
  settingLabel: { color: ink, fontSize: 15 },
  error: { color: '#A33A2B', marginTop: 10 },
  nav: { backgroundColor: surface },
  navPhone: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderColor: '#E6ECE7',
    paddingVertical: 6,
  },
  navWide: {
    width: 112,
    alignItems: 'center',
    borderRightWidth: 1,
    borderColor: '#E6ECE7',
    paddingTop: 24,
    gap: 5,
  },
  navBrand: { fontSize: 28, fontWeight: '800', color: green, marginBottom: 20 },
  navItem: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
    flexBasis: 56,
    flexGrow: 1,
    paddingHorizontal: 2,
    borderRadius: 11,
  },
  navItemWide: { flexGrow: 0, width: 100, minHeight: 64 },
  navItemPhoneLong: { flexBasis: 96, minWidth: 96 },
  navActive: { backgroundColor: '#E8F4EC' },
  navIcon: { color: muted, fontSize: 19 },
  navText: {
    color: muted,
    fontSize: 11,
    marginTop: 3,
    maxWidth: '100%',
    textAlign: 'center',
    flexShrink: 1,
  },
  navActiveText: { color: green, fontWeight: '800' },
});
