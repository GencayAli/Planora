# Phase 6C-2C.2D.5 — targeted safety verification and closure

**Date:** 2026-11-29. **Scope:** Disposable synthetic verification of the existing integrated bridge. Production backup restore remains disabled.

## Baseline and consolidated gap inventory

The pre-change tree already contained staged and untracked work; it was preserved. Baseline `npm.cmd run check` passed 27 suites / 182 tests, and `npm.cmd run build:web` exported seven routes. The inventory below consolidates the open criteria in the 2D, 2D.2, 2D.3, 2C, and 2D.4 reports before new tests. `U` means UNVERIFIED. The last column identifies a mandatory blocker (`B`), an operational limitation (`O`), or a platform-specific limitation (`P`).

| Criterion                                                                                                                                                         | Existing evidence                                                                            | Status                 | Additional evidence required                                                    | Method                                           | Platform                 | Class |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------ | ----- |
| Small end-to-end restore, file handoff, A/B/C, terminal recovery, fresh generation                                                                                | 2D.4 installed Chrome and synthetic tests                                                    | PASS                   | None for this scenario                                                          | Reuse                                            | Desktop Web              | —     |
| Five routes, three designs, offline reload, two-tab handoff                                                                                                       | 2D.4 disposable Chrome                                                                       | PASS                   | None for this scenario                                                          | Reuse                                            | Desktop Web              | —     |
| Actual Calendar/Notes/Tasks methods before entry, during closure/drainage, final validation/consumption, invalidation and release                                 | 2D.4 covers 20 methods at nine engine checkpoints; 2D.3 covers 22 methods after retirement   | U                      | Deterministic transition-by-method matrix and final rowset check                | Integrated bridge, leases, FIFO gates            | Desktop Web coordination | B     |
| Notes draft edit/autosave, pending and unmounted draft, failed flush/retry during integrated restore                                                              | 2D.2 root coordinator synthetic tests; 2D.3 read-only installed pending save                 | U                      | Integrated root Notes cases, installed unmounted/fault cases                    | Coordinator and disposable Web probe             | Desktop Web              | B     |
| Actual Settings design-selection race                                                                                                                             | 2D.4 Settings barrier rejects at nine engine points; installed Settings design control works | U                      | Adapter/use-case race at maintenance transitions                                | Leased Settings adapter and integrated bridge    | Desktop Web              | B     |
| Identity A changed by pending feature, Settings, or Notes write                                                                                                   | 2C and 2D.4 synthetic tests                                                                  | PASS for tested writes | Cross-method drainage evidence                                                  | Deterministic queued writes                      | Desktop Web coordination | B     |
| Genuine termination before PREPARED, during replacement, before COMMITTED, Settings write/readback, startup recovery/finalization, after FINALIZED/before remount | 2D.4 genuine terminations after PREPARED and COMMITTED; earlier isolated checkpoints         | U                      | Integrated process termination and exact pair/visibility after restart          | Disposable Chrome checkpoints                    | Desktop Web              | B     |
| Exact limits and near-limit integrated protection and target                                                                                                      | 2C isolated 9.9 MiB target; validator exact 10 MiB; 2D.4 small integrated files              | U                      | 5 MiB, 9 MiB, exact 10 MiB, plus-one on both paths                              | Disposable installed Web with synthetic payloads | Desktop Web              | B     |
| Peak retained JS/worker/browser memory, duration and repeated near-limit restore                                                                                  | 2C point samples; 2D.4 small heap point samples                                              | U                      | Sampled complete runs, repeats, measurement limits                              | CDP/OS metrics                                   | Desktop Web              | B     |
| Actual quota exhaustion at PREPARED, replacement/commit, Settings, finalization                                                                                   | No genuine quota reproduction; injected faults only                                          | U                      | Browser error, durable phase, retry and visibility under actual exhausted quota | Disposable profile, constrained origin storage   | Desktop Web              | B     |
| Installed unmounted Notes and save/retry fault probes                                                                                                             | 2D.2 synthetic; 2D.3 pending mounted autosave                                                | U                      | Direct route disposal and failure probes during integrated flow                 | Disposable Chrome                                | Desktop Web              | B     |
| Technical 50 MiB export and 10 MiB protection/target caps unchanged                                                                                               | Constants and existing validator tests                                                       | PASS                   | Regression check                                                                | Source/test scan                                 | All                      | —     |
| Normal startup, routes, Settings, public API and bundle exclude restore execution                                                                                 | 2D.4 source/bundle scan and seven-route build                                                | PASS                   | Repeat final isolation check                                                    | Source/build scan                                | Desktop Web              | B     |
| Android file, lifecycle, transaction, Settings, memory and quota behavior                                                                                         | No native evidence                                                                           | U                      | Independent native synthetic runs, never a personal phone                       | Emulator/device lab                              | Android                  | P     |
| iOS file, lifecycle, transaction, Settings, memory and quota behavior                                                                                             | No native evidence                                                                           | U                      | Independent native synthetic runs, never a personal phone                       | Simulator/device lab                             | iOS                      | P     |
| Broader browser/PWA quota, memory and eviction behavior                                                                                                           | Single Chrome/Windows environment                                                            | U                      | Browser-specific disposable runs                                                | Installed PWA/browser matrix                     | Broader Web              | P     |
| Generated metadata/fallback surfaces during maintenance                                                                                                           | 2D.3 five user routes only                                                                   | U                      | Direct mounted probe if these surfaces expose normal tree                       | Disposable Web                                   | Desktop Web              | O     |

The existing evidence is reused without rerunning the expensive 2D.4 Chrome proof. Results and decisions below will be completed from this phase's targeted work.

## Files and verification method

| File | Change |
| --- | --- |
| `tests/atomic-restore-bridge.test.ts` | Holds root Notes drainage and an admitted Settings write; exercises 20 actual repository mutations and the Settings selection use case at both quiescing points, nine engine points, and after release. Connects a real SQLite Notes repository and root draft coordinator for unmounted pending and failed flush cases. Corrects the test-only SQLite adapter to bind read parameters. |
| `verification/phase6c2c1/SyntheticRestoreProbe.tsx` | Adds synthetic exact-size fixture generation and records the most recent engine checkpoint. No normal route imports it. |
| `verification/phase6c2c2d5/targeted-web-acceptance.mjs` | Disposable Chrome driver for near-limit files, sampled memory, process termination, second-crash startup recovery, and real quota override. It injects test handles into a temporary build and restores both touched source files before Chrome starts. |
| `docs/ROADMAP.md`, this report | Record the evidence and remaining gates. |

The source modification in `src/storage/restore-recovery.ts` exists only while the temporary startup-recovery test build is generated. The driver restores the exact source in `finally` before opening Chrome. Its URL-controlled hold runs after recovery has verified the rowset and Settings but before writing terminal ABORTED/FINALIZED. A normal final build and marker scan confirm exclusion. Production implementation, routes, schema, format, and limits were not changed in this phase.

## Concurrency results

The deterministic integrated test holds the root Notes `flushAndVerify` promise, then releases it while a previously admitted Settings write remains held. At each hold the root is `quiescing`; old route leases and the actual admission barrier reject all 20 repository mutations. The test then lets the bridge pass final A/B/C and nine engine checkpoints; the same methods reject at every point. Before PREPARED the confirmation is still `confirmed`; after PREPARED it is `consumed`. After the verified terminal exit the same old methods reject while a fresh-generation feature lease succeeds. The Settings design-selection application use case, wrapped in the production-style generation lease and Settings barrier, rejects at the same entry, engine, and exit points. A pending Notes flush and a queued Settings write that change A invalidate confirmation before PREPARED; neither silently reauthorizes.

For the matrix, **E** is ordinary entry before maintenance, **A** admission closure, **D** pending Notes/Settings drainage, **V** before final A/B/C, **G** immediately after final validation, **C** after consumption and before PREPARED, **P** after PREPARED, **R** replacement transaction, **M** after COMMITTED, **S** Settings finalization, **F** recovery verification, **I** lifecycle invalidation, and **X** after maintenance release. `P` means PASS at the exact operation/checkpoint pairing; `U` remains UNVERIFIED. All 20 repository operations below run through actual SQLite repository classes. The nine engine points include `beforePrepared`, `afterPrepared`, `afterSettings`, `duringReplacement`, `beforeReceipt`, `afterReceiptBeforeCommit`, `afterCommitted`, `duringFinalization`, and `afterFinalized`. There is no asynchronous injection seam between final authorization and PREPARED, so G/C are supported by source ordering and confirmation-state assertions but not an individual repository injection; they remain U in this matrix.

| Operation | E | A | D | V | G | C | P | R | M | S | F | I | X |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Calendar create | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Calendar update | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Calendar delete | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes draft edit | U | U | P | U | U | U | U | U | U | U | U | U | U |
| Notes autosave | U | U | P | U | U | U | U | U | U | U | U | U | U |
| Notes create notebook | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes create section | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes create page | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes rename notebook | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes rename section | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes rename page | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes reorder notebook | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes reorder section | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes reorder page | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes content update | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes delete notebook | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes delete section | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Notes delete page | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Tasks create | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Tasks update | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Tasks complete | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Tasks delete | U | P | P | P | U | U | P | P | P | U | U | U | P |
| Settings design selection | U | P | P | P | U | U | P | P | P | U | U | U | P |

The Notes draft test uses the real root draft coordinator, a detached editor handle, and the real SQLite Notes repository. The root flush commits text, changes A, invalidates confirmation, and leaves no PREPARED record. A separately injected Notes repository failure leaves the detached text in `failed` state, preserves the original stored page, and prevents PREPARED. These are deterministic synthetic integration checks, not installed UI fault evidence. Existing 2D.2 tests prove explicit retry and root draft continuity; installed unmounted/failure/retry probes remain U. The E, S, F, and I columns also remain U as exact operation-by-transition cross-products; the shared lease/admission invariant and other phase tests provide supporting evidence but do not fill those cells.

## Crash and recovery results

The targeted driver used a held verification checkpoint, terminated the tracked Chrome process, reopened the same disposable profile, checked full rowset and Settings equality, recovery phase, and a second reload. At every held live checkpoint the normal route tree was absent. These are process terminations, not controlled exceptions or power loss.

| Checkpoint | Method and observed terminal pair | Result |
| --- | --- | --- |
| Before PREPARED | Process death at `beforePrepared`; no new recovery record, original pair; restart and reload stable. | PASS |
| After PREPARED | Reused 2D.4 process-death evidence: ABORTED original pair. | PASS |
| After Settings write and readback | Process death at `afterSettings`; ABORTED original pair. This is after readback, not inside its I/O. | PASS at boundary; in-flight read/write U |
| During open replacement transaction | Process death at `duringReplacement`; ABORTED original pair. | PASS |
| Before COMMITTED receipt | Process death at `beforeReceipt`; ABORTED original pair. | PASS |
| Receipt written but transaction open | Process death at `afterReceiptBeforeCommit`; ABORTED original pair, showing uncommitted receipt rollback. | PASS |
| After COMMITTED transaction | Reused 2D.4 process-death evidence: FINALIZED target pair. | PASS |
| Before recovery finalization | Process death at `duringFinalization`; next startup FINALIZED target pair. | PASS |
| After FINALIZED, before fresh route generation | Process death at `afterFinalized`; next startup retained FINALIZED target pair. | PASS |
| Second death during startup recovery | Temporary build held recovery after verifying rows and Settings, before terminal close. RecoveryGate showed only its notice. Killing Chrome again from PREPARED then restarting yielded ABORTED/original; from COMMITTED yielded FINALIZED/target. | PASS at this finalization seam |
| Exact in-flight Settings persistence and readback; other internal startup recovery I/O windows | No deterministic process-stop seam at those individual I/O calls. | UNVERIFIED |

The temporary startup recovery hook did not change the recovery algorithm. It prevented terminal close only when the disposable test URL requested a hold. The two second-death cases used separate profiles after Chrome's selected-file API intermittently returned `NotReadableError` in a repeated-profile attempt. The successful cases explicitly reselected files and checked the full pair. This browser file-read error is an operational limitation of the automated handoff evidence; it did not produce a restore success or a storage mutation in the failed preparation attempts.

## Size and memory measurements

The installed integrated driver generated synthetic current records so the downloaded and reselected **protection file** was exactly each requested size. It generated a separate canonical target file at the same size, performed A/B/C confirmation, and compared the final rowset SHA-256 and Settings. At exactly 10 MiB, both 10 MiB plus one byte selected-file paths rejected before preparation. The 50 MiB technical export, 10 MiB protection, and 10 MiB target limits were unchanged. Four consecutive restores used one disposable profile.

| Protection and target each | Result | Complete workflow duration | Main-page V8 used heap before → after | Largest 100 ms sampled used heap |
| --- | --- | ---: | ---: | ---: |
| 5,242,880 bytes (5 MiB) | PASS | 2,980 ms | 8,216,796 → 23,124,096 B | 96,347,292 B |
| 9,437,184 bytes (9 MiB), first | PASS | 4,918 ms | 23,125,792 → 92,963,244 B | 166,736,556 B |
| 9,437,184 bytes (9 MiB), repeat | PASS | 4,880 ms | 73,993,600 → 130,975,220 B | 149,284,056 B |
| 10,485,760 bytes (10 MiB exact) | PASS | 6,254 ms | 74,111,492 → 155,539,924 B | 155,539,924 B |
| 10,485,761 bytes (both files) | Rejected before confirmation | — | — | — |

`Runtime.getHeapUsage` was polled about every 100 ms from CDP, with 26, 32, 30, and 39 successful samples respectively. The reported maximum is a **sampled main-page V8 used-heap maximum**, not peak retained memory, worker heap, total browser/process memory, or OS resident peak; synchronous work can exceed it between samples. No forced GC or worker/process memory measurement was available from this harness. The rising before/after values across consecutive runs do not by themselves prove a leak because GC timing was uncontrolled. Desktop Chrome completed 10 MiB, but these numbers do not justify that cap on low-memory devices or broader browsers. **5 MiB is an evidence-backed lower cap candidate** for later platform review: its largest observed main-page sample was about 96 MB versus about 149–167 MB at 9 MiB. It is not approved or applied here, and even 5 MiB needs worker/process and native measurements.

## Genuine quota investigation

The driver used Chrome DevTools `Storage.overrideQuotaForOrigin` on the disposable local origin, setting quota to **0 bytes** after the target was confirmed and after a selected checkpoint. `Storage.getUsageAndQuota` showed `overrideActive: true` and quota 0. Initial origin usage was about 12.8 MB, including file systems, IndexedDB, cache storage, and service worker storage; the large-target commit-point trials had about 20.1 MB usage by the hold. This is real Chrome quota enforcement in a deliberately constrained disposable origin, distinct from an injected exception.

| Requested failure location | Attempt and observation | Result |
| --- | --- | --- |
| PREPARED persistence | Quota 0 at `beforePrepared` still allowed PREPARED; the expanding 8,104,505-byte target failed later. | Failure at PREPARED UNVERIFIED |
| Feature replacement | Quota 0 at `beforePrepared` and separately after PREPARED caused `FileSystemSyncAccessHandle: No space available for this operation` after `duringReplacement`. The transaction rolled back; recovery returned ABORTED, exact original rows and `elegant-planner`, normal visibility only after verified recovery. Clearing the override and making a new confirmed small restore succeeded. | PASS for real quota failure and retry |
| Transaction commit | Quota lowered at `afterReceiptBeforeCommit`; the already allocated writes committed and finalized. Target digest and Settings matched; no false success, but no commit failure was induced. | Failure at commit UNVERIFIED |
| Settings persistence | With quota 0 after PREPARED, the existing Settings key write still fit; failure occurred in replacement. | Failure during Settings write UNVERIFIED |
| Recovery finalization | Quota lowered at `duringFinalization`; the terminal write still fit and finalized with a matching target digest. | Failure during finalization UNVERIFIED |

The attempted zero quota did not retroactively remove already allocated SQLite/Settings storage, which explains why a constrained quota did not fail every write. For the three remaining failure points, a test must force net allocation at that exact operation in a disposable profile or use a platform-supported storage fault mechanism that produces an actual browser error. A controlled exception alone cannot close these criteria. No mixed pair or false success was observed in the exercised failure and success paths.

## Defects, isolation, and final classification

No production restore defect was found. The new real Notes repository test exposed a test-adapter defect: its `getFirstAsync` and `getAllAsync` omitted bind parameters, so seeded Notes reads returned no page. The adapter now binds those values and the tests pass. Chrome intermittently produced `NotReadableError` for a selected file after repeated process kills; explicit reselection passed in the successful second-crash probes. This is recorded as incomplete browser handoff robustness evidence, not attributed to the restore algorithm.

| Remaining item | Classification and reason | Smallest closure action |
| --- | --- | --- |
| Exact operation-by-transition gaps G/C/S/F/I plus installed unmounted/failed Notes and Settings UI races | **Mandatory production blocker** on desktop Web: no full cross-product evidence at these transitions. | Add deterministic hooks around root phase transitions and real provider/repository calls; run only missing cells. |
| In-flight Settings write/readback and internal startup recovery interruptions | **Mandatory production blocker** on desktop Web: adjacent process deaths do not prove these I/O windows. | Hold inside the disposable Settings adapter and recovery I/O calls, terminate Chrome, then verify pair/visibility on two restarts. |
| Genuine quota failures at PREPARED, commit, Settings, finalization | **Mandatory production blocker** on desktop Web: quota 0 did not force these preallocated writes to fail. | Create controlled net allocation at each exact write or use a browser storage fault mechanism with actual quota errors; verify blocked/retry behavior. |
| Worker/browser process peak memory and low-memory behavior | **Mandatory production blocker** for broader Web and native; the main-page heap sample is incomplete. | Sample worker and process tree memory during bounded 5/9/10 MiB runs, then review a lower cap. |
| Selected-file `NotReadableError` under repeated automated restarts and generated metadata/fallback surfaces | **Operational limitation** for the tested desktop Web environment; failures observed before preparation, with no false success. | Re-select the file in a fresh document; separately exercise generated surfaces if they can mount normal content. |
| Broader browser/PWA, Android, iOS file, storage, suspension, quota, memory behavior | **Platform-specific limitation** and production blocker on each untested platform. | Run the same synthetic acceptance on each platform using disposable environments; no personal phone. |

**Integrated synthetic restore: NOT READY. Production final gate: NOT READY. Tested desktop Web integration: BLOCKED. Broader Web/PWA: NO-GO. Android: UNVERIFIED. iOS: UNVERIFIED.** The tested small and bounded Web paths have considerably stronger evidence, but the mandatory exact-point criteria above remain open. Production restore is not enabled. A READY or GO recommendation would not authorize activation. No new architecture, feature UI, route, schema, backup field, increased cap, archived data, legacy database, real user records, personal phone, cloud service, account, sync, telemetry, or encryption was used. Stop after Phase 6C-2C.2D.5.

## Final quality and production isolation

Pending final `npm.cmd run check`, `npm.cmd run build:web`, seven-route confirmation, and normal source/bundle marker scan.
