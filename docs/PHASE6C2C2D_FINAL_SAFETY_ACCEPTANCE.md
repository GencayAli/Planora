# Phase 6C-2C.2D — root lifecycle safety precheck

**Date:** 2026-11-28. **Outcome:** Stopped at the required root Notes safety precheck. No root lifecycle implementation or new destructive test was attempted after the blocker was established. The Phase 6C-2C.2C bridge remains isolated under `verification/`.

Quality checks passed after this documentation change: `npm run check` (23 suites, 151 tests; typecheck, lint/format, and boundaries) and `npm run build:web` (seven normal static routes). These baseline checks do not close the safety blocker.

## Explicit decisions

| Decision                   | Result                        |
| -------------------------- | ----------------------------- |
| Production final gate      | **NOT READY**                 |
| Web/PWA production restore | **NO-GO**                     |
| Android production restore | **UNVERIFIED**; no enablement |
| iOS production restore     | **UNVERIFIED**; no enablement |

## Root lifecycle architecture and blocker

`src/app/_layout.tsx` orders `StorageOwnershipGate` → `RecoveryGate` → `DesignProvider` → `WebStorageReadinessGate` → routes. This is a startup recovery boundary. It does not offer a live maintenance state above all routes. The synthetic restore probe has a local `visible` toggle and remounts its own test UI; it does not control the production root.

Every direct route (`index`, `calendar`, `notes`, `tasks`, `settings`) renders `Index`, which mounts a distinct `PrototypeApp`. `PrototypeApp` calls `useNotesController` for every screen, so a mounted route normally has a Notes participant. The controller's registration effect returns `admission.registerNotes(...)` cleanup, which unregisters it when that route unmounts. Its autosave timer, editor text, revision, and in-flight promise live in that controller's refs and state. There is no root-owned registry that transfers those values or waits for their final disposition across route changes. Normal in-app navigation from Notes calls `leaveNotes()` and awaits `flush()`, but a direct route transition or unmount need not call it. The `beforeunload` warning is not a readback guarantee.

`backupAdmission.begin()` rejects when no Notes participant exists, which is a useful fail-closed guard. Its participant epoch detects registration changes while a barrier is active. Neither mechanism can prove that a newly mounted controller has accounted for an old controller's unsaved draft or pending callback. An old callback could settle after its registration is removed, and the next route's participant cannot verify the old draft. As a result, root Notes coordination across mounted and unmounted screens, pending autosaves, navigation, rename/delete, and stale callbacks **cannot be guaranteed with the current contract**. The request explicitly says to **STOP** if this guarantee cannot be made; this phase stops here.

## Notes protocol and visibility work required before resumption

A reviewed root-owned lifecycle contract must track all editor instances and in-flight repository operations across direct and in-app navigation. It must freeze new edits synchronously; flush/read back committed content or retain a visible conflicted draft; reject or drain callbacks from disposed controllers; and invalidate A when any flush changes the confirmed rowset. It must prove that no old callback can write after fresh controllers mount. The existing admission and FIFO primitives should remain the write boundary; adding a second lock architecture would create another race.

A root maintenance boundary must hide `DesignProvider` and every normal route before PREPARED, keep them hidden through terminal recovery and state invalidation, and remount Today, Calendar, Notes, Tasks, Settings, and cached queries only after verification. Unresolved recovery must keep access blocked. The current startup `RecoveryGate` proves the startup ordering, not this live transition. These are architectural requirements, **not implemented in this phase**.

## Concurrency, deadlock, and liveness matrix

The table lists every requested operation. “Prior evidence” refers to the generic Phase 6C-2C.2C admission/FIFO tests, not a Phase 6C-2C.2D repository-operation run. No operation below has been exercised at all requested injection points: before admission closes; during Notes/Settings drainage; before and after A/B/C validation; after authorization consumption; after PREPARED; during replacement; after COMMITTED; during recovery verification; after FINALIZED; and during barrier release.

| Production operation                                            | Prior evidence                                                  | Phase 6C-2C.2D full checkpoint matrix            |
| --------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| Calendar create, update, delete                                 | Generic feature admission and FIFO behavior                     | **UNVERIFIED** for each operation and checkpoint |
| Notes autosave, create, rename, reorder, delete, content update | Mounted editor flush in earlier phases; route handoff gap above | **UNVERIFIED** for each operation and checkpoint |
| Tasks create, update, complete, delete                          | Generic feature admission and FIFO behavior                     | **UNVERIFIED** for each operation and checkpoint |
| Settings design preference change                               | Generic Settings drainage/rejection tests                       | **UNVERIFIED** for every requested checkpoint    |

Known acquisition order is root Web Lock → Notes freeze/flush → Settings drain → frozen admission → feature FIFO. The isolated bridge avoids nested FIFO calls while it holds the feature connection. The production root cannot yet prove Notes callback liveness across unmount, a maintenance remount without waiting on its own FIFO, or release only after every old controller is invalidated. Cancellation, ownership loss, and unresolved recovery paths have prior synthetic coverage, but a complete root lifecycle deadlock/starvation and duplicate-recovery audit is **UNVERIFIED**.

## Crash, size, memory, and quota evidence

Phase 6C-2C.2C genuinely terminated tracked disposable Chrome processes after PREPARED and after COMMITTED, recovering to ABORTED and FINALIZED respectively. Earlier synthetic-engine tests covered additional checkpoints. No Phase 6C-2C.2D process termination occurred. The requested new checkpoints—during Settings write/readback, startup recovery, recovery finalization, and a second crash while recovering—remain **UNVERIFIED** for the root-integrated bridge. Controlled exceptions and browser reloads do not establish process or power-loss durability.

The approved limits remain **50 MiB** for the technical exporter and **10 MiB** each for the protection backup and target. Prior installed Web work restored a 9,903,325-byte target and began a bounded current export. Its main-page V8 used-heap samples were 9,484,828 bytes before target validation, 57,756,840 after validation, and 67,889,592 after restore. These are point-in-time samples, not peaks. A Phase 6C-2C.2D small/5 MiB/9 MiB/exact-10 MiB/10 MiB-plus-one matrix on both files, repeated near-limit operations, worker/process memory, execution-time and retained-memory measurements, and low-memory behavior are **UNVERIFIED**.

Actual browser storage-quota exhaustion at PREPARED, replacement, commit, Settings, and recovery finalization is **UNVERIFIED**. Prior controlled quota exceptions are error-path evidence only. No quota manipulation or browser-store inspection was performed in this stopped phase.

## Platform and production isolation

Web/PWA needs the root Notes and visibility contracts, full repository-operation race tests, broader genuine interruption/recovery tests, exact-limit peak-memory work, and actual quota behavior before a production gate can be reviewed. Android and iOS each need their own user-held file delivery/readback, suspension and process-termination, SQLite transaction and Settings persistence, memory-limit, and storage-exhaustion evidence. Web results do not grant either native platform approval. No personal phone or real user records were used.

The destructive engine remains under `verification/`, with no production route, Settings control, public restore command, or normal startup call. The normal seven routes remain the release surface. No database schema, design, feature screen, or production restore code was changed.

## PASS / FAIL / UNVERIFIED summary

| Gate                                                             | Result                   | Reason                                                                 |
| ---------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------- |
| Root Notes continuity across route unmount and pending drafts    | **FAIL / BLOCKER**       | Controller-local state and participant unregister have no root handoff |
| Live root maintenance visibility and complete state invalidation | **FAIL / ABSENT**        | Startup recovery gate and test-only probe do not provide it            |
| Existing startup Web Lock and recovery ordering                  | **PASS in prior phases** | Not a live restore boundary                                            |
| Full production repository-operation concurrency matrix          | **UNVERIFIED**           | Stopped at safety precheck                                             |
| Complete root-integrated crash matrix                            | **UNVERIFIED**           | Prior isolated checkpoints do not close root lifecycle                 |
| Full size/memory and actual browser quota matrix                 | **UNVERIFIED**           | No new workload or quota test after stop                               |
| Android and iOS                                                  | **UNVERIFIED**           | Separate platform work required                                        |
| Production final gate and Web restore                            | **NOT READY / NO-GO**    | Root lifecycle blocker                                                 |

## Files changed and remaining blockers

Only this report, [ADR 0029](ADR/0029-root-notes-lifecycle-restore-blocker.md), and `docs/ROADMAP.md` record the stop decision. No source, schema, test, route, or verification-engine file changed in Phase 6C-2C.2D. The root Notes and visibility contracts need architectural review and isolated implementation before the concurrency, crash, memory, and quota matrices can close. **Stop after Phase 6C-2C.2D; production integration requires explicit approval.**
