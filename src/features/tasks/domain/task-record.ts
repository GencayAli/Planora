export type TaskOwner = 'work' | 'personal';
export type TaskPriority = 0 | 1 | 2;

export type TaskRecord = {
  id: string;
  title: string;
  description: string;
  owner: TaskOwner;
  dueLocalDate: string | null;
  priority: TaskPriority;
  completedAtUtcMs: number | null;
  sortOrder: number;
  createdAtUtcMs: number;
  modifiedAtUtcMs: number;
  revision: number;
  deletedAtUtcMs: number | null;
};

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const maxDescriptionBytes = 1024 * 1024;

function validUnicode(value: string): boolean {
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) return false;
  }
  return true;
}

export function validateTaskId(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.includes('\0') ||
    !validUnicode(value)
  )
    throw new Error('Invalid task ID');
}

export function validateNewTaskId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !uuidV4.test(value)) throw new Error('Invalid new task ID');
}

export function normalizeTaskTitle(value: unknown): string {
  if (typeof value !== 'string' || value.includes('\0') || !validUnicode(value))
    throw new Error('Invalid task title');
  const title = value.trim();
  if ([...title].length < 1 || [...title].length > 200) throw new Error('Invalid task title');
  return title;
}

export function validateTaskDescription(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.includes('\0'))
    throw new Error('Invalid task description');
  let bytes = 0;
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) throw new Error('Invalid task description');
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    if (bytes > maxDescriptionBytes) throw new Error('Invalid task description');
  }
}

export function validateTaskDueLocalDate(value: unknown): asserts value is string | null {
  if (value === null) return;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('Invalid task due date');
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]!)
    throw new Error('Invalid task due date');
}

function safeTime(value: number | null): boolean {
  return value === null || (Number.isSafeInteger(value) && value >= 0);
}

export function validateStoredTask(value: TaskRecord): TaskRecord {
  validateTaskId(value.id);
  if (value.title !== normalizeTaskTitle(value.title)) throw new Error('Invalid stored task title');
  validateTaskDescription(value.description);
  if (value.owner !== 'work' && value.owner !== 'personal') throw new Error('Invalid task owner');
  validateTaskDueLocalDate(value.dueLocalDate);
  if (value.priority !== 0 && value.priority !== 1 && value.priority !== 2)
    throw new Error('Invalid task priority');
  if (!Number.isSafeInteger(value.sortOrder) || value.sortOrder < 0)
    throw new Error('Invalid task order');
  if (!safeTime(value.createdAtUtcMs) || value.createdAtUtcMs === null)
    throw new Error('Invalid task creation time');
  if (!safeTime(value.modifiedAtUtcMs) || value.modifiedAtUtcMs === null)
    throw new Error('Invalid task modification time');
  if (value.modifiedAtUtcMs < value.createdAtUtcMs)
    throw new Error('Invalid task modification time');
  if (!safeTime(value.completedAtUtcMs) || !safeTime(value.deletedAtUtcMs))
    throw new Error('Invalid task timestamp');
  if (value.completedAtUtcMs !== null && value.completedAtUtcMs < value.createdAtUtcMs)
    throw new Error('Invalid task completion time');
  if (value.deletedAtUtcMs !== null && value.deletedAtUtcMs < value.createdAtUtcMs)
    throw new Error('Invalid task deletion time');
  if (!Number.isSafeInteger(value.revision) || value.revision < 1)
    throw new Error('Invalid task revision');
  return value;
}
