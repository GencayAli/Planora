# Phase 6B-3 — backup performance and memory acceptance

**Date:** 2026-11-21. **Scope:** Installed Expo Web measurement and failure verification only. No production backup UI, restore, schema, theme, feature behavior, or export-engine change was made. Android and iOS remain **UNVERIFIED**. The legacy database and previous project were not accessed.

## Baseline and test environment

The [Phase 6B-2 engine](PHASE6B2_BACKUP_EXPORT_ACCEPTANCE.md) reads the five tables through the Phase 6B-1 consistency coordinator, materializes row objects, constructs ordered JSON, computes SHA-256 over payload bytes, and returns a final `Uint8Array`. It rejects final output above **52,428,800 bytes**. The current implementation has no streaming file handoff and does not enforce a heap budget.

Measurements used the installed Expo Web static build in **Headless Chrome 157.0.8103.80** on **Windows NT 10.0 build 26300 (26H2)**. Chrome reported `navigator.deviceMemory = 32` GiB as a rounded browser hint, not a verified physical RAM measurement. The test used localhost, a fresh temporary Chrome profile per run, and one synthetic application database in that profile. The temporary probe route was removed after verification. The browser exposed `performance.memory`, `performance.measureUserAgentSpecificMemory`, Chrome DevTools Protocol heap/GC commands, and `crossOriginIsolated = true`. No other browser, native runtime, or low-memory device was tested.

## Synthetic workload and method

One notebook and section, one Calendar appointment, one Task, and 1–50 Notes pages were inserted into the existing feature database. Every seventh page was soft-deleted; export still included it. Page content was ASCII `x`, split so each page stayed at or below the Notes schema's 1 MiB text limit. For each target the probe first exported the empty-content rows to measure exact envelope/row overhead, then added the required content bytes. It used **one** disposable OPFS application database, not a separate backup database. Actual final sizes were exactly 1, 5, 10, 25, 40, 49, and 50 MiB. The over-limit case appended one byte to the exact 50 MiB dataset.

`performance.now()` timed a coordinated snapshot and the real encoder separately, then timed an independent `exportBackupBytes()` call after CDP garbage collection. A temporary wrapper around Web Crypto `subtle.digest` measured the SHA-256 call and confirmed its input was final size minus the fixed 106-byte digest suffix. “Serialization/UTF-8” below is encoder time **minus** digest time: it includes row validation, canonical `JSON.stringify`, UTF-8 encoding, and final byte construction, so it is not an isolated `JSON.stringify` benchmark. Main-page `performance.memory.usedJSHeapSize` was sampled at stage boundaries and every 10 ms; Chrome's synchronous work can hide a transient peak, making these **observed lower bounds**. CDP forced collection between phase timing and the independent export, then sampled memory after the result was released. Sizes 1, 5, and 10 MiB were repeated twice within a run; all sizes completed in three disposable runs with varied timings.

## Performance and memory

Representative split-call measurements from the final runs, rounded. Times are milliseconds. Heap figures are **main-page JS heap megabytes** (decimal MB, not MiB). The peak is the larger observed stage/10 ms sample in the independent export. “After GC” is measured after export output was released, not while the caller retains a backup.

| Final bytes         | Snapshot | Serialization/UTF-8 | SHA-256 | Full export | Baseline heap | Sampled peak heap | After GC |
| ------------------- | -------: | ------------------: | ------: | ----------: | ------------: | ----------------: | -------: |
| 1 MiB = 1,048,576   |    35–39 |               14–20 | 1.7–1.8 |       60–82 |        7.0 MB |           15.5 MB |   7.1 MB |
| 5 MiB = 5,242,880   |  137–138 |               62–66 | 6.8–7.0 |     194–210 |        7.1 MB |           41.7 MB |   7.1 MB |
| 10 MiB = 10,485,760 |  252–296 |             126–133 |   13–15 |     404–414 |        7.1 MB |           78.5 MB |   7.1 MB |
| 25 MiB = 26,214,400 |      665 |                 343 |      34 |       1,386 |        7.1 MB |            178 MB |   7.1 MB |
| 40 MiB = 41,943,040 |    1,101 |                 794 |      94 |       1,669 |        7.1 MB |            267 MB |   7.1 MB |
| 49 MiB = 51,380,224 |    1,295 |                 691 |      74 |       1,996 |        7.1 MB |            333 MB |   7.1 MB |
| 50 MiB = 52,428,800 |    1,315 |                 659 |      64 |       2,015 |        7.1 MB |            289 MB |   7.1 MB |

The nonmonotonic 49/50 MiB peaks reflect garbage collection and sampling, not a smaller intrinsic footprint at 50 MiB. An earlier **back-to-back, no-GC two-export** probe sampled **636 MB** at 50 MiB, while the clean independent export sampled 289 MB in the final run. The browser's user-agent-specific memory estimate was **9.19 MB at idle baseline** and **8.67 MB after the 50 MiB boundary test**; those are idle estimates, **not peak measurements**. CDP `Runtime.getHeapUsage` after collection reported about **5.7 MB used V8 heap**, while `performance.memory` reported about **7.1 MB**. These APIs use different accounting. None gives a trustworthy peak for the SQLite worker, native allocations, all Chrome processes, or the operating system. The 32 GiB browser memory hint and successful run cannot justify extrapolation to low-memory devices.

At peak, the exporter can simultaneously hold SQLite-returned strings and row objects, validated/copy row arrays, canonical JSON text, payload UTF-8 bytes, a separate digest input byte array, and final JSON bytes. The transaction ends before encoding; the row snapshot remains live during encoding. Browser garbage collection timing strongly affects repeated-export peaks. The 50 MiB file ceiling bounds output, **not** those simultaneous allocations.

## Size and failure checks

| Scenario                                                                 | Status                   | Observed result                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–49 MiB, exact 50 MiB                                                   | **PASS**                 | Every requested final byte count matched exactly. The exact 50 MiB call returned 52,428,800 bytes and the admission phase was `idle` afterward.                                                                                                                                               |
| 50 MiB + 1 byte                                                          | **PASS**                 | Rejected with `Backup exceeds 50 MiB file limit`, returned no bytes, left 50 synthetic pages intact, and released admission to `idle`. Removing one byte allowed an exact 50 MiB export again. No text was silently truncated.                                                                |
| Serialization and digest failures                                        | **PASS**                 | Injected `TextEncoder` and Web Crypto failures rejected without a result. Each subsequent 1 MiB export succeeded.                                                                                                                                                                             |
| SQLite runner and Settings read failures                                 | **PASS**                 | Test-only rejection at the existing SQLite runner or raw Settings read rejected and released the barrier. Each subsequent export succeeded; Settings stayed absent. These are injected boundary failures, not real OPFS corruption or quota exhaustion.                                       |
| Notes flush failure                                                      | **PASS**                 | A synthetic registered participant rejected its flush; export rejected, the barrier returned to `idle`, and a later export succeeded. Existing Phase 6B-1 controller tests cover failed autosave and revision conflict.                                                                       |
| Cancellation before and during export                                    | **PASS**                 | A pre-aborted signal and a 1 ms mid-operation abort rejected, released admission, and allowed a later 1 MiB export. This does not establish a hard timeout for a promise that never settles.                                                                                                  |
| Offline, reload, restart                                                 | **PASS**                 | The same disposable profile exported 1 MiB after offline reload, online reload, and browser restart.                                                                                                                                                                                          |
| Two-tab ownership interruption                                           | **PASS with limit**      | A 25 MiB export was active when the owner tab was closed. The waiting tab had zero SQLite workers until handoff, then exported the intact 25 MiB dataset and later 1 MiB. The closed tab cannot report its final promise outcome; no production file handoff exists to publish partial bytes. |
| Post-failure data integrity                                              | **PASS for tested rows** | A stable SHA-256 fingerprint of all five synthetic row sets and raw Settings matched before and after every injected failure and the active owner close/handoff. Calendar, Task, and Notes counts also matched. The probe did not simulate browser storage eviction or an OPFS quota fault.   |
| Other browsers, low-memory Web, Android, iOS, process/worker peak memory | **UNVERIFIED**           | No such runtime or complete memory instrument was available in this phase.                                                                                                                                                                                                                    |

No final acceptance check is **FAIL** in the tested Chrome environment. `npm run check` passed and `npm run build:web` passed with the seven normal static routes after the probe route was removed.

## Recommendation and remaining risks

The 50 MiB _format ceiling_ worked on this Chrome/Windows host, but its sampled main-page peak reached **289–333 MB** in isolated near-limit exports and **636 MB** across two back-to-back exports without collection. **Do not enable a general production 50 MiB export on this evidence alone.** A **provisional 10 MiB operating cap** is the conservative candidate for a future production flow: two runs sampled about 78.5 MB main-page heap and completed in about 0.4 seconds. Even 10 MiB needs low-memory Web and native validation before being called broadly safe. This phase does **not** change the approved v1 format ceiling or implement a lower cap; that product limit needs a later decision.

The worker/process peak, low-memory behavior, Chrome variants, Firefox, Safari/PWA modes, browser storage quota failure, and file-save handoff remain unverified. A nonsettling SQLite or Notes promise can retain the Phase 6B-1 barrier until restart; forced early release would risk an overlapping transaction. Production file creation, retention, and restore are outside this phase.

## Files changed and stop point

- `verification/phase6b3/PerformanceProbe.tsx` and `performance-web-acceptance.mjs`: repeatable synthetic workload, timing, memory, size, failure, and lifecycle probe. The temporary `src/app/phase6b3-probe.tsx` route was removed.
- This report, [ADR 0022](ADR/0022-backup-performance-gate.md), and `docs/ROADMAP.md`: measurement evidence and the proposed production gate.

**Stop:** Phase 6B-3 verification is complete for the tested Chrome environment. Phase 6C requires explicit approval.
