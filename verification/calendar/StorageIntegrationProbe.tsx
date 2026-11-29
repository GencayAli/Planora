// Disposable Phase 2B-1B fixture. Mounted temporarily in the normal Planora layout.
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { SQLiteStorage } from 'expo-sqlite/kv-store';

import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';

type Row = { id: string; revision: number; value: string };
type Probe = Record<string, unknown>;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runProbe(mode: string, settingsReadyAtStart: boolean): Promise<Probe> {
  const report: Probe = { result: 'FAIL', mode, settingsReadyAtStart, checks: [] as string[] };
  const checks = report.checks as string[];
  const check = (condition: unknown, label: string) => {
    if (!condition) throw new Error(label);
    checks.push(label);
  };
  let db: SQLite.SQLiteDatabase | null = null;
  const syntheticSettings = new SQLiteStorage('phase2b1b-synthetic-settings.db');
  try {
    if (mode === 'tab-owner' || mode === 'tab-waiter') {
      const probeWindow = window as typeof window & {
        __b1bState?: { status: string; error?: string };
        __b1bRelease?: () => void;
      };
      probeWindow.__b1bState = { status: 'waiting' };
      check(typeof navigator.locks?.request === 'function', 'Web Locks API available');
      await navigator.locks.request('phase2b1b-calendar-owner', { mode: 'exclusive' }, async () => {
        probeWindow.__b1bState = { status: 'acquired' };
        db = await SQLite.openDatabaseAsync('phase2b1b-tab-calendar-fixture.db');
        if (mode === 'tab-owner') {
          await db.execAsync(
            'CREATE TABLE IF NOT EXISTS integration_probe (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, value TEXT NOT NULL) STRICT',
          );
          await db.execAsync('DELETE FROM integration_probe');
          await db.runAsync(
            'INSERT INTO integration_probe (id,revision,value) VALUES (?,?,?)',
            'shared',
            1,
            'owner',
          );
          probeWindow.__b1bState = { status: 'holding' };
          await new Promise<void>((resolve) => {
            probeWindow.__b1bRelease = resolve;
          });
          report.ownerRow = await db.getFirstAsync<Row>(
            'SELECT * FROM integration_probe WHERE id=?',
            'shared',
          );
        } else {
          report.beforeUpdate = await db.getFirstAsync<Row>(
            'SELECT * FROM integration_probe WHERE id=?',
            'shared',
          );
          report.waiterUpdate = await db.runAsync(
            'UPDATE integration_probe SET revision=revision+1,value=? WHERE id=? AND revision=?',
            'waiter',
            'shared',
            1,
          );
          report.waiterStaleUpdate = await db.runAsync(
            'UPDATE integration_probe SET revision=revision+1,value=? WHERE id=? AND revision=?',
            'stale',
            'shared',
            1,
          );
          report.afterUpdate = await db.getFirstAsync<Row>(
            'SELECT * FROM integration_probe WHERE id=?',
            'shared',
          );
          check(
            (report.waiterUpdate as { changes: number }).changes === 1,
            'waiter applied one revision update',
          );
          check(
            (report.waiterStaleUpdate as { changes: number }).changes === 0,
            'waiter stale revision rejected',
          );
        }
        await db.closeAsync();
        db = null;
        probeWindow.__b1bState = { status: 'released' };
      });
      report.result = 'PASS';
      return report;
    }
    db = await SQLite.openDatabaseAsync('phase2b1b-calendar-fixture.db');
    report.calendarPath = db.databasePath;
    report.sqliteVersion = (
      await db.getFirstAsync<{ version: string }>('SELECT sqlite_version() AS version')
    )?.version;
    if (
      mode === 'reload-immediate' ||
      mode === 'reload-sequential' ||
      mode === 'restart' ||
      mode === 'offline'
    ) {
      report.rows = await db.getAllAsync<Row>('SELECT * FROM integration_probe ORDER BY id');
      check((report.rows as Row[]).length === 2, 'committed Calendar fixture rows survived reopen');
      check(
        (report.rows as Row[]).find((row) => row.id === 'one')?.revision === 2,
        'revision survived reopen',
      );
      report.result = 'PASS';
      return report;
    }
    await db.execAsync(
      'CREATE TABLE IF NOT EXISTS integration_probe (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, value TEXT NOT NULL) STRICT',
    );
    await db.execAsync('DELETE FROM integration_probe');
    let tail: Promise<unknown> = Promise.resolve();
    const serial = <T,>(work: () => Promise<T>): Promise<T> => {
      const next = tail.then(work, work);
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    };
    const transaction = <T,>(work: () => Promise<T>) =>
      serial(async () => {
        let result!: T;
        await db!.withTransactionAsync(async () => {
          result = await work();
        });
        return result;
      });
    const create = (id: string) =>
      transaction(
        async () =>
          (
            await db!.runAsync(
              'INSERT INTO integration_probe (id,revision,value) VALUES (?,?,?)',
              id,
              1,
              id,
            )
          ).changes,
      );
    const update = (id: string, expected: number, value: string) =>
      transaction(async () => {
        const result = await db!.runAsync(
          'UPDATE integration_probe SET revision=revision+1,value=? WHERE id=? AND revision=?',
          value,
          id,
          expected,
        );
        return result.changes === 1 ? 'updated' : 'conflict';
      });
    report.creates = await Promise.all([create('one'), create('two')]);
    check(
      (report.creates as number[]).every((n) => n === 1),
      'queued concurrent creates',
    );
    report.updates = await Promise.all([update('one', 1, 'first'), update('one', 1, 'stale')]);
    check(
      (report.updates as string[]).join(',') === 'updated,conflict',
      'queued revision conflict',
    );
    let failure = '';
    try {
      await transaction(async () => {
        await db!.runAsync(
          'INSERT INTO integration_probe (id,revision,value) VALUES (?,?,?)',
          'partial',
          1,
          'partial',
        );
        throw new Error('synthetic failure');
      });
    } catch (error) {
      failure = String(error);
    }
    check(failure.includes('synthetic failure'), 'transaction failure propagated');
    check(
      (await serial(() =>
        db!.getFirstAsync('SELECT id FROM integration_probe WHERE id=?', 'partial'),
      )) === null,
      'failed transaction rolled back',
    );

    let entered!: () => void;
    let release!: () => void;
    const writing = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writer = transaction(async () => {
      await db!.runAsync('UPDATE integration_probe SET value=? WHERE id=?', 'final', 'two');
      entered();
      await hold;
    });
    await writing;
    let readFinished = false;
    const reader = serial(async () => {
      const row = await db!.getFirstAsync<Row>('SELECT * FROM integration_probe WHERE id=?', 'two');
      readFinished = true;
      return row;
    });
    await wait(30);
    check(!readFinished, 'queued read waits for Calendar write');
    release();
    await writer;
    check((await reader)?.value === 'final', 'queued read sees committed Calendar write');

    await syntheticSettings.setItemAsync('synthetic-key', 'one');
    const settingsWrite = syntheticSettings.setItemAsync('synthetic-key', 'two');
    const calendarWrite = update('two', 1, 'after-concurrent-settings-write');
    await Promise.all([settingsWrite, calendarWrite]);
    check(
      (await syntheticSettings.getItemAsync('synthetic-key')) === 'two',
      'synthetic Settings-like database retained its write',
    );
    report.rows = await serial(() =>
      db!.getAllAsync<Row>('SELECT * FROM integration_probe ORDER BY id'),
    );
    check((report.rows as Row[]).length === 2, 'Calendar fixture retained two committed rows');
    check(
      (report.rows as Row[]).find((row) => row.id === 'two')?.revision === 2,
      'Calendar revision survived concurrent separate-database write',
    );
    report.result = 'PASS';
  } catch (error) {
    report.error = String(error instanceof Error ? error.stack : error);
    if (mode.startsWith('tab-')) {
      (window as typeof window & { __b1bState?: { status: string; error?: string } }).__b1bState = {
        status: 'error',
        error: String(error),
      };
    }
  } finally {
    try {
      await syntheticSettings.closeAsync();
      report.syntheticSettingsClosed = true;
    } catch (error) {
      report.syntheticSettingsCloseError = String(error);
    }
    if (db) {
      try {
        await db.closeAsync();
        report.calendarClosed = true;
      } catch (error) {
        report.calendarCloseError = String(error);
      }
    }
  }
  return report;
}

export function StorageIntegrationProbe() {
  const { ready, error } = useDesignSelection();
  const mode =
    typeof window === 'undefined'
      ? 'init-immediate'
      : new URLSearchParams(window.location.search).get('mode') || 'init-immediate';
  const [report, setReport] = useState<Probe>({ result: 'PENDING' });
  const started = useRef(false);
  const waitForSettings =
    mode === 'init-sequential' ||
    mode === 'reload-sequential' ||
    mode === 'restart' ||
    mode === 'offline' ||
    mode.startsWith('tab-');
  useEffect(() => {
    if (started.current || (waitForSettings && !ready)) return;
    started.current = true;
    runProbe(mode, ready)
      .then(setReport)
      .catch((cause) => setReport({ result: 'FAIL', error: String(cause) }));
  }, [mode, ready, waitForSettings]);
  return (
    <Text testID="storage-probe-result">
      {JSON.stringify({ ...report, settingsReady: ready, settingsError: error })}
    </Text>
  );
}
