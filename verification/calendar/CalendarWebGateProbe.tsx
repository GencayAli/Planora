import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { openDatabaseAsync } from 'expo-sqlite';

import { calendarDatabase } from '../../src/features/calendar/infrastructure/calendar-database';
import { migrateCalendarDatabase } from '../../src/features/calendar/infrastructure/calendar-schema';

const fixtureId = '123e4567-e89b-42d3-a456-426614174000';

async function runProbe() {
  let stage = 'Calendar first open and migration';
  try {
    const first = await calendarDatabase.run(async (db) => {
      const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      const sqlite = await db.getFirstAsync<{ sqlite_version: string }>(
        'SELECT sqlite_version() AS sqlite_version',
      );
      return { version: version?.user_version, sqlite: sqlite?.sqlite_version };
    });
    stage = 'Calendar repeated initialization';
    await calendarDatabase.run((db) => migrateCalendarDatabase(db));
    stage = 'Calendar synthetic row read or insert';
    const rowCount = await calendarDatabase.run(async (db) => {
      const count = await db.getFirstAsync<{ count: number }>(
        'SELECT count(*) AS count FROM calendar_appointments',
      );
      if (count?.count === 0) {
        await db.runAsync(
          `INSERT INTO calendar_appointments
          (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
           start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
           end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            fixtureId,
            'Synthetic web gate',
            'work',
            'Europe/Berlin',
            '2026-11-17',
            '09:00',
            3600,
            1794902400000,
            '2026-11-17',
            '10:00',
            3600,
            1794906000000,
            1794900000000,
            1794900000000,
            1,
          ],
        );
      }
      return (
        await db.getFirstAsync<{ count: number }>(
          'SELECT count(*) AS count FROM calendar_appointments',
        )
      )?.count;
    });

    const rollbackName = 'phase2b2b-r.db';
    stage = `rollback fixture open ${rollbackName}`;
    const rollback = await openDatabaseAsync(rollbackName);
    let rollbackMode: 'executed' | 'verified-existing' = 'verified-existing';
    try {
      stage = 'rollback fixture migration';
      const version = await rollback.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      if (version?.user_version === 0) {
        const failing = {
          getFirstAsync: rollback.getFirstAsync.bind(rollback),
          getAllAsync: rollback.getAllAsync.bind(rollback),
          execAsync: async (sql: string) => {
            await rollback.execAsync(sql);
            if (sql.includes('CREATE TABLE calendar_appointments')) {
              throw new Error('synthetic migration interruption');
            }
          },
          withTransactionAsync: rollback.withTransactionAsync.bind(rollback),
        } as Parameters<typeof migrateCalendarDatabase>[0];
        let rejected = false;
        try {
          await migrateCalendarDatabase(failing);
        } catch (error) {
          rejected = String(error).includes('synthetic migration interruption');
        }
        const after = await rollback.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
        const objects = await rollback.getAllAsync<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
        );
        if (!rejected || after?.user_version !== 0 || objects.length !== 0) {
          throw new Error('migration rollback failed');
        }
        rollbackMode = 'executed';
      } else if (version?.user_version !== 1) {
        throw new Error('unexpected rollback fixture version');
      }
      await migrateCalendarDatabase(rollback);
    } finally {
      await rollback.closeAsync();
    }

    const unknownName = 'phase2b2b-u.db';
    stage = `unknown-version fixture open ${unknownName}`;
    const unknown = await openDatabaseAsync(unknownName);
    try {
      stage = 'unknown-version fixture verification';
      const initial = await unknown.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      if (initial?.user_version === 0) await unknown.execAsync('PRAGMA user_version = 2');
      else if (initial?.user_version !== 2) throw new Error('unexpected unknown-version fixture');
      let rejected = false;
      try {
        await migrateCalendarDatabase(unknown);
      } catch (error) {
        rejected = String(error).includes('Unknown newer Calendar schema');
      }
      const version = await unknown.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      const objects = await unknown.getAllAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
      );
      if (!rejected || version?.user_version !== 2 || objects.length !== 0) {
        throw new Error('unknown version rejection failed');
      }
    } finally {
      await unknown.closeAsync();
    }

    if (first.version !== 1 || rowCount !== 1) throw new Error('Calendar persistence failed');
    return { ...first, rowCount, rollback: true, rollbackMode, unknownVersion: true };
  } catch (error) {
    throw new Error(`${stage}: ${String(error)}`);
  }
}

export default function CalendarWebGateProbe() {
  const [status, setStatus] = useState('RUNNING');
  useEffect(() => {
    runProbe().then(
      (result) => setStatus(`PASS ${JSON.stringify(result)}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, []);
  return (
    <View>
      <Text testID="calendar-web-gate-result">{status}</Text>
    </View>
  );
}
