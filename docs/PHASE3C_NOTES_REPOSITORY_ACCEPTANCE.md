# Phase 3C — Notes repository and application acceptance

> **Status note:** The original acceptance and the first 2026-11-19 recheck below are retained as history. The latest verified status is in the workspace recovery update at the end of this document.

Date: 2026-11-18. Scope: Notebook, Section, and Page operations over the approved version-2 Notes tables. No production Notes UI or editor integration was added.

## Architecture and contracts

- `NotesRepository` defines create, active get/list, rename, full sibling reorder, and soft delete for each entity; Pages also support content updates and recent-page summaries. Commands return `ok`, `missing`, `deleted`, `inactiveParent`, `conflict`, or `duplicateId`. Invalid arguments throw before SQL, and SQLite failures propagate.
- `createNotesApplication` exposes named use cases and accepts only repository, UUID generator, and clock contracts. Its domain and application files do not import React or SQLite.
- `SqliteNotesRepository` uses the existing `featureDatabase` singleton and FIFO coordinator. It opens no database, creates no coordinator, and uses bound SQL values. Each command runs in one shared-connection transaction. The root Web Lock remains the browser ownership boundary.
- Creates append after the highest active sibling position and advance the direct parent's revision. Renames, content edits, and deletions compare expected revisions. Reorder validates the complete current sibling order, uses unused temporary positions to satisfy the unique index, then assigns zero-based positions. Changed rows and the direct parent advance revisions; a no-op reorder does not.
- Child creation clamps its timestamp to at least the current parent's modification time. Mutations never move an entity's modification time backward. A subtree deletion marks active descendants before the parent with one timestamp at least as recent as every affected row. Rows remain in SQLite indefinitely; normal reads filter tombstones and deleted ancestors. Page lists return summaries without reading content blobs.
- Domain and repository boundaries validate UUIDv4 IDs, exact titles up to 200 Unicode code points, Page text up to 1 MiB UTF-8, safe timestamps/revisions, order permutations, and active parent hierarchies. Text is never truncated or automatically renamed.

## Files changed

| File                                                                                                       | Purpose                                                                                                            |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `src/features/notes/domain/note-records.ts`                                                                | Export UUID validation for the application and repository boundaries.                                              |
| `src/features/notes/application/notes-repository.ts`                                                       | Repository commands and typed outcomes.                                                                            |
| `src/features/notes/application/notes.ts`                                                                  | Platform-independent use cases and input validation.                                                               |
| `src/features/notes/infrastructure/sqlite-notes-repository.ts`                                             | Shared SQLite implementation and transactional hierarchy operations.                                               |
| `tests/notes-repository.test.ts`                                                                           | Synthetic Node SQLite repository, rollback, conflict, restart, Calendar, and Settings checks.                      |
| `verification/notes/NotesRepositoryWebProbe.tsx`, `verification/notes/notes-repository-web-acceptance.mjs` | Disposable Expo Web runtime probe and Chrome driver. The probe route was temporary and removed after verification. |
| `docs/PHASE3C_NOTES_REPOSITORY_ACCEPTANCE.md`, `docs/ROADMAP.md`                                           | Acceptance results and phase status.                                                                               |
| `docs/ADR/0012-notes-repository-command-semantics.md`                                                      | Revision, reorder, timestamp, and deletion command decisions.                                                      |

No schema migration, Calendar implementation, Settings persistence, production Notes UI, or root storage gate was changed.

## Test matrix

| Check                                              | Node SQLite                                  | Installed Expo Web                                                                  | Result                                        |
| -------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------- |
| Notebook/Section/Page create and active lists      | Synthetic repository test                    | Disposable Chrome probe                                                             | PASS                                          |
| Exact title/content, rename, Page content revision | Synthetic repository test                    | Disposable Chrome probe                                                             | PASS                                          |
| Full sibling reordering and stale membership       | Notebook, Section, Page tests                | Page reorder probe                                                                  | PASS                                          |
| Duplicate IDs, invalid titles, oversized content   | Synthetic repository test                    | Schema and domain exercised through probe                                           | PASS (Node); UNVERIFIED (Web negative inputs) |
| Missing/deleted parents and inactive ancestors     | Synthetic repository test                    | Deleted Page hidden in probe                                                        | PASS (Node); partial Web                      |
| Stale revision and simultaneous write handling     | Synthetic concurrent write test              | Stale write probe                                                                   | PASS                                          |
| Subtree soft deletion and transaction rollback     | Synthetic trigger interruption test          | Page soft delete probe                                                              | PASS (Node); partial Web                      |
| Calendar record unchanged                          | Synthetic file fixture                       | Synthetic Calendar row checked after Notes writes, reload, restart                  | PASS                                          |
| Settings preference unchanged                      | Separate synthetic settings fixture          | `elegant-planner` checked after Notes writes, reload, restart, handoff              | PASS                                          |
| Browser reload and restart                         | Persistent file restart                      | Disposable Chrome profile                                                           | PASS                                          |
| Offline write                                      | —                                            | Content update while CDP network offline                                            | PASS                                          |
| Two-tab root ownership handoff                     | —                                            | Waiting tab made zero workers before owner close; then read Notes/Calendar/Settings | PASS                                          |
| `npm run check`                                    | Typecheck, lint, boundaries, full Jest suite | —                                                                                   | PASS                                          |
| `npm run build:web`                                | —                                            | Final production route export                                                       | PASS                                          |
| Android and iOS                                    | —                                            | —                                                                                   | UNVERIFIED                                    |

The browser probe used a disposable profile and the existing `planora-calendar.db` filename only. It did not inspect any user browser store or real record. The temporary route used for the probe was removed before the final build.

## Remaining risks and next gate

- Recovery and Trash/restore UI are deferred. The repository can soft delete a subtree, but production UI has no delete wiring in this phase. Phase 3D must review recovery behavior before exposing subtree deletion, as Phase 3A requires.
- Autosave, pending/failed save state, and interruption recovery for uncommitted keystrokes are deferred; only committed Page text is durable. A future UI must show save errors and retain unsaved text.
- Browser quota, eviction, very large sibling/subtree performance, native SQLite parity, and user-controlled backup/restore remain unverified. No automatic purge exists.
- No Phase 3D work is authorized by this acceptance result.

## Current workspace recheck — 2026-11-19

The existing `NotesRepository` contract covers create, active get/list, rename, full sibling reorder, and soft delete for Notebook, Section, and Page, plus Page content updates and recent-page summaries. Its outcomes are `ok`, `missing`, `deleted`, `inactiveParent`, `conflict`, and `duplicateId`; invalid arguments and SQLite failures throw. `createNotesApplication` exposes the named use cases through repository, ID-generator, and clock contracts. The domain and application layers have no React or SQLite imports. `SqliteNotesRepository` uses the existing shared feature-data FIFO, bound SQL values, and transactions. No schema, Calendar implementation, Settings persistence, root Web Lock, or storage coordinator was changed in this recheck.

The only source test change in this recheck is `tests/notes-repository.test.ts`: exact 200-code-point titles, exact 1 MiB UTF-8 content, over-limit rejection, Section and Page soft deletion, retained rows, and reorder rollback now have explicit synthetic coverage. This acceptance report was updated. The existing repository, application, domain, and browser probe files listed above were reviewed but not changed.

| Current check                                                                            | Result                         | Evidence or limit                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Notebook/Section/Page creation, listing, renaming, content, ordering                     | **PASS on Node SQLite**        | Synthetic repository suite.                                                                                                                                                          |
| Duplicate IDs, invalid titles, exact limits, missing/deleted parents, inactive hierarchy | **PASS on Node SQLite**        | Synthetic repository suite; no truncation observed.                                                                                                                                  |
| Revisions, stale conflicts, concurrent writes, transaction rollback                      | **PASS on Node SQLite**        | Synthetic concurrent-write and trigger-interruption tests.                                                                                                                           |
| Soft deletion, descendant retention, normal-query filtering                              | **PASS on Node SQLite**        | Synthetic tombstone tests.                                                                                                                                                           |
| Restart persistence and synthetic Calendar/Settings preservation                         | **PASS on Node SQLite**        | Disposable database reopen and separate Settings fixture.                                                                                                                            |
| Notes repository tests                                                                   | **PASS**                       | 9 tests passed.                                                                                                                                                                      |
| Full Jest suite                                                                          | **FAIL**                       | 47 tests passed, 1 architecture test failed on existing feature imports outside the Phase 3C repository.                                                                             |
| `npm run boundaries`                                                                     | **FAIL**                       | Existing Calendar, Home, Settings, and older Notes screen imports violate the layer checker.                                                                                         |
| `npm run check`                                                                          | **FAIL**                       | Type errors in separate `src/core`, `src/db`, Calendar/Settings/Notes screens, plus missing `react-native-svg` and `expo-localization`. Lint also fails on the missing dependencies. |
| `npm run build:web`                                                                      | **FAIL**                       | Expo cannot resolve `expo-localization` imported by `src/state/AppState.tsx`.                                                                                                        |
| Installed Expo Web operations, reload, restart, offline writes, two-tab handoff          | **UNVERIFIED in this recheck** | The existing disposable-profile browser probe needs a successful web build and temporary route. Historical results above cannot be reproduced from the current workspace.            |
| Android and iOS                                                                          | **UNVERIFIED**                 | No device or emulator run.                                                                                                                                                           |

The current workspace already contains later Notes UI wiring in `src/app/index.tsx` and `src/prototype/PrototypeApp.tsx`, and a separate older Notes screen using `src/db`. These files predate this recheck. No UI wiring was added or removed here, but the workspace as a whole does not currently satisfy the requested “no production Notes UI connection” state. Browser quota/eviction, native parity, backup/restore, and large sibling/subtree performance remain open. This recheck does not authorize Phase 3D.

## Workspace recovery update — 2026-11-19

The [workspace recovery report](PHASE3C_WORKSPACE_RECOVERY.md) records the exact errors, dependency corrections, structural file moves, Notes UI audit, and final verification. The Notes repository and application code were unchanged. The two missing Expo-compatible packages were installed, existing screens were placed under `presentation`, shared helpers were moved to neutral modules, and type/format errors were corrected without changing the boundary rules. The existing Notes UI wiring was not added or removed.

| Current result                                | Status         | Verified evidence                                                                                                                                       |
| --------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notes repository suite                        | **PASS**       | 9 synthetic Node SQLite tests.                                                                                                                          |
| Full quality gate                             | **PASS**       | `npm run check`: typecheck, lint, boundaries, 11 Jest suites / 48 tests.                                                                                |
| Final web export                              | **PASS**       | `npm run build:web`: seven normal routes, no verification route.                                                                                        |
| Installed Expo Web Notes repository           | **PASS**       | Synthetic create/rename/content/reorder/delete/conflict operations, reload, restart, offline write, and two-tab handoff in a disposable Chrome profile. |
| Calendar and Settings preservation            | **PASS**       | Synthetic Calendar row and Settings preference survived the Notes web probe; Calendar UI regression also passed.                                        |
| Android/iOS and separate older `/notes` route | **UNVERIFIED** | No native run; the `/notes` route still bypasses the Phase 3C repository via the pre-existing `src/db` path.                                            |

This recovery restores the requested Phase 3C checks. It does not approve or implement Phase 3D work.
