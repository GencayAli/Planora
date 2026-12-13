import type { TaskRecord } from '../domain/task-record';

export type TaskDueLabelKind = 'none' | 'today' | 'overdue' | 'date';

export function taskDueLabelKind(
  task: Pick<TaskRecord, 'dueLocalDate' | 'completedAtUtcMs'>,
  todayLocalDate: string,
): TaskDueLabelKind {
  if (task.dueLocalDate === null) return 'none';
  if (task.completedAtUtcMs !== null) return 'date';
  if (task.dueLocalDate === todayLocalDate) return 'today';
  if (task.dueLocalDate < todayLocalDate) return 'overdue';
  return 'date';
}
