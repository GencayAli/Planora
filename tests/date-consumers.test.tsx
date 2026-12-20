import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { DateLifecycleProvider } from '../src/composition/DateLifecycleProvider';
import {
  createIntlDateProjector,
  type DateLifecycleDependencies,
} from '../src/core/date-lifecycle';
import { CreateAppointment } from '../src/features/calendar/application/appointments';
import type { AppointmentRepository } from '../src/features/calendar/application/appointment-repository';
import type { Appointment } from '../src/features/calendar/domain/appointment';
import { IntlCalendarView } from '../src/features/calendar/infrastructure/intl-calendar-view';
import { IntlTimeZoneResolver } from '../src/features/calendar/infrastructure/intl-time-zone-resolver';
import { DesignProvider } from '../src/features/settings/presentation/DesignProvider';
import { LanguageProvider } from '../src/features/settings/presentation/LanguageProvider';
import { PrototypeApp } from '../src/prototype/PrototypeApp';
import { monthName, monthTitle } from '../src/prototype/data';
import { syntheticNotes } from './notes-ui-fixture';
import { syntheticTasks } from './tasks-ui-fixture';

function dateClock(initial: string, initialZone = 'UTC') {
  let now = Date.parse(initial);
  let zone = initialZone;
  let event: (() => void) | null = null;
  let subscriptions = 0;
  let removals = 0;
  let timerId = 0;
  const timers = new Map<number, () => void>();
  const dependencies: DateLifecycleDependencies = {
    clock: { nowUtcMs: () => now },
    zone: { zoneId: () => zone },
    projector: createIntlDateProjector(),
    scheduler: {
      set: (callback) => {
        const id = ++timerId;
        timers.set(id, callback);
        return id;
      },
      clear: (handle) => {
        timers.delete(handle as number);
      },
    },
    events: {
      subscribe: (listener) => {
        subscriptions++;
        event = listener;
        return () => {
          removals++;
          event = null;
        };
      },
    },
  };
  return {
    dependencies,
    now: () => now,
    localDate: () => dependencies.projector.localDateAt(now, zone),
    setNow: (iso: string) => {
      now = Date.parse(iso);
    },
    setZone: (value: string) => {
      zone = value;
    },
    foreground: () => event?.(),
    delayedTimer: () => timers.values().next().value as (() => void) | undefined,
    counts: () => ({ subscriptions, removals, timers: timers.size }),
  };
}

function calendarFixture(clock: ReturnType<typeof dateClock>) {
  const rows = new Map<string, Appointment>();
  let nextId = 0;
  let reads = 0;
  let writes = 0;
  const repository: AppointmentRepository = {
    getActive: async (id) => rows.get(id) ?? null,
    listOverlapping: async (query) => {
      reads++;
      return [...rows.values()].filter(
        (row) =>
          row.deletedAtUtcMs === null &&
          row.start.instantUtcMs < query.endUtcMs &&
          row.end.instantUtcMs > query.startUtcMs &&
          (!query.profileKey || row.profileKey === query.profileKey),
      );
    },
    create: async (row) => {
      writes++;
      rows.set(row.id, row);
    },
    update: async () => 'missing',
    markDeleted: async () => 'missing',
  };
  const deps = {
    repository,
    resolver: new IntlTimeZoneResolver(),
    view: new IntlCalendarView(),
    ids: { newId: () => `123e4567-e89b-42d3-a456-${String(++nextId).padStart(12, '0')}` },
    clock: { nowUtcMs: clock.now },
  };
  const add = async (title: string, date: string, hour: string) =>
    CreateAppointment(deps, {
      title,
      profileKey: 'work',
      timeZoneId: 'UTC',
      start: { localDate: date, localTime: hour },
      end: {
        localDate: date,
        localTime: `${String(Number(hour.slice(0, 2)) + 1).padStart(2, '0')}:00`,
      },
    });
  return { deps, rows, add, reads: () => reads, writes: () => writes };
}

async function taskFixture(clock: ReturnType<typeof dateClock>) {
  const fixture = syntheticTasks();
  for (const [id, dueLocalDate] of [
    ['t1', '2026-12-31'],
    ['t2', '2027-01-01'],
    ['t3', '2026-12-30'],
    ['t4', '2027-01-02'],
  ] as const) {
    const row = await fixture.repository.getActive(id);
    if (!row) throw new Error('Missing synthetic task');
    await fixture.repository.update({
      id,
      expectedRevision: row.revision,
      nowUtcMs: clock.now(),
      changes: { dueLocalDate },
    });
  }
  return {
    repository: fixture.repository,
    deps: {
      ...fixture.deps,
      clock: { nowUtcMs: clock.now },
      localDate: { todayLocalDate: clock.localDate },
    },
  };
}

async function mount(
  design: 'modern-minimal' | 'elegant-planner' | 'digital-workspace',
  language: 'en' | 'de' | 'tr',
  clock = dateClock('2026-12-31T23:59:00Z'),
  initialScreen: 'dashboard' | 'calendar' | 'tasks' = 'dashboard',
) {
  const calendar = calendarFixture(clock);
  const tasks = await taskFixture(clock);
  await calendar.add('December agenda', '2026-12-31', '09:00');
  await calendar.add('January agenda', '2027-01-01', '09:00');
  const before = JSON.stringify([...calendar.rows.values()]);
  const view = await render(
    <DateLifecycleProvider dependencies={clock.dependencies}>
      <LanguageProvider repository={{ read: async () => language, write: async () => undefined }}>
        <DesignProvider repository={{ read: async () => design, write: async () => undefined }}>
          <PrototypeApp
            initialScreen={initialScreen}
            calendarDependencies={calendar.deps}
            tasksDependencies={tasks.deps}
            notesDependencies={syntheticNotes().deps}
          />
        </DesignProvider>
      </LanguageProvider>
    </DateLifecycleProvider>,
  );
  await waitFor(() => expect(view.getByTestId(`nav-${initialScreen}`)).toBeTruthy());
  return { clock, calendar, tasks, view, before };
}

it.each([
  ['modern-minimal', 'en'],
  ['elegant-planner', 'de'],
  ['digital-workspace', 'tr'],
] as const)(
  '%s / %s updates Today and Calendar from one midnight snapshot',
  async (design, language) => {
    const { clock, calendar, tasks, view, before } = await mount(design, language);
    await waitFor(() => expect(view.getByText('December agenda')).toBeTruthy());
    expect(view.queryByText('January agenda')).toBeNull();
    const taskBefore = JSON.stringify(
      await tasks.repository.listActive({ scope: 'all', view: 'all' }),
    );
    const readsBefore = calendar.reads();
    await act(async () => {
      clock.setNow('2027-01-01T00:01:00Z');
      clock.foreground();
    });
    await waitFor(() => expect(view.getByText('January agenda')).toBeTruthy());
    expect(view.queryByText('December agenda')).toBeNull();
    expect(calendar.reads()).toBe(readsBefore + 1);
    expect(JSON.stringify([...calendar.rows.values()])).toBe(before);
    expect(JSON.stringify(await tasks.repository.listActive({ scope: 'all', view: 'all' }))).toBe(
      taskBefore,
    );
    await fireEvent.press(view.getByTestId('nav-calendar'));
    await waitFor(() => expect(view.getByTestId('day-1')).toBeTruthy());
    const todayButton = view.getByTestId('day-1');
    expect(todayButton.props.accessibilityLabel).toContain('2027');
    expect(todayButton.props.accessibilityLabel).toContain(
      language === 'en' ? 'Today' : language === 'de' ? 'Heute' : 'Bugün',
    );
    if (design === 'elegant-planner') {
      expect(view.getByText(monthName('2027-01', language))).toBeTruthy();
    } else {
      expect(view.getByText(monthTitle('2027-01', language))).toBeTruthy();
    }
    await view.unmount();
    expect(clock.counts()).toEqual({ subscriptions: 1, removals: 1, timers: 0 });
  },
);

it('preserves a browsed month, selected date, and appointment draft through rollover', async () => {
  const { clock, view } = await mount('modern-minimal', 'en', undefined, 'calendar');
  await waitFor(() => expect(view.getByText('December 2026')).toBeTruthy());
  await fireEvent.press(view.getByTestId('day-20'));
  await act(async () => {
    clock.setNow('2027-01-01T00:01:00Z');
    clock.foreground();
  });
  expect(view.getByText('December 2026')).toBeTruthy();
  expect(view.getByTestId('day-20').props.accessibilityState.selected).toBe(true);
  await fireEvent.press(view.getByTestId('new-appointment'));
  expect(view.getByTestId('appointment-date').props.value).toBe('2026-12-20');
  await fireEvent.changeText(view.getByTestId('appointment-title'), 'Unfinished synthetic draft');
  await fireEvent.press(view.getByTestId('month-next'));
  expect(view.getByTestId('appointment-title').props.value).toBe('Unfinished synthetic draft');
  await fireEvent.press(view.getByTestId('appointment-cancel'));
  await fireEvent.press(view.getByTestId('month-prev'));
  expect(view.getByText('December 2026')).toBeTruthy();
  await fireEvent.press(view.getByTestId('month-today'));
  await waitFor(() => expect(view.getByText('January 2027')).toBeTruthy());
  expect(view.getByTestId('day-1').props.accessibilityState.selected).toBe(true);
  await view.unmount();
});

it('keeps an intentionally browsed month fixed across year rollover', async () => {
  const { clock, calendar, view } = await mount('digital-workspace', 'en', undefined, 'calendar');
  await fireEvent.press(view.getByTestId('month-prev'));
  await waitFor(() => expect(view.getByText('November 2026')).toBeTruthy());
  const readsBefore = calendar.reads();
  await act(async () => {
    clock.setNow('2027-01-01T00:01:00Z');
    clock.foreground();
  });
  expect(view.getByText('November 2026')).toBeTruthy();
  expect(view.getByTestId('day-1').props.accessibilityState.selected).toBe(true);
  expect(calendar.reads()).toBe(readsBefore);
  await fireEvent.press(view.getByTestId('month-today'));
  await waitFor(() => expect(view.getByText('January 2027')).toBeTruthy());
  await view.unmount();
});

it('follows leap day and the following month from the same absolute date', async () => {
  const clock = dateClock('2028-02-28T23:59:00Z');
  const { view } = await mount('modern-minimal', 'en', clock, 'calendar');
  await waitFor(() => expect(view.getByText('February 2028')).toBeTruthy());
  await act(async () => {
    clock.setNow('2028-02-29T00:00:00Z');
    clock.foreground();
  });
  expect(view.getByTestId('day-29').props.accessibilityState.selected).toBe(true);
  expect(view.getByTestId('day-29').props.accessibilityLabel).toContain('Today');
  await act(async () => {
    clock.setNow('2028-03-01T00:00:00Z');
    clock.foreground();
  });
  await waitFor(() => expect(view.getByText('March 2028')).toBeTruthy());
  expect(view.getByTestId('day-1').props.accessibilityState.selected).toBe(true);
  await view.unmount();
});

it('reprojects overdue tasks without date writes and keeps completion and reopening semantics', async () => {
  const { clock, tasks, view } = await mount('digital-workspace', 'en', undefined, 'tasks');
  await waitFor(() => expect(view.getByTestId('task-t1')).toBeTruthy());
  expect(view.queryByText(/Overdue · December 31, 2026/)).toBeNull();
  await act(async () => {
    clock.setNow('2027-01-01T00:01:00Z');
    clock.foreground();
  });
  await waitFor(() => expect(view.getByText(/Overdue · December 31, 2026/)).toBeTruthy());
  await fireEvent.press(view.getByTestId('task-t1'));
  await fireEvent.press(view.getByTestId('task-status-all'));
  await waitFor(() =>
    expect(view.getByTestId('task-t1').props.accessibilityState.checked).toBe(true),
  );
  expect(view.queryByText(/Overdue · December 31, 2026/)).toBeNull();
  await fireEvent.press(view.getByTestId('task-t1'));
  await waitFor(() => expect(view.getByText(/Overdue · December 31, 2026/)).toBeTruthy());
  expect((await tasks.repository.getActive('t1'))?.dueLocalDate).toBe('2026-12-31');
  await view.unmount();
});

it('reconciles delayed timers, zones, DST, and offline Today without a second subscription', async () => {
  const clock = dateClock('2026-03-29T21:59:00Z', 'Europe/Berlin');
  const { view, calendar } = await mount('modern-minimal', 'en', clock);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('Unexpected network request');
  };
  try {
    const delayed = clock.delayedTimer();
    await act(async () => {
      clock.setNow('2026-03-29T22:01:00Z');
      delayed?.();
    });
    await waitFor(() => expect(view.getByText('March 30')).toBeTruthy());
    const reads = calendar.reads();
    await act(async () => {
      clock.setZone('UTC');
      clock.foreground();
    });
    await waitFor(() => expect(view.getByText('March 29')).toBeTruthy());
    expect(calendar.reads()).toBe(reads + 1);
    expect(clock.counts().subscriptions).toBe(1);
  } finally {
    globalThis.fetch = originalFetch;
    await view.unmount();
  }
});

it('reprojects appointment time after a same-date zone change without changing its stored instant', async () => {
  const clock = dateClock('2026-12-31T12:00:00Z');
  const { view, calendar, before } = await mount('modern-minimal', 'en', clock);
  await waitFor(() => expect(view.getByText('December agenda')).toBeTruthy());
  expect(view.getByText('09:00')).toBeTruthy();
  const initialReads = calendar.reads();
  await act(async () => {
    clock.setZone('Europe/Berlin');
    clock.foreground();
  });
  await waitFor(() => expect(calendar.reads()).toBe(initialReads + 1));
  expect(view.getByText('December agenda')).toBeTruthy();
  expect(view.getByText('10:00')).toBeTruthy();
  expect(JSON.stringify([...calendar.rows.values()])).toBe(before);
  await view.unmount();
});

it('drops an old month query that resolves after rollover', async () => {
  const { clock, calendar, view } = await mount('modern-minimal', 'en');
  const originalList = calendar.deps.repository.listOverlapping;
  let releaseOld!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  let held = false;
  calendar.deps.repository.listOverlapping = async (query) => {
    const rows = await originalList(query);
    if (!held) {
      held = true;
      await gate;
    }
    return rows;
  };
  await fireEvent.press(view.getByTestId('nav-calendar'));
  await waitFor(() => expect(held).toBe(true));
  await act(async () => {
    clock.setNow('2027-01-01T00:01:00Z');
    clock.foreground();
  });
  await waitFor(() => expect(view.getByText('January 2027')).toBeTruthy());
  await act(async () => releaseOld());
  await fireEvent.press(view.getByTestId('day-31'));
  expect(view.queryByText('December agenda')).toBeNull();
  await view.unmount();
});
