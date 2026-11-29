# Phase 6C-2C.2D.3 — live root maintenance boundary acceptance

**Date:** 2026-11-29. **Scope:** Root lifecycle and non-destructive verification only. No production restore command, screen, route, destructive replacement, schema change, or backup-format change. Production final gate: **NOT READY**. Production restore: **NO-GO**. Android and iOS: **UNVERIFIED**.

## Baseline and files changed

Before source edits, `npm run check` (via `npm.cmd` because PowerShell blocks `npm.ps1`) passed 25 suites / 159 tests, typecheck, formatting, and boundaries. `npm run build:web` exported seven static routes. The working tree already contained staged and untracked project work; no reset or cleanup was performed.

| File                                                                                                                      | Change                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/storage/live-maintenance.ts`                                                                                         | Private root coordinator and explicit normal, quiescing, hidden, executing, remounting, and blocked states.                                                                |
| `src/storage/LiveMaintenanceGate.tsx`, `src/storage/StorageNotice.tsx`, `src/storage/StorageOwnershipGate.tsx`            | Root visibility gate and accessible notice; extracted the existing notice to avoid a module cycle.                                                                         |
| `src/storage/operation-epoch.ts`                                                                                          | Route generation leases checked at the feature repository admission point.                                                                                                 |
| `src/app/_layout.tsx`, `src/app/index.tsx`, `src/prototype/PrototypeApp.tsx`                                              | Root gate placement, leased route dependencies, and navigation admission.                                                                                                  |
| `src/features/settings/presentation/DesignProvider.tsx`                                                                   | Generation-scoped Settings read/write adapter and retired callback handling.                                                                                               |
| `src/features/notes/application/notes-draft-coordinator.ts`                                                               | Invalidate a verified committed draft and retire old controller handles after maintenance.                                                                                 |
| `tests/live-maintenance.test.ts`, `tests/maintenance-repository-admission.test.ts`, `tests/notes-draft-lifecycle.test.ts` | State, failure, cancellation, ownership, stale admission, and Notes invalidation regressions.                                                                              |
| `verification/phase6c2c2d3/maintenance-web-acceptance.mjs`                                                                | Disposable Chrome, synthetic, read-only probe using the real root coordinator. It injects a test handle into a temporary Web build and restores source before browser use. |
| `docs/ADR/0030-root-notes-draft-and-maintenance-boundary.md`, `docs/ROADMAP.md`, this report                              | Implemented scope and remaining gates.                                                                                                                                     |

## Root architecture and state machine

The existing Web Lock remains outermost. Startup `RecoveryGate` must reach ready before `RootNotesProvider`, `LiveMaintenanceGate`, `DesignProvider`, or routes mount. The root Notes coordinator stays mounted while the maintenance gate removes the Settings provider and normal route tree. No second storage lock was introduced. The existing `backupAdmission` remains the feature and Settings write barrier; the existing shared feature FIFO remains the database serialization point.

| State             | Visibility and admission                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `normal(g)`       | One Settings provider and the user route tree are mounted. New route leases belong to generation `g`.                                                                                                                  |
| `quiescing(g)`    | Route command and navigation admission close synchronously. Current UI remains visible. The Notes participant freezes edits, pending Notes saves flush and verify, and admitted Settings writes drain.                 |
| `hidden(g)`       | Admission is frozen, old leases are retired, and the Settings and feature tree are absent. A layout-effect acknowledgment confirms the notice committed before the FIFO reservation.                                   |
| `executing(g)`    | One privileged feature FIFO callback runs the isolated operation and required verification on its supplied connection. No normal route is visible.                                                                     |
| `remounting(g+1)` | The FIFO callback has settled. Root Notes state and old handles are invalidated; admission is released before a fresh Settings provider and route tree mount. Web storage readiness hides routes until Settings loads. |
| `blocked`         | Ownership loss or an uncertain exclusive/verification/invalidation/exit failure keeps the normal tree absent. Admission is not deliberately released. A new document must pass startup recovery.                       |

The isolated callback must supply a verification function; it runs inside the same FIFO reservation. This phase calls it only for read-only synthetic inspection. It does not connect the isolated restore bridge. A successful callback is insufficient without its verification step. An exception after exclusive work begins is treated as consistency uncertainty and blocks normal access.

## Admission, Notes, and invalidation

Each direct route captures a generation lease when its `Index` instance mounts. Calendar, Notes structural, and Tasks repositories use a leased feature runner. The lease is checked immediately before `featureDatabase.run` admits a repository operation. A call already admitted before quiescence may finish ahead of the maintenance reservation. A delayed callback holding an old lease cannot acquire the new generation after barrier release. The root Notes save path retains its separate privileged flush admission during quiescence. Settings reads and writes from `DesignProvider` use their own generation lease; normal Settings writes still use `runSettingsWrite` and its drain queue.

The root Notes participant freezes timers and edits, waits for in-flight saves, flushes dirty text through `invokeNotesFlush`, and verifies the saved revision and content. A failed or conflicted draft aborts entry before exclusive work and stays recoverable. After a verified maintenance result, its committed view is reset and all old Notes controller handles are retired. A fresh route reloads its page from persisted state. A route unmount does not own or discard the draft.

The gate remounts Today, Calendar, Notes, Tasks, Settings, and their route-local caches together under a new generation. The Settings provider cannot render alongside the hidden old feature tree. Route unmount is only view invalidation; repository leases and the admission barrier protect storage. Navigation checks admission before starting and again after asynchronous Notes exit.

## Lock order and deadlock analysis

1. The existing document Web Lock is already owned; startup recovery has completed.
2. Close root command admission, then acquire `backupAdmission.begin()`, which freezes Notes synchronously.
3. Await every Notes flush and verification, then drain admitted Settings writes. Cancellation waits for this drainage before releasing entry.
4. Freeze admission, retire old leases, hide the normal tree, and await a render acknowledgment.
5. Reserve exactly one feature FIFO callback. Run the isolated operation and verification on its supplied connection. No Notes flush or route unmount database call is awaited inside this reservation.
6. After the FIFO callback settles, invalidate root Notes and old generations, release admission, and mount a fresh generation.

The gate's hide acknowledgment uses a React layout effect and performs no database operation. The verification callback receives the reserved connection so it need not enqueue behind itself. An admitted pre-entry feature call is ahead of the exclusive FIFO reservation. A failed Settings write or Notes flush aborts before the FIFO. Ownership loss blocks access rather than trying to release a potentially active transaction. These tests establish liveness for the exercised synthetic and installed Web paths; an arbitrary future callback that queues another feature operation from inside the reservation could still deadlock and is forbidden by the contract.

## Failure and concurrency evidence

Synthetic state tests cover successful ordering; Notes flush failure; prior Settings write failure; cancellation while a Notes flush is pending; hide acknowledgment failure; ownership loss while the hide acknowledgment remains pending; exclusive operation failure; verification failure; Notes invalidation failure; and barrier release failure. Entry failures return to normal only after admitted work settles. A hide failure remounts a new generation. Ownership loss settles the caller while keeping the barrier and routes blocked. Exclusive, verification, invalidation, or exit uncertainty leaves the tree blocked. A separate Notes test proves old handles cannot attach after invalidation.

The repository admission matrix invokes valid synthetic Calendar create/update/delete, Notes create/rename/reorder/content/delete for all hierarchy levels, and Tasks create/update/complete/reopen/delete/reorder methods through the actual SQLite repository classes. After generation retirement, all 22 methods are rejected before their runner enters storage. Existing repository tests cover their ordinary successful CRUD behavior. The existing admission/FIFO tests cover already admitted work. The complete operation-by-checkpoint race matrix for every method during each maintenance transition is **UNVERIFIED**; this phase does not claim it from the single stale-admission matrix.

Final `npm run check` passed typecheck, ESLint, Prettier, architecture boundaries across 93 source files, and **27 suites / 169 tests**. Final `npm run build:web` passed with the seven unchanged static routes and offline shell. A source scan found no temporary browser-probe handle in `src/` after the disposable build was restored.

## Installed Web evidence

`verification/phase6c2c2d3/maintenance-web-acceptance.mjs` built an isolated probe, restored the production source file, and ran Chrome with a disposable profile and no real records. Its maintenance operation and verification only counted synthetic Tasks rows on the reserved feature connection. It did not call the restore bridge or replace data. The script verified actual document navigation before each route check, and removed its checked disposable profile afterward.

The probe passed maintenance entry from `/`, `/calendar`, `/notes`, `/tasks`, and `/settings`; hidden normal controls; attempted in-document navigation bypass; stale lease rejection after exit; repeated operations; offline execution; all three persisted design selections across maintenance and reload; a pending Notes autosave flushed and visible after a fresh document load; a waiting second tab that had no maintenance probe until Web Lock handoff; browser restart; and a synthetic verification failure that held routes blocked until a fresh document ran startup recovery. The regular disposable Notes UI regression also passed hierarchy, autosave navigation, three designs at 360/390/768/1440 px, offline write, reload/restart, handoff, and keyboard activation. Controlled exception and reload results do **not** establish crash or power-loss durability.

Expo also exports `/_sitemap` and `+not-found`, making seven static build routes. They are generated metadata/fallback surfaces rather than the five mounted user route screens; the read-only maintenance probe exercised the five user routes. Direct mounted maintenance runs on the generated surfaces are **UNVERIFIED**.

| Gate                                                                      | Result                | Evidence or limit                                                                             |
| ------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------- |
| Baseline and final type/lint/boundary/test/Web build                      | **PASS**              | Final quality totals above.                                                                   |
| Root maintenance ordering, Notes/Settings drainage, single FIFO           | **PASS**              | Synthetic state tests and installed read-only probe.                                          |
| All five user routes hidden during exclusive work; navigation guard       | **PASS**              | Installed disposable Chrome probe.                                                            |
| Generation invalidation for Calendar/Notes/Tasks and Settings composition | **PASS**              | 22 repository mutation admission cases; Settings provider lease; browser old lease checks.    |
| Pending mounted Notes autosave through maintenance                        | **PASS**              | Installed Web save/readback and synthetic coordinator tests.                                  |
| Unmounted dirty Notes draft during installed maintenance                  | **UNVERIFIED**        | Root provider unmount and flush are proved synthetically; installed fault probe remains open. |
| Failed save/retry and Settings write race in installed maintenance        | **UNVERIFIED**        | Synthetic fault paths pass; installed fault injection remains open.                           |
| Full method-by-checkpoint concurrency matrix                              | **UNVERIFIED**        | Stale admission matrix and representative transitions pass; full cross product remains open.  |
| Genuine process termination, quota, peak memory, Android, iOS             | **UNVERIFIED**        | Outside this non-destructive Web boundary milestone.                                          |
| Production final gate / production restore                                | **NOT READY / NO-GO** | No production restore integration or final safety evidence.                                   |

## Decisions and remaining blockers

- **Root maintenance boundary: READY** for the isolated read-only and next separately approved bridge milestone on Web.
- **Lifecycle invalidation: READY** for the exercised Web and synthetic route-generation contract.
- **Isolated restore bridge integration: RECOMMENDED** as a separate reviewed phase, subject to explicit user approval. The bridge must use this root boundary and its one reserved FIFO callback, with final recovery verification before release.
- **Production final gate: NOT READY.**
- **Production restore: NO-GO.**

Before any production restore decision, finish the full repository-operation/checkpoint matrix, installed unmounted/failed Notes and Settings fault probes, root-integrated genuine interruption/recovery tests, exact-limit memory and real quota checks, and platform-specific Android/iOS evidence. No personal phone, archived Planora code, legacy database, real user records, cloud service, account, telemetry, encryption, schema field, backup-format field, or additional route was used. Stop after Phase 6C-2C.2D.3; wait for explicit approval before isolated restore bridge integration or final safety verification.
