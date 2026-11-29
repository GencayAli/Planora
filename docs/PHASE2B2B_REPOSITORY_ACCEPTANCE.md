# Phase 2B-2B Calendar repository acceptance

**Date:** 2026-11-17  
**Status:** Phase 2B-2B implementation and verification complete. Phase 2B-2C remains unapproved.

## Prerequisite Expo Web gate

The original Gate 1 failure was an overlong synthetic filename ([G1](PHASE2B2B_G1_SQLITE_OPEN_INVESTIGATION.md)); the subsequent handoff failure was exhaustion of Expo Web's six-file OPFS VFS pool by random fixture names ([G2](PHASE2B2B_G2_HANDOFF_INVESTIGATION.md)). G2 reran the actual Expo Web gate successfully with stable fixture names: first/repeated migration, rollback, unknown-version rejection, Calendar and Settings persistence, two-tab handoff, reload, restart, offline reopening, and zero workers in waiting tabs. The production Calendar name remains `planora-calendar.db`. This gate passed before repository work resumed.

## Implemented files and contracts

| File                                                                                                           | Role                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`appointment-repository.ts`](../src/features/calendar/application/appointment-repository.ts)                  | Platform-free `AppointmentRepository`, query, clock, ID, and time-zone resolver contracts.                                                                    |
| [`appointments.ts`](../src/features/calendar/application/appointments.ts)                                      | `CreateAppointment`, `GetAppointment`, `ListAppointments`, `UpdateAppointment`, `DeleteAppointment`. Validates before writes; `all` omits the profile filter. |
| [`sqlite-appointment-repository.ts`](../src/features/calendar/infrastructure/sqlite-appointment-repository.ts) | Parameterized CRUD through the existing lazy, serialized Calendar coordinator. Atomic writes, guarded revisions, explicit outcomes, soft deletion.            |
| [`intl-time-zone-resolver.ts`](../src/features/calendar/infrastructure/intl-time-zone-resolver.ts)             | Current IANA-rule candidates for new/explicitly changed wall times in the verified web runtime.                                                               |
| [`calendar-repository.test.ts`](../tests/calendar-repository.test.ts)                                          | Synthetic Node SQLite integration and DST tests.                                                                                                              |
| [`repository-web-driver.mjs`](../verification/calendar/repository-web-driver.mjs)                              | Disposable Chrome driver for the temporary Expo Web probe.                                                                                                    |

`getActive(id)` returns an active appointment or `null`. `listOverlapping({startUtcMs,endUtcMs,profileKey?})` returns active rows with `start < endBound` and `end > startBound`, ordered by start and ID. `create` throws `DuplicateAppointmentIdError` for an existing ID. `update(appointment,expectedRevision)` returns `updated`, `missing`, `deleted`, or `conflict`; `markDeleted(id,expectedRevision,time)` returns `deleted`, `missing`, `alreadyDeleted`, or `conflict`. No `INSERT OR REPLACE` or permanent deletion is used.

Application inputs use local date and time plus the appointment's IANA zone. The injected resolver returns zero, one, or two candidate instants. Gaps are rejected; overlaps require `earlier` or `later`; positive elapsed duration is required. A title/profile/description edit preserves the saved local fields, offsets, and UTC instants without re-resolving them. Stored reads validate rule-independent arithmetic, so changed IANA rules do not silently rewrite valid records. `ListAppointments` accepts a half-open UTC range and `work`, `personal`, or `all`; calendar-view local date boundary computation is still deferred.

## Automated and Expo Web results

`npm run check` passed: typecheck, ESLint/Prettier, architecture boundaries, and 8 Jest suites / 25 tests. `npm run build:web` passed after removal of the temporary route; the final export has only the original three routes. The test suite covers synthetic create/read, invalid title/date/duration, duplicate ID, cross-midnight overlap, Work/Personal/All filtering, exact end-boundary exclusion, revision increment, stale conflict, soft deletion/exclusion, interrupted-transaction rollback, reopen persistence, concurrent requests, and Berlin DST gap/overlap selection.

The temporary `/phase2b2b-repository-verification` route mounted under the existing root Web Lock and Settings gates, used the actual installed Expo SQLite worker, and was removed after testing. `node verification/calendar/repository-web-driver.mjs` exited 0 in a disposable Chrome profile with synthetic IDs and the stable production database name:

```text
First open: PASS:first:123e4567-e89b-42d3-a456-426614174010:1
Reload: PASS:reopen:123e4567-e89b-42d3-a456-426614174010:1
Browser restart: PASS:reopen:123e4567-e89b-42d3-a456-426614174010:1
```

The probe created Work and Personal records, updated Work to revision 2, observed a stale conflict, soft-deleted Personal, and read back one active overlapping row after reload and restart. Existing G2 web evidence covers Settings preservation, offline reopening, and two-tab handoff; this repository probe did not repeat those scenarios after CRUD was added. The repository is not composed into any production route or Calendar screen.

## PASS / FAIL / UNVERIFIED

| Requirement                                                   | Result                                | Evidence / limit                                                             |
| ------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| Prerequisite Expo Web storage gate                            | **PASS**                              | G2 disposable Chrome matrix; no production storage change.                   |
| Repository CRUD, optimistic revisions, soft deletion          | **PASS**                              | Synthetic SQLite suite and actual Expo Web probe.                            |
| Atomic rollback and serialized concurrent writes              | **PASS**                              | Synthetic Node SQLite transaction interruption and concurrent command tests. |
| Profile filters and overlapping UTC ranges                    | **PASS**                              | Synthetic suite; All omits the profile SQL predicate.                        |
| New-time DST gap/overlap resolution                           | **PASS on tested web/Node IANA data** | Berlin 2026 gap and repeated hour tests.                                     |
| Saved-time preservation on non-time edit                      | **PASS**                              | Update test compares unchanged saved endpoint snapshots.                     |
| Expo Web reload and browser restart persistence               | **PASS**                              | Disposable Chrome probe output above.                                        |
| Settings preservation, offline reopen, two-tab handoff        | **PASS at G2 foundation gate**        | G2 evidence; not rerun with repository writes.                               |
| `npm run check` and final `npm run build:web`                 | **PASS**                              | Commands completed successfully after temporary route removal.               |
| Android/iOS SQLite and IANA resolver parity                   | **UNVERIFIED**                        | No personal phone, emulator, or native runtime used.                         |
| Local calendar-view date boundaries and zone-rule conflict UI | **UNVERIFIED / deferred**             | UTC interval contract implemented; no production Calendar UI wiring.         |
| Backup/restore, quota, permanent retention policy             | **UNVERIFIED / deferred**             | Outside Phase 2B-2B.                                                         |

## Remaining risks and stop point

The web `Intl` resolver is injected behind an application contract; native time-zone data and historical/midnight transition parity need independent conformance before native release. OPFS six-file capacity and browser eviction remain release risks. A future Calendar UI needs explicit conflict handling and a reviewed zone-aware calendar-view interval algorithm. Backup/export and user-controlled recovery are not implemented. Settings keys/data, the three visual designs, Calendar prototype interactions, and the root storage ownership gate were not changed. Stop here pending explicit Phase 2B-2C approval.
