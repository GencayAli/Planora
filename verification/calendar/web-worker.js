// Disposable Phase 2B-1 browser probe. It uses Expo's bundled wa-sqlite WASM
// directly so it cannot establish behavior of Expo's higher-level transaction API.
/* global importScripts, Module */
self.onmessage = async ({ data: { mode } }) => {
  const evidence = { result: 'FAIL', mode, checks: [] };
  let db;
  let sqlite;
  try {
    importScripts('/node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.js');
    const base = '/node_modules/expo-sqlite/web/wa-sqlite/';
    const [api, vfsModule, memoryModule, constants] = await Promise.all([
      import(`${base}sqlite-api.js`),
      import(`${base}AccessHandlePoolVFS.js`),
      import(`${base}MemoryVFS.js`),
      import(`${base}sqlite-constants.js`),
    ]);
    const wasm = await Module({ locateFile: () => `${base}wa-sqlite.wasm` });
    sqlite = api.Factory(wasm);
    const persistent = await vfsModule.AccessHandlePoolVFS.create(
      'planora-phase2b1-disposable',
      wasm,
    );
    const memory = await memoryModule.MemoryVFS.create('planora-phase2b1-memory', wasm);
    sqlite.vfs_register(persistent, true);
    sqlite.vfs_register(memory, false);
    const flags = constants.SQLITE_OPEN_READWRITE | constants.SQLITE_OPEN_CREATE;
    db = await sqlite.open_v2('phase2b1-fixture.db', flags, persistent.name);
    const query = async (connection, sql) => {
      const rows = [];
      await sqlite.exec(connection, sql, (row, names) => {
        rows.push(Object.fromEntries(names.map((name, i) => [name, row[i]])));
      });
      return rows;
    };
    const bind = async (connection, sql, params) => {
      for await (const stmt of sqlite.statements(connection, sql)) {
        params.forEach((value, i) => {
          if (typeof value === 'string') sqlite.bind_text(stmt, i + 1, value);
          else if (typeof value === 'number') sqlite.bind_int(stmt, i + 1, value);
          else throw new Error(`unsupported fixture parameter ${typeof value}`);
        });
        await sqlite.step(stmt);
      }
    };
    const check = (condition, name) => {
      if (!condition) throw new Error(name);
      evidence.checks.push(name);
    };

    const wall = (instant, zone) => {
      const pieces = Object.fromEntries(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        })
          .formatToParts(instant)
          .map(({ type, value }) => [type, value]),
      );
      return `${pieces.year}-${pieces.month}-${pieces.day} ${pieces.hour}:${pieces.minute}`;
    };
    check(
      wall(Date.UTC(2026, 2, 29, 0, 30), 'Europe/Berlin') === '2026-03-29 01:30' &&
        wall(Date.UTC(2026, 2, 29, 1, 30), 'Europe/Berlin') === '2026-03-29 03:30',
      'browser IANA DST gap mapping',
    );
    check(
      wall(Date.UTC(2026, 9, 25, 0, 30), 'Europe/Berlin') === '2026-10-25 02:30' &&
        wall(Date.UTC(2026, 9, 25, 1, 30), 'Europe/Berlin') === '2026-10-25 02:30',
      'browser IANA overlap has two explicit instants',
    );
    check(
      wall(Date.UTC(2026, 10, 16, 1), 'Europe/Berlin').startsWith('2026-11-16') &&
        wall(Date.UTC(2026, 10, 16, 1), 'America/Los_Angeles').startsWith('2026-11-15'),
      'browser device-zone display change leaves instant fixed',
    );

    evidence.sqliteVersion = (await query(db, 'SELECT sqlite_version() AS version'))[0].version;
    check(
      Number(evidence.sqliteVersion.split('.')[1]) >= 37 ||
        Number(evidence.sqliteVersion.split('.')[0]) > 3,
      'bundled web SQLite version supports STRICT',
    );
    evidence.opfsAvailable = typeof navigator.storage?.getDirectory === 'function';
    check(evidence.opfsAvailable, 'OPFS available in disposable Chrome profile');
    evidence.storageEstimate = await navigator.storage.estimate();
    check(
      Number.isFinite(evidence.storageEstimate.quota) && evidence.storageEstimate.quota > 0,
      'browser reports available storage quota',
    );

    if (mode === 'write') {
      await sqlite.exec(
        db,
        'CREATE TABLE IF NOT EXISTS feasibility_fixture (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision >= 1)) STRICT',
      );
      await sqlite.exec(db, 'DELETE FROM feasibility_fixture');
      const id = 'a774d22a-65f0-48b0-91a0-699cd449a111';
      const appointment = {
        id,
        profileKey: 'work',
        timeZoneId: 'Europe/Berlin',
        start: {
          localDate: '2030-06-01',
          localTime: '09:00',
          offsetSeconds: 3600,
          instantUtcMs: Date.UTC(2030, 5, 1, 8),
        },
        end: {
          localDate: '2030-06-01',
          localTime: '10:00',
          offsetSeconds: 3600,
          instantUtcMs: Date.UTC(2030, 5, 1, 9),
        },
        revision: 4,
        deletedAtUtcMs: null,
      };
      const payload = JSON.stringify(appointment);
      await bind(db, 'INSERT INTO feasibility_fixture (id,payload,revision) VALUES (?,?,?)', [
        id,
        payload,
        4,
      ]);
      check(
        (await query(db, 'SELECT count(*) AS n FROM feasibility_fixture'))[0].n === 1,
        'bound insert',
      );
      const injection = "x'); DROP TABLE feasibility_fixture; --";
      await bind(db, 'INSERT INTO feasibility_fixture (id,payload,revision) VALUES (?,?,?)', [
        'probe-injection',
        injection,
        1,
      ]);
      check(
        (await query(db, "SELECT payload FROM feasibility_fixture WHERE id='probe-injection'"))[0]
          .payload === injection,
        'parameterized statement keeps SQL inert',
      );
      await sqlite.exec(db, "DELETE FROM feasibility_fixture WHERE id='probe-injection'");

      await sqlite.exec(db, 'BEGIN');
      await bind(db, 'INSERT INTO feasibility_fixture (id,payload,revision) VALUES (?,?,?)', [
        'rollback',
        'synthetic',
        1,
      ]);
      await sqlite.exec(db, 'ROLLBACK');
      check(
        (await query(db, "SELECT count(*) AS n FROM feasibility_fixture WHERE id='rollback'"))[0]
          .n === 0,
        'transaction rollback',
      );

      const initialVersion = (await query(db, 'PRAGMA user_version'))[0].user_version;
      await sqlite.exec(db, 'BEGIN; PRAGMA user_version = 7; ROLLBACK');
      check(
        (await query(db, 'PRAGMA user_version'))[0].user_version === initialVersion,
        'schema version rollback',
      );
      await sqlite.exec(db, 'PRAGMA user_version = 1');
      check(
        (await query(db, 'PRAGMA user_version'))[0].user_version === 1,
        'schema version commit',
      );

      let strictRejected = false;
      try {
        await bind(db, 'INSERT INTO feasibility_fixture (id,payload,revision) VALUES (?,?,?)', [
          'wrong-type',
          'synthetic',
          'not-integer',
        ]);
      } catch {
        strictRejected = true;
      }
      check(strictRejected, 'STRICT rejects non-integer revision');

      await sqlite.exec(db, 'BEGIN');
      const snapshot = await query(
        db,
        'SELECT id,payload,revision FROM feasibility_fixture ORDER BY id',
      );
      await sqlite.exec(db, 'COMMIT');
      const body = JSON.stringify({ formatVersion: 1, schemaVersion: 1, records: snapshot });
      const digest = async (value) =>
        Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
        )
          .map((x) => x.toString(16).padStart(2, '0'))
          .join('');
      const backup = { body, sha256: await digest(body) };
      check(backup.sha256 === (await digest(backup.body)), 'consistent logical export digest');
      const endpointValid = (endpoint) => {
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(endpoint.localDate) ||
          !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endpoint.localTime)
        )
          return false;
        const [year, month, day] = endpoint.localDate.split('-').map(Number);
        const [hour, minute] = endpoint.localTime.split(':').map(Number);
        const localMs = Date.UTC(year, month - 1, day, hour, minute);
        return (
          new Date(localMs).toISOString().slice(0, 10) === endpoint.localDate &&
          Number.isSafeInteger(endpoint.offsetSeconds) &&
          Number.isSafeInteger(endpoint.instantUtcMs) &&
          endpoint.instantUtcMs === localMs - endpoint.offsetSeconds * 1000
        );
      };
      const validateBackup = async (candidate) => {
        if (candidate.sha256 !== (await digest(candidate.body))) throw new Error('digest mismatch');
        const parsed = JSON.parse(candidate.body);
        if (
          parsed.formatVersion !== 1 ||
          parsed.schemaVersion !== 1 ||
          !Array.isArray(parsed.records)
        )
          throw new Error('unsupported version');
        const ids = new Set();
        for (const row of parsed.records) {
          const item = JSON.parse(row.payload);
          if (
            !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
              item.id,
            ) ||
            ids.has(item.id) ||
            row.id !== item.id ||
            row.revision !== item.revision ||
            !['work', 'personal'].includes(item.profileKey) ||
            !item.timeZoneId ||
            !endpointValid(item.start) ||
            !endpointValid(item.end) ||
            item.end.instantUtcMs <= item.start.instantUtcMs
          )
            throw new Error('invalid appointment snapshot');
          ids.add(item.id);
        }
        return parsed;
      };
      let corruptRejected = false;
      try {
        await validateBackup({ ...backup, body: backup.body + 'corrupt' });
      } catch {
        corruptRejected = true;
      }
      check(corruptRejected, 'corrupted export rejected');
      let invalidTimeRejected = false;
      const altered = JSON.parse(backup.body);
      const alteredItem = JSON.parse(altered.records[0].payload);
      alteredItem.start.instantUtcMs += 1000;
      altered.records[0].payload = JSON.stringify(alteredItem);
      const alteredBody = JSON.stringify(altered);
      try {
        await validateBackup({ body: alteredBody, sha256: await digest(alteredBody) });
      } catch {
        invalidTimeRejected = true;
      }
      check(invalidTimeRejected, 'arithmetically invalid restored time rejected');
      const restored = await validateBackup(backup);
      check(restored.records.length === 1, 'versioned export validates');
      const staged = await sqlite.open_v2(':memory:', flags, memory.name);
      try {
        await sqlite.exec(
          staged,
          'CREATE TABLE feasibility_fixture (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL) STRICT',
        );
        for (const row of restored.records)
          await bind(
            staged,
            'INSERT INTO feasibility_fixture (id,payload,revision) VALUES (?,?,?)',
            [row.id, row.payload, row.revision],
          );
        const roundtrip = (await query(staged, 'SELECT payload FROM feasibility_fixture'))[0]
          .payload;
        check(roundtrip === payload, 'staged restore preserves ID and zone snapshot');
      } finally {
        await sqlite.close(staged);
      }
      check(
        (await query(db, 'SELECT count(*) AS n FROM feasibility_fixture'))[0].n === 1,
        'rejected restore leaves source untouched',
      );
      evidence.backupDigest = backup.sha256;
    } else if (mode === 'contention') {
      const second = await sqlite.open_v2('phase2b1-fixture.db', flags, persistent.name);
      evidence.connectionPointers = [db, second];
      try {
        await sqlite.exec(db, 'BEGIN IMMEDIATE');
        check(sqlite.get_autocommit(db) === 0, 'first connection entered transaction');
        await sqlite.exec(
          db,
          "UPDATE feasibility_fixture SET revision=revision+1 WHERE id='a774d22a-65f0-48b0-91a0-699cd449a111'",
        );
        check(sqlite.changes(db) === 1, 'first connection writes under transaction');
        try {
          await bind(
            second,
            'INSERT INTO feasibility_fixture (id,payload,revision) VALUES (?,?,?)',
            ['blocked-writer', 'synthetic', 1],
          );
          evidence.secondWriterBlocked = false;
        } catch (error) {
          evidence.secondWriterBlocked = true;
          evidence.secondWriterError = String(error);
        } finally {
          await sqlite.exec(db, 'ROLLBACK');
        }
        evidence.secondWriterPersisted =
          (
            await query(
              db,
              "SELECT count(*) AS n FROM feasibility_fixture WHERE id='blocked-writer'",
            )
          )[0].n === 1;
        evidence.firstRevisionAfterRollback = (
          await query(
            db,
            "SELECT revision FROM feasibility_fixture WHERE id='a774d22a-65f0-48b0-91a0-699cd449a111'",
          )
        )[0].revision;
        if (evidence.secondWriterPersisted)
          await sqlite.exec(db, "DELETE FROM feasibility_fixture WHERE id='blocked-writer'");
        check(evidence.secondWriterBlocked, 'second connection blocked during write transaction');
        check(
          evidence.firstRevisionAfterRollback === 4,
          'first transaction rolled back under contention',
        );
      } finally {
        await sqlite.close(second);
      }
    } else {
      check(
        (await query(db, 'SELECT count(*) AS n FROM feasibility_fixture'))[0].n === 1,
        `${mode} retains synthetic record`,
      );
      check(
        (await query(db, 'PRAGMA user_version'))[0].user_version === 1,
        `${mode} retains schema version`,
      );
    }
    evidence.result = 'PASS';
  } catch (error) {
    evidence.error = String(error?.stack ?? error);
  } finally {
    if (db && sqlite) {
      try {
        await sqlite.close(db);
      } catch {}
    }
    self.postMessage(evidence);
  }
};
