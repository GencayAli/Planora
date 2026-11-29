import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';
import { SqliteAppointmentRepository } from '../../src/features/calendar/infrastructure/sqlite-appointment-repository';
import { featureDatabase } from '../../src/storage/feature-database';

export default function DbInitProbe() {
  const { ready } = useDesignSelection();
  const started = useRef(false);
  const [status, setStatus] = useState('RUNNING');
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    (async () => {
      const start = performance.now();
      const version = await featureDatabase.run(async (db) =>
        db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'),
      );
      const initializedMs = performance.now() - start;
      const repeated = performance.now();
      await featureDatabase.run(async (db) => db.getFirstAsync('PRAGMA user_version'));
      const repeatMs = performance.now() - repeated;
      if (version?.user_version !== 3) throw new Error('Unexpected shared schema version');
      const startUtcMs = Date.parse('2026-11-20T09:00:00Z');
      const endUtcMs = startUtcMs + 3_600_000;
      await featureDatabase.run(async (db) => {
        await db.withTransactionAsync(async () => {
          for (let i = 0; i < 100; i++)
            await db.runAsync(
              `INSERT INTO calendar_appointments
                (id, title, profile_key, time_zone_id, start_local_date, start_local_time,
                 start_offset_seconds, start_utc_ms, end_local_date, end_local_time,
                 end_offset_seconds, end_utc_ms, created_at_utc_ms, modified_at_utc_ms, revision)
               VALUES (?, 'Synthetic audit', 'work', 'UTC', '2026-11-20', '09:00', 0, ?,
                 '2026-11-20', '10:00', 0, ?, 100, 100, 1)`,
              `123e4567-e89b-42d3-a456-${String(426614175000 + i)}`,
              startUtcMs,
              endUtcMs,
            );
        });
      });
      const repository = new SqliteAppointmentRepository();
      const queryMs: number[] = [];
      for (let i = 0; i < 20; i++) {
        const queryStart = performance.now();
        const rows = await repository.listOverlapping({ startUtcMs, endUtcMs });
        queryMs.push(performance.now() - queryStart);
        if (rows.length !== 100) throw new Error('Unexpected Calendar query result');
      }
      const sorted = queryMs.sort((a, b) => a - b);
      return {
        initializedMs: Math.round(initializedMs),
        repeatMs: Math.round(repeatMs),
        calendarQuery100: {
          minMs: Number(sorted[0]!.toFixed(2)),
          medianMs: Number(sorted[10]!.toFixed(2)),
          maxMs: Number(sorted.at(-1)!.toFixed(2)),
        },
      };
    })().then(
      (value) => setStatus(`PASS ${JSON.stringify(value)}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, [ready]);
  return (
    <View>
      <Text testID="phase5a-db-init-result">{status}</Text>
    </View>
  );
}
