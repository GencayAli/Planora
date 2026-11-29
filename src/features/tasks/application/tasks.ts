import {
  normalizeTaskTitle,
  validateNewTaskId,
  validateTaskDescription,
  validateTaskDueLocalDate,
  validateTaskId,
} from '../domain/task-record';
import type { TaskOwner, TaskPriority, TaskRecord } from '../domain/task-record';
import type { TaskEdit, TaskQuery, TaskRepository, TaskScope, TaskView } from './task-repository';

export type TasksDependencies = {
  repository: TaskRepository;
  ids: { newId(): string };
  clock: { nowUtcMs(): number };
  localDate: { todayLocalDate(): string };
};

export function validateTaskOwner(value: unknown): asserts value is TaskOwner {
  if (value !== 'work' && value !== 'personal') throw new Error('Invalid task owner');
}
export function validateTaskPriority(value: unknown): asserts value is TaskPriority {
  if (value !== 0 && value !== 1 && value !== 2) throw new Error('Invalid task priority');
}
function revision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER)
    throw new Error('Invalid task revision');
}
function now(deps: TasksDependencies): number {
  const value = deps.clock.nowUtcMs();
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid task clock');
  return value;
}
function edit(changes: TaskEdit): TaskEdit {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes))
    throw new Error('Invalid task changes');
  for (const key of Object.keys(changes)) {
    if (!['title', 'description', 'owner', 'dueLocalDate', 'priority'].includes(key))
      throw new Error('Invalid task change');
  }
  const result: TaskEdit = { ...changes };
  if (result.title !== undefined) result.title = normalizeTaskTitle(result.title);
  if (result.description !== undefined) validateTaskDescription(result.description);
  if (result.owner !== undefined) validateTaskOwner(result.owner);
  if (result.dueLocalDate !== undefined) validateTaskDueLocalDate(result.dueLocalDate);
  if (result.priority !== undefined) validateTaskPriority(result.priority);
  return result;
}
function order(expectedIds: readonly string[], orderedIds: readonly string[]): void {
  if (!Array.isArray(expectedIds) || !Array.isArray(orderedIds))
    throw new Error('Invalid task order');
  expectedIds.forEach(validateTaskId);
  orderedIds.forEach(validateTaskId);
  if (
    expectedIds.length !== orderedIds.length ||
    new Set(expectedIds).size !== expectedIds.length ||
    new Set(orderedIds).size !== orderedIds.length ||
    orderedIds.some((id) => !expectedIds.includes(id))
  )
    throw new Error('Invalid task order');
}

/** Platform-free Phase 4C use cases; composition is deferred until Tasks UI approval. */
export function createTasksApplication(deps: TasksDependencies) {
  const repository = deps.repository;
  return {
    createTask(
      title: string,
      owner: TaskOwner,
      description = '',
      dueLocalDate: string | null = null,
      priority: TaskPriority = 0,
    ) {
      const normalized = normalizeTaskTitle(title);
      validateTaskOwner(owner);
      validateTaskDescription(description);
      validateTaskDueLocalDate(dueLocalDate);
      validateTaskPriority(priority);
      const id = deps.ids.newId();
      validateNewTaskId(id);
      const timestamp = now(deps);
      return repository.create({
        id,
        title: normalized,
        description,
        owner,
        dueLocalDate,
        priority,
        completedAtUtcMs: null,
        createdAtUtcMs: timestamp,
        modifiedAtUtcMs: timestamp,
      });
    },
    getTask(id: string): Promise<TaskRecord | null> {
      validateTaskId(id);
      return repository.getActive(id);
    },
    listTasks(scope: TaskScope, view: TaskView = 'all'): Promise<TaskRecord[]> {
      if (!['work', 'personal', 'all'].includes(scope)) throw new Error('Invalid task scope');
      if (!['today', 'planned', 'important', 'active', 'completed', 'all'].includes(view))
        throw new Error('Invalid task view');
      const query: TaskQuery = { scope, view };
      if (view === 'today') {
        query.todayLocalDate = deps.localDate.todayLocalDate();
        validateTaskDueLocalDate(query.todayLocalDate);
        if (query.todayLocalDate === null) throw new Error('Invalid today date');
      }
      return repository.listActive(query);
    },
    updateTask(id: string, expectedRevision: number, changes: TaskEdit) {
      validateTaskId(id);
      revision(expectedRevision);
      return repository.update({
        id,
        expectedRevision,
        changes: edit(changes),
        nowUtcMs: now(deps),
      });
    },
    completeTask(id: string, expectedRevision: number) {
      validateTaskId(id);
      revision(expectedRevision);
      return repository.complete({ id, expectedRevision, nowUtcMs: now(deps) });
    },
    reopenTask(id: string, expectedRevision: number) {
      validateTaskId(id);
      revision(expectedRevision);
      return repository.reopen({ id, expectedRevision, nowUtcMs: now(deps) });
    },
    deleteTask(id: string, expectedRevision: number) {
      validateTaskId(id);
      revision(expectedRevision);
      return repository.markDeleted({ id, expectedRevision, nowUtcMs: now(deps) });
    },
    reorderTasks(expectedIds: readonly string[], orderedIds: readonly string[]) {
      order(expectedIds, orderedIds);
      return repository.reorder({ expectedIds, orderedIds, nowUtcMs: now(deps) });
    },
  };
}
