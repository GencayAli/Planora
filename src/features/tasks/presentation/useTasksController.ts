import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

import { createTasksApplication, type TasksDependencies } from '../application/tasks';
import type { TaskEdit, TaskScope } from '../application/task-repository';
import type { TaskOwner, TaskRecord } from '../domain/task-record';
import { taskDueLabelKind } from './task-due-label';
import type { DateSnapshot } from '../../../core/date-lifecycle';

export type TaskItem = TaskRecord & {
  detail: string;
  dueBucket: 'today' | 'upcoming' | 'other';
};
export type TaskStatusView = 'active' | 'completed' | 'all';

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes('Invalid task title')) return 'Enter a task title of 1–200 characters.';
  if (text.includes('Invalid task description')) return 'Description must be at most 1 MiB.';
  if (text.includes('Invalid task due date')) return 'Enter a valid date as YYYY-MM-DD.';
  return 'Task storage could not complete this request. Your draft is still here. Please retry.';
}
function outcome(kind: string): string {
  if (kind === 'conflict')
    return 'This task changed elsewhere. Review the latest task before retrying.';
  if (kind === 'duplicateId') return 'Could not create a unique task. Please retry.';
  return 'This task is no longer available. Refresh the list before retrying.';
}
function project(row: TaskRecord, today: string): TaskItem {
  const dueBucket =
    row.dueLocalDate === null ? 'other' : row.dueLocalDate <= today ? 'today' : 'upcoming';
  const dueKind = taskDueLabelKind(row, today);
  const due =
    dueKind === 'none'
      ? 'No due date'
      : dueKind === 'today'
        ? 'Today'
        : dueKind === 'overdue'
          ? `Overdue · ${row.dueLocalDate}`
          : row.dueLocalDate;
  return { ...row, dueBucket, detail: `${due} · ${row.owner === 'work' ? 'Work' : 'Personal'}` };
}

export function useTasksController(
  deps: TasksDependencies,
  dateSnapshot: DateSnapshot,
  screen: string,
  taskScope: TaskScope,
  setTaskScope: Dispatch<SetStateAction<TaskScope>>,
) {
  const app = useMemo(() => createTasksApplication(deps), [deps]);
  const [records, setRecords] = useState<TaskRecord[]>([]);
  const [taskStatusView, setTaskStatusView] = useState<TaskStatusView>('active');
  const [taskCreateOwner, setTaskCreateOwner] = useState<TaskOwner>('work');
  const [taskDraft, setTaskDraft] = useState('');
  const [taskEditorId, setTaskEditorId] = useState<string | null>(null);
  const [taskEditBase, setTaskEditBase] = useState<TaskRecord | null>(null);
  const [taskEditConflict, setTaskEditConflict] = useState(false);
  const [taskEditDraft, setTaskEditDraft] = useState('');
  const [taskDescriptionDraft, setTaskDescriptionDraft] = useState('');
  const [taskDueDraft, setTaskDueDraft] = useState('');
  const [taskPriorityDraft, setTaskPriorityDraft] = useState<0 | 1 | 2>(0);
  const [taskOwnerDraft, setTaskOwnerDraft] = useState<TaskOwner>('work');
  const [taskDeleteArmed, setTaskDeleteArmed] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [taskLoading, setTaskLoading] = useState(false);
  const [taskBusy, setTaskBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const today = dateSnapshot.localDate;
  const refresh = useCallback(() => setRefreshKey((value) => value + 1), []);

  useEffect(() => {
    if (screen !== 'tasks' && screen !== 'dashboard') return;
    let active = true;
    Promise.resolve()
      .then(() => {
        if (!active) return [];
        setTaskLoading(true);
        return app.listTasks('all', 'all');
      })
      .then(
        (rows) => {
          if (active) setRecords(rows);
        },
        (error) => {
          if (active) setTaskError(message(error));
        },
      )
      .finally(() => {
        if (active) setTaskLoading(false);
      });
    return () => {
      active = false;
    };
  }, [app, screen, refreshKey]);

  const scoped = records.filter((row) => taskScope === 'all' || row.owner === taskScope);
  const taskItems = scoped
    .filter(
      (row) =>
        taskStatusView === 'all' ||
        (taskStatusView === 'active'
          ? row.completedAtUtcMs === null
          : row.completedAtUtcMs !== null),
    )
    .map((row) => project(row, today));
  const todayTaskItems = scoped
    .filter(
      (row) =>
        row.completedAtUtcMs === null && row.dueLocalDate !== null && row.dueLocalDate <= today,
    )
    .map((row) => project(row, today));
  const taskOpenCount = scoped.filter((row) => row.completedAtUtcMs === null).length;
  const completedTaskIds = records
    .filter((row) => row.completedAtUtcMs !== null)
    .map((row) => row.id);

  const perform = async (
    write: () => Promise<{ kind: string }>,
    closeEditor = false,
    onConflict?: () => void,
  ) => {
    if (taskBusy) return;
    setTaskBusy(true);
    try {
      const result = await write();
      if (result.kind !== 'ok') {
        if (result.kind === 'conflict') onConflict?.();
        setTaskError(outcome(result.kind));
        refresh();
        return;
      }
      if (closeEditor) {
        setTaskEditorId(null);
        setTaskEditBase(null);
        setTaskEditConflict(false);
        setTaskEditDraft('');
        setTaskDeleteArmed(false);
      }
      setTaskError(null);
      refresh();
    } catch (error) {
      setTaskError(message(error));
    } finally {
      setTaskBusy(false);
    }
  };
  const current = (id: string) => records.find((row) => row.id === id);
  const toggleTask = (id: string) => {
    const row = current(id);
    if (!row) return;
    void perform(() =>
      row.completedAtUtcMs === null
        ? app.completeTask(id, row.revision)
        : app.reopenTask(id, row.revision),
    );
  };
  const addTaskFromInline = () => {
    if (!taskDraft.trim()) {
      setTaskError('Enter a task title of 1–200 characters.');
      return;
    }
    const owner = taskScope === 'all' ? taskCreateOwner : taskScope;
    void perform(async () => {
      const result = await app.createTask(taskDraft, owner, '', today);
      if (result.kind === 'ok') setTaskDraft('');
      return result;
    });
  };
  const startTaskEdit = (id: string) => {
    const row = current(id);
    if (!row) return;
    setTaskEditorId(id);
    setTaskEditBase(row);
    setTaskEditConflict(false);
    setTaskEditDraft(row.title);
    setTaskDeleteArmed(false);
    setTaskDescriptionDraft(row.description);
    setTaskDueDraft(row.dueLocalDate ?? '');
    setTaskPriorityDraft(row.priority);
    setTaskOwnerDraft(row.owner);
    setTaskError(null);
  };
  const cancelTaskEdit = () => {
    setTaskEditorId(null);
    setTaskEditBase(null);
    setTaskEditConflict(false);
    setTaskEditDraft('');
    setTaskDeleteArmed(false);
    setTaskError(null);
  };
  const saveTaskEdit = () => {
    const row = taskEditorId ? current(taskEditorId) : null;
    if (!row || !taskEditBase || taskEditConflict) return;
    const changes: TaskEdit = {};
    if (taskEditDraft !== taskEditBase.title) changes.title = taskEditDraft;
    if (taskDescriptionDraft !== taskEditBase.description)
      changes.description = taskDescriptionDraft;
    const due = taskDueDraft.trim() || null;
    if (due !== taskEditBase.dueLocalDate) changes.dueLocalDate = due;
    if (taskPriorityDraft !== taskEditBase.priority) changes.priority = taskPriorityDraft;
    if (taskOwnerDraft !== taskEditBase.owner) changes.owner = taskOwnerDraft;
    void perform(
      () => app.updateTask(row.id, row.revision, changes),
      true,
      () => setTaskEditConflict(true),
    );
  };
  const deleteTask = (id: string) => {
    const row = current(id);
    if (!row) return;
    void perform(
      () => app.deleteTask(id, row.revision),
      true,
      () => setTaskDeleteArmed(false),
    );
  };
  const moveTask = (id: string, direction: -1 | 1) => {
    const visible = taskItems.map((row) => row.id);
    const at = visible.indexOf(id),
      next = visible[at + direction];
    if (at < 0 || !next) return;
    const expected = records.map((row) => row.id);
    const ordered = [...expected];
    ordered.splice(ordered.indexOf(id), 1);
    ordered.splice(ordered.indexOf(next) + (direction > 0 ? 1 : 0), 0, id);
    void perform(() => app.reorderTasks(expected, ordered));
  };
  return {
    taskItems,
    todayTaskItems,
    taskOpenCount,
    completedTaskIds,
    taskScope,
    setTaskScope,
    taskStatusView,
    setTaskStatusView,
    taskCreateOwner,
    setTaskCreateOwner,
    taskDraft,
    setTaskDraft,
    taskEditorId,
    taskEditConflict,
    acknowledgeTaskConflict: () => {
      setTaskEditConflict(false);
      setTaskError(null);
    },
    taskEditDraft,
    setTaskEditDraft,
    taskDescriptionDraft,
    setTaskDescriptionDraft,
    taskDueDraft,
    setTaskDueDraft,
    taskPriorityDraft,
    setTaskPriorityDraft,
    taskOwnerDraft,
    setTaskOwnerDraft,
    taskDeleteArmed,
    setTaskDeleteArmed,
    taskError,
    taskLoading,
    taskBusy,
    refreshTasks: refresh,
    toggleTask,
    addTaskFromInline,
    startTaskEdit,
    cancelTaskEdit,
    saveTaskEdit,
    deleteTask,
    moveTask,
  };
}
