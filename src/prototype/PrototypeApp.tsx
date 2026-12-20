import { useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { useDesignSelection } from '../features/settings/presentation/DesignProvider';
import { useLanguageSelection } from '../features/settings/presentation/LanguageProvider';
import {
  useCalendarController,
  type CalendarDependencies,
} from '../features/calendar/presentation/useCalendarController';
import type { NotesDependencies } from '../features/notes/application/notes';
import { useNotesController } from '../features/notes/presentation/useNotesController';
import type { TasksDependencies } from '../features/tasks/application/tasks';
import { useTasksController } from '../features/tasks/presentation/useTasksController';
import { taskDueLabelKind } from '../features/tasks/presentation/task-due-label';
import type { ProfileKey } from '../features/calendar/domain/appointment';
import { DigitalWorkspace } from './designs/DigitalWorkspace';
import { ElegantPlanner } from './designs/ElegantPlanner';
import { ModernMinimal } from './designs/ModernMinimal';
import type { EditorTool, PaperStyle, PrototypeState, ScreenId } from './types';
import { formatCount, translateUi } from './i18n';
import { displayIsoDate } from './data';
import { useDateSnapshot } from '../composition/DateLifecycleProvider';

export function PrototypeApp({
  calendarDependencies,
  notesDependencies,
  tasksDependencies,
  initialScreen = 'dashboard',
  canNavigate = () => true,
}: {
  calendarDependencies: CalendarDependencies;
  notesDependencies: NotesDependencies;
  tasksDependencies: TasksDependencies;
  initialScreen?: ScreenId;
  canNavigate?: () => boolean;
}) {
  const { design, ready } = useDesignSelection();
  const dateSnapshot = useDateSnapshot();
  const { language, ready: languageReady } = useLanguageSelection();
  const { width } = useWindowDimensions();
  const [screen, setScreen] = useState<ScreenId>(initialScreen);
  const [ownerScope, setOwnerScope] = useState<ProfileKey | 'all'>('all');
  const calendar = useCalendarController(
    calendarDependencies,
    dateSnapshot,
    screen,
    ownerScope,
    setOwnerScope,
    language === 'en' ? 'en-US' : language === 'de' ? 'de-DE' : 'tr-TR',
  );
  const notes = useNotesController(notesDependencies, screen, design);
  const taskController = useTasksController(
    tasksDependencies,
    dateSnapshot,
    screen,
    ownerScope,
    setOwnerScope,
  );
  const [expanded, setExpanded] = useState(false);
  const [editorTool, setEditorTool] = useState<EditorTool>('text');
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [paperStyle, setPaperStyle] = useState<PaperStyle>('blank');
  const openNotes = () => {
    if (!canNavigate()) return;
    if (screen === 'notes') {
      void notes.setNoteStage('library');
      return;
    }
    notes.openNotes();
    setScreen('notes');
  };
  const changeScreen = (next: ScreenId) => {
    if (!canNavigate()) return;
    if (screen === 'notes' && next !== 'notes') {
      void notes.leaveNotes().then((safe) => {
        if (safe && canNavigate()) setScreen(next);
      });
      return;
    }
    setScreen(next);
  };

  const t = (english: string) => translateUi(language, english);
  const todayIso = dateSnapshot.localDate;
  const localizeTask = (task: PrototypeState['taskItems'][number]) => {
    const dueKind = taskDueLabelKind(task, todayIso);
    const due =
      dueKind === 'none'
        ? t('No due date')
        : dueKind === 'today'
          ? t('Today')
          : dueKind === 'overdue'
            ? `${t('Overdue')} · ${displayIsoDate(task.dueLocalDate!, language)}`
            : displayIsoDate(task.dueLocalDate!, language);
    return { ...task, detail: `${due} · ${t(task.owner === 'work' ? 'Work' : 'Personal')}` };
  };

  const state: PrototypeState = {
    screen,
    setScreen: changeScreen,
    ...notes,
    openNotes,
    ...calendar,
    ...taskController,
    language,
    todayMonthKey: dateSnapshot.monthKey,
    t,
    taskItems: taskController.taskItems.map(localizeTask),
    todayTaskItems: taskController.todayTaskItems.map(localizeTask),
    notebookItems: notes.notebookItems.map((book) => ({
      ...book,
      detail: book.detail.replace(/^(\d+) sections?$/, (_, count: string) =>
        formatCount(language, 'sections', Number(count)),
      ),
    })),
    todayError: calendar.todayError ? translateUi(language, calendar.todayError) : null,
    calendarLoadError: calendar.calendarLoadError
      ? translateUi(language, calendar.calendarLoadError)
      : null,
    appointmentError: calendar.appointmentError
      ? translateUi(language, calendar.appointmentError)
      : null,
    appointmentFeedback: calendar.appointmentFeedback
      ? translateUi(language, calendar.appointmentFeedback)
      : null,
    noteError: notes.noteError ? translateUi(language, notes.noteError) : null,
    saveError: notes.saveError ? translateUi(language, notes.saveError) : null,
    taskError: taskController.taskError ? translateUi(language, taskController.taskError) : null,
    expanded,
    setExpanded,
    editorTool,
    setEditorTool,
    toolsExpanded,
    setToolsExpanded,
    paperStyle,
    setPaperStyle,
    wide: width >= 1100,
    tablet: width >= 720,
  };

  if (!ready || !languageReady) return null;
  if (design === 'elegant-planner') return <ElegantPlanner state={state} />;
  if (design === 'digital-workspace') return <DigitalWorkspace state={state} />;
  return <ModernMinimal state={state} />;
}
