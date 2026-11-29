// Temporary Phase 2B-1A route fixture. Synthetic rows only; no production Calendar imports.
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import * as SQLite from 'expo-sqlite';

type Probe = Record<string, unknown>;
type Row = { id: string; revision: number; payload: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function runProbe(): Promise<Probe> {
  const report: Probe = { result: 'FAIL', checks: [] as string[], events: [] as string[] };
  const checks = report.checks as string[];
  const events = report.events as string[];
  const check = (value: unknown, label: string) => {
    if (!value) throw new Error(label);
    checks.push(label);
  };
  const db = await SQLite.openDatabaseAsync('phase2b1a-expo-fixture.db');
  try {
    const mode = new URLSearchParams(window.location.search).get('mode');
    if (mode === 'interrupt-start') {
      await db.execAsync(
        'CREATE TABLE IF NOT EXISTS tx_probe (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL) STRICT',
      );
      await db.execAsync('DELETE FROM tx_probe');
      await db.execAsync('BEGIN');
      await db.runAsync(
        'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
        'interrupted',
        1,
        'uncommitted',
      );
      window.location.replace('/tx-verification?mode=interrupt-check');
      return await new Promise<Probe>(() => {});
    }
    if (mode === 'interrupt-check') {
      check(
        (await db.getFirstAsync('SELECT id FROM tx_probe WHERE id=?', 'interrupted')) === null,
        'navigation interruption rolls back uncommitted row',
      );
      report.result = 'PASS';
      return report;
    }
    if (mode === 'conflict-check') {
      const reopened = await SQLite.openDatabaseAsync('phase2b1a-conflict-fixture.db', {
        useNewConnection: true,
      });
      try {
        report.persistedConflictRow = await reopened.getFirstAsync<Row>(
          'SELECT * FROM tx_probe WHERE id=?',
          'base',
        );
        report.integrity = await reopened.getAllAsync('PRAGMA integrity_check');
        check(
          (report.persistedConflictRow as Row | null)?.revision === 2,
          'conflict row reopened at revision two',
        );
        report.result = 'PASS';
      } finally {
        await reopened.closeAsync();
      }
      return report;
    }
    if (mode === 'reload') {
      report.finalRows = await db.getAllAsync<Row>('SELECT * FROM tx_probe ORDER BY id');
      check(
        (report.finalRows as Row[]).length === 5,
        'application reload retains five committed rows',
      );
      check(
        (report.finalRows as Row[]).find((row) => row.id === 'one')?.revision === 2,
        'application reload retains revision',
      );
      report.result = 'PASS';
      return report;
    }
    if (mode === 'independent') {
      const first = await SQLite.openDatabaseAsync('phase2b1a-independent-fixture.db', {
        useNewConnection: true,
      });
      const second = await SQLite.openDatabaseAsync('phase2b1a-independent-fixture.db', {
        useNewConnection: true,
      });
      try {
        report.firstDatabase = await first.getAllAsync('PRAGMA database_list');
        report.secondDatabase = await second.getAllAsync('PRAGMA database_list');
        report.journalMode = await first.getAllAsync('PRAGMA journal_mode');
        await first.execAsync(
          'CREATE TABLE IF NOT EXISTS tx_probe (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL) STRICT',
        );
        await first.execAsync('DELETE FROM tx_probe');
        await first.runAsync(
          'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
          'base',
          1,
          'base',
        );
        check(
          (await second.getFirstAsync<Row>('SELECT * FROM tx_probe WHERE id=?', 'base'))
            ?.payload === 'base',
          'both connections see committed base row',
        );
        await first.execAsync('BEGIN IMMEDIATE');
        events.push('A BEGIN IMMEDIATE');
        await first.runAsync(
          'UPDATE tx_probe SET revision=2,payload=? WHERE id=?',
          'A-uncommitted',
          'base',
        );
        events.push('A UPDATE base revision 2');
        report.aInTransaction = await first.isInTransactionAsync();
        report.bInTransaction = await second.isInTransactionAsync();
        report.bReadDuringA = await second.getFirstAsync<Row>(
          'SELECT * FROM tx_probe WHERE id=?',
          'base',
        );
        events.push('B SELECT base');
        try {
          report.bInsert = await second.runAsync(
            'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
            'B-committed',
            1,
            'B',
          );
          events.push('B INSERT independently committed');
        } catch (error) {
          report.bInsertError = String(error);
          events.push('B INSERT failed');
        }
        await first.execAsync('ROLLBACK');
        events.push('A ROLLBACK');
        report.afterRollbackA = await first.getAllAsync<Row>('SELECT * FROM tx_probe ORDER BY id');
        report.afterRollbackB = await second.getAllAsync<Row>('SELECT * FROM tx_probe ORDER BY id');
        report.integrity = await first.getAllAsync('PRAGMA integrity_check');
        check(
          report.aInTransaction === true && report.bInTransaction === false,
          'A and B have separate transaction state',
        );
        check(
          (report.bReadDuringA as Row).payload === 'base',
          'B does not see uncommitted A update',
        );
        if (!report.bInsertError)
          check(
            (report.afterRollbackA as Row[]).some((row) => row.id === 'B-committed'),
            'independent B commit survives A rollback',
          );
        report.result = 'PASS';
      } catch (error) {
        report.error = String(error instanceof Error ? error.stack : error);
      } finally {
        await first.closeAsync();
        await second.closeAsync();
      }
      return report;
    }
    if (mode === 'conflict') {
      const first = await SQLite.openDatabaseAsync('phase2b1a-conflict-fixture.db', {
        useNewConnection: true,
      });
      const second = await SQLite.openDatabaseAsync('phase2b1a-conflict-fixture.db', {
        useNewConnection: true,
      });
      try {
        await first.execAsync(
          'CREATE TABLE IF NOT EXISTS tx_probe (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL) STRICT',
        );
        await first.execAsync('DELETE FROM tx_probe');
        await first.runAsync(
          'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
          'base',
          1,
          'base',
        );
        await first.execAsync('BEGIN IMMEDIATE');
        events.push('A BEGIN IMMEDIATE');
        report.aUpdate = await first.runAsync(
          'UPDATE tx_probe SET revision=revision+1,payload=? WHERE id=? AND revision=?',
          'A',
          'base',
          1,
        );
        events.push('A CAS revision 1 to 2');
        report.bRead = await second.getFirstAsync<Row>('SELECT * FROM tx_probe WHERE id=?', 'base');
        try {
          report.bUpdate = await second.runAsync(
            'UPDATE tx_probe SET revision=revision+1,payload=? WHERE id=? AND revision=?',
            'B',
            'base',
            1,
          );
          events.push('B CAS revision 1 to 2');
        } catch (error) {
          report.bUpdateError = String(error);
          events.push('B CAS error');
        }
        try {
          await first.execAsync('COMMIT');
          report.aCommit = 'success';
          events.push('A COMMIT');
        } catch (error) {
          report.aCommit = String(error);
          events.push('A COMMIT error');
          try {
            await first.execAsync('ROLLBACK');
          } catch {}
        }
        report.afterA = await first.getFirstAsync<Row>('SELECT * FROM tx_probe WHERE id=?', 'base');
        report.afterB = await second.getFirstAsync<Row>(
          'SELECT * FROM tx_probe WHERE id=?',
          'base',
        );
        report.integrity = await first.getAllAsync('PRAGMA integrity_check');
        report.bothStaleUpdatesAccepted =
          (report.aUpdate as { changes: number }).changes === 1 &&
          (report.bUpdate as { changes: number } | undefined)?.changes === 1;
        report.result = report.bothStaleUpdatesAccepted ? 'FAIL' : 'PASS';
      } catch (error) {
        report.error = String(error instanceof Error ? error.stack : error);
      } finally {
        await first.closeAsync();
        await second.closeAsync();
      }
      return report;
    }
    report.sqliteVersion = (
      await db.getFirstAsync<{ version: string }>('SELECT sqlite_version() AS version')
    )?.version;
    report.databaseList = await db.getAllAsync('PRAGMA database_list');
    report.journalMode = await db.getAllAsync('PRAGMA journal_mode');
    await db.execAsync(
      'CREATE TABLE IF NOT EXISTS tx_probe (id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL) STRICT',
    );
    await db.execAsync('DELETE FROM tx_probe');
    await db.runAsync(
      'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
      'base',
      1,
      'base',
    );
    check(
      (await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM tx_probe'))?.n === 1,
      'runAsync insert',
    );

    const prepared = await db.prepareAsync(
      'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
    );
    try {
      await prepared.executeAsync(['prepared', 1, 'prepared']);
    } finally {
      await prepared.finalizeAsync();
    }
    check(
      (await db.getFirstAsync<Row>('SELECT * FROM tx_probe WHERE id=?', 'prepared'))?.payload ===
        'prepared',
      'prepared insert',
    );

    try {
      await db.withExclusiveTransactionAsync(async () => {});
      report.exclusiveWeb = 'unexpectedly accepted';
    } catch (error) {
      report.exclusiveWeb = String(error);
    }
    check(
      String(report.exclusiveWeb).includes('not supported on web'),
      'exclusive API rejects web',
    );

    let rollbackError = '';
    try {
      await db.withTransactionAsync(async () => {
        events.push('rollback begin');
        await db.runAsync(
          'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
          'rolled-back',
          1,
          'temp',
        );
        events.push('rollback insert');
        throw new Error('synthetic rollback');
      });
    } catch (error) {
      rollbackError = String(error);
    }
    check(rollbackError.includes('synthetic rollback'), 'transaction propagates failure');
    check(
      (await db.getFirstAsync('SELECT id FROM tx_probe WHERE id=?', 'rolled-back')) === null,
      'transaction rollback removes own row',
    );

    // The default matching open aliases the same underlying web connection.
    const alias = await SQLite.openDatabaseAsync('phase2b1a-expo-fixture.db');
    const separate = await SQLite.openDatabaseAsync('phase2b1a-expo-fixture.db', {
      useNewConnection: true,
    });
    try {
      await db.execAsync('BEGIN');
      report.aliasInTransaction = await alias.isInTransactionAsync();
      report.separateInTransaction = await separate.isInTransactionAsync();
      await db.execAsync('ROLLBACK');
    } finally {
      await alias.closeAsync();
      await separate.closeAsync();
    }
    check(
      report.aliasInTransaction === true && report.separateInTransaction === false,
      'default alias shares transaction; new connection does not',
    );

    // A same-connection query outside withTransactionAsync can join its transaction.
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const interrupted = db
      .withTransactionAsync(async () => {
        await db.runAsync(
          'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
          'inside',
          1,
          'inside',
        );
        entered();
        await hold;
        throw new Error('rollback joined work');
      })
      .catch((error: unknown) => String(error));
    await started;
    events.push('same connection transaction open');
    await db.runAsync(
      'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
      'outside',
      1,
      'outside',
    );
    events.push('outside insert completed');
    release();
    await interrupted;
    check(
      (await db.getFirstAsync('SELECT id FROM tx_probe WHERE id=?', 'inside')) === null,
      'inside insert rolled back',
    );
    check(
      (await db.getFirstAsync('SELECT id FROM tx_probe WHERE id=?', 'outside')) === null,
      'uncoordinated same-connection insert joined rollback',
    );

    let tail: Promise<unknown> = Promise.resolve();
    const serial = <T,>(work: () => Promise<T>): Promise<T> => {
      const next = tail.then(work, work);
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    };
    const transaction = <T,>(work: () => Promise<T>): Promise<T> =>
      serial(async () => {
        let value!: T;
        await db.withTransactionAsync(async () => {
          value = await work();
        });
        return value;
      });
    const read = <T,>(work: () => Promise<T>) => serial(work);
    const create = (id: string) =>
      transaction(async () => {
        const result = await db.runAsync(
          'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
          id,
          1,
          id,
        );
        return result.changes;
      });
    const update = (id: string, expected: number, payload: string) =>
      transaction(async () => {
        const result = await db.runAsync(
          'UPDATE tx_probe SET payload=?,revision=revision+1 WHERE id=? AND revision=?',
          payload,
          id,
          expected,
        );
        return result.changes === 1 ? 'updated' : 'conflict';
      });
    const creates = await Promise.all([create('one'), create('two'), create('three')]);
    check(
      creates.every((count) => count === 1),
      'queued concurrent creates',
    );
    const updates = await Promise.all([update('one', 1, 'first'), update('one', 1, 'stale')]);
    check(updates.join(',') === 'updated,conflict', 'queued stale revision conflict');
    check(
      (await read(() => db.getFirstAsync<Row>('SELECT * FROM tx_probe WHERE id=?', 'one')))
        ?.revision === 2,
      'revision increment once',
    );

    let queuedFailure = '';
    try {
      await transaction(async () => {
        await db.runAsync(
          'INSERT INTO tx_probe (id,revision,payload) VALUES (?,?,?)',
          'partial',
          1,
          'partial',
        );
        throw new Error('synthetic interrupted command');
      });
    } catch (error) {
      queuedFailure = String(error);
    }
    check(queuedFailure.includes('synthetic interrupted command'), 'queued failure propagates');
    check(
      (await read(() => db.getFirstAsync('SELECT id FROM tx_probe WHERE id=?', 'partial'))) ===
        null,
      'queued failure leaves no partial row',
    );

    let writing!: () => void;
    let continueWrite!: () => void;
    const writeStarted = new Promise<void>((resolve) => {
      writing = resolve;
    });
    const writeHold = new Promise<void>((resolve) => {
      continueWrite = resolve;
    });
    const write = transaction(async () => {
      await db.runAsync(
        'UPDATE tx_probe SET payload=?,revision=revision+1 WHERE id=? AND revision=?',
        'after-read',
        'two',
        1,
      );
      writing();
      await writeHold;
    });
    await writeStarted;
    let readFinished = false;
    const during = read(async () => {
      const row = await db.getFirstAsync<Row>('SELECT * FROM tx_probe WHERE id=?', 'two');
      readFinished = true;
      return row;
    });
    await sleep(30);
    check(!readFinished, 'queued read waits for write');
    continueWrite();
    await write;
    check((await during)?.revision === 2, 'queued read sees committed revision');

    report.finalRows = await read(() => db.getAllAsync<Row>('SELECT * FROM tx_probe ORDER BY id'));
    check((report.finalRows as Row[]).length === 5, 'no partial or lost fixture rows');
    report.result = 'PASS';
  } catch (error) {
    report.error = String(error instanceof Error ? error.stack : error);
  } finally {
    await db.closeAsync();
  }
  return report;
}

export function ExpoTransactionProbe() {
  const [result, setResult] = useState<Probe>({ result: 'PENDING' });
  useEffect(() => {
    runProbe()
      .then(setResult)
      .catch((error) => setResult({ result: 'FAIL', error: String(error) }));
  }, []);
  return <Text testID="expo-tx-result">{JSON.stringify(result)}</Text>;
}
