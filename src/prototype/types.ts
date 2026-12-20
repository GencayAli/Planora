import type { useCalendarController } from '../features/calendar/presentation/useCalendarController';
import type { useNotesController } from '../features/notes/presentation/useNotesController';
import type { useTasksController } from '../features/tasks/presentation/useTasksController';
import type { LanguageId } from '../features/settings/domain/language';

export const SCREEN_IDS = ['dashboard', 'calendar', 'notes', 'tasks', 'settings'] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export const SCREEN_LABELS: Record<ScreenId, string> = {
  dashboard: 'Today',
  calendar: 'Calendar',
  notes: 'Notes',
  tasks: 'Tasks',
  settings: 'Settings',
};

export type EditorTool = 'text' | 'pen' | 'highlight' | 'eraser';
export type PaperStyle = 'blank' | 'lined' | 'grid';
export type { NoteStage, NoteCreation } from '../features/notes/presentation/useNotesController';
export type PrototypeNotebook = { title: string; detail: string; icon: string; color: string };
export type PrototypeTask = ReturnType<typeof useTasksController>['taskItems'][number];

export type PrototypeState = ReturnType<typeof useCalendarController> &
  ReturnType<typeof useNotesController> &
  ReturnType<typeof useTasksController> & {
    screen: ScreenId;
    setScreen: (screen: ScreenId) => void;
    openNotes: () => void;
    expanded: boolean;
    setExpanded: (expanded: boolean) => void;
    editorTool: EditorTool;
    setEditorTool: (tool: EditorTool) => void;
    toolsExpanded: boolean;
    setToolsExpanded: (expanded: boolean) => void;
    paperStyle: PaperStyle;
    setPaperStyle: (style: PaperStyle) => void;
    wide: boolean;
    tablet: boolean;
    language: LanguageId;
    todayMonthKey: string;
    t: (english: string) => string;
  };
