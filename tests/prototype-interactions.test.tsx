import { fireEvent, render as nativeRender, waitFor } from '@testing-library/react-native';

import type { DesignPreferenceRepository } from '../src/features/settings/application/design-preferences';
import { DesignProvider } from '../src/features/settings/presentation/DesignProvider';
import { LanguageProvider } from '../src/features/settings/presentation/LanguageProvider';
import type { Appointment } from '../src/features/calendar/domain/appointment';
import type { AppointmentRepository } from '../src/features/calendar/application/appointment-repository';
import type { CalendarDependencies } from '../src/features/calendar/presentation/useCalendarController';
import { IntlTimeZoneResolver } from '../src/features/calendar/infrastructure/intl-time-zone-resolver';
import { CreateAppointment } from '../src/features/calendar/application/appointments';
import { PrototypeApp } from '../src/prototype/PrototypeApp';
import { displayIsoDate, sampleDateIso } from '../src/prototype/data';
import { syntheticNotes } from './notes-ui-fixture';
import { syntheticTasks } from './tasks-ui-fixture';
import { createNotesApplication } from '../src/features/notes/application/notes';
import { taskDueLabelKind } from '../src/features/tasks/presentation/task-due-label';
import { formatCount, translateUi } from '../src/prototype/i18n';

const designs = ['modern-minimal', 'elegant-planner', 'digital-workspace'] as const;
const render = (element: React.ReactElement) =>
  nativeRender(
    <LanguageProvider repository={{ read: async () => 'en', write: async () => undefined }}>
      {element}
    </LanguageProvider>,
  );

const languages = ['en', 'de', 'tr'] as const;

it('distinguishes current overdue status from a completed task date for past, current, and future dates', () => {
  const today = '2026-12-06';
  for (const [dueLocalDate, activeKind] of [
    ['2026-12-05', 'overdue'],
    [today, 'today'],
    ['2026-12-07', 'date'],
  ] as const) {
    const task = { dueLocalDate, completedAtUtcMs: null as number | null };
    expect(taskDueLabelKind(task, today)).toBe(activeKind);
    task.completedAtUtcMs = 123;
    expect(taskDueLabelKind(task, today)).toBe('date');
    task.completedAtUtcMs = null;
    expect(taskDueLabelKind(task, today)).toBe(activeKind);
    expect(task.dueLocalDate).toBe(dueLocalDate);
  }
  expect(taskDueLabelKind({ dueLocalDate: null, completedAtUtcMs: null }, today)).toBe('none');
});

describe.each(
  designs.flatMap((design) => languages.map((language) => [design, language] as const)),
)('%s / %s targeted acceptance', (design, language) => {
  const createView = (tasks = syntheticTasks(), calendar = syntheticCalendar()) =>
    nativeRender(
      <LanguageProvider repository={{ read: async () => language, write: async () => undefined }}>
        <DesignProvider repository={{ read: async () => design, write: async () => undefined }}>
          <PrototypeApp
            initialScreen="tasks"
            tasksDependencies={tasks.deps}
            calendarDependencies={calendar}
            notesDependencies={syntheticNotes().deps}
          />
        </DesignProvider>
      </LanguageProvider>,
    );

  it('keeps task filter radio state and visible selection aligned', async () => {
    const view = await createView();
    await waitFor(() => expect(view.getByTestId('task-filter-all')).toBeTruthy());
    const checked = (prefix: string, values: readonly string[]) =>
      values.filter(
        (value) => view.getByTestId(`${prefix}-${value}`).props.accessibilityState.checked,
      );
    expect(checked('task-filter', ['all', 'work', 'personal'])).toEqual(['all']);
    expect(checked('task-status', ['active', 'completed', 'all'])).toEqual(['active']);
    await fireEvent.press(view.getByTestId('task-filter-work'));
    await fireEvent.press(view.getByTestId('task-status-completed'));
    expect(checked('task-filter', ['all', 'work', 'personal'])).toEqual(['work']);
    expect(checked('task-status', ['active', 'completed', 'all'])).toEqual(['completed']);
  });

  it('shows overdue only while a past-due task is open and keeps counters and data intact', async () => {
    const tasks = syntheticTasks();
    const oldDate = '2020-01-02';
    const changed = await tasks.repository.update({
      id: 't1',
      expectedRevision: 1,
      nowUtcMs: 200,
      changes: { dueLocalDate: oldDate },
    });
    expect(changed.kind).toBe('ok');
    const view = await createView(tasks);
    const openCount = (count: number) => formatCount(language, 'openTasks', count);
    const date = displayIsoDate(oldDate, language);
    const owner = translateUi(language, 'Work');
    const overdue = `${translateUi(language, 'Overdue')} · ${date} · ${owner}`;
    const neutral = `${date} · ${owner}`;
    await waitFor(() => expect(view.getByText(openCount(4))).toBeTruthy());
    await fireEvent.press(view.getByTestId('task-status-all'));
    if (design !== 'modern-minimal') expect(view.getByText(overdue)).toBeTruthy();

    await fireEvent.press(view.getByTestId('task-t1'));
    await waitFor(() => expect(view.getByText(openCount(3))).toBeTruthy());
    expect(view.getByTestId('task-t1').props.accessibilityState.checked).toBe(true);
    expect(JSON.stringify(view.getByText('Review the weekly plan').props.style)).toContain(
      'line-through',
    );
    if (design !== 'modern-minimal') {
      expect(view.getByText(neutral)).toBeTruthy();
      expect(view.queryByText(overdue)).toBeNull();
    }
    expect((await tasks.repository.getActive('t1'))?.dueLocalDate).toBe(oldDate);

    await fireEvent.press(view.getByTestId('nav-dashboard'));
    await waitFor(() => expect(view.queryByText('Review the weekly plan')).toBeNull());
    if (design === 'digital-workspace')
      expect(view.getByText(openCount(2).toLocaleUpperCase(language))).toBeTruthy();
    await fireEvent.press(view.getByTestId('nav-tasks'));
    await fireEvent.press(view.getByTestId('task-t1'));
    await waitFor(() => expect(view.getByText(openCount(4))).toBeTruthy());
    expect(view.getByTestId('task-t1').props.accessibilityState.checked).toBe(false);
    if (design !== 'modern-minimal') expect(view.getByText(overdue)).toBeTruthy();
    expect((await tasks.repository.getActive('t1'))?.dueLocalDate).toBe(oldDate);
    await fireEvent.press(view.getByTestId('nav-dashboard'));
    await waitFor(() => expect(view.getByText('Review the weekly plan')).toBeTruthy());
    if (design === 'digital-workspace')
      expect(view.getByText(openCount(3).toLocaleUpperCase(language))).toBeTruthy();
  });

  it('keeps six visible Calendar labels and their accessible associations after editing values', async () => {
    const view = await createView();
    await fireEvent.press(view.getByTestId('nav-calendar'));
    await waitFor(() => expect(view.getByTestId('new-appointment')).toBeTruthy());
    await fireEvent.press(view.getByTestId('new-appointment'));
    const fields = [
      ['appointment-title', 'Title'],
      ['appointment-date', 'Start date'],
      ['appointment-start', 'Start time'],
      ['appointment-end', 'End time'],
      ['appointment-end-date', 'End date'],
      ['appointment-zone', 'Time zone'],
    ] as const;
    for (const [id, english] of fields) {
      const label = translateUi(language, english);
      expect(view.getByTestId(id).props.accessibilityLabel).toBe(label);
      const labelledBy = view.getByTestId(id).props.accessibilityLabelledBy;
      expect(view.getAllByText(label).some((node) => node.props.nativeID === labelledBy)).toBe(
        true,
      );
    }
    const iso = view.getByTestId('appointment-date').props.value;
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await fireEvent.changeText(view.getByTestId('appointment-title'), 'Synthetic appointment');
    await fireEvent.changeText(view.getByTestId('appointment-start'), '09:15');
    await fireEvent.changeText(view.getByTestId('appointment-end'), '10:15');
    await fireEvent.changeText(view.getByTestId('appointment-end-date'), iso);
    await fireEvent.changeText(view.getByTestId('appointment-zone'), 'UTC');
    await fireEvent.press(view.getByTestId('appointment-details-toggle'));
    expect(view.getByText(translateUi(language, 'Time zone'))).toBeTruthy();
    for (const [id, english] of fields) {
      const label = translateUi(language, english);
      expect(view.getAllByText(label).length).toBeGreaterThan(0);
      expect(view.getByTestId(id).props.accessibilityLabel).toBe(label);
    }
    expect(view.getByTestId('appointment-date').props.value).toBe(iso);
    await fireEvent.press(view.getByTestId('appointment-save'));
    await waitFor(() => expect(view.getByText('Synthetic appointment')).toBeTruthy());
    await fireEvent.press(view.getByTestId('appointment-row-123e4567-e89b-42d3-a456-000000000001'));
    await fireEvent.press(view.getByTestId('appointment-detail-edit'));
    expect(view.getByText(translateUi(language, 'Start date'))).toBeTruthy();
    expect(view.getByTestId('appointment-date').props.value).toBe(iso);
  });
});

describe.each(designs)('%s shared Today owner scope', (design) => {
  it('applies Calendar and Tasks filters to both Today previews', async () => {
    const calendar = syntheticCalendar();
    const today = calendar.view.todayLocalDate();
    for (const [title, profileKey, hour] of [
      ['Work schedule', 'work', '09:00'],
      ['Personal schedule', 'personal', '11:00'],
    ] as const) {
      await CreateAppointment(calendar, {
        title,
        profileKey,
        timeZoneId: 'UTC',
        start: { localDate: today, localTime: hour },
        end: { localDate: today, localTime: hour === '09:00' ? '10:00' : '12:00' },
      });
    }
    const view = await render(
      <DesignProvider repository={{ read: async () => design, write: async () => undefined }}>
        <PrototypeApp
          calendarDependencies={calendar}
          notesDependencies={syntheticNotes().deps}
          tasksDependencies={syntheticTasks().deps}
        />
      </DesignProvider>,
    );
    await waitFor(() => expect(view.getByText('Work schedule')).toBeTruthy());
    expect(view.getByText('Personal schedule')).toBeTruthy();
    await fireEvent.press(view.getByTestId('nav-calendar'));
    await waitFor(() => expect(view.getByTestId('calendar-filter-personal')).toBeTruthy());
    await fireEvent.press(view.getByTestId('calendar-filter-personal'));
    await fireEvent.press(view.getByTestId('nav-dashboard'));
    await waitFor(() => expect(view.getByText('Personal schedule')).toBeTruthy());
    expect(view.queryByText('Work schedule')).toBeNull();
    expect(view.getByText('Pick up groceries')).toBeTruthy();
    expect(view.queryByText('Review the weekly plan')).toBeNull();
    await fireEvent.press(view.getByTestId('nav-tasks'));
    await fireEvent.press(view.getByTestId('task-filter-work'));
    await fireEvent.press(view.getByTestId('nav-dashboard'));
    await waitFor(() => expect(view.getByText('Work schedule')).toBeTruthy());
    expect(view.queryByText('Personal schedule')).toBeNull();
    expect(view.getByText('Review the weekly plan')).toBeTruthy();
    expect(view.queryByText('Pick up groceries')).toBeNull();
    await fireEvent.press(view.getByTestId('nav-tasks'));
    await fireEvent.press(view.getByTestId('task-filter-all'));
    await fireEvent.press(view.getByTestId('nav-dashboard'));
    await waitFor(() => expect(view.getByText('Work schedule')).toBeTruthy());
    expect(view.getByText('Personal schedule')).toBeTruthy();
  });
});

function syntheticCalendar(): CalendarDependencies {
  const rows = new Map<string, Appointment>();
  let id = 0;
  const repository: AppointmentRepository = {
    getActive: async (key) => {
      const row = rows.get(key);
      return row?.deletedAtUtcMs === null ? row : null;
    },
    listOverlapping: async (query) =>
      [...rows.values()].filter(
        (row) =>
          row.deletedAtUtcMs === null &&
          row.start.instantUtcMs < query.endUtcMs &&
          row.end.instantUtcMs > query.startUtcMs &&
          (!query.profileKey || row.profileKey === query.profileKey),
      ),
    create: async (row) => {
      if (rows.has(row.id)) throw new Error('Duplicate appointment ID');
      rows.set(row.id, row);
    },
    update: async (row, expected) => {
      const old = rows.get(row.id);
      if (!old) return 'missing';
      if (old.deletedAtUtcMs !== null) return 'deleted';
      if (old.revision !== expected) return 'conflict';
      rows.set(row.id, row);
      return 'updated';
    },
    markDeleted: async (key, expected, deletedAt) => {
      const old = rows.get(key);
      if (!old) return 'missing';
      if (old.deletedAtUtcMs !== null) return 'alreadyDeleted';
      if (old.revision !== expected) return 'conflict';
      rows.set(key, {
        ...old,
        revision: expected + 1,
        modifiedAtUtcMs: deletedAt,
        deletedAtUtcMs: deletedAt,
      });
      return 'deleted';
    },
  };
  return {
    repository,
    resolver: new IntlTimeZoneResolver(),
    ids: { newId: () => `123e4567-e89b-42d3-a456-${String(++id).padStart(12, '0')}` },
    clock: { nowUtcMs: () => Date.now() },
    view: {
      zoneId: () => 'UTC',
      todayLocalDate: () => new Date().toISOString().slice(0, 10),
      timeAt: (instant) => new Date(instant).toISOString().slice(11, 16),
      month: (offset) => {
        const today = new Date();
        const first = Date.UTC(today.getFullYear(), today.getMonth() + offset, 1);
        const next = Date.UTC(today.getFullYear(), today.getMonth() + offset + 1, 1);
        const count = new Date(next - 1).getUTCDate();
        const dates = Array.from({ length: count }, (_, index) =>
          new Date(Date.UTC(today.getFullYear(), today.getMonth() + offset, index + 1))
            .toISOString()
            .slice(0, 10),
        );
        return {
          dates,
          query: { startUtcMs: first, endUtcMs: next },
          intervals: new Map(
            dates.map((date) => {
              const startUtcMs = Date.parse(`${date}T00:00:00Z`);
              return [date, [{ startUtcMs, endUtcMs: startUtcMs + 86_400_000 }]];
            }),
          ),
        };
      },
    },
  };
}

describe.each(designs)('%s Phase 1B interactions', (design) => {
  it('runs calendar, notes, and tasks flows with disposable state', async () => {
    const writes: string[] = [];
    const repository: DesignPreferenceRepository = {
      read: async () => design,
      write: async (value) => {
        writes.push(value);
      },
    };
    const view = await render(
      <DesignProvider repository={repository}>
        <PrototypeApp
          tasksDependencies={syntheticTasks().deps}
          calendarDependencies={syntheticCalendar()}
          notesDependencies={syntheticNotes().deps}
        />
      </DesignProvider>,
    );

    await fireEvent.press(view.getByTestId('nav-calendar'));
    await fireEvent.press(view.getByTestId('day-18'));
    await waitFor(() => expect(view.getByText('Add appointment')).toBeTruthy());
    await fireEvent.press(view.getByTestId('day-19'));
    expect(view.getByText('Add appointment')).toBeTruthy();
    await fireEvent.press(view.getByTestId('new-appointment'));
    expect(view.getByTestId('appointment-selected-date').props.children.join('')).toBe(
      `For ${displayIsoDate(sampleDateIso(19, 0), 'en')}`,
    );
    await fireEvent.changeText(view.getByTestId('appointment-title'), 'Synthetic appointment');
    await fireEvent.press(view.getByTestId('appointment-save'));
    await waitFor(() => expect(view.getByText('Synthetic appointment')).toBeTruthy());
    await fireEvent.press(view.getByTestId('new-appointment'));
    await fireEvent.press(view.getByTestId('appointment-cancel'));

    await fireEvent.press(view.getByTestId('nav-notes'));
    await fireEvent.press(view.getByTestId('new-notebook'));
    await fireEvent.changeText(view.getByTestId('note-create-input'), 'Synthetic notebook');
    await fireEvent.press(view.getByTestId('note-create-save'));
    expect(view.getByText('Synthetic notebook')).toBeTruthy();
    await fireEvent.press(view.getByText('Synthetic notebook'));
    expect(view.queryByTestId('open-page')).toBeNull();
    await fireEvent.press(view.getByTestId('nav-notes'));
    await fireEvent.press(view.getByTestId('open-notebook'));
    expect(view.queryByTestId('open-editor')).toBeNull();
    expect(view.queryByTestId('new-page')).toBeNull();
    await fireEvent.press(view.getByTestId('new-section'));
    await fireEvent.changeText(view.getByTestId('note-create-input'), 'Synthetic section');
    await fireEvent.press(view.getByTestId('note-create-save'));
    expect(view.getByText('Synthetic section')).toBeTruthy();
    await fireEvent.press(view.getByTestId('open-section'));
    expect(view.getByTestId('new-page')).toBeTruthy();
    await fireEvent.press(view.getByTestId('new-page'));
    await fireEvent.changeText(view.getByTestId('note-create-input'), 'Synthetic page');
    await fireEvent.press(view.getByTestId('note-create-save'));
    expect(view.getByText('Synthetic page')).toBeTruthy();
    await fireEvent.press(view.getByTestId('open-page'));
    await fireEvent.press(view.getByTestId('open-editor'));
    await fireEvent.changeText(view.getByTestId('note-text'), 'Temporary writing');
    expect(view.getByTestId('note-text').props.value).toBe('Temporary writing');
    await fireEvent.press(view.getByTestId('tool-undo'));
    expect(view.getByTestId('note-text').props.value).not.toBe('Temporary writing');
    if (design === 'modern-minimal') {
      for (let index = 0; index < 55; index++)
        await fireEvent.changeText(view.getByTestId('note-text'), `Draft ${index}`);
      for (let index = 0; index < 55; index++) await fireEvent.press(view.getByTestId('tool-undo'));
      expect(view.getByTestId('note-text').props.value).toBe('Draft 5');
    }
    expect(view.queryByTestId('paper-grid')).toBeNull();
    expect(view.getByTestId('tool-pen').props.accessibilityState.disabled).toBe(true);
    expect(view.getByTestId('tool-eraser').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(view.getByTestId('tools-menu'));
    expect(view.getByTestId('tool-highlight').props.accessibilityState.disabled).toBe(true);
    const noteBeforePaperSwitch = view.getByTestId('note-text').props.value;
    await fireEvent.press(view.getByTestId('paper-grid'));
    expect(view.getByTestId('paper-grid').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(view.getByTestId('paper-lined'));
    expect(view.getByTestId('paper-lined').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(view.getByTestId('paper-blank'));
    expect(view.queryByTestId('paper-pattern')).toBeNull();
    await fireEvent.press(view.getByTestId('paper-grid'));
    await fireEvent.press(view.getByTestId('tools-menu'));
    await fireEvent.press(view.getByTestId('tools-menu'));
    expect(view.getByTestId('paper-grid').props.accessibilityState.selected).toBe(true);
    expect(view.getByTestId('note-text').props.value).toBe(noteBeforePaperSwitch);

    await fireEvent.press(view.getByTestId('nav-tasks'));
    await waitFor(() => expect(view.getByText('4 open tasks')).toBeTruthy());
    await fireEvent.changeText(view.getByTestId('inline-task-entry'), 'Synthetic review task');
    await fireEvent(view.getByTestId('inline-task-entry'), 'submitEditing');
    await waitFor(() => expect(view.getByText('Synthetic review task')).toBeTruthy());
    expect(view.getByText('5 open tasks')).toBeTruthy();
    await fireEvent.press(view.getByTestId('task-status-all'));
    await fireEvent.press(view.getByTestId('task-t1'));
    await waitFor(() =>
      expect(view.getByTestId('task-t1').props.accessibilityState.checked).toBe(true),
    );
    expect(view.getByText('4 open tasks')).toBeTruthy();
    await fireEvent.press(view.getByTestId('task-t1'));
    await waitFor(() =>
      expect(view.getByTestId('task-t1').props.accessibilityState.checked).toBe(false),
    );
    expect(view.getByText('5 open tasks')).toBeTruthy();
    await fireEvent.press(view.getByTestId('task-t1'));
    await waitFor(() => expect(view.getByText('4 open tasks')).toBeTruthy());
    await fireEvent.press(view.getByTestId('edit-task-t1'));
    await fireEvent.changeText(view.getByTestId('task-edit-t1'), 'Revised weekly plan');
    await fireEvent(view.getByTestId('task-edit-t1'), 'submitEditing');
    await waitFor(() => expect(view.getByText('Revised weekly plan')).toBeTruthy());
    if (design === 'digital-workspace') {
      await fireEvent.press(view.getByTestId('nav-dashboard'));
      await waitFor(() => expect(view.getByText('3 OPEN TASKS')).toBeTruthy());
    }
    expect(writes).toEqual([]);
  });

  it('uses one Calendar flow for create, filter, details, edit, and soft delete', async () => {
    const designRepository: DesignPreferenceRepository = {
      read: async () => design,
      write: async () => undefined,
    };
    const view = await render(
      <DesignProvider repository={designRepository}>
        <PrototypeApp
          tasksDependencies={syntheticTasks().deps}
          calendarDependencies={syntheticCalendar()}
          notesDependencies={syntheticNotes().deps}
        />
      </DesignProvider>,
    );
    await fireEvent.press(view.getByTestId('nav-calendar'));
    await waitFor(() => expect(view.queryByTestId('calendar-loading')).toBeNull());
    await fireEvent.press(view.getByTestId('new-appointment'));
    await fireEvent.changeText(view.getByTestId('appointment-title'), 'Synthetic review');
    await fireEvent.press(view.getByTestId('appointment-profile-personal'));
    await fireEvent.press(view.getByTestId('appointment-save'));
    await waitFor(() => expect(view.getByText('Synthetic review')).toBeTruthy());
    await fireEvent.press(view.getByTestId('calendar-filter-work'));
    await waitFor(() => expect(view.queryByText('Synthetic review')).toBeNull());
    await fireEvent.press(view.getByTestId('calendar-filter-all'));
    await waitFor(() => expect(view.getByText('Synthetic review')).toBeTruthy());
    await fireEvent.press(view.getByTestId('appointment-row-123e4567-e89b-42d3-a456-000000000001'));
    await waitFor(() => expect(view.getByTestId('appointment-detail')).toBeTruthy());
    await fireEvent.press(view.getByTestId('appointment-detail-edit'));
    await fireEvent.changeText(view.getByTestId('appointment-title'), 'Synthetic revised');
    await fireEvent.press(view.getByTestId('appointment-save'));
    await waitFor(() => expect(view.getByText('Synthetic revised')).toBeTruthy());
    await fireEvent.press(view.getByTestId('appointment-row-123e4567-e89b-42d3-a456-000000000001'));
    await waitFor(() => expect(view.getByTestId('appointment-detail')).toBeTruthy());
    await fireEvent.press(view.getByTestId('appointment-detail-delete'));
    await fireEvent.press(view.getByTestId('appointment-detail-delete'));
    await waitFor(() => expect(view.queryByText('Synthetic revised')).toBeNull());
  });
});

it('keeps a stale task edit draft until the user reviews the latest record', async () => {
  const tasks = syntheticTasks();
  const view = await render(
    <DesignProvider
      repository={{ read: async () => 'modern-minimal', write: async () => undefined }}
    >
      <PrototypeApp
        tasksDependencies={tasks.deps}
        calendarDependencies={syntheticCalendar()}
        notesDependencies={syntheticNotes().deps}
      />
    </DesignProvider>,
  );
  await fireEvent.press(view.getByTestId('nav-tasks'));
  await waitFor(() => expect(view.getByTestId('edit-task-t1')).toBeTruthy());
  await fireEvent.press(view.getByTestId('edit-task-t1'));
  await fireEvent.changeText(view.getByTestId('task-edit-t1'), 'My draft');
  expect(
    (
      await tasks.repository.update({
        id: 't1',
        expectedRevision: 1,
        changes: { title: 'Changed elsewhere', description: 'Remote description' },
        nowUtcMs: Date.now(),
      })
    ).kind,
  ).toBe('ok');
  await fireEvent.press(view.getByTestId('save-task-edit'));
  await waitFor(() => expect(view.getByTestId('task-review-conflict')).toBeTruthy());
  expect(view.getByTestId('task-edit-t1').props.value).toBe('My draft');
  await fireEvent.press(view.getByTestId('save-task-edit'));
  expect((await tasks.repository.getActive('t1'))?.title).toBe('Changed elsewhere');
  await fireEvent.press(view.getByTestId('task-review-conflict'));
  await fireEvent.press(view.getByTestId('save-task-edit'));
  await waitFor(async () =>
    expect((await tasks.repository.getActive('t1'))?.title).toBe('My draft'),
  );
  expect((await tasks.repository.getActive('t1'))?.description).toBe('Remote description');
});

it('persists only the chosen design', async () => {
  let stored: unknown = 'modern-minimal';
  const writes: string[] = [];
  const repository: DesignPreferenceRepository = {
    read: async () => stored,
    write: async (design) => {
      stored = design;
      writes.push(design);
    },
  };
  const view = await render(
    <DesignProvider repository={repository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        calendarDependencies={syntheticCalendar()}
        notesDependencies={syntheticNotes().deps}
      />
    </DesignProvider>,
  );
  await fireEvent.press(view.getByTestId('nav-settings'));
  await fireEvent.press(view.getByTestId('design-elegant-planner'));
  await waitFor(() => expect(writes).toEqual(['elegant-planner']));
  expect(stored).toBe('elegant-planner');
});

it('keeps a Calendar draft through a storage error and a revision conflict', async () => {
  const calendar = syntheticCalendar();
  const originalCreate = calendar.repository.create.bind(calendar.repository);
  calendar.repository.create = async () => {
    throw new Error('synthetic database error');
  };
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        calendarDependencies={calendar}
        notesDependencies={syntheticNotes().deps}
      />
    </DesignProvider>,
  );
  await fireEvent.press(view.getByTestId('nav-calendar'));
  await waitFor(() => expect(view.queryByTestId('calendar-loading')).toBeNull());
  await fireEvent.press(view.getByTestId('new-appointment'));
  await fireEvent.changeText(view.getByTestId('appointment-title'), 'Keep this draft');
  await fireEvent.press(view.getByTestId('appointment-save'));
  await waitFor(() => expect(view.getByText(/Calendar storage could not complete/)).toBeTruthy());
  expect(view.getByTestId('appointment-title').props.value).toBe('Keep this draft');
  calendar.repository.create = originalCreate;
  await fireEvent.press(view.getByTestId('appointment-save'));
  await waitFor(() => expect(view.getByText('Keep this draft')).toBeTruthy());
  await fireEvent.press(view.getByTestId('appointment-row-123e4567-e89b-42d3-a456-000000000002'));
  await waitFor(() => expect(view.getByTestId('appointment-detail')).toBeTruthy());
  await fireEvent.press(view.getByTestId('appointment-detail-edit'));
  await fireEvent.changeText(view.getByTestId('appointment-title'), 'Keep conflict edit');
  calendar.repository.update = async () => 'conflict';
  await fireEvent.press(view.getByTestId('appointment-save'));
  await waitFor(() => expect(view.getByText(/changed elsewhere/)).toBeTruthy());
  expect(view.getByTestId('appointment-title').props.value).toBe('Keep conflict edit');
});

it('keeps a Notes draft visible on failed save and persists it after Retry', async () => {
  const notes = syntheticNotes();
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        calendarDependencies={syntheticCalendar()}
        notesDependencies={notes.deps}
      />
    </DesignProvider>,
  );
  await fireEvent.press(view.getByTestId('nav-notes'));
  await fireEvent.press(view.getByTestId('new-notebook'));
  await fireEvent.changeText(view.getByTestId('note-create-input'), 'Keep exact title');
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByText('Keep exact title')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-notebook'));
  await fireEvent.press(view.getByTestId('new-section'));
  await fireEvent.changeText(view.getByTestId('note-create-input'), 'Section');
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByTestId('open-section')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-section'));
  await fireEvent.press(view.getByTestId('new-page'));
  await fireEvent.changeText(view.getByTestId('note-create-input'), 'Page');
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByTestId('open-page')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-page'));
  await fireEvent.press(view.getByTestId('open-editor'));
  await waitFor(() => expect(view.getByTestId('note-text')).toBeTruthy());
  const update = notes.repository.updatePageContent.bind(notes.repository);
  notes.repository.updatePageContent = async () => {
    throw new Error('synthetic storage failure');
  };
  await fireEvent.changeText(view.getByTestId('note-text'), 'Unsaved β\nline');
  await fireEvent.press(view.getByTestId('nav-tasks'));
  await waitFor(() => expect(view.getByText('Save failed')).toBeTruthy());
  expect(view.getByTestId('note-text').props.value).toBe('Unsaved β\nline');
  notes.repository.updatePageContent = update;
  await fireEvent.press(view.getByTestId('note-retry-save'));
  await waitFor(() => expect(view.getByText('Saved')).toBeTruthy());
  expect(
    (await notes.repository.getPage('123e4567-e89b-42d3-a456-000000000003'))?.contentText,
  ).toBe('Unsaved β\nline');
  await fireEvent.press(view.getByTestId('nav-tasks'));
  await waitFor(() => expect(view.getByTestId('inline-task-entry')).toBeTruthy());
});

it('keeps a conflicting Notes draft until the user explicitly chooses the saved version', async () => {
  const notes = syntheticNotes();
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        calendarDependencies={syntheticCalendar()}
        notesDependencies={notes.deps}
      />
    </DesignProvider>,
  );
  await fireEvent.press(view.getByTestId('nav-notes'));
  for (const [kind, title, open] of [
    ['notebook', 'Notebook', 'open-notebook'],
    ['section', 'Section', 'open-section'],
    ['page', 'Page', 'open-page'],
  ] as const) {
    await fireEvent.press(view.getByTestId(`new-${kind}`));
    await fireEvent.changeText(view.getByTestId('note-create-input'), title);
    await fireEvent.press(view.getByTestId('note-create-save'));
    await waitFor(() => expect(view.getByTestId(open)).toBeTruthy());
    await fireEvent.press(view.getByTestId(open));
  }
  await fireEvent.press(view.getByTestId('open-editor'));
  await waitFor(() => expect(view.getByTestId('note-text')).toBeTruthy());
  notes.repository.updatePageContent = async () => ({ kind: 'conflict' });
  await fireEvent.changeText(view.getByTestId('note-text'), 'My local draft');
  await fireEvent.press(view.getByTestId('nav-notes'));
  await waitFor(() => expect(view.getByText('Conflict')).toBeTruthy());
  expect(view.getByTestId('note-text').props.value).toBe('My local draft');
  expect(view.getByTestId('note-select-draft')).toBeTruthy();
  await fireEvent.press(view.getByTestId('note-use-latest'));
  expect(view.getByTestId('note-text').props.value).toBe('My local draft');
  await fireEvent.press(view.getByTestId('note-use-latest'));
  await waitFor(() => expect(view.getByText('Saved')).toBeTruthy());
  expect(view.getByTestId('note-text').props.value).toBe('');
});

it('renames, reorders, and soft deletes selected Notes through application use cases', async () => {
  const notes = syntheticNotes();
  const app = createNotesApplication(notes.deps);
  const first = await app.createNotebook('First');
  const second = await app.createNotebook('Second');
  if (first.kind !== 'ok' || second.kind !== 'ok') throw Error('Notebook setup failed');
  const section = await app.createSection(first.value.id, 1, 'Section');
  if (section.kind !== 'ok') throw Error('Section setup failed');
  const page = await app.createPage(section.value.id, 1, 'Page');
  if (page.kind !== 'ok') throw Error('Page setup failed');
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        initialScreen="notes"
        calendarDependencies={syntheticCalendar()}
        notesDependencies={notes.deps}
      />
    </DesignProvider>,
  );
  await waitFor(() => expect(view.getByTestId('open-notebook')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-notebook'));
  await fireEvent.press(view.getByTestId('note-rename'));
  await fireEvent.changeText(view.getByTestId('note-rename-input'), 'Renamed first');
  await fireEvent.press(view.getByTestId('note-rename-save'));
  await waitFor(() => expect(view.getByText('Renamed first')).toBeTruthy());
  expect((await app.getNotebook(first.value.id))?.title).toBe('Renamed first');
  await fireEvent.press(view.getByTestId('note-move-down'));
  await waitFor(async () =>
    expect((await app.listNotebooks()).map((item) => item.id)).toEqual([
      second.value.id,
      first.value.id,
    ]),
  );
  await waitFor(() => expect(view.getByTestId('open-section')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-section'));
  await fireEvent.press(view.getByTestId('note-rename'));
  await fireEvent.changeText(view.getByTestId('note-rename-input'), 'Renamed section');
  await fireEvent.press(view.getByTestId('note-rename-save'));
  await waitFor(() => expect(view.getByText('Renamed section')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-page'));
  await fireEvent.press(view.getByTestId('note-rename'));
  await fireEvent.changeText(view.getByTestId('note-rename-input'), 'Renamed page');
  await fireEvent.press(view.getByTestId('note-rename-save'));
  await waitFor(async () => expect((await app.getPage(page.value.id))?.title).toBe('Renamed page'));
  await fireEvent.press(view.getByTestId('note-delete'));
  expect(await app.getPage(page.value.id)).not.toBeNull();
  await fireEvent.press(view.getByTestId('note-delete-confirm'));
  await waitFor(async () => expect(await app.getPage(page.value.id)).toBeNull());
  expect((await app.listPages(section.value.id)).length).toBe(0);
  await fireEvent.press(view.getByTestId('note-delete'));
  await fireEvent.press(view.getByTestId('note-delete-confirm'));
  await waitFor(async () => expect(await app.getSection(section.value.id)).toBeNull());
  await fireEvent.press(view.getByTestId('note-delete'));
  await fireEvent.press(view.getByTestId('note-delete-confirm'));
  await waitFor(async () => expect(await app.getNotebook(first.value.id)).toBeNull());
  expect((await app.listNotebooks()).map((item) => item.id)).toEqual([second.value.id]);
});

it('rejects a stale Notes rename without replacing the newer title', async () => {
  const notes = syntheticNotes();
  const app = createNotesApplication(notes.deps);
  const created = await app.createNotebook('Original');
  if (created.kind !== 'ok') throw Error('Notebook setup failed');
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        initialScreen="notes"
        calendarDependencies={syntheticCalendar()}
        notesDependencies={notes.deps}
      />
    </DesignProvider>,
  );
  await waitFor(() => expect(view.getByTestId('open-notebook')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-notebook'));
  expect((await app.renameNotebook(created.value.id, 1, 'Newer')).kind).toBe('ok');
  await fireEvent.press(view.getByTestId('note-rename'));
  await fireEvent.changeText(view.getByTestId('note-rename-input'), 'Stale draft');
  await fireEvent.press(view.getByTestId('note-rename-save'));
  await waitFor(() => expect(view.getByText(/changed elsewhere/)).toBeTruthy());
  expect((await app.getNotebook(created.value.id))?.title).toBe('Newer');
  expect(view.getByTestId('note-rename-input').props.value).toBe('Stale draft');
});

it('flushes rapid typing before switching pages and keeps exact text', async () => {
  const notes = syntheticNotes();
  const app = createNotesApplication(notes.deps);
  const notebook = await app.createNotebook('Notebook');
  if (notebook.kind !== 'ok') throw Error('Notebook setup failed');
  const section = await app.createSection(notebook.value.id, 1, 'Section');
  if (section.kind !== 'ok') throw Error('Section setup failed');
  const first = await app.createPage(section.value.id, 1, 'First page');
  const second = await app.createPage(section.value.id, 2, 'Second page');
  if (first.kind !== 'ok' || second.kind !== 'ok') throw Error('Page setup failed');
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        initialScreen="notes"
        calendarDependencies={syntheticCalendar()}
        notesDependencies={notes.deps}
      />
    </DesignProvider>,
  );
  await waitFor(() => expect(view.getByTestId('open-notebook')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-notebook'));
  await waitFor(() => expect(view.getByTestId('open-section')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-section'));
  await waitFor(() => expect(view.getByTestId('open-page')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-page'));
  await fireEvent.press(view.getByTestId('open-editor'));
  await waitFor(() => expect(view.getByTestId('note-text')).toBeTruthy());
  await fireEvent.changeText(view.getByTestId('note-text'), 'A');
  await fireEvent.changeText(view.getByTestId('note-text'), 'Aβ\nfinal');
  await fireEvent.press(view.getByText(/← First page/));
  await waitFor(async () =>
    expect((await app.getPage(first.value.id))?.contentText).toBe('Aβ\nfinal'),
  );
  await fireEvent.press(view.getByText(/← Section/));
  await fireEvent.press(view.getByText('Second page'));
  await fireEvent.press(view.getByTestId('open-editor'));
  await waitFor(() => expect(view.getByTestId('note-text').props.value).toBe(''));
  expect((await app.getPage(first.value.id))?.contentText).toBe('Aβ\nfinal');
});

it('shows title and content limits without truncating the draft', async () => {
  const notes = syntheticNotes();
  const designRepository: DesignPreferenceRepository = {
    read: async () => 'modern-minimal',
    write: async () => undefined,
  };
  const view = await render(
    <DesignProvider repository={designRepository}>
      <PrototypeApp
        tasksDependencies={syntheticTasks().deps}
        initialScreen="notes"
        calendarDependencies={syntheticCalendar()}
        notesDependencies={notes.deps}
      />
    </DesignProvider>,
  );
  await fireEvent.press(view.getByTestId('new-notebook'));
  const longTitle = '😀'.repeat(201);
  await fireEvent.changeText(view.getByTestId('note-create-input'), longTitle);
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByText(/1–200 Unicode characters/)).toBeTruthy());
  expect(view.getByTestId('note-create-input').props.value).toBe(longTitle);
  await fireEvent.changeText(view.getByTestId('note-create-input'), 'Valid');
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByTestId('open-notebook')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-notebook'));
  await fireEvent.press(view.getByTestId('new-section'));
  await fireEvent.changeText(view.getByTestId('note-create-input'), 'Section');
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByTestId('open-section')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-section'));
  await fireEvent.press(view.getByTestId('new-page'));
  await fireEvent.changeText(view.getByTestId('note-create-input'), 'Page');
  await fireEvent.press(view.getByTestId('note-create-save'));
  await waitFor(() => expect(view.getByTestId('open-page')).toBeTruthy());
  await fireEvent.press(view.getByTestId('open-page'));
  await fireEvent.press(view.getByTestId('open-editor'));
  await waitFor(() => expect(view.getByTestId('note-text')).toBeTruthy());
  const oversized = 'é'.repeat(524289);
  await fireEvent.changeText(view.getByTestId('note-text'), oversized);
  await fireEvent.press(view.getByText(/← Page/));
  await waitFor(() => expect(view.getByText('Save failed')).toBeTruthy());
  expect(view.getByTestId('note-text').props.value).toBe(oversized);
});

describe.each(designs)('%s language switching with user records', (design) => {
  it('keeps task titles and stored records unchanged across language and theme changes', async () => {
    let savedLanguage: 'en' | 'de' | 'tr' = 'en';
    let savedDesign: typeof design | 'modern-minimal' | 'elegant-planner' | 'digital-workspace' =
      design;
    const tasks = syntheticTasks();
    const view = await nativeRender(
      <LanguageProvider
        repository={{
          read: async () => savedLanguage,
          write: async (language) => {
            savedLanguage = language;
          },
        }}
      >
        <DesignProvider
          repository={{
            read: async () => savedDesign,
            write: async (next) => {
              savedDesign = next;
            },
          }}
        >
          <PrototypeApp
            initialScreen="tasks"
            calendarDependencies={syntheticCalendar()}
            notesDependencies={syntheticNotes().deps}
            tasksDependencies={tasks.deps}
          />
        </DesignProvider>
      </LanguageProvider>,
    );
    await waitFor(() => expect(view.getByTestId('inline-task-entry')).toBeTruthy());
    await fireEvent.changeText(view.getByTestId('inline-task-entry'), 'Calendar');
    await fireEvent.press(view.getByTestId('task-create'));
    await waitFor(() => expect(view.getAllByText('Calendar').length).toBeGreaterThan(1));
    await fireEvent.press(view.getByTestId('nav-settings'));
    await fireEvent.press(view.getByTestId('language-de'));
    await waitFor(() =>
      expect(view.getByTestId('language-de').props.accessibilityState.selected).toBe(true),
    );
    expect(view.getByTestId('nav-calendar').props.accessibilityLabel).toBe('Kalender');
    const nextDesign = design === 'modern-minimal' ? 'elegant-planner' : 'modern-minimal';
    await fireEvent.press(view.getByTestId(`design-${nextDesign}`));
    await waitFor(() => expect(savedDesign).toBe(nextDesign));
    await fireEvent.press(view.getByTestId('nav-tasks'));
    expect(view.getByText('Calendar')).toBeTruthy();
    const stored = await tasks.repository.listActive({ scope: 'all', view: 'all' });
    expect(stored.some((task) => task.title === 'Calendar')).toBe(true);
    expect(savedLanguage).toBe('de');
  });
});
