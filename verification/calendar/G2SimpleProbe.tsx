import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { calendarDatabase } from '../../src/features/calendar/infrastructure/calendar-database';
import { getWebStorageOwnershipController } from '../../src/storage/web-storage-ownership';

export default function G2SimpleProbe() {
  const [result, setResult] = useState('RUNNING');
  useEffect(() => {
    const ownership = getWebStorageOwnershipController().getSnapshot();
    calendarDatabase
      .run(async (db) => {
        const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
        return { ownership, path: db.databasePath, version: row?.user_version };
      })
      .then(
        (value) => setResult(`PASS ${JSON.stringify(value)}`),
        (error) => setResult(`FAIL ${String(error)}`),
      );
  }, []);
  return <Text testID="g2-simple-result">{result}</Text>;
}
