# Phase 2B-2B-G2 Web SQLite handoff investigation

**Date:** 2026-11-17  
**Status:** Confirmed test-fixture OPFS pool exhaustion; corrected and verified on Expo Web. Phase 2B-2B repository work remains unapproved.

## Root cause and evidence

The handoff error was **SQLite code 14 (`SQLITE_CANTOPEN`) while writing the synthetic unknown-version database's rollback journal**, not a failure to acquire the Web Lock or open the Calendar database. The original probe generated fresh `r-<UUID>.db` and `u-<UUID>.db` files on every page load. Closing their SQLite connections left the persistent OPFS VFS file associations in place. The next tab recovered the prior files, then created two more fixture files. Expo's installed `AccessHandlePoolVFS` has a default capacity of **six physical files**; its `jOpen` reported `cannot create file` with size **6/6**, capacity 6, and zero available handles when SQLite requested the seventh file. The failed journal path was `./u-11ea636b-74cf-400b-972d-7260cf22f63c.db-journal`, **51 UTF-8 bytes**. It was below the separately established 56-byte filename boundary from [G1](PHASE2B2B_G1_SQLITE_OPEN_INVESTIGATION.md).

The first worker left four persistent associated paths: `ExpoSQLiteStorage`, `planora-calendar.db`, one random rollback fixture, and one random unknown-version fixture. On handoff, the new worker initialized its OPFS VFS with **six existing physical files**, four associated paths, and capacity six. It successfully opened Settings, Calendar, and a new rollback fixture. `closeAsync()` closed that rollback SQLite pointer, but the OPFS file remained associated. Opening a new unknown-version fixture raised the associated count to six; its `PRAGMA user_version = 2` needed a journal file and failed. This isolates the resource limit to the verification probe's repeated creation of database files. It is not evidence that an already opened Calendar connection lost data.

### Captured failure details

The diagnostic run temporarily forwarded the Expo worker's error code, stack, VFS state, and connection events. It used the installed Expo SQLite **3.53.3** Web runtime and a disposable Chrome profile:

```text
Error: Error code 14: unable to open database file
SQLite code: 14 (SQLITE_CANTOPEN)
    at L (http://127.0.0.1:47186/_expo/static/js/web/worker-9b07cefecd39a3a187e8089dd9731f8e.js:20:1109)
    at Object.step (http://127.0.0.1:47186/_expo/static/js/web/worker-9b07cefecd39a3a187e8089dd9731f8e.js:20:11739)
    at async _.exec (http://127.0.0.1:47186/_expo/static/js/web/worker-9b07cefecd39a3a187e8089dd9731f8e.js:20:7163)
    at async L (http://127.0.0.1:47186/_expo/static/js/web/worker-9b07cefecd39a3a187e8089dd9731f8e.js:9:3439)
    at async S (http://127.0.0.1:47186/_expo/static/js/web/worker-9b07cefecd39a3a187e8089dd9731f8e.js:9:875)
    at async self.onmessage (http://127.0.0.1:47186/_expo/static/js/web/worker-9b07cefecd39a3a187e8089dd9731f8e.js:9:11783)
VFS jOpen: cannot create file
filename: ./u-11ea636b-74cf-400b-972d-7260cf22f63c.db-journal
flags: 2054; associated: 6; capacity: 6; available: 0
```

All opens used Expo's default options: `enableChangeListener: false`, `useNewConnection: false`, `finalizeUnusedStatementsBeforeClosing: true`. The Calendar path was `./planora-calendar.db` (21 bytes); Settings used `./ExpoSQLiteStorage` (19 bytes). The old random fixture main paths were 43 bytes each. The failed 51-byte journal path shows this handoff error was distinct from G1's overlong-path error.

In the captured run, the driver received owner-close acknowledgement at epoch millisecond `1794940958355`. The new worker's VFS had acquired the six existing OPFS access handles by `1794940958436`; it opened Settings at `8436`, Calendar at `8450`, the new rollback fixture at `8459`, and the new unknown fixture at `8475`. The journal creation failed at `1794940958476`, **121 ms after close acknowledgement**. These timings describe one run, not a timing requirement or a proposed delay. In separate CDP isolation runs, the old worker target was destroyed before the waiting tab created a worker; the new worker successfully acquired the existing OPFS handles. No access-handle lock conflict was observed. The Web Lock order was owner `owned`, waiter `waiting` with zero workers, owner page close or reload, then waiter `owned` with one worker. On reload handoff, the former owner reloaded into `waiting` with zero workers.

## Minimal correction

[`CalendarWebGateProbe.tsx`](../verification/calendar/CalendarWebGateProbe.tsx) now uses stable short synthetic names `phase2b2b-r.db` and `phase2b2b-u.db` (16-byte Expo paths). The first run injects a migration failure into the rollback fixture, confirms no table or version increment survived, and then migrates it. Later loads validate that existing version-1 fixture. The unknown-version fixture is set to version 2 once and rejected on every load. No fixture is reset or deleted; repeated tabs reuse the same four persistent database files. No production SQLite, Settings, schema, coordinator, Web Lock, or UI code was changed. No delay was added as a correction.

The temporary diagnostic edits to Expo's `WorkerChannel.ts`, `worker.ts`, and `AccessHandlePoolVFS.js` were restored byte-for-byte before final verification. Temporary `src/app` routes and root-layout branches used for isolation were removed. The final web build has the original three static routes.

## Before / after test matrix

Every browser test used a disposable Chrome profile and synthetic data. The isolated modes used temporary verification routes in the actual Expo Web bundle; the final full gate used the normal Settings-first app layout with the original installed Expo package.

| Case                                   | Before                                                    | After / evidence                                                                                                                                            |
| -------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. One-tab database reopen             | Not reached in G1 full gate                               | **PASS**: Calendar-only, Settings-only, and combined one-tab reloads opened one worker and the expected database; full gate retained its synthetic row.     |
| B. Settings-only close handoff         | Prior Settings-only acceptance passed                     | **PASS**: waiter had zero workers; one worker after ownership; synthetic design preference survived. Rechecked on restored Expo package.                    |
| C. Calendar-only close handoff         | Not isolated                                              | **PASS**: version-1 Calendar database reopened on the waiting tab under the Web Lock.                                                                       |
| D. Settings and Calendar close handoff | **FAIL** in G1 full gate when random fixtures accumulated | **PASS**: combined isolation and corrected full gate; one worker after ownership, Calendar version 1 and synthetic row retained.                            |
| E. Normal tab close                    | G1 waiter acquired then fixture journal failed            | **PASS**: five further combined close/handoff transfers; each waiter had zero workers before ownership. CDP observed old page and worker targets destroyed. |
| F. Owner reload with waiting tab       | Not isolated                                              | **PASS**: waiting tab acquired ownership; reloaded former owner waited with zero workers.                                                                   |
| Migration and rollback                 | First G1 owner passed                                     | **PASS**: corrected first load executed version-1 migration, injected rollback, recovered version 0, then migrated successfully.                            |
| Unknown schema version                 | First G1 owner passed                                     | **PASS**: version 2 rejected on first and later loads without reset.                                                                                        |
| Browser reload and restart             | Not reached in G1 full gate                               | **PASS**: version 1 and the same synthetic Calendar row survived both; Settings choice survived restart.                                                    |
| Offline reopening                      | Not reached in G1 full gate                               | **PASS**: exported PWA reopened offline with the Calendar row.                                                                                              |
| No `SQLITE_CANTOPEN` after correction  | **FAIL** at pool size 6/6                                 | **PASS** in the corrected full gate and five combined transfers. This does not prove unlimited OPFS capacity.                                               |
| Android and iOS                        | **UNVERIFIED**                                            | **UNVERIFIED**; no device or emulator was used.                                                                                                             |

The corrected full gate returned `PASS` with SQLite 3.53.3, one Calendar row, first-run rollback mode `executed`, subsequent mode `verified-existing`, zero workers in the waiting tab, and successful handoff, reload, restart, offline reopening, and Settings persistence. [`calendar-web-gate-acceptance.mjs`](../verification/calendar/calendar-web-gate-acceptance.mjs) records those checks. [`G2SimpleProbe.tsx`](../verification/calendar/G2SimpleProbe.tsx) and [`g2-handoff-driver.mjs`](../verification/calendar/g2-handoff-driver.mjs) retain the isolated A-F method; their temporary routes are absent from the app.

## Remaining risks and stop point

Expo's six-file web VFS capacity is a real limit for future database files and journals. This phase proves the current two production database names coexist and the bounded synthetic fixtures pass. It does not establish how a later feature database, export, or restore should manage VFS capacity. Browser quota, eviction, private-mode retention, crash and suspend behavior, backup/restore, and native SQLite behavior remain separate release risks. Android and iOS are **UNVERIFIED**.

No Calendar repository CRUD, application use cases, or production Calendar UI wiring was added. Phase 2B-2B remains stopped; resume it only with explicit approval.
