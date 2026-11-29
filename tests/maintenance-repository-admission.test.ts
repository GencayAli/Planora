import type { SQLiteDatabase } from 'expo-sqlite';

import { SqliteAppointmentRepository } from '../src/features/calendar/infrastructure/sqlite-appointment-repository';
import { SqliteNotesRepository } from '../src/features/notes/infrastructure/sqlite-notes-repository';
import { SqliteTaskRepository } from '../src/features/tasks/infrastructure/sqlite-task-repository';
import {
  createOperationEpoch,
  leaseFeatureRunner,
  StaleOperationError,
} from '../src/storage/operation-epoch';

const id = '123e4567-e89b-42d3-a456-426614174000';
const other = '123e4567-e89b-42d3-a456-426614174001';
const now = Date.UTC(2026, 10, 17, 8);
const appointment = {
  id,
  title: 'Synthetic appointment',
  description: null,
  profileKey: 'work' as const,
  timeZoneId: 'Europe/Berlin',
  start: {
    localDate: '2026-11-17',
    localTime: '09:00',
    offsetSeconds: 3600,
    instantUtcMs: now,
  },
  end: {
    localDate: '2026-11-17',
    localTime: '10:00',
    offsetSeconds: 3600,
    instantUtcMs: now + 3600000,
  },
  createdAtUtcMs: now,
  modifiedAtUtcMs: now,
  revision: 1,
  deletedAtUtcMs: null,
};
const task = {
  id,
  title: 'Synthetic task',
  description: '',
  owner: 'work' as const,
  dueLocalDate: null,
  priority: 0 as const,
  completedAtUtcMs: null,
  createdAtUtcMs: now,
  modifiedAtUtcMs: now,
};

it('rejects every route feature mutation at repository admission after its generation retires', async () => {
  let entered = 0;
  const epoch = createOperationEpoch();
  const lease = epoch.lease();
  const runner = leaseFeatureRunner(
    {
      run: async <T>(_operation: (db: SQLiteDatabase) => Promise<T>): Promise<T> => {
        entered++;
        throw new Error('Should not enter storage');
      },
    },
    lease,
  );
  const calendar = new SqliteAppointmentRepository(runner);
  const notes = new SqliteNotesRepository(runner);
  const tasks = new SqliteTaskRepository(runner);
  const change = { id, expectedRevision: 1, nowUtcMs: now };
  const order = { expectedIds: [id], orderedIds: [id], nowUtcMs: now };
  epoch.close();
  epoch.invalidate();
  epoch.open();

  const operations: [string, () => Promise<unknown>][] = [
    ['Calendar create', () => calendar.create(appointment)],
    ['Calendar update', () => calendar.update({ ...appointment, revision: 2 }, 1)],
    ['Calendar delete', () => calendar.markDeleted(id, 1, now)],
    ['Notes create', () => notes.createNotebook({ id, title: 'Book', nowUtcMs: now })],
    [
      'Notes section create',
      () =>
        notes.createSection({
          id: other,
          notebookId: id,
          title: 'Section',
          expectedNotebookRevision: 1,
          nowUtcMs: now,
        }),
    ],
    [
      'Notes page create',
      () =>
        notes.createPage({
          id: other,
          sectionId: id,
          title: 'Page',
          contentText: '',
          expectedSectionRevision: 1,
          nowUtcMs: now,
        }),
    ],
    ['Notes rename', () => notes.renameNotebook({ ...change, title: 'Renamed' })],
    ['Notes section rename', () => notes.renameSection({ ...change, title: 'Renamed' })],
    ['Notes page rename', () => notes.renamePage({ ...change, title: 'Renamed' })],
    ['Notes reorder', () => notes.reorderNotebooks(order)],
    [
      'Notes section reorder',
      () => notes.reorderSections({ ...order, parentId: other, expectedParentRevision: 1 }),
    ],
    [
      'Notes page reorder',
      () => notes.reorderPages({ ...order, parentId: other, expectedParentRevision: 1 }),
    ],
    ['Notes content', () => notes.updatePageContent({ ...change, contentText: 'Edited' })],
    ['Notes delete', () => notes.deleteNotebook(change)],
    ['Notes section delete', () => notes.deleteSection(change)],
    ['Notes page delete', () => notes.deletePage(change)],
    ['Tasks create', () => tasks.create(task)],
    ['Tasks update', () => tasks.update({ ...change, changes: { title: 'Edited' } })],
    ['Tasks complete', () => tasks.complete(change)],
    ['Tasks reopen', () => tasks.reopen(change)],
    ['Tasks delete', () => tasks.markDeleted(change)],
    ['Tasks reorder', () => tasks.reorder(order)],
  ];
  for (const [, operation] of operations)
    await expect(Promise.resolve().then(operation)).rejects.toThrow(StaleOperationError);
  expect(entered).toBe(0);
  expect(operations.map(([label]) => label)).toHaveLength(22);
});
