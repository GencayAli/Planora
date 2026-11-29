# Phase 3B Notes SQLite foundation acceptance

**Date:** 2026-11-18  
**Status:** Version-2 Notes foundation implemented and verified on Node SQLite and actual Expo Web. Stop before Notes repository CRUD, use cases, autosave, or UI integration.

## Approved design gate

The user resolved the Phase 3A gate before implementation:

1. Version 2 stores **committed Page text only**. It has no durable draft journal. A later editor must use SQLite writes with optimistic revisions, retain and expose pending/failed drafts, and never claim uncommitted keystrokes are durable.
2. Notebook, Section, and Page titles are limited to **200 Unicode code points**; Page text to **1 MiB UTF-8**. Domain validation preserves exact accepted text and rejects invalid input without truncation. There is no fixed record-count cap.
3. Soft-deleted rows are retained indefinitely. No automatic purge, restore UI, backup, export, or permanent deletion is implemented. Normal reads in a future repository must exclude deleted rows and descendants of deleted parents.

These choices authorize the foundation schema, not Notes CRUD or editor behavior.

## Schema and migration

The historical `planora-calendar.db` filename remains. Calendar's original version-1 SQL is unchanged. Version 2 appends `notes_notebooks`, `notes_sections`, and `notes_pages` as `STRICT` tables, with restrictive foreign keys from Section to Notebook and Page to Section. The three partial unique indexes enforce active-sibling positions; a fourth partial index supports recent active Pages. There is no draft, ink, account, or telemetry table.

The Notes columns include UUIDv4-shaped IDs, exact titles, explicit nonnegative positions, UTC creation and modification timestamps, revisions starting at 1, nullable deletion timestamps, and Page plain text. SQL enforces storage classes, ID shape, title length and common blank whitespace, 1 MiB bytes in a verified UTF-8 database, safe-integer ranges, timestamp chronology, and active position uniqueness. Platform-free Notes validators also reject invalid Unicode scalar sequences, Unicode whitespace-only titles, malformed UUIDv4 IDs, unsafe numbers, NUL, and oversized UTF-8 text. SQL cannot enforce whether a referenced parent is _active_ after soft deletion; the future repository must check that invariant in its write transaction and filter tombstoned ancestors on reads.

A neutral `src/storage` coordinator owns the same one physical feature-data connection and FIFO previously exposed through Calendar. The Calendar compatibility export points to that singleton. On open, it enables and verifies `PRAGMA foreign_keys = ON`, verifies UTF-8 encoding, then runs sequential migrations. A fresh database commits version 1 and version 2 separately. A version-1 database is verified before its atomic version-2 transaction. Version-2 opens verify the exact combined catalog and both feature schemas. Unknown newer versions, schema drift, foreign-key failures, and integrity failures fail closed. If version 2 fails, the transaction rolls back to intact version 1; no reset or replacement occurs. The root Web Lock and Settings preference adapter remain unchanged.

## Files changed

| File                                                                                                                                                                                                            | Change                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`src/storage/feature-database.ts`](../src/storage/feature-database.ts), [`feature-database-schema.ts`](../src/storage/feature-database-schema.ts)                                                              | Neutral single-connection FIFO, connection checks, and sequential shared migration.                                                                |
| [`src/features/calendar/infrastructure/calendar-database.ts`](../src/features/calendar/infrastructure/calendar-database.ts), [`calendar-schema.ts`](../src/features/calendar/infrastructure/calendar-schema.ts) | Compatibility export to the shared singleton and version-2 verification of unchanged Calendar version-1 objects. The version-1 SQL was not edited. |
| [`src/features/notes/domain/note-records.ts`](../src/features/notes/domain/note-records.ts), [`infrastructure/notes-schema.ts`](../src/features/notes/infrastructure/notes-schema.ts)                           | Platform-free record validation and version-2 Notes schema/migration. No repository CRUD.                                                          |
| [`tests/notes-sqlite-foundation.test.ts`](../tests/notes-sqlite-foundation.test.ts), [`calendar-sqlite-foundation.test.ts`](../tests/calendar-sqlite-foundation.test.ts)                                        | Synthetic version-1 upgrade, rollback, integrity, limits, repeated open, and Calendar/Settings preservation checks.                                |
| [`verification/notes/NotesWebFoundationProbe.tsx`](../verification/notes/NotesWebFoundationProbe.tsx), [`notes-web-foundation-acceptance.mjs`](../verification/notes/notes-web-foundation-acceptance.mjs)       | Actual Expo Web migration and ownership verification in disposable Chrome profiles. The temporary probe route was removed before the final build.  |
| [`verification/calendar/calendar-ui-web-driver.mjs`](../verification/calendar/calendar-ui-web-driver.mjs)                                                                                                       | Validate the resolved disposable-profile path before recursive cleanup.                                                                            |
| This report, [`ADR 0011`](ADR/0011-notes-shared-data-connection-proposal.md), [`NOTES_DOMAIN_MODEL.md`](NOTES_DOMAIN_MODEL.md), [`NOTES_DATA_DESIGN.md`](NOTES_DATA_DESIGN.md), and [`ROADMAP.md`](ROADMAP.md)  | Approved decision and implementation status.                                                                                                       |

## Verification results

Synthetic Node SQLite tests passed a fresh version-2 migration, version-1 Calendar row upgrade, repeated initialization, rollback after an injected Notes migration interruption, foreign-key rejection, restrictive hard-delete, active position uniqueness, malformed IDs, blank/overlong titles, exact 1 MiB text acceptance and over-limit rejection, domain Unicode/revision validation, persistence after reopen, and separate Settings preservation. The Calendar row was compared in full before and after upgrade. All Notes writes in tests and the probe are synthetic SQL fixtures, not production CRUD.

The [Expo Web driver](../verification/notes/notes-web-foundation-acceptance.mjs) used two fresh disposable Chrome profiles and the installed Expo SQLite runtime. One profile exercised first initialization from version 0 to 2. The other created a synthetic Calendar version-1 database in the **same existing feature file**, injected a version-2 migration failure, confirmed rollback to version 1 with an unchanged Calendar row, then upgraded to version 2 and inserted a synthetic Notebook/Section/Page. It verified foreign-key and invalid-title rejection, repeated migration, reload, browser restart, offline reopening, and a two-tab Web Lock handoff. Settings' synthetic Elegant Planner preference survived reload, restart, and handoff. The waiting tab created **zero** SQLite workers. No random OPFS database filenames or real user profile/records were used.

After removing the temporary Expo verification route, `npm run build:web` exported the normal **three routes**. The existing [Calendar UI driver](../verification/calendar/calendar-ui-web-driver.mjs) passed on version 2 in another disposable profile: create/details/edit/delete, Work/Personal/All filters, Today previews, navigation/design/reload/restart persistence, offline write/readback, DST feedback, two-tab handoff write, and all twelve design-width responsive checks. It confirmed a synthetic appointment's detail text stayed unchanged across designs. [Calendar regression screenshots](phase3b-calendar-regression-screenshots/) are synthetic.

`npm run check`: **PASS** — typecheck, lint/format, boundaries, and 10 Jest suites / 37 tests.  
`npm run build:web`: **PASS** (three routes).

## PASS / FAIL / UNVERIFIED

| Requirement                                                      | Result                                             | Evidence or limit                                                                                        |
| ---------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Approved version-2 schema, one shared connection, root Web Lock  | **PASS**                                           | Source, Node tests, and Expo Web probe; no new feature DB file or production coordinator.                |
| Fresh initialization, version-1 upgrade, repeated initialization | **PASS on Node and Expo Web**                      | Two disposable profiles and synthetic Node fixtures.                                                     |
| Migration rollback and Calendar row preservation                 | **PASS on Node and Expo Web**                      | Injected failure leaves version 1 and full Calendar row unchanged; successful upgrade also preserves it. |
| Notes table constraints, foreign keys, ordering, UTF-8 limit     | **PASS on Node; key constraints PASS on Expo Web** | Node integrity suite and web FK/title probes.                                                            |
| Settings preference preservation                                 | **PASS on Node and Expo Web**                      | Separate synthetic preference remained after upgrade, reload, restart, and handoff.                      |
| Reload, restart, offline reopening, two-tab ownership handoff    | **PASS on Expo Web**                               | Disposable Chrome profiles; waiting tab workers: 0.                                                      |
| Calendar UI and CRUD behavior on version 2                       | **PASS on Expo Web**                               | Existing full Calendar driver in disposable profile.                                                     |
| `npm run check`, `npm run build:web`                             | **PASS**                                           | Final commands; 10 suites / 37 tests and three exported routes.                                          |
| Android and iOS                                                  | **UNVERIFIED**                                     | No native emulator or device used.                                                                       |
| Notes repository CRUD, use cases, autosave, UI, ink              | **NOT IN SCOPE**                                   | Not implemented.                                                                                         |

## Remaining risks and stop point

Android/iOS SQLite `STRICT`, foreign-key, transaction, UTF-8, and runtime behavior remain unverified. Browser quota/eviction, backup/restore, native database location, and multi-platform durability still need review. Tombstones are retained indefinitely and can grow storage. The active-ancestor rule cannot be represented by these foreign keys and must be enforced by future repository transactions. The 1 MiB text limit is checked at the schema and domain boundaries, but large-text editing performance is untested. Uncommitted keystrokes are outside this foundation's durability guarantee; no Notes editor is connected. Stop after Phase 3B verification pending approval for the next phase.
