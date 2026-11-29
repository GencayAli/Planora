# Phase 2B-2B-G1 Expo Web SQLite open investigation

**Date:** 2026-11-17  
**Status:** Original open failure identified and corrected in the synthetic fixture. **Full Gate 1 remains FAIL** because two-tab Calendar handoff failed. Repository work remains stopped.

**Subsequent result, 2026-11-17:** [G2](PHASE2B2B_G2_HANDOFF_INVESTIGATION.md) traced that handoff failure to accumulating synthetic fixture files exhausting Expo Web's six-file OPFS VFS pool. Stable fixture names corrected it, and the full web gate passed. Phase 2B-2B repository work still awaits explicit approval.

## Root cause of the reported `sqlite3_open_v2` error

The prior [Phase 2B-2B report](PHASE2B2B_REPOSITORY_ACCEPTANCE.md) attributed the failure to the first Calendar open. Temporary instrumentation of the installed Expo SQLite worker showed the opposite sequence in the actual exported app:

1. The root Web Lock was acquired; Settings initialized in the Expo worker and the synthetic Digital Workspace selection succeeded.
2. `calendarDatabase.run` opened `./planora-calendar.db`, applied version 1, and inserted the synthetic fixture row. The worker held one Settings handle and one Calendar handle.
3. The **verification probe's separate rollback fixture** attempted to open `./phase2b2b-rollback-a74c7e61-d163-4a26-9c1a-bb1475d683e5.db` (60 UTF-8 bytes) and failed before its migration ran.

The installed Expo web VFS declares `mxPathname = 64` in `node_modules/expo-sqlite/web/wa-sqlite/VFS.js`. Isolated disposable profiles established the actual open boundary: 55- and 56-byte database paths opened; 57-, 58-, 59-, and 60-byte paths returned SQLite **code 14 (`SQLITE_CANTOPEN`)**. The 60-byte name also failed as the _only_ database, with zero prior handles. The short `./r.db` opened as a third database after Settings and Calendar. The filename length, rather than Settings coexistence, multiple handles, storage ownership, or the Calendar schema, caused the reported `sqlite3_open_v2` failure. The 56/57-byte boundary is an observed property of this installed Expo web VFS and SQLite build; the exact internal suffix reservation was not separately instrumented.

The failed open used Expo's default options: `enableChangeListener: false`, `useNewConnection: false`, and `finalizeUnusedStatementsBeforeClosing: true`. One Expo worker existed. Before the failing third open, the OPFS VFS reported **2 associated files of capacity 6**; afterward it still reported 2. In the long-name-only case it reported **0 of 6** before and after. The VFS `jOpen` catch did not report an access-handle exception, which is consistent with rejection before an OPFS file association. This is a finding about the tested fixture, not a general guarantee about OPFS capacity or durability.

### Captured worker error

Temporary diagnostic forwarding captured the underlying result and stack before the installed package files were restored:

```text
Error: sqlite3_open_v2
SQLite result code: 14 (SQLITE_CANTOPEN)
    at L (http://127.0.0.1:47187/_expo/static/js/web/worker-e65820ec16db99c1b1be67a890b7fcb9.js:20:1109)
    at Object.open_v2 (http://127.0.0.1:47187/_expo/static/js/web/worker-e65820ec16db99c1b1be67a890b7fcb9.js:20:8476)
    at async Q (http://127.0.0.1:47187/_expo/static/js/web/worker-e65820ec16db99c1b1be67a890b7fcb9.js:9:5371)
    at async _ (http://127.0.0.1:47187/_expo/static/js/web/worker-e65820ec16db99c1b1be67a890b7fcb9.js:9:1257)
    at async self.onmessage (http://127.0.0.1:47187/_expo/static/js/web/worker-e65820ec16db99c1b1be67a890b7fcb9.js:9:11857)
```

The original browser driver stack ended at `calendar-web-gate-acceptance.mjs:146` (`until`), `:154` (`expectProbe`), and `:202` (first probe call). Expo's normal `WorkerChannel` forwards only `error.message`; the temporary diagnostic build also forwarded `error.code`, `error.stack`, path, options, and VFS pool counts. The diagnostic modifications to `node_modules` and the temporary root-layout variants were restored byte-for-byte before the corrected verification run.

## Isolation matrix

Each row used the actual Expo Web bundle in its own disposable Chrome profile, synthetic data, and the existing application-level Web Lock unless explicitly testing an open order. No existing browser store was inspected.

| Case                                             | Result                       | Observation                                                                                                                      |
| ------------------------------------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A. Settings only                                 | **PASS**                     | Owned lock, one worker, Settings initialized.                                                                                    |
| B. Calendar only                                 | **PASS**                     | Owned lock, one worker, `./planora-calendar.db` at schema version 1. A temporary verification-only root branch omitted Settings. |
| C. Settings then Calendar                        | **PASS**                     | Owned lock, one worker, Calendar version 1.                                                                                      |
| D. Calendar then Settings                        | **PASS**                     | Owned lock, one worker; Calendar-first verification gate completed before Settings route mounted.                                |
| E. Both under existing ownership gate            | **PASS for single-tab open** | Both databases initialized under the root lock; the normal Settings-first path used one worker.                                  |
| Short third database after Settings and Calendar | **PASS**                     | `./r.db` opened with version 0.                                                                                                  |
| Original 60-byte fixture name alone              | **FAIL as expected**         | Code 14 with zero previous handles and OPFS pool 0/6.                                                                            |
| Path length 55 and 56 bytes                      | **PASS**                     | Both opened in separate profiles.                                                                                                |
| Path length 57 through 60 bytes                  | **FAIL as expected**         | Code 14 in each separate profile.                                                                                                |

## Minimal correction and full-gate verification

Only the synthetic rollback and unknown-version fixture names in [`CalendarWebGateProbe.tsx`](../verification/calendar/CalendarWebGateProbe.tsx) were shortened to `r-<UUID>.db` and `u-<UUID>.db` (43-byte Expo paths). The production Calendar database name, coordinator, migration, Settings adapter, and Web Lock were not changed. No independent coordinator was introduced.

With the installed Expo package restored, the corrected full probe reached a successful first result. Its assertions covered Calendar open, version-1 migration, repeated initialization, one synthetic row, rollback to version 0 after an injected migration error, and unknown-version rejection. The second tab waited with **zero SQLite workers** and no probe content before ownership. After the owner tab closed, the waiter acquired the lock and created one worker, but its probe failed with **`Error code 14: unable to open database file`**. The normal worker channel did not include the failing statement or stack. This is a **new critical handoff failure**; its cause is **unverified**. It may involve worker/OPFS lifetime during handoff, but that is only a hypothesis. The driver stopped there, as required.

| Full Gate 1 check                                                       | Result         | Evidence or limit                                                                                              |
| ----------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| First Calendar open and Settings coexistence                            | **PASS**       | Corrected first probe returned `PASS`; Settings initialized and the synthetic design selection worked.         |
| Repeated initialization and migration execution                         | **PASS**       | First probe's version and repeated-migration assertions completed.                                             |
| Migration rollback and unknown version                                  | **PASS**       | Corrected first probe completed both synthetic fixture assertions in Expo Web.                                 |
| Synthetic row persistence within first page                             | **PASS**       | First probe read back one row after insertion.                                                                 |
| Waiting tab before ownership                                            | **PASS**       | Zero workers and no probe content.                                                                             |
| Two-tab ownership handoff                                               | **FAIL**       | Waiter acquired ownership and created one worker, then received `Error code 14: unable to open database file`. |
| Database reopen, reload persistence, browser restart, offline reopening | **UNVERIFIED** | Driver stopped at handoff before these steps.                                                                  |
| Settings preservation after handoff/restart                             | **UNVERIFIED** | Synthetic Settings selection worked before handoff; downstream checks were not reached.                        |
| Android and iOS                                                         | **UNVERIFIED** | No native device or emulator was used.                                                                         |

## Files changed and remaining work

The only retained functional correction is the pair of short synthetic names in `verification/calendar/CalendarWebGateProbe.tsx`. The verification driver in [`calendar-web-gate-acceptance.mjs`](../verification/calendar/calendar-web-gate-acceptance.mjs) now counts workers from first navigation and can start the restart phase from a blank tab. [`G1IsolationProbe.tsx`](../verification/calendar/G1IsolationProbe.tsx) and [`g1-isolation-driver.mjs`](../verification/calendar/g1-isolation-driver.mjs) retain the isolation method; their temporary routes and root-layout branches were removed. The normal app export again contains only its original three static routes. No Calendar repository CRUD, application use cases, production UI wiring, Settings persistence change, schema change, or database reset was made.

Before resuming Phase 2B-2B, isolate the **handoff** code-14 failure with stage-level diagnostics in a disposable profile. Determine whether it occurs at Settings reopen, Calendar reopen, migration, or a fixture operation; capture the worker stack and OPFS handle state at that point. Correct the confirmed cause without bypassing the Web Lock or changing existing Settings data, then rerun the full Gate 1 matrix, including reload, restart, offline, and two-tab handoff. Android/iOS compatibility, browser quota and eviction, backup/restore, and time-zone resolver parity remain separate unverified gates. Phase 2B-2B remains stopped pending this correction and explicit approval to resume.
