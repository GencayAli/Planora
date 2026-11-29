import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { openDatabaseAsync } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateCalendarDatabase } from '../../src/features/calendar/infrastructure/calendar-schema';
import { migrateNotesDatabase } from '../../src/features/notes/infrastructure/notes-schema';
import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';
import { FEATURE_DATABASE_NAME, featureDatabase } from '../../src/storage/feature-database';
import { migrateFeatureDatabase } from '../../src/storage/feature-database-schema';

const calendarId = '123e4567-e89b-42d3-a456-426614174010';
const notebookId = '123e4567-e89b-42d3-a456-426614174000';
const sectionId = '123e4567-e89b-42d3-a456-426614174001';
const pageId = '123e4567-e89b-42d3-a456-426614174002';

async function version(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? -1;
}

async function readBack(db: SQLiteDatabase) {
  const calendar = await db.getFirstAsync<{ title: string; revision: number }>(
    'SELECT title, revision FROM calendar_appointments WHERE id = ?',
    calendarId,
  );
  const notebook = await db.getFirstAsync<{ title: string }>(
    'SELECT title FROM notes_notebooks WHERE id = ?',
    notebookId,
  );
  const page = await db.getFirstAsync<{ title: string; content_text: string }>(
    'SELECT title, content_text FROM notes_pages WHERE id = ?',
    pageId,
  );
  const foreignKeyErrors = await db.getAllAsync('PRAGMA foreign_key_check');
  if (
    (await version(db)) !== 2 ||
    calendar?.title !== 'Synthetic Calendar preserved' ||
    calendar.revision !== 1 ||
    notebook?.title !== 'Synthetic Notebook' ||
    page?.title !== 'Synthetic Page' ||
    page.content_text !== 'One\n\nβ' ||
    foreignKeyErrors.length !== 0
  )
    throw new Error('Stored feature records changed');
  return { version: 2, calendar, notebook, page, foreignKeyErrors: 0 };
}

async function fresh() {
  return featureDatabase.run(async (db) => {
    if ((await version(db)) !== 2) throw new Error('Fresh migration did not reach version 2');
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'notes_%' ORDER BY name",
    );
    if (tables.length !== 3) throw new Error('Fresh Notes tables missing');
    await migrateFeatureDatabase(db);
    return { version: 2, tables: tables.map((row) => row.name) };
  });
}

async function upgrade() {
  // Only one feature-data connection is open during this probe. The normal singleton
  // remains unused until a later page load, after this test connection is closed.
  const db = await openDatabaseAsync(FEATURE_DATABASE_NAME);
  try {
    await db.execAsync('PRAGMA foreign_keys = ON');
    if ((await version(db)) !== 0) throw new Error('Disposable upgrade profile is not empty');
    await migrateCalendarDatabase(db);
    await db.runAsync(
      `INSERT INTO calendar_appointments
      (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
       start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
       end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        calendarId,
        'Synthetic Calendar preserved',
        'work',
        'UTC',
        '2026-11-18',
        '09:00',
        0,
        100,
        '2026-11-18',
        '10:00',
        0,
        200,
        50,
        50,
        1,
      ],
    );
    const before = await db.getFirstAsync(
      'SELECT * FROM calendar_appointments WHERE id = ?',
      calendarId,
    );
    const failing = {
      getFirstAsync: db.getFirstAsync.bind(db),
      getAllAsync: db.getAllAsync.bind(db),
      execAsync: async (sql: string) => {
        await db.execAsync(sql);
        if (sql.includes('CREATE TABLE notes_notebooks')) throw new Error('synthetic interruption');
      },
      withTransactionAsync: db.withTransactionAsync.bind(db),
    } as Parameters<typeof migrateNotesDatabase>[0];
    let interrupted = false;
    try {
      await migrateNotesDatabase(failing);
    } catch (error) {
      interrupted = String(error).includes('synthetic interruption');
    }
    const afterFailure = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE name LIKE 'notes_%' OR name LIKE 'idx_notes_%'",
    );
    if (!interrupted || (await version(db)) !== 1 || afterFailure.length !== 0)
      throw new Error('Version-2 rollback failed');
    const calendarAfterFailure = await db.getFirstAsync(
      'SELECT * FROM calendar_appointments WHERE id = ?',
      calendarId,
    );
    if (JSON.stringify(calendarAfterFailure) !== JSON.stringify(before))
      throw new Error('Rollback changed Calendar record');

    await migrateFeatureDatabase(db);
    if ((await version(db)) !== 2) throw new Error('Upgrade did not reach version 2');
    const calendarAfterUpgrade = await db.getFirstAsync(
      'SELECT * FROM calendar_appointments WHERE id = ?',
      calendarId,
    );
    if (JSON.stringify(calendarAfterUpgrade) !== JSON.stringify(before))
      throw new Error('Upgrade changed Calendar record');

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
      VALUES (?, ?, 'Synthetic Page', ?, 0, 100, 100, 1)`,
      pageId,
      sectionId,
      'One\n\nβ',
    );
    let foreignKeyRejected = false;
    try {
      await db.runAsync(
        `INSERT INTO notes_sections
        (id, notebook_id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES ('123e4567-e89b-42d3-a456-426614174003', ?, 'Orphan', 1, 100, 100, 1)`,
        '123e4567-e89b-42d3-a456-426614174004',
      );
    } catch {
      foreignKeyRejected = true;
    }
    if (!foreignKeyRejected) throw new Error('Foreign key was not enforced');
    let invalidTitleRejected = false;
    try {
      await db.runAsync(
        `INSERT INTO notes_notebooks
        (id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
        VALUES ('123e4567-e89b-42d3-a456-426614174005', ?, 1, 100, 100, 1)`,
        'x'.repeat(201),
      );
    } catch {
      invalidTitleRejected = true;
    }
    if (!invalidTitleRejected) throw new Error('Title limit was not enforced');
    await migrateFeatureDatabase(db);
    return {
      ...(await readBack(db)),
      rollback: true,
      calendarUnchanged: true,
      foreignKeyRejected,
      invalidTitleRejected,
      repeated: true,
    };
  } finally {
    await db.closeAsync();
  }
}

async function verify() {
  return featureDatabase.run(async (db) => {
    await migrateFeatureDatabase(db);
    return readBack(db);
  });
}

export default function NotesWebFoundationProbe() {
  const { ready, design, selectDesign } = useDesignSelection();
  const [status, setStatus] = useState('RUNNING');
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const mode = new URLSearchParams(window.location.search).get('mode') ?? 'verify';
    (async () => {
      if (mode === 'upgrade') {
        await selectDesign('elegant-planner');
        return { ...(await upgrade()), settings: 'elegant-planner' };
      }
      if (mode === 'fresh') return fresh();
      if (design !== 'elegant-planner') throw new Error('Settings preference changed');
      return { ...(await verify()), settings: design };
    })().then(
      (result) => setStatus(`PASS ${JSON.stringify(result)}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, [ready, design, selectDesign]);
  return (
    <View>
      <Text testID="notes-web-foundation-result">{status}</Text>
    </View>
  );
}
