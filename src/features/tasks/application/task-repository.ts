import type { TaskOwner, TaskRecord } from '../domain/task-record';

export type TaskScope = TaskOwner | 'all';
export type TaskView = 'today' | 'planned' | 'important' | 'active' | 'completed' | 'all';
export type TaskQuery = { scope: TaskScope; view: TaskView; todayLocalDate?: string };
export type TaskWriteResult<T> =
  { kind: 'ok'; value: T } | { kind: 'missing' | 'deleted' | 'conflict' | 'duplicateId' };

export type CreateTaskRecord = Omit<TaskRecord, 'sortOrder' | 'revision' | 'deletedAtUtcMs'>;
export type TaskEdit = Partial<
  Pick<TaskRecord, 'title' | 'description' | 'owner' | 'dueLocalDate' | 'priority'>
>;
export type ChangeTask = { id: string; expectedRevision: number; nowUtcMs: number };
export type UpdateTaskRecord = ChangeTask & { changes: TaskEdit };
export type ReorderTaskRecords = {
  expectedIds: readonly string[];
  orderedIds: readonly string[];
  nowUtcMs: number;
};

export interface TaskRepository {
  getActive(id: string): Promise<TaskRecord | null>;
  listActive(query: TaskQuery): Promise<TaskRecord[]>;
  create(input: CreateTaskRecord): Promise<TaskWriteResult<TaskRecord>>;
  update(input: UpdateTaskRecord): Promise<TaskWriteResult<TaskRecord>>;
  complete(input: ChangeTask): Promise<TaskWriteResult<TaskRecord>>;
  reopen(input: ChangeTask): Promise<TaskWriteResult<TaskRecord>>;
  markDeleted(input: ChangeTask): Promise<TaskWriteResult<void>>;
  reorder(input: ReorderTaskRecords): Promise<TaskWriteResult<void>>;
}
