import { useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { Text, View } from 'react-native';
import { openDatabaseAsync } from 'expo-sqlite';

import { calendarDatabase } from '../../src/features/calendar/infrastructure/calendar-database';
import { getWebStorageOwnershipController } from '../../src/storage/web-storage-ownership';

export function CalendarFirstGate({ children }: PropsWithChildren) {
  const [status, setStatus] = useState('RUNNING');
  useEffect(() => {
    calendarDatabase
      .run(async (db) => {
        const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
        return version?.user_version;
      })
      .then(
        (version) => setStatus(`PASS ${version}`),
        (error) => setStatus(`FAIL ${String(error)}`),
      );
  }, []);
  if (status === 'PASS 1') return children;
  return <Text testID="g1-first-status">{status}</Text>;
}

async function run(mode: string) {
  const ownership = getWebStorageOwnershipController().getSnapshot();
  if (mode === 'settings-only' || mode === 'calendar-settings') return { mode, ownership };
  if (mode === 'calendar-only-long') {
    const filename = 'phase2b2b-rollback-a74c7e61-d163-4a26-9c1a-bb1475d683e5.db';
    const db = await openDatabaseAsync(filename);
    const path = db.databasePath;
    await db.closeAsync();
    return { mode, ownership, path };
  }
  const calendar = await calendarDatabase.run(async (db) => {
    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    return { version: version?.user_version, path: db.databasePath, options: db.options };
  });
  if (mode === 'settings-calendar' || mode === 'calendar-only')
    return { mode, ownership, calendar };
  if (mode.startsWith('settings-calendar-third-')) {
    const length = Number(mode.match(/length-(\d+)$/)?.[1]);
    const filename = Number.isInteger(length)
      ? `${'x'.repeat(length - 5)}.db`
      : mode.endsWith('short')
        ? 'r.db'
        : 'phase2b2b-rollback-a74c7e61-d163-4a26-9c1a-bb1475d683e5.db';
    const db = await openDatabaseAsync(filename);
    const path = db.databasePath;
    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    await db.closeAsync();
    return { mode, ownership, calendar, third: { path, version: version?.user_version } };
  }
  throw new Error(`Unknown mode ${mode}`);
}

export default function G1IsolationProbe() {
  const [status, setStatus] = useState('RUNNING');
  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get('mode') ?? 'settings-only';
    run(mode).then(
      (result) => setStatus(`PASS ${JSON.stringify(result)}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, []);
  return (
    <View>
      <Text testID="g1-isolation-result">{status}</Text>
    </View>
  );
}
