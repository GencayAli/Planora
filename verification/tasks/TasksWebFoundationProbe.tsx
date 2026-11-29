import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { openDatabaseAsync } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateCalendarDatabase } from '../../src/features/calendar/infrastructure/calendar-schema';
import { migrateNotesDatabase } from '../../src/features/notes/infrastructure/notes-schema';
import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';
import { FEATURE_DATABASE_NAME, featureDatabase } from '../../src/storage/feature-database';
import { migrateFeatureDatabase } from '../../src/storage/feature-database-schema';

const calendarId = '123e4567-e89b-42d3-a456-426614174080';
const notebookId = '123e4567-e89b-42d3-a456-426614174081';
const sectionId = '123e4567-e89b-42d3-a456-426614174082';
const pageId = '123e4567-e89b-42d3-a456-426614174083';
const taskId = 'legacy-synthetic-task';

async function version(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? -1;
}

async function readBack(db: SQLiteDatabase) {
  const tables = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const task = await db.getFirstAsync<{ title: string; description: string; sort_order: number }>(
    'SELECT title, description, sort_order FROM tasks_items WHERE id = ?',
    taskId,
  );
  const calendar = await db.getFirstAsync<{ title: string }>(
    'SELECT title FROM calendar_appointments WHERE id = ?',
    calendarId,
  );
  const note = await db.getFirstAsync<{ content_text: string }>(
    'SELECT content_text FROM notes_pages WHERE id = ?',
    pageId,
  );
  if ((await version(db)) !== 3) throw new Error('Tasks version 3 unavailable');
  if (tables.length !== 16) throw new Error(`Unexpected feature catalog: ${tables.length}`);
  if (task?.title !== 'Synthetic Task' || task.description !== 'β exact' || task.sort_order !== 7)
    throw new Error('Synthetic Task changed');
  if (calendar?.title !== 'Synthetic Calendar' || note?.content_text !== 'Synthetic Notes β')
    throw new Error('Calendar or Notes changed');
  if ((await db.getAllAsync('PRAGMA foreign_key_check')).length !== 0)
    throw new Error('Foreign key integrity failed');
  return {
    version: 3,
    objects: tables.length,
    task: task.title,
    calendar: calendar.title,
    note: note.content_text,
  };
}

async function seedVersionTwo(db: SQLiteDatabase) {
  if ((await version(db)) !== 0) throw new Error('Disposable upgrade profile is not empty');
  await db.execAsync('PRAGMA foreign_keys = ON');
  await migrateCalendarDatabase(db);
  await migrateNotesDatabase(db);
  await db.runAsync(
    `INSERT INTO calendar_appointments
      (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
       start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
       end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
     VALUES (?, 'Synthetic Calendar', 'work', 'UTC', '2026-11-20', '09:00', 0, 100,
       '2026-11-20', '10:00', 0, 200, 50, 50, 1)`,
    calendarId,
  );
  await db.runAsync(
    `INSERT INTO notes_notebooks
      (id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
     VALUES (?, 'Synthetic Notebook', 0, 100, 100, 1)`,
    notebookId,
  );
  await db.runAsync(
    `INSERT INTO notes_sections
      (id, notebook_id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
     VALUES (?, ?, 'Synthetic Section', 0, 100, 100, 1)`,
    sectionId,
    notebookId,
  );
  await db.runAsync(
    `INSERT INTO notes_pages
      (id, section_id, title, content_text, position, created_at_utc_ms, modified_at_utc_ms, revision)
     VALUES (?, ?, 'Synthetic Page', 'Synthetic Notes β', 0, 100, 100, 1)`,
    pageId,
    sectionId,
  );
}

async function seedTask(db: SQLiteDatabase) {
  await db.runAsync(
    `INSERT INTO tasks_items
      (id, title, description, profile_key, due_local_date, priority, sort_order,
       created_at_utc_ms, modified_at_utc_ms, revision)
     VALUES (?, 'Synthetic Task', 'β exact', 'personal', '2024-02-29', 2, 7, 100, 100, 1)`,
    taskId,
  );
  let rejected = false;
  try {
    await db.runAsync(
      `UPDATE tasks_items SET description = ? WHERE id = ?`,
      'é'.repeat(524289),
      taskId,
    );
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error('UTF-8 byte constraint did not reject oversized description');
}

async function fresh() {
  return featureDatabase.run(async (db) => {
    if ((await version(db)) !== 3) throw new Error('Fresh migration failed');
    const names = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
    );
    if (names.length !== 16) throw new Error('Fresh catalog mismatch');
    await migrateFeatureDatabase(db);
    return { version: 3, objects: names.length, repeated: true };
  });
}

async function upgrade() {
  const db = await openDatabaseAsync(FEATURE_DATABASE_NAME);
  try {
    await seedVersionTwo(db);
  } finally {
    await db.closeAsync();
  }
  return featureDatabase.run(async (shared) => {
    await seedTask(shared);
    await migrateFeatureDatabase(shared);
    return { ...(await readBack(shared)), repeated: true };
  });
}

async function verify() {
  return featureDatabase.run(async (db) => {
    await migrateFeatureDatabase(db);
    return readBack(db);
  });
}

export default function TasksWebFoundationProbe() {
  const { ready, design, selectDesign } = useDesignSelection();
  const [status, setStatus] = useState('RUNNING');
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const mode = new URLSearchParams(window.location.search).get('mode') ?? 'verify';
    (async () => {
      if (mode === 'fresh') return fresh();
      if (mode === 'upgrade') {
        await selectDesign('elegant-planner');
        return { ...(await upgrade()), settings: 'elegant-planner' };
      }
      if (design !== 'elegant-planner') throw new Error('Settings preference changed');
      return { ...(await verify()), settings: design };
    })().then(
      (result) => setStatus(`PASS ${JSON.stringify(result)}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, [ready, design, selectDesign]);
  return (
    <View>
      <Text testID="tasks-web-foundation-result">{status}</Text>
    </View>
  );
}
