import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { createTasksApplication } from '../../src/features/tasks/application/tasks';
import { SqliteTaskRepository } from '../../src/features/tasks/infrastructure/sqlite-task-repository';
import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';
import { featureDatabase } from '../../src/storage/feature-database';

const taskA = '123e4567-e89b-42d3-a456-426614174091';
const taskB = '123e4567-e89b-42d3-a456-426614174092';
const calendarId = '123e4567-e89b-42d3-a456-426614174093';
const notebookId = '123e4567-e89b-42d3-a456-426614174094';
const repository = new SqliteTaskRepository();
let nextId = 0;
const app = createTasksApplication({
  repository,
  ids: { newId: () => [taskA, taskB][nextId++]! },
  clock: { nowUtcMs: () => Date.now() },
  localDate: { todayLocalDate: () => '2026-11-20' },
});

function accepted<T>(result: { kind: string; value?: T }): T {
  if (result.kind !== 'ok') throw new Error(`Task outcome ${result.kind}`);
  return result.value!;
}

async function seed() {
  await featureDatabase.run(async (db) => {
    await db.runAsync(
      `INSERT INTO calendar_appointments (id, title, profile_key, time_zone_id,
      start_local_date, start_local_time, start_offset_seconds, start_utc_ms,
      end_local_date, end_local_time, end_offset_seconds, end_utc_ms,
      created_at_utc_ms, modified_at_utc_ms, revision)
      VALUES (?, 'Synthetic Calendar', 'work', 'UTC', '2026-11-20', '09:00', 0, 100,
        '2026-11-20', '10:00', 0, 200, 50, 50, 1)`,
      calendarId,
    );
    await db.runAsync(
      `INSERT INTO notes_notebooks
      (id, title, position, created_at_utc_ms, modified_at_utc_ms, revision)
      VALUES (?, 'Synthetic Notes', 0, 100, 100, 1)`,
      notebookId,
    );
  });
  const a = accepted(await app.createTask(' Web A ', 'work', 'exact β', '2026-11-20', 2));
  const b = accepted(await app.createTask('Web B', 'personal'));
  accepted(await app.completeTask(b.id, 1));
  if ((await app.updateTask(a.id, 1, { title: 'Web A updated' })).kind !== 'ok')
    throw new Error('Web update failed');
  const conflict = await app.updateTask(a.id, 1, { title: 'Stale' });
  if (conflict.kind !== 'conflict') throw new Error('Web stale write accepted');
  return verify();
}

async function verify() {
  const all = await app.listTasks('all');
  const today = await app.listTasks('work', 'today');
  const completed = await app.listTasks('all', 'completed');
  const calendarAndNotes = await featureDatabase.run(async (db) => {
    const calendar = await db.getFirstAsync<{ title: string }>(
      'SELECT title FROM calendar_appointments WHERE id = ?',
      calendarId,
    );
    const notes = await db.getFirstAsync<{ title: string }>(
      'SELECT title FROM notes_notebooks WHERE id = ?',
      notebookId,
    );
    return { calendar: calendar?.title, notes: notes?.title };
  });
  if (
    all.length !== 2 ||
    all[0]?.id !== taskA ||
    all[1]?.id !== taskB ||
    !['Web A updated', 'Web A offline'].includes(all[0].title) ||
    today.length !== 1 ||
    completed.length !== 1 ||
    calendarAndNotes.calendar !== 'Synthetic Calendar' ||
    calendarAndNotes.notes !== 'Synthetic Notes'
  )
    throw new Error('Web repository readback changed');
  return {
    title: all[0].title,
    ids: all.map((item) => item.id),
    revisions: all.map((item) => item.revision),
    ...calendarAndNotes,
  };
}

async function offline() {
  const a = await app.getTask(taskA);
  if (!a) throw new Error('Missing offline task');
  accepted(await app.updateTask(taskA, a.revision, { title: 'Web A offline' }));
  return verify();
}

async function handoff() {
  const before = await verify();
  if (before.title !== 'Web A offline') throw new Error('Offline write missing after handoff');
  accepted(await app.reorderTasks([taskA, taskB], [taskB, taskA]));
  const ordered = await app.listTasks('all');
  if (ordered[0]?.id !== taskB || ordered[1]?.id !== taskA)
    throw new Error('Handoff reorder failed');
  return { ...before, order: ordered.map((item) => item.id) };
}

export default function TasksWebRepositoryProbe() {
  const { ready, design, selectDesign } = useDesignSelection();
  const [status, setStatus] = useState('RUNNING');
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const mode = new URLSearchParams(window.location.search).get('mode') ?? 'verify';
    (async () => {
      if (mode === 'seed') {
        await selectDesign('elegant-planner');
        return seed();
      }
      if (design !== 'elegant-planner') throw new Error('Settings preference changed');
      if (mode === 'offline') return offline();
      if (mode === 'handoff') return handoff();
      return verify();
    })().then(
      (result) => setStatus(`PASS ${JSON.stringify({ ...result, settings: 'elegant-planner' })}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, [ready, design, selectDesign]);
  return (
    <View>
      <Text testID="tasks-web-repository-result">{status}</Text>
    </View>
  );
}
