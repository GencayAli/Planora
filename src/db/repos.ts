import { getDb } from './database';
import { newId } from '../core/ids';
import type {
  CalEvent,
  DesignId,
  Lang,
  Page,
  PageTemplate,
  ProfileKind,
  ProfileScope,
  Task,
  TrashItem,
} from '../core/types';

type Kind = TrashItem['kind'];
const TABLE: Record<Kind, { table: string; label: string }> = {
  event: { table: 'events', label: 'title' },
  task: { table: 'tasks', label: 'title' },
  notebook: { table: 'notebooks', label: 'name' },
  section: { table: 'sections', label: 'name' },
  page: { table: 'pages', label: 'title' },
};

// ---------- Ayarlar ----------
export interface Settings {
  design: DesignId;
  lang: Lang;
  scope: ProfileScope;
}
const DEFAULT_SETTINGS: Settings = { design: 'minimal', lang: 'en', scope: 'all' };

export async function loadSettings(deviceLang: Lang): Promise<Settings> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM settings',
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const design = map.get('design');
  const lang = map.get('lang');
  const scope = map.get('scope');
  return {
    design:
      design === 'elegant' || design === 'workspace' || design === 'minimal'
        ? design
        : DEFAULT_SETTINGS.design,
    lang: lang === 'de' || lang === 'en' || lang === 'tr' ? lang : deviceLang,
    scope:
      scope === 'work' || scope === 'personal' || scope === 'all' ? scope : DEFAULT_SETTINGS.scope,
  };
}

export async function saveSetting(key: keyof Settings, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

// ---------- Ortak ----------
function scopeClause(scope: ProfileScope, col = 'profile'): { sql: string; args: string[] } {
  return scope === 'all' ? { sql: '', args: [] } : { sql: ` AND ${col} = ?`, args: [scope] };
}

export async function softDelete(kind: Kind, id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE ${TABLE[kind].table} SET deleted_at = ? WHERE id = ?`, Date.now(), id);
}

export async function restore(kind: Kind, id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE ${TABLE[kind].table} SET deleted_at = NULL WHERE id = ?`, id);
}

export async function listTrash(): Promise<TrashItem[]> {
  const db = await getDb();
  const out: TrashItem[] = [];
  for (const kind of Object.keys(TABLE) as Kind[]) {
    const { table, label } = TABLE[kind];
    const rows = await db.getAllAsync<{ id: string; label: string; deleted_at: number }>(
      `SELECT id, ${label} AS label, deleted_at FROM ${table} WHERE deleted_at IS NOT NULL`,
    );
    for (const r of rows) out.push({ kind, id: r.id, label: r.label, deletedAt: r.deleted_at });
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt);
}

// ---------- Etkinlikler ----------
interface EventRow {
  id: string;
  profile: ProfileKind;
  title: string;
  day: string;
  all_day: number;
  start_min: number | null;
  end_min: number | null;
  description: string;
  location: string;
  reminder_min: number | null;
  category: string;
  color: string;
  page_id: string | null;
}
const mapEvent = (r: EventRow): CalEvent => ({
  id: r.id,
  profile: r.profile,
  title: r.title,
  day: r.day,
  allDay: r.all_day === 1,
  startMin: r.start_min,
  endMin: r.end_min,
  description: r.description,
  location: r.location,
  reminderMin: r.reminder_min,
  category: r.category,
  color: r.color,
  pageId: r.page_id,
});

export async function listEvents(
  from: string,
  to: string,
  scope: ProfileScope,
): Promise<CalEvent[]> {
  const db = await getDb();
  const s = scopeClause(scope);
  const rows = await db.getAllAsync<EventRow>(
    `SELECT * FROM events WHERE deleted_at IS NULL AND day >= ? AND day <= ?${s.sql}
     ORDER BY day, all_day DESC, start_min`,
    from,
    to,
    ...s.args,
  );
  return rows.map(mapEvent);
}

export async function saveEvent(e: Omit<CalEvent, 'id'> & { id?: string }): Promise<string> {
  const db = await getDb();
  const id = e.id ?? newId();
  await db.runAsync(
    `INSERT INTO events (id, profile, title, day, all_day, start_min, end_min, description, location,
       reminder_min, category, color, page_id, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET profile=excluded.profile, title=excluded.title, day=excluded.day,
       all_day=excluded.all_day, start_min=excluded.start_min, end_min=excluded.end_min,
       description=excluded.description, location=excluded.location, reminder_min=excluded.reminder_min,
       category=excluded.category, color=excluded.color, page_id=excluded.page_id`,
    id,
    e.profile,
    e.title,
    e.day,
    e.allDay ? 1 : 0,
    e.startMin,
    e.endMin,
    e.description,
    e.location,
    e.reminderMin,
    e.category,
    e.color,
    e.pageId,
    Date.now(),
  );
  return id;
}

// ---------- Görevler ----------
interface TaskRow {
  id: string;
  profile: ProfileKind;
  title: string;
  description: string;
  due_day: string | null;
  priority: 0 | 1 | 2;
  done_at: number | null;
}
const mapTask = (r: TaskRow): Task => ({
  id: r.id,
  profile: r.profile,
  title: r.title,
  description: r.description,
  dueDay: r.due_day,
  priority: r.priority,
  doneAt: r.done_at,
});

export async function listTasks(scope: ProfileScope): Promise<Task[]> {
  const db = await getDb();
  const s = scopeClause(scope);
  const rows = await db.getAllAsync<TaskRow>(
    `SELECT * FROM tasks WHERE deleted_at IS NULL${s.sql} ORDER BY done_at IS NOT NULL, priority DESC, due_day IS NULL, due_day, created_at`,
    ...s.args,
  );
  return rows.map(mapTask);
}

export async function saveTask(t: Omit<Task, 'id'> & { id?: string }): Promise<string> {
  const db = await getDb();
  const id = t.id ?? newId();
  await db.runAsync(
    `INSERT INTO tasks (id, profile, title, description, due_day, priority, done_at, created_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET profile=excluded.profile, title=excluded.title,
       description=excluded.description, due_day=excluded.due_day, priority=excluded.priority,
       done_at=excluded.done_at`,
    id,
    t.profile,
    t.title,
    t.description,
    t.dueDay,
    t.priority,
    t.doneAt,
    Date.now(),
  );
  return id;
}

export async function setTaskDone(id: string, done: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE tasks SET done_at = ? WHERE id = ?', done ? Date.now() : null, id);
}

interface PageRow {
  id: string;
  section_id: string;
  title: string;
  template: PageTemplate;
  body: string;
  updated_at: number;
  opened_at: number | null;
}
const mapPage = (r: PageRow): Page => ({
  id: r.id,
  sectionId: r.section_id,
  title: r.title,
  template: r.template,
  body: r.body,
  updatedAt: r.updated_at,
  openedAt: r.opened_at,
});

export async function recentPages(scope: ProfileScope, limit: number): Promise<Page[]> {
  const db = await getDb();
  const s = scopeClause(scope, 'n.profile');
  const rows = await db.getAllAsync<PageRow>(
    `SELECT p.* FROM pages p JOIN sections s ON s.id = p.section_id JOIN notebooks n ON n.id = s.notebook_id
     WHERE p.opened_at IS NOT NULL AND p.deleted_at IS NULL AND s.deleted_at IS NULL AND n.deleted_at IS NULL${s.sql}
     ORDER BY p.opened_at DESC LIMIT ?`,
    ...s.args,
    limit,
  );
  return rows.map(mapPage);
}

// ---------- Serbest anahtar/değer (ör. Dashboard widget düzeni) ----------
export async function getRaw(key: string): Promise<string | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?',
    key,
  );
  return r ? r.value : null;
}

export async function setRaw(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}
