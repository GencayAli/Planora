import * as Crypto from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';

import { IntlCalendarView } from '../features/calendar/infrastructure/intl-calendar-view';
import { IntlTimeZoneResolver } from '../features/calendar/infrastructure/intl-time-zone-resolver';
import { SqliteAppointmentRepository } from '../features/calendar/infrastructure/sqlite-appointment-repository';
import { SqliteTaskRepository } from '../features/tasks/infrastructure/sqlite-task-repository';
import { PrototypeApp } from '../prototype/PrototypeApp';
import type { ScreenId } from '../prototype/types';
import { notesDependencies } from '../composition/notes-dependencies';
import { SqliteNotesRepository } from '../features/notes/infrastructure/sqlite-notes-repository';
import { featureDatabase } from '../storage/feature-database';
import { useOptionalLiveMaintenance } from '../storage/LiveMaintenanceGate';
import { leaseFeatureRunner } from '../storage/operation-epoch';

const calendarDependencies = {
  repository: new SqliteAppointmentRepository(),
  resolver: new IntlTimeZoneResolver(),
  view: new IntlCalendarView(),
  ids: {
    newId: () => {
      if (!globalThis.crypto?.randomUUID) throw new Error('Secure appointment IDs unavailable');
      return globalThis.crypto.randomUUID();
    },
  },
  clock: { nowUtcMs: () => Date.now() },
};

const tasksDependencies = {
  repository: new SqliteTaskRepository(),
  ids: { newId: () => Crypto.randomUUID().toLowerCase() },
  clock: { nowUtcMs: () => Date.now() },
  localDate: {
    todayLocalDate: () => {
      const now = new Date();
      return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    },
  },
};

export default function Index({ initialScreen = 'dashboard' }: { initialScreen?: ScreenId }) {
  const maintenance = useOptionalLiveMaintenance();
  const [lease] = useState(() => maintenance?.epoch.lease());
  useEffect(() => () => lease?.retire(), [lease]);
  const dependencies = useMemo(() => {
    if (!lease)
      return { calendar: calendarDependencies, notes: notesDependencies, tasks: tasksDependencies };
    const runner = leaseFeatureRunner(featureDatabase, lease);
    return {
      calendar: { ...calendarDependencies, repository: new SqliteAppointmentRepository(runner) },
      notes: { ...notesDependencies, repository: new SqliteNotesRepository(runner) },
      tasks: { ...tasksDependencies, repository: new SqliteTaskRepository(runner) },
    };
  }, [lease]);
  return (
    <PrototypeApp
      calendarDependencies={dependencies.calendar}
      notesDependencies={dependencies.notes}
      tasksDependencies={dependencies.tasks}
      initialScreen={initialScreen}
      canNavigate={() => !maintenance || maintenance.epoch.isAccepting()}
    />
  );
}
