import { useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { useDesignSelection } from '../features/settings/presentation/DesignProvider';
import {
  useCalendarController,
  type CalendarDependencies,
} from '../features/calendar/presentation/useCalendarController';
import type { NotesDependencies } from '../features/notes/application/notes';
import { useNotesController } from '../features/notes/presentation/useNotesController';
import type { TasksDependencies } from '../features/tasks/application/tasks';
import { useTasksController } from '../features/tasks/presentation/useTasksController';
import type { ProfileKey } from '../features/calendar/domain/appointment';
import { DigitalWorkspace } from './designs/DigitalWorkspace';
import { ElegantPlanner } from './designs/ElegantPlanner';
import { ModernMinimal } from './designs/ModernMinimal';
import type { EditorTool, PaperStyle, PrototypeState, ScreenId } from './types';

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
  const { width } = useWindowDimensions();
  const [screen, setScreen] = useState<ScreenId>(initialScreen);
  const [ownerScope, setOwnerScope] = useState<ProfileKey | 'all'>('all');
  const calendar = useCalendarController(
    calendarDependencies,
    screen,
    design,
    ownerScope,
    setOwnerScope,
  );
  const notes = useNotesController(notesDependencies, screen, design);
  const taskController = useTasksController(
    tasksDependencies,
    screen,
    design,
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

  const state: PrototypeState = {
    screen,
    setScreen: changeScreen,
    ...notes,
    openNotes,
    ...calendar,
    ...taskController,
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

  if (!ready) return null;
  if (design === 'elegant-planner') return <ElegantPlanner state={state} />;
  if (design === 'digital-workspace') return <DigitalWorkspace state={state} />;
  return <ModernMinimal state={state} />;
}
