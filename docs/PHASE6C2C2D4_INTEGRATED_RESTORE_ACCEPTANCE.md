# Phase 6C-2C.2D.4 — integrated restore and final safety verification

**Date:** 2026-11-29. **Scope:** Isolated synthetic integration only. Production restore remains disabled. This report distinguishes demonstrated behavior from open acceptance criteria; a successful small Web restore does not close the production gate.

## Baseline, changes, and environment

Before edits, `npm.cmd run check` passed 27 suites / 169 tests and `npm.cmd run build:web` exported seven routes. The working tree already contained extensive staged and untracked work. No reset, migration, or unrelated cleanup was performed.

| File                                                                                         | Change                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/storage/live-maintenance.ts`                                                            | Supplies the single held feature connection and participant assertion to an isolated callback. A failed operation may reopen only after a recovery callback verifies a terminal data/Settings pair within that FIFO reservation. Ownership loss or unverifiable failure remains blocked. |
| `src/storage/LiveMaintenanceGate.tsx`                                                        | Keeps the normal route content as one node, allowing a temporary verification probe to remain mounted outside the hidden route tree. The normal build contains no probe.                                                                                                                 |
| `verification/phase6c2c1/synthetic-restore.ts`                                               | Accepts a root-held reservation, skipping its own admission, drainage, visibility, and FIFO acquisition. Moves the final authorization immediately before the first durable PREPARED write. Existing isolated operation remains available for older tests.                               |
| `verification/phase6c2c2c/atomic-restore-bridge.ts`                                          | Binds confirmation to a lifecycle generation and runs the existing engine through root maintenance. Success and verified-failure exits attest the terminal rowset and Settings on the held connection.                                                                                   |
| `verification/phase6c2c1/SyntheticRestoreProbe.tsx`                                          | Adds root-hosted synthetic controls and full five-dataset source/target fixtures, including Notes relationships and tombstones.                                                                                                                                                          |
| `verification/phase6c2c2d4/integrated-restore-web-acceptance.mjs`                            | Temporarily injects the probe into an installed Web build, then restores source before Chrome starts; uses a checked disposable profile.                                                                                                                                                 |
| `tests/live-maintenance.test.ts`, `tests/atomic-restore-bridge.test.ts`                      | Add verified-failure exit, generation/authorization, Notes drainage, real repository admission, and recovery regressions.                                                                                                                                                                |
| `docs/ADR/0030-root-notes-draft-and-maintenance-boundary.md`, `docs/ROADMAP.md`, this report | Record the isolated integration and outstanding gates.                                                                                                                                                                                                                                   |

The browser proof used Google Chrome **158.0.8127.37**, Windows NT **10.0.26300.0**, Expo Web's installed static export at local loopback, a disposable Chrome profile, synthetic SQLite rows, and a separate downloaded/reselected protection file. It did not inspect browser stores or user records. Node was 26.13.1. Schema remains version 4, backup JSON version 1, and seven normal static routes remain the build target.

## Architecture and authorization

The approved order is: existing Web Lock ownership → close root command admission and old generation → freeze/flush/verify root Notes participant → drain admitted Settings writes → freeze backup admission → retire old route leases and hide the normal tree with layout acknowledgment → reserve the existing feature FIFO once → snapshot current five-dataset/Settings identity A → independently preserve/read back the current backup → revalidate exact target bytes → final A/B/C confirmation on the frozen barrier → consume the single-use confirmation → insert durable PREPARED → persist/read back target Settings → replace all five feature datasets and write COMMITTED in one SQLite transaction → recovery verifies and finalizes → verify the FINALIZED record, rowset digest, Settings, and target SHA within the same FIFO → invalidate Notes and old generation → release admission → initialize a fresh route generation.

The engine's external-reservation mode never calls `backupAdmission.begin`, `drainSettings`, `hideApplication`, `showFreshApplication`, or `withExclusiveFeature`. Its `runFeature` uses the root-supplied database. This avoids nested FIFO acquisition. Its `beforePrepared` test checkpoint and any legacy hide occur before final authorization. There is no awaited confirmation-side work between consumption and the PREPARED insertion call. The root retains the barrier and hidden routes if recovery, terminal-pair verification, ownership, or exit cannot be established. A controlled failure with a verified original/ABORTED or target/FINALIZED pair can remount a fresh generation while the caller still receives the error.

Synthetic tests reject expiry, cancellation, changed current A, changed target bytes B, changed protection bytes C, changed ownership session, and changed lifecycle generation before PREPARED. A root Notes flush that changes page text invalidates A; the bridge neither regenerates nor reuses authorization. One attempt consumes or invalidates its session and cannot execute twice. An integrated browser owner-loss race is still unverified.

## Concurrency matrix

The new repository test calls the **actual SQLite repository methods** through a stale root generation lease at every engine checkpoint: `beforePrepared`, `afterPrepared`, `afterSettings`, `duringReplacement`, `beforeReceipt`, `afterReceiptBeforeCommit`, `afterCommitted`, `duringFinalization`, and `afterFinalized`. All 20 calls reject before entering storage; a new-generation lease works afterward. The actual Settings write barrier also rejects at all nine points. A queued feature write, a queued Settings write, and a root Notes flush are separately proved to drain before the final identity check and invalidate stale A. These are strong representative checks, but they do not cover every requested transition with each operation.

For the table, columns are **E** before maintenance entry, **A** admission closure, **D** pending-write drainage, **V** before final A/B/C validation, **G** after final validation, **C** after confirmation consumption, **P** after PREPARED, **R** replacement transaction, **M** after COMMITTED, **S** Settings finalization, **F** recovery verification, **I** lifecycle invalidation, and **X** maintenance release. `P` means PASS through the actual repository method at that checkpoint; `U` means UNVERIFIED for that exact pairing. The `R` pass includes `duringReplacement`, `beforeReceipt`, and `afterReceiptBeforeCommit`. `afterSettings` and `duringFinalization` were also exercised, but neither proves an operation during Settings persistence or recovery verification itself.

| Operation              | E   | A   | D   | V   | G   | C   | P   | R   | M   | S   | F   | I   | X   |
| ---------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Calendar create        | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Calendar update        | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Calendar delete        | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes draft edit       | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   |
| Notes autosave         | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   |
| Notes create notebook  | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes create section   | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes create page      | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes rename notebook  | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes rename section   | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes rename page      | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes reorder notebook | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes reorder section  | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes reorder page     | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes content update   | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes delete notebook  | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes delete section   | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Notes delete page      | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Tasks create           | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Tasks update           | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Tasks complete         | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Tasks delete           | U   | U   | U   | P   | U   | U   | P   | P   | P   | U   | U   | U   | U   |
| Settings design change | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   | U   |

The Settings barrier itself passed nine engine checkpoints; the production design-selection use case did not run at each transition. Root Notes pending autosave and unmounted dirty draft paths passed earlier lifecycle checks, but the full installed restore cross-product remains open. Consequently this is **not** a completed concurrency matrix.

## Crash, recovery, visibility, and browser evidence

| Interruption point                                  | Integrated evidence                                                                                                                                                    | Result                                                                |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Before PREPARED                                     | Controlled stale-identity and `beforePrepared` exceptions leave no record and verify original pair.                                                                    | PASS for controlled rejection; genuine process termination UNVERIFIED |
| After PREPARED                                      | Chrome process terminated at a held checkpoint; restart returned ABORTED, original rows/Settings, visible routes only after startup recovery; reload remained ABORTED. | PASS in tested desktop Web                                            |
| Open replacement transaction / before COMMITTED     | Earlier isolated bridge crash evidence exists; integrated root process termination at these exact points was not run.                                                  | UNVERIFIED                                                            |
| After COMMITTED                                     | Chrome process terminated at a held checkpoint; restart returned FINALIZED, exact target rows and Settings.                                                            | PASS in tested desktop Web                                            |
| Settings persistence / readback                     | Controlled synthetic faults from prior phases; no integrated genuine termination at these exact points.                                                                | UNVERIFIED                                                            |
| Startup recovery / recovery finalization            | Restart and idempotent reload succeeded; interruption _during_ recovery was not run.                                                                                   | UNVERIFIED                                                            |
| After FINALIZED / before fresh route initialization | A completed live restore remounted generation 1 and rejected its old lease. Exact process termination windows not run.                                                 | UNVERIFIED                                                            |

The installed probe downloaded the protection backup, reselected the saved file, checked its SHA receipt, loaded separate target bytes, displayed the full-replacement disclosure, accepted explicit test consent, and finalized one small restore. At PREPARED the root was `executing`, the normal navigation tree was absent, and an in-document navigation attempt did not expose it. The final five-dataset rowset matched the target object exactly, including all fields, two retained Notes pages, a deleted Notes page, a deleted Task, and notebook/section/page relationships. The recovered Settings value was `digital-workspace`; the old lease failed; generation advanced to 1. Direct loads of `/`, `/calendar`, `/notes`, `/tasks`, and `/settings`, all three existing design controls, offline reload, browser restart, recovery reload, and a waiting second tab after Web Lock handoff passed. Normal route visibility during every micro-step of Settings and recovery was inferred from the root gate plus focused unit checks; independent installed holds at each micro-step remain unverified. Pending/unmounted Notes and failed flush in this integrated installed flow remain unverified.

The temporary probe was inserted for the disposable build only and restored in a `finally` block before Chrome started. A normal final build and source/bundle scan are required below to confirm production isolation. The test build did not touch real user data.

## Size, memory, and quota

Technical export remains 50 MiB; protection and target restore gates remain 10 MiB each. Existing validator tests accept an exactly 10 MiB valid target and reject 10 MiB plus one byte before parsing; protection reader tests reject an oversized selected file. Earlier isolated installed Web work exercised a roughly 9.9 MiB target. This integrated installed run used three small protection files of 2,315/2,326/2,326 bytes and three target files of 2,315/2,302/2,298 bytes. A JavaScript heap sample immediately after the first restore was **10,758,280 bytes** in the final run; another passing run observed **12,030,092 bytes**. These are point samples, not peak retained memory, and no forced garbage collection was used.

| Required evidence                                                                                      | Result     |
| ------------------------------------------------------------------------------------------------------ | ---------- |
| Integrated approximately 5 MiB, 9 MiB, exact 10 MiB protection and target restores                     | UNVERIFIED |
| Exact 10 MiB protection readback and 10 MiB plus one byte integrated rejection                         | UNVERIFIED |
| Complete-workflow JS peak, worker memory, browser-process peak, duration, repeated near-limit restores | UNVERIFIED |
| Actual quota exhaustion during PREPARED, replacement, commit, Settings, and finalization               | UNVERIFIED |

No injected exception is represented as an actual quota failure. The provisional 10 MiB limit is **not justified** for broader Web or low-memory native devices by these measurements. The limit was not changed. A bounded mitigation for later review is a lower platform-specific cap supported by measured peak memory and real quota behavior; changing it needs separate approval.

## Acceptance and platform decisions

| Criterion                                                                                                  | Result                                                | Production impact                                                         |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| Root-held single FIFO, final A/B/C, verified success/failure exit                                          | PASS in synthetic tests and small installed Web proof | Establishes isolated integration architecture.                            |
| Small installed full restore, field preservation, tombstones, Settings, route visibility, fresh generation | PASS in tested Chrome environment                     | Does not cover all failure windows.                                       |
| Full operation-by-checkpoint matrix and integrated Notes draft faults                                      | UNVERIFIED                                            | Blocks production.                                                        |
| Integrated complete crash/recovery matrix                                                                  | UNVERIFIED                                            | Blocks production.                                                        |
| Near-limit memory and genuine quota exhaustion                                                             | UNVERIFIED                                            | Blocks broader Web and native recommendations; may require a lower limit. |
| Production isolation and seven-route final build                                                           | PASS in final gates below                             | The temporary probe was excluded from the normal build.                   |

- **Integrated synthetic restore: NOT READY** as a complete Phase 6C-2C.2D.4 acceptance, despite the passing core path. Mandatory concurrency and recovery cases remain unresolved.
- **Production final gate: NOT READY.**
- **Desktop Web production integration: BLOCKED.** The tested Chrome build has a working isolated path, but mandatory safety evidence is incomplete.
- **Broader Web/PWA production restore: NO-GO.** Browser differences, storage quota, and memory remain unverified.
- **Android production restore: UNVERIFIED.** No native build or device test; Web evidence does not transfer.
- **iOS production restore: UNVERIFIED.** No native build or device test; Web evidence does not transfer.

There is no production **backup-replacement** Settings action, normal route, startup command, or public destructive restore command. The unrelated existing item-level trash action is outside this backup restore. Production backup restore stays disabled. No archived project, `planora.db`, personal phone, real records, cloud service, account, synchronization, telemetry, encryption, schema change, format change, or unrelated screen redesign was used. Stop after this phase; production integration requires explicit approval after the blockers are resolved.

## Final quality gates

`npm.cmd run check` passed typecheck, ESLint, Prettier, 93-source-file architecture boundaries, and **27 suites / 182 tests**. The first final run reported one nonfatal unused-variable warning in a new test; that variable was removed and the gate was rerun cleanly. `npm.cmd run build:web` passed and exported the same seven static routes plus a 38-asset offline shell. `rg` found no `SyntheticRestoreProbe`, `createAtomicRestoreBridge`, `__phase6c2c1`, or `restoreSyntheticBytes` marker in normal `src/` or `dist/`.
