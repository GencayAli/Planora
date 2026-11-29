import type { SQLiteDatabase } from 'expo-sqlite';

import {
  validateStoredTask,
  validateTaskId,
  validateNewTaskId,
  validateTaskDueLocalDate,
} from '../domain/task-record';
import type { TaskRecord } from '../domain/task-record';
import type {
  ChangeTask,
  CreateTaskRecord,
  ReorderTaskRecords,
  TaskQuery,
  TaskRepository,
  TaskWriteResult,
  UpdateTaskRecord,
} from '../application/task-repository';
import { featureDatabase } from '../../../storage/feature-database';

type Coordinator = Pick<typeof featureDatabase, 'run'>;
type Row = {
  id: string;
  title: string;
  description: string;
  profile_key: TaskRecord['owner'];
  due_local_date: string | null;
  priority: TaskRecord['priority'];
  completed_at_utc_ms: number | null;
  sort_order: number;
  created_at_utc_ms: number;
  modified_at_utc_ms: number;
  revision: number;
  deleted_at_utc_ms: number | null;
};
const columns = `id, title, description, profile_key, due_local_date, priority,
  completed_at_utc_ms, sort_order, created_at_utc_ms, modified_at_utc_ms, revision, deleted_at_utc_ms`;
const ok = <T>(value: T): TaskWriteResult<T> => ({ kind: 'ok', value });

function task(row: Row): TaskRecord {
  return validateStoredTask({
    id: row.id,
    title: row.title,
    description: row.description,
    owner: row.profile_key,
    dueLocalDate: row.due_local_date,
    priority: row.priority,
    completedAtUtcMs: row.completed_at_utc_ms,
    sortOrder: row.sort_order,
    createdAtUtcMs: row.created_at_utc_ms,
    modifiedAtUtcMs: row.modified_at_utc_ms,
    revision: row.revision,
    deletedAtUtcMs: row.deleted_at_utc_ms,
  });
}
function timestamp(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid task timestamp');
}
function expectedRevision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER)
    throw new Error('Invalid task revision');
}
async function row(db: SQLiteDatabase, id: string): Promise<Row | null> {
  return db.getFirstAsync<Row>(`SELECT ${columns} FROM tasks_items WHERE id = ?`, id);
}
async function guarded(db: SQLiteDatabase, input: ChangeTask): Promise<TaskWriteResult<Row>> {
  const prior = await row(db, input.id);
  if (!prior) return { kind: 'missing' };
  if (prior.deleted_at_utc_ms !== null) return { kind: 'deleted' };
  if (prior.revision !== input.expectedRevision) return { kind: 'conflict' };
  return ok(prior);
}
function validateChange(input: ChangeTask): void {
  validateTaskId(input.id);
  expectedRevision(input.expectedRevision);
  timestamp(input.nowUtcMs);
}
function changedAt(prior: Row, nowUtcMs: number): number {
  return Math.max(nowUtcMs, prior.modified_at_utc_ms, prior.created_at_utc_ms);
}
function assertChanged(changes: number): void {
  if (changes !== 1) throw new Error('Task changed during write');
}

export class SqliteTaskRepository implements TaskRepository {
  constructor(private readonly coordinator: Coordinator = featureDatabase) {}

  getActive(id: string): Promise<TaskRecord | null> {
    validateTaskId(id);
    return this.coordinator.run(async (db) => {
      const found = await db.getFirstAsync<Row>(
        `SELECT ${columns} FROM tasks_items WHERE id = ? AND deleted_at_utc_ms IS NULL`,
        id,
      );
      return found ? task(found) : null;
    });
  }

  listActive(query: TaskQuery): Promise<TaskRecord[]> {
    if (
      !query ||
      !['work', 'personal', 'all'].includes(query.scope) ||
      !['today', 'planned', 'important', 'active', 'completed', 'all'].includes(query.view)
    )
      throw new Error('Invalid task query');
    if (query.view === 'today') {
      validateTaskDueLocalDate(query.todayLocalDate);
      if (!query.todayLocalDate) throw new Error('Invalid today date');
    }
    return this.coordinator.run(async (db) => {
      let sql = `SELECT ${columns} FROM tasks_items WHERE deleted_at_utc_ms IS NULL`;
      const parameters: (string | number)[] = [];
      if (query.scope !== 'all') {
        sql += ' AND profile_key = ?';
        parameters.push(query.scope);
      }
      if (query.view === 'completed') sql += ' AND completed_at_utc_ms IS NOT NULL';
      else if (query.view !== 'all') sql += ' AND completed_at_utc_ms IS NULL';
      if (query.view === 'today') {
        sql += ' AND due_local_date IS NOT NULL AND due_local_date <= ?';
        parameters.push(query.todayLocalDate!);
      } else if (query.view === 'planned') sql += ' AND due_local_date IS NOT NULL';
      else if (query.view === 'important') sql += ' AND priority = 2';
      sql += ' ORDER BY sort_order, id';
      return (await db.getAllAsync<Row>(sql, ...parameters)).map(task);
    });
  }

  create(input: CreateTaskRecord): Promise<TaskWriteResult<TaskRecord>> {
    validateNewTaskId(input.id);
    const candidate = validateStoredTask({
      ...input,
      sortOrder: 0,
      revision: 1,
      deletedAtUtcMs: null,
    });
    if (
      candidate.completedAtUtcMs !== null ||
      candidate.modifiedAtUtcMs !== candidate.createdAtUtcMs
    )
      throw new Error('Invalid new task state');
    return this.coordinator.run(async (db) => {
      let outcome: TaskWriteResult<TaskRecord> = { kind: 'conflict' };
      await db.withTransactionAsync(async () => {
        if (await row(db, candidate.id)) {
          outcome = { kind: 'duplicateId' };
          return;
        }
        const maximum = await db.getFirstAsync<{ value: number | null }>(
          'SELECT max(sort_order) AS value FROM tasks_items',
        );
        const sortOrder =
          maximum?.value === null || maximum?.value === undefined ? 0 : maximum.value + 1;
        if (!Number.isSafeInteger(sortOrder)) throw new Error('Task order exhausted');
        await db.runAsync(
          `INSERT INTO tasks_items (id, title, description, profile_key, due_local_date, priority,
           completed_at_utc_ms, sort_order, created_at_utc_ms, modified_at_utc_ms, revision, deleted_at_utc_ms)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, NULL)`,
          candidate.id,
          candidate.title,
          candidate.description,
          candidate.owner,
          candidate.dueLocalDate,
          candidate.priority,
          sortOrder,
          candidate.createdAtUtcMs,
          candidate.modifiedAtUtcMs,
        );
        outcome = ok({ ...candidate, sortOrder });
      });
      return outcome;
    });
  }

  update(input: UpdateTaskRecord): Promise<TaskWriteResult<TaskRecord>> {
    validateChange(input);
    if (!input.changes || typeof input.changes !== 'object' || Array.isArray(input.changes))
      throw new Error('Invalid task changes');
    for (const key of Object.keys(input.changes))
      if (!['title', 'description', 'owner', 'dueLocalDate', 'priority'].includes(key))
        throw new Error('Invalid task change');
    return this.coordinator.run(async (db) => {
      let outcome: TaskWriteResult<TaskRecord> = { kind: 'conflict' };
      await db.withTransactionAsync(async () => {
        const prior = await guarded(db, input);
        if (prior.kind !== 'ok') {
          outcome = prior;
          return;
        }
        const original = task(prior.value);
        const next = validateStoredTask({ ...original, ...input.changes });
        if (next.title !== next.title.trim()) throw new Error('Invalid task title');
        const changed =
          next.title !== original.title ||
          next.description !== original.description ||
          next.owner !== original.owner ||
          next.dueLocalDate !== original.dueLocalDate ||
          next.priority !== original.priority;
        if (!changed) {
          outcome = ok(original);
          return;
        }
        const modifiedAtUtcMs = changedAt(prior.value, input.nowUtcMs);
        assertChanged(
          (
            await db.runAsync(
              `UPDATE tasks_items SET title = ?, description = ?, profile_key = ?, due_local_date = ?,
           priority = ?, modified_at_utc_ms = ?, revision = revision + 1
           WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`,
              next.title,
              next.description,
              next.owner,
              next.dueLocalDate,
              next.priority,
              modifiedAtUtcMs,
              input.id,
              input.expectedRevision,
            )
          ).changes,
        );
        outcome = ok({ ...next, modifiedAtUtcMs, revision: original.revision + 1 });
      });
      return outcome;
    });
  }

  private completion(input: ChangeTask, complete: boolean): Promise<TaskWriteResult<TaskRecord>> {
    validateChange(input);
    return this.coordinator.run(async (db) => {
      let outcome: TaskWriteResult<TaskRecord> = { kind: 'conflict' };
      await db.withTransactionAsync(async () => {
        const prior = await guarded(db, input);
        if (prior.kind !== 'ok') {
          outcome = prior;
          return;
        }
        const original = task(prior.value);
        if ((original.completedAtUtcMs !== null) === complete) {
          outcome = ok(original);
          return;
        }
        const modifiedAtUtcMs = changedAt(prior.value, input.nowUtcMs);
        const completedAtUtcMs = complete ? modifiedAtUtcMs : null;
        assertChanged(
          (
            await db.runAsync(
              `UPDATE tasks_items SET completed_at_utc_ms = ?, modified_at_utc_ms = ?, revision = revision + 1
           WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`,
              completedAtUtcMs,
              modifiedAtUtcMs,
              input.id,
              input.expectedRevision,
            )
          ).changes,
        );
        outcome = ok({
          ...original,
          completedAtUtcMs,
          modifiedAtUtcMs,
          revision: original.revision + 1,
        });
      });
      return outcome;
    });
  }
  complete(input: ChangeTask) {
    return this.completion(input, true);
  }
  reopen(input: ChangeTask) {
    return this.completion(input, false);
  }

  markDeleted(input: ChangeTask): Promise<TaskWriteResult<void>> {
    validateChange(input);
    return this.coordinator.run(async (db) => {
      let outcome: TaskWriteResult<void> = { kind: 'conflict' };
      await db.withTransactionAsync(async () => {
        const prior = await guarded(db, input);
        if (prior.kind !== 'ok') {
          outcome = prior;
          return;
        }
        const at = changedAt(prior.value, input.nowUtcMs);
        assertChanged(
          (
            await db.runAsync(
              `UPDATE tasks_items SET deleted_at_utc_ms = ?, modified_at_utc_ms = ?, revision = revision + 1
           WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`,
              at,
              at,
              input.id,
              input.expectedRevision,
            )
          ).changes,
        );
        outcome = ok(undefined);
      });
      return outcome;
    });
  }

  reorder(input: ReorderTaskRecords): Promise<TaskWriteResult<void>> {
    timestamp(input.nowUtcMs);
    if (!Array.isArray(input.expectedIds) || !Array.isArray(input.orderedIds))
      throw new Error('Invalid task order');
    input.expectedIds.forEach(validateTaskId);
    input.orderedIds.forEach(validateTaskId);
    if (
      input.expectedIds.length !== input.orderedIds.length ||
      new Set(input.expectedIds).size !== input.expectedIds.length ||
      new Set(input.orderedIds).size !== input.orderedIds.length ||
      input.orderedIds.some((id) => !input.expectedIds.includes(id))
    )
      throw new Error('Invalid task order');
    return this.coordinator.run(async (db) => {
      let outcome: TaskWriteResult<void> = { kind: 'conflict' };
      await db.withTransactionAsync(async () => {
        const rows = await db.getAllAsync<Row>(
          `SELECT ${columns} FROM tasks_items WHERE deleted_at_utc_ms IS NULL ORDER BY sort_order, id`,
        );
        if (
          rows.length !== input.expectedIds.length ||
          rows.some((item, i) => item.id !== input.expectedIds[i])
        )
          return;
        if (input.orderedIds.every((id, i) => id === input.expectedIds[i])) {
          outcome = ok(undefined);
          return;
        }
        const byId = new Map(rows.map((item) => [item.id, item]));
        for (let i = 0; i < input.orderedIds.length; i++) {
          const prior = byId.get(input.orderedIds[i]!)!;
          const modified = changedAt(prior, input.nowUtcMs);
          assertChanged(
            (
              await db.runAsync(
                `UPDATE tasks_items SET sort_order = ?, modified_at_utc_ms = ?, revision = revision + 1
             WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`,
                i,
                modified,
                prior.id,
                prior.revision,
              )
            ).changes,
          );
        }
        outcome = ok(undefined);
      });
      return outcome;
    });
  }
}
