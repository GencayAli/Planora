import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DESIGN_IDS, type DesignId } from '../../features/settings/domain/design';
import { useDesignSelection } from '../../features/settings/presentation/DesignProvider';
import { calendarCells, dayLabel, dayMonthLabel, monthTitle, weekDaysFor } from '../data';
import { formatCount } from '../i18n';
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

const { ink: navy, accent: blue, muted, line, background, surface } = prototypeTokens.workspace;
const names: Record<DesignId, string> = {
  'modern-minimal': 'Modern Minimal',
  'elegant-planner': 'Elegant Planner',
  'digital-workspace': 'Digital Workspace',
};
const icons: Record<ScreenId, string> = {
  dashboard: '◫',
  calendar: '▦',
  notes: '▤',
  tasks: '✓',
  settings: '⚙',
};

function Header({ state }: { state: PrototypeState }) {
  return (
    <View style={styles.header}>
      <View style={styles.brandGroup}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>P</Text>
        </View>
        <Text style={styles.brand}>Planora</Text>
        <View style={styles.headerDivider} />
        <Text style={styles.workspaceLabel}>{state.t('Workspace')}</Text>
      </View>
      <View style={styles.status}>
        <View style={styles.statusDot} />
        <Text style={styles.statusText}>{state.t('Preview')}</Text>
      </View>
    </View>
  );
}

function Nav({ state }: { state: PrototypeState }) {
  const entries = SCREEN_IDS.map((id) => (
    <NavigationTab
      key={id}
      id={id}
      state={state}
      style={[
        styles.navItem,
        !state.tablet && styles.navItemPhone,
        !state.tablet && id === 'settings' && styles.navItemPhoneLong,
        state.screen === id && styles.navSelected,
      ]}
    >
      <Text style={[styles.navIcon, state.screen === id && styles.navSelectedText]}>
        {icons[id]}
      </Text>
      <Text style={[styles.navLabel, state.screen === id && styles.navSelectedText]}>
        {state.t(SCREEN_LABELS[id])}
      </Text>
    </NavigationTab>
  ));
  return state.tablet ? (
    <View style={styles.sidebar}>
      <Text style={styles.sidebarCaption}>{state.t('YOUR SPACE')}</Text>
      <View accessibilityRole="tablist">{entries}</View>
      <View style={styles.sidebarFoot}>
        <Text style={styles.sidebarFootText}>{state.t('All profiles')}</Text>
        <Text style={styles.sidebarFootArrow}>⌄</Text>
      </View>
    </View>
  ) : (
    <View accessibilityRole="tablist" style={styles.navPhone}>
      {entries}
    </View>
  );
}

function ScreenHeading({
  eyebrow,
  title,
  detail,
  calendarHeading,
}: {
  eyebrow: string;
  title: string;
  detail?: string;
  calendarHeading?: boolean;
}) {
  return (
    <View style={styles.screenHeading}>
      <Text testID={calendarHeading ? 'calendar-page-heading' : undefined} style={styles.eyebrow}>
        {eyebrow}
      </Text>
      <Text style={styles.title}>{title}</Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
    </View>
  );
}

function Panel({
  title,
  right,
  children,
  style,
}: {
  title: string;
  right?: string;
  children: React.ReactNode;
  style?: object;
}) {
  return (
    <View style={[styles.panel, style]}>
      <View style={styles.panelHead}>
        <Text style={styles.panelTitle}>{title}</Text>
        {right ? <Text style={styles.panelMeta}>{right}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function EventRow({ time, title, type }: { time: string; title: string; type: string }) {
  return (
    <View style={styles.eventRow}>
      <Text style={styles.eventTime}>{time}</Text>
      <View style={[styles.eventMarker, type === 'personal' && styles.personalMarker]} />
      <Text style={styles.eventTitle}>{title}</Text>
      <Text style={styles.rowArrow}>›</Text>
    </View>
  );
}

function WorkspaceTask({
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
    <View style={styles.taskRow}>
      <Pressable
        testID={`task-${task.id}`}
        accessibilityRole="checkbox"
        accessibilityLabel={task.title}
        accessibilityState={{ checked }}
        onPress={() => state.toggleTask(task.id)}
        style={styles.taskToggle}
      >
        <View style={[styles.checkbox, checked && styles.checkboxDone]}>
          {checked ? <Text style={styles.checkText}>✓</Text> : null}
        </View>
        <View style={styles.taskCopy}>
          <Text style={[styles.taskTitle, checked && styles.taskDone]}>{task.title}</Text>
          <Text style={styles.taskDetail}>{task.detail}</Text>
        </View>
      </Pressable>
      {!compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${state.t('Edit')}: ${task.title}`}
          onPress={() => state.startTaskEdit(task.id)}
          style={styles.taskEdit}
        >
          <Text style={styles.actionText}>{state.t('Edit')}</Text>
        </Pressable>
      ) : task.priority === 2 ? (
        <Text style={styles.highBadge}>{state.t('HIGH')}</Text>
      ) : null}
    </View>
  );
}

function Dashboard({ state }: { state: PrototypeState }) {
  const openTasks = state.taskOpenCount;
  const openTodayTasks = state.todayTaskItems;
  return (
    <View style={styles.screen}>
      <ScreenHeading
        eyebrow={`${state.todayWeekday.toLocaleUpperCase(state.language)}, ${state.todayLabel.toLocaleUpperCase(state.language)}`}
        title={state.t('Today at a glance')}
      />
      {state.tablet ? (
        <View style={styles.metrics}>
          <View style={styles.metric}>
            <Text style={styles.metricNumber}>
              {String(state.todayAppointments.length).padStart(2, '0')}
            </Text>
            <Text style={styles.metricLabel}>{state.t('EVENTS TODAY')}</Text>
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricNumber}>{String(openTasks).padStart(2, '0')}</Text>
            <Text style={styles.metricLabel}>{state.t('OPEN TASKS')}</Text>
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricNumber}>
              {String(state.notebookItems.length).padStart(2, '0')}
            </Text>
            <Text style={styles.metricLabel}>{state.t('NOTEBOOKS')}</Text>
          </View>
        </View>
      ) : null}
      <View style={[styles.panelGrid, state.wide && styles.panelGridWide]}>
        <Panel
          title={state.t('Schedule')}
          right={state.t('TODAY')}
          style={state.wide ? styles.gridPanel : undefined}
        >
          {state.todayError ? (
            <Text style={styles.empty}>{state.todayError}</Text>
          ) : state.todayAppointments.length ? (
            state.todayAppointments.map((event) => <EventRow key={event.id} {...event} />)
          ) : (
            <Text style={styles.empty}>{state.t('No events today.')}</Text>
          )}
          <TodayAction
            testID="today-calendar-link"
            label={state.t('Open calendar')}
            focusColor={blue}
            onPress={() => state.setScreen('calendar')}
            style={styles.panelAction}
          >
            <Text style={styles.actionText}>{state.t('Open calendar →')}</Text>
          </TodayAction>
        </Panel>
        <Panel
          title={state.t('Tasks due today')}
          right={formatCount(state.language, 'openTasks', openTodayTasks.length).toLocaleUpperCase(
            state.language,
          )}
          style={state.wide ? styles.gridPanel : undefined}
        >
          {openTodayTasks.slice(0, 3).map((task) => (
            <WorkspaceTask key={task.id} task={task} state={state} compact />
          ))}
          <TodayAction
            testID="today-tasks-link"
            label={state.t('View all tasks')}
            focusColor={blue}
            onPress={() => state.setScreen('tasks')}
            style={styles.panelAction}
          >
            <Text style={styles.actionText}>{state.t('View all tasks →')}</Text>
          </TodayAction>
        </Panel>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: state.expanded }}
        onPress={() => state.setExpanded(!state.expanded)}
        style={styles.collapseButton}
      >
        <Text style={styles.collapseText}>
          {state.expanded ? '▾' : '▸'} {state.t('Notes in progress')}
        </Text>
      </Pressable>
      {state.expanded ? (
        <Panel
          title={state.t('Recently edited')}
          right={formatCount(state.language, 'pages', state.recentPages.length).toLocaleUpperCase(
            state.language,
          )}
        >
          {state.recentPages.slice(0, 2).map((page) => (
            <Text key={page.id} style={styles.simpleRow}>
              {page.title}
            </Text>
          ))}
          {state.recentPages.length === 0 ? (
            <Text style={styles.simpleRow}>{state.t('No pages yet.')}</Text>
          ) : null}
        </Panel>
      ) : null}
    </View>
  );
}

function Calendar({ state }: { state: PrototypeState }) {
  const selected = state.appointmentsForDay(state.selectedDay);
  return (
    <View style={styles.screen}>
      <ScreenHeading
        eyebrow={state.t('PLANNING / CALENDAR')}
        title={monthTitle(state.visibleMonthKey, state.language)}
        calendarHeading
      />
      <View style={[styles.calendarLayout, state.wide && styles.calendarLayoutWide]}>
        <View style={[styles.panel, styles.calendarPanel]}>
          <View style={styles.panelHead}>
            <Text style={styles.panelTitle}>{state.t('Month')}</Text>
            <View style={styles.monthActions}>
              <Pressable
                testID="month-prev"
                accessibilityRole="button"
                accessibilityLabel={state.t('Previous month')}
                onPress={() => state.shiftMonth(-1)}
                style={styles.monthButton}
              >
                <Text style={styles.actionText}>‹ {state.t('Prev')}</Text>
              </Pressable>
              <Pressable
                testID="month-next"
                accessibilityRole="button"
                accessibilityLabel={state.t('Next month')}
                onPress={() => state.shiftMonth(1)}
                style={styles.monthButton}
              >
                <Text style={styles.actionText}>{state.t('Next')} ›</Text>
              </Pressable>
              <Pressable
                testID="month-today"
                accessibilityRole="button"
                onPress={state.resetMonth}
                style={styles.monthButton}
              >
                <Text style={styles.actionText}>{state.t('Today')}</Text>
              </Pressable>
            </View>
          </View>
          <View testID="calendar-weekday-header" style={styles.weekRow}>
            {weekDaysFor(state.language).map((day) => (
              <Text key={day} style={styles.weekDay}>
                {day}
              </Text>
            ))}
          </View>
          <View style={styles.monthGrid}>
            {calendarCells(state.visibleMonthKey).map((day, index) => (
              <View key={index} style={styles.dayCell}>
                {day ? (
                  <Pressable
                    testID={`day-${day}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${dayLabel(day, state.visibleMonthKey, state.language)}${state.isCurrentDay(day) ? `, ${state.t('Today')}` : ''}`}
                    accessibilityState={{ selected: state.selectedDay === day }}
                    onPress={() => state.selectDate(day)}
                    style={[styles.dayButton, state.selectedDay === day && styles.daySelected]}
                  >
                    <Text
                      style={[
                        styles.dayNumber,
                        state.isCurrentDay(day) && { textDecorationLine: 'underline' },
                        state.selectedDay === day && styles.dayNumberSelected,
                      ]}
                    >
                      {day}
                    </Text>
                    {state.appointmentsForDay(day).length ? (
                      <Text
                        style={[
                          styles.eventCount,
                          state.selectedDay === day && styles.eventCountSelected,
                        ]}
                      >
                        {state.appointmentsForDay(day).length}
                      </Text>
                    ) : null}
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </View>
        <Panel
          title={`${dayMonthLabel(state.selectedDay, state.visibleMonthKey, state.language)} · ${state.t('Agenda')}`}
          right={formatCount(state.language, 'events', selected.length).toLocaleUpperCase(
            state.language,
          )}
          style={[styles.agendaPanel, state.wide && styles.agendaPanelWide]}
        >
          <CalendarFilters state={state} identity="workspace" />
          <CalendarFeedback state={state} identity="workspace" />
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
                <EventRow {...event} />
              </Pressable>
            ))
          ) : state.calendarLoading ? null : (
            <Text style={styles.empty}>{state.t('No events on this date.')}</Text>
          )}
          <AppointmentDetails state={state} identity="workspace" />
          {state.appointmentEditorOpen ? (
            <AppointmentEditor state={state} identity="workspace" />
          ) : (
            <Pressable
              testID="new-appointment"
              accessibilityRole="button"
              onPress={state.openAppointmentEditor}
              style={styles.monthButton}
            >
              <Text style={styles.actionText}>
                {selected.length ? state.t('New appointment') : state.t('Add appointment')}
              </Text>
            </Pressable>
          )}
        </Panel>
      </View>
    </View>
  );
}

function Notes({ state }: { state: PrototypeState }) {
  return <NotesFlow state={state} identity="workspace" />;
}

function Tasks({ state }: { state: PrototypeState }) {
  return <TasksFlow state={state} identity="workspace" />;
}

function Settings({ state }: { state: PrototypeState }) {
  const { design, selectDesign, error } = useDesignSelection();
  return (
    <View style={styles.screen}>
      <ScreenHeading eyebrow={state.t('WORKSPACE / SETTINGS')} title={state.t('Preferences')} />
      <Panel title={state.t('General')}>
        <View style={styles.settingRow}>
          <Text style={styles.settingName}>{state.t('Start view')}</Text>
          <Text style={styles.taskDetail}>{state.t('Today · preview only')}</Text>
        </View>
      </Panel>
      <View style={styles.panelGap}>
        <Panel title={state.t('Appearance')} right={state.t('DESIGN')}>
          {DESIGN_IDS.map((id) => (
            <Pressable
              key={id}
              testID={`design-${id}`}
              accessibilityRole="radio"
              accessibilityLabel={state.t(names[id])}
              accessibilityState={{ selected: design === id }}
              onPress={() => void selectDesign(id)}
              style={[styles.designRow, design === id && styles.designSelected]}
            >
              <View
                style={[styles.designIndicator, design === id && styles.designIndicatorActive]}
              />
              <View style={styles.designCopy}>
                <Text style={styles.designName}>{state.t(names[id])}</Text>
                <Text style={styles.taskDetail}>
                  {id === 'modern-minimal'
                    ? state.t('Open and calm')
                    : id === 'elegant-planner'
                      ? state.t('Warm and considered')
                      : state.t('Compact and focused')}
                </Text>
              </View>
              <Text style={styles.rowArrow}>›</Text>
            </Pressable>
          ))}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {state.t(error)}
            </Text>
          ) : null}
        </Panel>
      </View>
      <View style={styles.panelGap}>
        <Panel title={state.t('Language')}>
          <Text style={styles.settingName}>{state.t('Display language')}</Text>
          <LanguageChoices identity="workspace" />
        </Panel>
      </View>
      <View style={styles.panelGap}>
        <Panel title={state.t('Profiles')}>
          <View style={styles.settingRow}>
            <Text style={styles.settingName}>{state.t('Profile view')}</Text>
            <Text style={styles.taskDetail}>{state.t('All · preview only')}</Text>
          </View>
        </Panel>
      </View>
      <View style={styles.panelGap}>
        <Panel title={state.t('Data & Privacy')}>
          <View style={styles.settingRow}>
            <Text style={styles.settingName}>{state.t('Data controls')}</Text>
            <Text style={styles.taskDetail}>{state.t('Preview only')}</Text>
          </View>
        </Panel>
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

export function DigitalWorkspace({ state }: { state: PrototypeState }) {
  const Screen = screens[state.screen];
  const { scrollRef, scrollToForm } = useAppointmentFormScroll(
    state.screen,
    state.appointmentEditorOpen,
  );
  return (
    <SafeAreaView style={styles.safe}>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: background },
  body: { flex: 1 },
  bodyWide: { flexDirection: 'row' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 48 },
  screen: { width: '100%', maxWidth: 1160, alignSelf: 'center', paddingTop: 22 },
  header: {
    minHeight: 64,
    backgroundColor: navy,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  brandGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: {
    width: 29,
    height: 29,
    borderRadius: 7,
    backgroundColor: '#5B9FD8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#FFFFFF', fontWeight: '800', fontSize: 18 },
  brand: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  headerDivider: { width: 1, height: 20, backgroundColor: '#48617F', marginHorizontal: 2 },
  workspaceLabel: { color: '#C5D7E8', fontSize: 12 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#8ED7AF' },
  statusText: { color: '#C5D7E8', fontSize: 11 },
  sidebar: {
    width: 190,
    backgroundColor: '#E8EFF6',
    borderRightWidth: 1,
    borderColor: line,
    paddingHorizontal: 10,
    paddingTop: 23,
  },
  sidebarCaption: {
    color: muted,
    fontSize: 10,
    letterSpacing: 1.2,
    fontWeight: '700',
    marginLeft: 13,
    marginBottom: 13,
  },
  sidebarFoot: {
    marginTop: 'auto',
    borderTopWidth: 1,
    borderColor: line,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sidebarFootText: { color: navy, fontSize: 12 },
  sidebarFootArrow: { color: muted },
  navPhone: {
    backgroundColor: '#E8EFF6',
    borderBottomWidth: 1,
    borderColor: line,
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 8,
  },
  navItem: {
    minHeight: prototypeTokens.control.minimumTarget,
    minWidth: 74,
    paddingHorizontal: 10,
    borderRadius: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  navItemPhone: {
    flexBasis: 60,
    flexGrow: 1,
    minWidth: 60,
    minHeight: 50,
    flexDirection: 'column',
    gap: 1,
    paddingHorizontal: 2,
  },
  navItemPhoneLong: { flexBasis: 90, minWidth: 90 },
  navSelected: { backgroundColor: '#D2E2F1' },
  navIcon: { color: muted, fontSize: 15 },
  navLabel: {
    color: muted,
    fontSize: 12,
    fontWeight: '600',
    maxWidth: '100%',
    textAlign: 'center',
    flexShrink: 1,
  },
  navSelectedText: { color: navy, fontWeight: '800' },
  screenHeading: { marginBottom: 21 },
  eyebrow: { color: blue, fontSize: 10, letterSpacing: 1.4, fontWeight: '800' },
  title: { color: navy, fontSize: 30, fontWeight: '800', letterSpacing: -0.8, marginTop: 7 },
  detail: { color: muted, fontSize: 14, marginTop: 7 },
  metrics: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  metric: {
    flex: 1,
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 10,
    padding: 15,
    minHeight: 86,
  },
  metricNumber: { color: navy, fontSize: 24, fontWeight: '800' },
  metricLabel: { color: muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginTop: 6 },
  panelGrid: { gap: 14 },
  panelGridWide: { flexDirection: 'row' },
  panel: {
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 10,
    overflow: 'hidden',
  },
  gridPanel: { flex: 1 },
  panelHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 48,
    borderBottomWidth: 1,
    borderColor: line,
  },
  panelTitle: { color: navy, fontSize: 15, fontWeight: '800' },
  panelMeta: { color: muted, fontSize: 11, letterSpacing: 0.8, fontWeight: '700' },
  panelAction: { padding: 15 },
  actionText: { color: blue, fontSize: 13, fontWeight: '700' },
  monthActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  monthButton: {
    minHeight: 44,
    minWidth: 54,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newNotebook: {
    minHeight: 44,
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    backgroundColor: '#E3EFFA',
    borderRadius: 7,
    justifyContent: 'center',
    marginBottom: 14,
  },
  previewInput: {
    minHeight: 48,
    margin: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 6,
    color: navy,
    fontSize: 14,
  },
  taskEdit: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  taskComposer: {
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 8,
    marginBottom: 14,
    paddingBottom: 8,
  },
  composerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 14,
  },
  panelGap: { marginTop: 14 },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 60,
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
    gap: 10,
  },
  eventTime: { color: muted, fontSize: 12, width: 42 },
  eventMarker: { width: 5, height: 27, borderRadius: 3, backgroundColor: blue },
  personalMarker: { backgroundColor: '#C98D59' },
  eventTitle: { flex: 1, color: navy, fontSize: 13, fontWeight: '600' },
  rowArrow: { color: '#94A5B7', fontSize: 20 },
  checkbox: {
    width: 19,
    height: 19,
    borderWidth: 1.5,
    borderColor: '#9CB0C4',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDone: { backgroundColor: blue, borderColor: blue },
  checkText: { color: '#FFFFFF', fontSize: 12 },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    minHeight: 61,
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
  },
  taskToggle: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  taskCopy: { flex: 1 },
  taskTitle: { color: navy, fontSize: 13, fontWeight: '700' },
  taskDone: { color: muted, textDecorationLine: 'line-through' },
  taskDetail: { color: muted, fontSize: 12, marginTop: 4 },
  highBadge: {
    color: blue,
    fontSize: 10,
    fontWeight: '800',
    backgroundColor: '#E5F0FA',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 4,
  },
  collapseButton: {
    minHeight: prototypeTokens.control.minimumTarget,
    marginTop: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 8,
  },
  collapseText: { color: navy, fontSize: 13, fontWeight: '700' },
  simpleRow: { color: navy, fontSize: 13, padding: 15, borderBottomWidth: 1, borderColor: line },
  calendarLayout: { gap: 14 },
  calendarLayoutWide: { flexDirection: 'row', alignItems: 'flex-start' },
  calendarPanel: { flex: 1 },
  agendaPanel: { minHeight: 130 },
  agendaPanelWide: { minWidth: 290 },
  weekRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderColor: line,
    paddingVertical: 8,
  },
  weekDay: {
    width: '14.2857%',
    textAlign: 'center',
    color: muted,
    fontSize: 10,
    fontWeight: '800',
  },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  dayCell: {
    width: '14.2857%',
    height: 48,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
  },
  dayButton: { flex: 1, padding: 5, alignItems: 'flex-start', justifyContent: 'space-between' },
  daySelected: { backgroundColor: '#DDEBFA' },
  dayNumber: { color: navy, fontSize: 12, fontWeight: '700' },
  dayNumberSelected: { color: blue },
  eventCount: {
    color: blue,
    fontSize: 9,
    fontWeight: '800',
    backgroundColor: '#E4F0FB',
    paddingHorizontal: 5,
    borderRadius: 5,
  },
  eventCountSelected: { backgroundColor: '#FFFFFF' },
  empty: { color: muted, fontSize: 13, padding: 16 },
  notebookRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 15,
    minHeight: 68,
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
  },
  notebookIcon: {
    width: 38,
    height: 38,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notebookIconText: { color: navy, fontSize: 19 },
  notebookCopy: { flex: 1 },
  notebookTitle: { color: navy, fontSize: 14, fontWeight: '700' },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
  },
  recentCopy: { flex: 1 },
  recentTitle: { color: navy, fontSize: 14, fontWeight: '700' },
  editorToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 9,
    padding: 5,
    marginBottom: 8,
  },
  toolbarCaption: {
    color: muted,
    fontSize: 9,
    letterSpacing: 1,
    fontWeight: '800',
    marginHorizontal: 7,
  },
  tool: {
    minHeight: prototypeTokens.control.minimumTarget,
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  toolPhone: { flexBasis: '30%', flexGrow: 1, alignItems: 'center' },
  toolSelected: { backgroundColor: '#E3EFFA' },
  toolText: { color: muted, fontSize: 12, fontWeight: '700' },
  toolTextSelected: { color: navy },
  paperOptions: { flexDirection: 'row', gap: 6, marginBottom: 4 },
  paperOption: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6 },
  paperOptionActive: { backgroundColor: '#E3EFFA' },
  saveStatus: { color: muted, fontSize: 12, marginBottom: 8 },
  editorLayout: {
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 9,
    minHeight: 420,
    overflow: 'hidden',
  },
  editorLayoutWide: { flexDirection: 'row' },
  editorTree: {
    width: 185,
    backgroundColor: '#F8FAFC',
    borderRightWidth: 1,
    borderColor: line,
    padding: 16,
    gap: 15,
  },
  treeItem: { color: muted, fontSize: 12 },
  treeActive: { color: blue, fontSize: 12, fontWeight: '800', marginLeft: 12 },
  editorCanvas: { flex: 1, minWidth: 0, padding: 24 },
  canvasDate: { color: muted, fontSize: 10, letterSpacing: 1.1, marginBottom: 22 },
  canvasInput: { color: navy, fontSize: 15, lineHeight: 26, minHeight: 260 },
  inkPreview: { minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 24 },
  inkLine: { width: 150, height: 4, backgroundColor: blue, transform: [{ rotate: '-7deg' }] },
  designRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 72,
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
    gap: 12,
  },
  designSelected: { backgroundColor: '#F0F7FE' },
  designIndicator: {
    width: 18,
    height: 18,
    borderWidth: 2,
    borderColor: '#9CB0C4',
    borderRadius: 9,
  },
  designIndicatorActive: { borderWidth: 5, borderColor: blue },
  designCopy: { flex: 1 },
  designName: { color: navy, fontSize: 14, fontWeight: '700' },
  settingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    minHeight: 54,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderColor: '#EDF1F5',
  },
  settingName: { color: navy, fontSize: 13, fontWeight: '600' },
  error: { color: '#A33A2B', padding: 16 },
});
