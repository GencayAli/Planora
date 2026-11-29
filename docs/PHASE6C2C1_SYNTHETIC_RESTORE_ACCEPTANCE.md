# Phase 6C-2C.1 — synthetic atomic restore acceptance

**Date:** 2026-11-22. **Scope:** Full-replacement restore in isolated test environments only. The engine lives under `verification/`, and the temporary Expo Web probe route was removed. No production restore entry point, UI, schema change, file control, or user-data migration was added. Android and iOS remain **UNVERIFIED**.

## Safety precheck and isolation

The required mechanisms were present: root Web Lock ownership, one shared feature SQLite connection and FIFO, startup recovery before `DesignProvider` and routes, Notes freeze/flush/readback, the Settings write barrier, and the version-4 `PREPARED`/`COMMITTED` recovery row. The existing backup coordinator releases its barrier after a read, so the test-only engine holds the same admission barrier across the entire synthetic restore. It uses the shared FIFO directly while normal feature and Settings writes are blocked. Mounted Notes editors flush first; the test UI unmounts before `PREPARED` and remounts fresh after a verified terminal outcome, preventing old controllers or autosave timers from crossing the boundary.

Node tests use an in-memory SQLite database and a temporary filesystem backup artifact. Installed Expo Web uses a disposable Chrome profile and a separate IndexedDB test artifact: it commits the current backup, reopens that store in a new connection, compares exact bytes and SHA-256, and validates the read-back file before `PREPARED`. This is independent of the feature replacement transaction. It is **not** a user-held backup or a production file handoff; origin loss can remove both stores. The artifact and profile were deleted after testing.

## Restore transaction sequence

1. Copy and validate the exact supplied JSON v1 bytes (source schema 3 or 4, at most 10 MiB); compute the whole-file SHA-256.
2. Acquire the live admission barrier under Web Lock ownership; freeze/flush mounted Notes editors, drain Settings writes, and block new ordinary writes.
3. Read raw Settings and the complete 53-column current rowset through the shared SQLite FIFO. Encode a physical-schema-4 current backup, enforce the 10 MiB current-backup gate, preserve it in the independent test artifact, read it back, verify byte identity/SHA-256, and validate it.
4. Revalidate the same detached target bytes and identity while frozen. Unmount the test application controllers. Commit and read back `PREPARED` with the approved backup identity, Settings states, original/target rowset hashes, and five target counts.
5. Apply the target Settings presence/value and read it back. In **one SQLite transaction**, delete Notes pages → sections → notebooks, Calendar, and Tasks; insert all five datasets in parent-safe order using fixed column lists and bound values. SQLite integer decimal strings are bound through `CAST(? AS INTEGER)`. Check foreign keys, integrity, counts, and the target rowset hash inside the transaction. Write `COMMITTED` as its final mutation.
6. After commit, run the existing phase-directed recovery verifier. It verifies rows and Settings again, reads back `FINALIZED`, releases the admission barrier, and mounts fresh test controllers and a fresh test Settings provider. On a pre-commit failure, `PREPARED` recovers to `ABORTED`; a post-commit failure completes `FINALIZED`. An unresolved recovery retains the barrier and hidden test UI for the next startup.

The rowset SHA-256 uses the approved canonical five-dataset JSON with all 53 fields, tombstones, UTF-8 ID order, and exact SQLite integer text. No backup field maps to the internal recovery table. No file text is executed as SQL or HTML.

## Files changed

| File                                                                               | Purpose                                                                                            |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `verification/phase6c2c1/synthetic-restore.ts`                                     | Test-only coordinated restore engine and fixed five-table replacement.                             |
| `verification/phase6c2c1/SyntheticRestoreProbe.tsx`                                | Disposable Expo Web fixture, separate IndexedDB artifact, and test UI remount.                     |
| `verification/phase6c2c1/synthetic-restore-web-acceptance.mjs`                     | Repeatable disposable Chrome checks, including process termination.                                |
| `tests/synthetic-restore.test.ts`                                                  | Synthetic SQLite, filesystem artifact, source-3/source-4, fault, cancellation, and recovery tests. |
| `docs/ROADMAP.md`, `docs/ADR/0025-feature-db-restore-recovery-log.md`, this report | Phase status and evidence.                                                                         |

No production `src/` file remains changed by this phase. The temporary `src/app/phase6c2c1-probe.tsx` route was removed before the final build.

## Fingerprint comparisons

The installed Web probe compared complete rowset SHA-256 values, not only visible rows:

| State                                                              | SHA-256                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Original, preserved independently after pending Notes flush        | `528a201c48066d66dd40de6a0cb9beadee49944de2cbb40082d72cae0c55f9c3` |
| Source-3 restored target                                           | `6367e05b70563df371c9ef168dcb8afafd998524749134fda3ecefdfa96191b3` |
| After open-transaction browser termination and startup recovery    | `6367e05b70563df371c9ef168dcb8afafd998524749134fda3ecefdfa96191b3` |
| Source-4 target after post-commit browser termination and recovery | `a8c03fe887e47dce1f0535e22d647990e7cec07cfbd72588c40e3a70f884426e` |

The original and target fingerprints differ; the interrupted transaction retained the prior target exactly. Synthetic Node tests also compare the saved artifact rowset hash to `original_rows_sha256` and the restored rowset to `target_rows_sha256`.

## PASS / FAIL / UNVERIFIED matrix

| Check                                                  | Result                         | Evidence and limit                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Successful source-3 and source-4 replacement           | **PASS**                       | Disposable Node SQLite tests replace all five datasets with exact row equality, revisions, timestamps, owner, zone/offset, Notes Unicode, tombstones, and an unsafe-range Calendar integer preserved as decimal text. Installed Web completed source-3 restore and recovered a committed source-4 restore.                                                                      |
| Independent current backup and 10 MiB input gate       | **PASS (tested sizes)**        | Node filesystem and Web IndexedDB artifacts were written, reopened, byte/hash checked, and validated before `PREPARED`. Installed Web artifact was 1,900 bytes and contained the pending `Pending Unicode 😀` Notes edit. Malformed input and corrupted artifact readback rejected before mutation. Exact 10 MiB current-backup boundary remains **UNVERIFIED** in this engine. |
| Coordination, stale state, and Settings                | **PASS**                       | Notes pending text was flushed into the saved original artifact. Node injected ordinary feature/Settings writes during the frozen interval and observed rejection. Installed Web unmounted old controllers, refreshed Settings, displayed restored Notes in all three designs, and retained the restored fingerprint after the autosave interval.                               |
| Controlled exception checkpoints                       | **PASS**                       | Node injected before/after `PREPARED`, after Settings, during replacement, before receipt, after receipt but before commit, after commit, during finalization, and after `FINALIZED`. Outcomes were original/`ABORTED` or target/`FINALIZED`; no partial success was returned. These are simulated exceptions, not process crashes.                                             |
| SQLite quota, Settings, cancellation, ownership faults | **PASS (synthetic)**           | Injected `SQLITE_FULL` during insertion rolled back all five tables and the receipt; recovery restored prior Settings. Settings write/readback faults retained a retryable `PREPARED` when unresolved. Cancellation before and after `PREPARED` and simulated owner loss followed the phase-directed outcome. Actual browser quota exhaustion remains **UNVERIFIED**.           |
| Genuine browser transaction interruption               | **PASS (specific checkpoint)** | Disposable Chrome PID 32716 was terminated after the receipt update while the replacement transaction was intentionally held open. On restart, startup recovery produced `ABORTED`, preserved the pre-transaction rowset fingerprint, and exposed no mixed pair.                                                                                                                |
| Genuine browser termination after commit               | **PASS (specific checkpoint)** | Disposable Chrome PID 29188 was terminated after the replacement transaction committed but before finalization. Startup recovery read `COMMITTED`, completed Settings, verified the new fingerprint, and marked `FINALIZED` before the test UI mounted.                                                                                                                         |
| Offline, reload, restart, two-tab handoff              | **PASS (installed Web)**       | Source-3 restore completed offline. Reload, restart, and owner-tab close/handoff retained the restored rowset and Settings; the waiting tab created zero SQLite workers.                                                                                                                                                                                                        |
| Backup compatibility                                   | **PASS**                       | Source-3 and source-4 test files validate through the same v1 path; the original source-3 vectors remain unchanged in the existing tests. Schema-4 current backup and restored data exclude recovery metadata.                                                                                                                                                                  |
| Other abrupt checkpoints, storage durability, native   | **UNVERIFIED**                 | Process termination before/after every listed boundary, repeated death during recovery, actual browser quota exhaustion, OS power loss, origin eviction, Android, and iOS were not exhaustively tested. Controlled throws do not prove those crash outcomes.                                                                                                                    |
| Production restore and user-held handoff               | **NOT IMPLEMENTED**            | No production entry point, UI, file picker, confirmation token, or durable user-held backup exists. The test-only artifact is not sufficient to enable real-user restore.                                                                                                                                                                                                       |
| `npm run check`                                        | **PASS**                       | Typecheck, ESLint/Prettier, architecture boundaries, and the full Jest suite.                                                                                                                                                                                                                                                                                                   |
| `npm run build:web`                                    | **PASS**                       | Normal seven-route build after probe removal.                                                                                                                                                                                                                                                                                                                                   |

No executed acceptance check remains **FAIL**. No real user records, legacy `planora.db`, old Planora project, personal phone, or native device were accessed.

## Remaining risks and stop point

The test-only engine has no consent binding or external user-held current backup. Its IndexedDB artifact is local to the disposable browser origin and can be lost with that origin. A production implementation must provide verified user-held handoff, explicit confirmation bound to the exact target/current fingerprints, a reviewed live UI invalidation path including the root Settings provider, and broader fault/crash evidence before any real-user writes. This phase does not authorize production restore.

**Stop after Phase 6C-2C.1. The next phase requires explicit approval.**
