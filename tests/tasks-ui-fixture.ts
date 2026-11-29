import type { TasksDependencies } from '../src/features/tasks/application/tasks';
import type {
  TaskRepository,
  TaskWriteResult,
  TaskQuery,
} from '../src/features/tasks/application/task-repository';
import type { TaskRecord } from '../src/features/tasks/domain/task-record';

export function syntheticTasks(): { deps: TasksDependencies; repository: TaskRepository } {
  const today = new Date();
  const localDate = `${String(today.getFullYear()).padStart(4, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const tomorrowDate = `${String(tomorrow.getFullYear()).padStart(4, '0')}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  const initial = [
    ['t1', 'Review the weekly plan', 'work', localDate, 2],
    ['t2', 'Send the workshop notes', 'work', localDate, 0],
    ['t3', 'Pick up groceries', 'personal', localDate, 0],
    ['t4', 'Plan a weekend walk', 'personal', tomorrowDate, 0],
  ] as const;
  const rows = new Map<string, TaskRecord>(
    initial.map(([id, title, owner, dueLocalDate, priority], index) => [
      id,
      {
        id,
        title,
        owner,
        dueLocalDate,
        priority,
        description: '',
        completedAtUtcMs: null,
        sortOrder: index,
        createdAtUtcMs: 100,
        modifiedAtUtcMs: 100,
        revision: 1,
        deletedAtUtcMs: null,
      },
    ]),
  );
  const result = <T>(value: T): TaskWriteResult<T> => ({ kind: 'ok', value });
  const sorted = () =>
    [...rows.values()]
      .filter((row) => row.deletedAtUtcMs === null)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const get = (id: string, revision: number): TaskWriteResult<TaskRecord> => {
    const row = rows.get(id);
    if (!row) return { kind: 'missing' };
    if (row.deletedAtUtcMs !== null) return { kind: 'deleted' };
    if (row.revision !== revision) return { kind: 'conflict' };
    return result(row);
  };
  const repository: TaskRepository = {
    getActive: async (id) => (rows.get(id)?.deletedAtUtcMs === null ? rows.get(id)! : null),
    listActive: async (query: TaskQuery) =>
      sorted().filter(
        (row) =>
          (query.scope === 'all' || row.owner === query.scope) &&
          (query.view === 'all' ||
            (query.view === 'completed' && row.completedAtUtcMs !== null) ||
            (query.view === 'active' && row.completedAtUtcMs === null) ||
            (query.view === 'today' &&
              row.completedAtUtcMs === null &&
              !!row.dueLocalDate &&
              row.dueLocalDate <= query.todayLocalDate!) ||
            (query.view === 'planned' &&
              row.completedAtUtcMs === null &&
              row.dueLocalDate !== null) ||
            (query.view === 'important' && row.completedAtUtcMs === null && row.priority === 2)),
      ),
    create: async (input) => {
      if (rows.has(input.id)) return { kind: 'duplicateId' };
      const row: TaskRecord = { ...input, sortOrder: rows.size, revision: 1, deletedAtUtcMs: null };
      rows.set(row.id, row);
      return result(row);
    },
    update: async (input) => {
      const prior = get(input.id, input.expectedRevision);
      if (prior.kind !== 'ok') return prior;
      const row = {
        ...prior.value,
        ...input.changes,
        revision: prior.value.revision + 1,
        modifiedAtUtcMs: input.nowUtcMs,
      };
      rows.set(row.id, row);
      return result(row);
    },
    complete: async (input) => {
      const prior = get(input.id, input.expectedRevision);
      if (prior.kind !== 'ok') return prior;
      const row = {
        ...prior.value,
        completedAtUtcMs: input.nowUtcMs,
        revision: prior.value.revision + 1,
        modifiedAtUtcMs: input.nowUtcMs,
      };
      rows.set(row.id, row);
      return result(row);
    },
    reopen: async (input) => {
      const prior = get(input.id, input.expectedRevision);
      if (prior.kind !== 'ok') return prior;
      const row = {
        ...prior.value,
        completedAtUtcMs: null,
        revision: prior.value.revision + 1,
        modifiedAtUtcMs: input.nowUtcMs,
      };
      rows.set(row.id, row);
      return result(row);
    },
    markDeleted: async (input) => {
      const prior = get(input.id, input.expectedRevision);
      if (prior.kind !== 'ok') return prior;
      rows.set(input.id, {
        ...prior.value,
        deletedAtUtcMs: input.nowUtcMs,
        modifiedAtUtcMs: input.nowUtcMs,
        revision: prior.value.revision + 1,
      });
      return result(undefined);
    },
    reorder: async (input) => {
      const current = sorted().map((row) => row.id);
      if (current.join('|') !== input.expectedIds.join('|')) return { kind: 'conflict' };
      input.orderedIds.forEach((id, sortOrder) => {
        const row = rows.get(id)!;
        rows.set(id, {
          ...row,
          sortOrder,
          revision: row.revision + 1,
          modifiedAtUtcMs: input.nowUtcMs,
        });
      });
      return result(undefined);
    },
  };
  let next = 0;
  return {
    repository,
    deps: {
      repository,
      ids: { newId: () => `123e4567-e89b-42d3-a456-${String(++next).padStart(12, '0')}` },
      clock: { nowUtcMs: () => Date.now() },
      localDate: { todayLocalDate: () => localDate },
    },
  };
}
