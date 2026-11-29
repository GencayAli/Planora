# Phase 4B — Tasks SQLite foundation acceptance

**Date:** 2026-11-20  
**Status:** **PASS for the shared SQLite foundation.** Tasks repository CRUD, legacy import, and production UI integration remain outside Phase 4B.

## Approved decisions

- A future new Task ID is lowercase UUIDv4. The table accepts stable opaque IDs so historical non-UUID legacy IDs can be preserved by a later controlled import. Phase 4B does not open `planora.db`.
- Titles are trimmed before validation and storage, then require 1–200 Unicode codepoints. Descriptions are optional, default to `''`, preserve exact content, and allow up to 1 MiB UTF-8. Invalid text is rejected; no truncation occurs. SQLite counts title codepoints and uses `length(CAST(description AS BLOB))` for bytes. There is no total-task-count cap.
- Work and Personal are stored owners. Optional due dates are canonical Gregorian local dates. Existing priority values 0/1/2 remain representable. Completion is a nullable UTC timestamp.
- `sortOrder` is one persistent ordering domain, independent of owner, completion status, and filters. Equal values break ties by ID. Completion, reopening, and filtering must not rewrite order. Atomic reordering belongs to a future repository command.
- Soft deletion stores `deletedAtUtcMs`; tombstones remain indefinitely and normal future queries must exclude them. There is no automatic purge. Soft deletion is not a backup. Restore UI, backup/export, and permanent deletion are deferred.

## Schema and migration

The shared `planora-calendar.db` advances from version **2 to 3**. The append-only migration adds one `STRICT` table, `tasks_items`, containing ID, title, description, owner, optional due date, priority, optional completion time, `sort_order`, creation and modification times, revision, and optional deletion time. SQLite checks title trim/codepoint length, description UTF-8 byte size, owner, priority, Gregorian date, safe integer ranges, and timestamp order. The table has no foreign-key references; `PRAGMA foreign_key_check` still checks the full shared database.

| Index                            | Active-row key                          |
| -------------------------------- | --------------------------------------- |
| `idx_tasks_active_order`         | `(sort_order, id)`                      |
| `idx_tasks_active_profile_order` | `(profile_key, sort_order, id)`         |
| `idx_tasks_active_due`           | `(due_local_date, sort_order, id)`      |
| `idx_tasks_active_completed`     | `(completed_at_utc_ms, sort_order, id)` |

Each index has `WHERE deleted_at_utc_ms IS NULL`; `sort_order` is deliberately non-unique. The existing `featureDatabase` connection and FIFO run the migration. The root Web Lock, Calendar and Notes definitions, and Settings adapter are unchanged. Startup verifies the combined catalog, exact Tasks definitions, SQLite integrity and foreign-key checks. Unknown newer versions fail closed. A temporary `/phase4b-verification` route was used only for the browser probe and removed before the final seven-route build.

## Files changed

| File                                                                                                                                                                                                       | Purpose                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/features/tasks/domain/task-record.ts`                                                                                                                                                                 | Platform-free Task record and approved title, description, date, ID, and stored-record validation.            |
| `src/features/tasks/infrastructure/tasks-schema.ts`                                                                                                                                                        | Transactional version-3 table/index migration and schema verification. No CRUD repository.                    |
| `src/storage/feature-database-schema.ts`                                                                                                                                                                   | Append version 3 to the existing shared migration chain and combined catalog.                                 |
| `tests/tasks-sqlite-foundation.test.ts`                                                                                                                                                                    | Synthetic upgrade, limits, exact text, ordering ties, tombstones, rollback, drift, and unknown-version tests. |
| `tests/notes-sqlite-foundation.test.ts`, `tests/calendar-sqlite-foundation.test.ts`                                                                                                                        | Update final shared-version assertions from 2 to 3; feature behavior tests remain unchanged.                  |
| `verification/tasks/TasksWebFoundationProbe.tsx`, `verification/tasks/tasks-web-foundation-acceptance.mjs`                                                                                                 | Temporary-route, disposable-profile installed Expo Web migration and ownership check.                         |
| `docs/TASKS_DOMAIN_MODEL.md`, `docs/TASKS_DATA_DESIGN.md`, `docs/TASKS_APPLICATION_CONTRACTS.md`, `docs/ADR/0015-tasks-shared-storage-and-legacy-preservation-proposal.md`, `docs/ROADMAP.md`, this report | Record the approved decisions, implementation boundary, evidence, and future gates.                           |

## Verification matrix

| Check                                               | Result                           | Evidence and limit                                                                                                                                                                                             |
| --------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Version-2 upgrade and repeated initialization       | **PASS**                         | Synthetic Node SQLite and installed Expo Web; final version 3, exact catalog.                                                                                                                                  |
| Transactional rollback                              | **PASS (Node)**                  | Injected interruption after Tasks DDL left version 2 and no Tasks objects; a retry succeeded. Not fault-injected in Web.                                                                                       |
| Title and description constraints                   | **PASS**                         | Node accepted exact 200 emoji codepoints and exact 1 MiB UTF-8 description with readback; rejected over-limit, untrimmed, whitespace-only, and invalid text. Expo Web rejected an over-byte-limit description. |
| Ownership, due date, priority, timestamps, revision | **PASS (Node)**                  | Invalid owner, impossible date, out-of-range priority, revision 0, and backward modification time rejected.                                                                                                    |
| Single ordering domain and soft deletion            | **PASS (schema)**                | Equal `sort_order` values accepted, `(sort_order, id)` deterministic readback; tombstone row retained and excluded by active filter. Atomic reorder is future repository behavior.                             |
| Foreign keys, integrity, catalog drift              | **PASS**                         | Node integrity/foreign-key checks and dropped-index rejection; Expo Web foreign-key check and catalog readback.                                                                                                |
| Unknown newer version                               | **PASS (Node)**                  | Version 4 rejected before migration; not separately exercised in Web.                                                                                                                                          |
| Calendar and Notes row preservation                 | **PASS**                         | Synthetic version-2 rows unchanged after Node and Expo Web upgrade, repeat, reload, restart, offline reopen, and handoff. Existing Calendar and Notes UI browser drivers passed against final build.           |
| Settings preference preservation                    | **PASS**                         | Separate Node fixture unchanged; Expo Web `elegant-planner` preference survived upgrade, reload, restart, offline reopen, and handoff.                                                                         |
| Fresh Expo Web initialization                       | **PASS**                         | Disposable profile migrated version 0 through 3 on the installed Expo SQLite runtime.                                                                                                                          |
| Two-tab root ownership handoff                      | **PASS**                         | Waiting tab created zero SQLite workers; after owner close it read the synthetic version-3 records.                                                                                                            |
| `npm run check`                                     | **PASS**                         | Typecheck, lint, boundaries, 12 Jest suites / 56 tests.                                                                                                                                                        |
| `npm run build:web`                                 | **PASS**                         | Final export has seven normal routes and no verification route.                                                                                                                                                |
| Legacy `planora.db` records                         | **UNVERIFIED / UNTOUCHED**       | No real user record or browser store inspected; no automatic import, reset, or deletion.                                                                                                                       |
| Tasks repository CRUD and production UI             | **UNVERIFIED / NOT IMPLEMENTED** | Outside Phase 4B authorization.                                                                                                                                                                                |
| Android and iOS                                     | **UNVERIFIED**                   | No emulator or device run.                                                                                                                                                                                     |

The browser probe used two disposable Chrome profiles and only the existing feature-database filename. It added no persistent verification database files. Its synthetic records and Settings choice were confined to those profiles, which were removed after the run. Calendar and Notes browser regressions used separate disposable profiles. No user browser store, personal phone, or archived Planora project was accessed.

## Remaining risks and stop point

The old `planora.db` may contain valuable Tasks records and remains untouched. A future controlled import needs reviewed source detection, exact-value and tombstone preservation, exceptional-row handling, Web backup/export, crash recovery, and OPFS-capacity tests. Browser quota/eviction and actual native SQLite parity remain unverified. Restore UI, permanent deletion, and atomic Task reorder commands are deferred. **Stop after Phase 4B; Phase 4C requires explicit approval.**
