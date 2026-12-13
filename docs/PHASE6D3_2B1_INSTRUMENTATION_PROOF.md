# Phase 6D-3.2B.1 — worker and process memory instrumentation proof

> **Checkpoint evidence location:** Linked Phase 6D3 result JSON files are local-only historical evidence and are not included in the Phase 7A-1 Git checkpoint. See [evidence retention](PHASE7A_1_CHECKPOINT_EVIDENCE_RETENTION.md).

**Date:** 2026-12-03. **Scope:** disposable Windows Chrome, isolated verification export, synthetic database and files, ordinary operations only. No process cap, Job Object, held allocation, VM, system setting, production route, backup/restore flow, or schema was changed. This is **instrumentation validation**, not a new low-memory acceptance run. The [machine-readable final run](../verification/phase6d3/instrumentation-results.json) and [reproducible driver](../verification/phase6d3/instrumentation-proof.mjs) are verification-only.

## Method and previous timeout

The driver starts a fresh Chrome 158.0.8127.91 profile and an isolated local verification server. CDP is bound to the disposable browser's loopback endpoint. It enables target discovery, attaches to its page with a flat session, sets `Target.setAutoAttach` on that page before navigation, and records target creation, attachment, detachment, and destruction. Every worker command carries the worker's own session ID. This follows the [CDP Target protocol](https://chromedevtools.github.io/devtools-protocol/tot/Target/). Browser, page, and worker responses have explicit timeouts and errors in the JSON record.

The previous Phase 6D-3.1 driver selected the first `worker` from a one-time `Target.getTargets`, called `Target.attachToTarget`, and timed out on a single worker-session `Runtime.getHeapUsage`. It did not record worker script identity or lifecycle. The new proof shows that Expo's SQLite worker target URL is a generated **`blob:` URL**, while its parsed scripts include the Expo worker bundle and `expo-sqlite/web/wa-sqlite/...wasm`. An initial revision of this new driver mistakenly filtered for a literal `/worker` target URL and collected **zero** worker samples despite successful auto-attachment; correcting that filter to select a child worker of the known page session yielded successful worker commands. That explains the _new driver's_ missing samples. The exact cause of the **earlier one-off timeout remains unproven** because that run did not capture enough session or target-lifecycle evidence; it must not be retroactively labeled a URL-filter failure. No worker command timeout occurred in the final proof.

The first sandboxed launch attempts also ended before navigation when Chrome's GPU process repeatedly crashed; the captured log ended `GPU process isn't usable`. The same disposable script completed outside the sandbox with `--disable-gpu`. This is a launcher/environment finding, not a worker-memory finding. The existing isolated launcher `DEP0190` warning remains a separate technical finding.

## Worker attribution and lifecycle

The final run's attached worker had CDP type `worker`, a recorded target ID, a distinct flat session, and the same page-session parent as the verification page. Its URL was a same-origin `blob:` URL. `Debugger.scriptParsed` inside that worker session reported the isolated Expo worker bundle and the `expo-sqlite/web/wa-sqlite` WASM module. Its `Runtime.getIsolateId` differed from the main page's isolate ID. A separate service worker and extension service workers were discovered but not selected as the SQLite worker. This combination of parent relationship, script/module identity, separate isolate, and successful synthetic SQLite operations supports **SQLite worker attribution: READY** for this isolated build.

Reload detached and destroyed the original worker target, then attached a **new target and session** under the same page. A worker-session heap call succeeded after reload, and the synthetic fingerprint was unchanged. Creation, attachment, detachment, and destruction timestamps are in the JSON target log. No worker target was silently reused across reload.

`Runtime.getHeapUsage` is [isolate-wide](https://chromedevtools.github.io/devtools-protocol/tot/Runtime/), not a direct measure of all memory owned by the worker or of SQLite WASM linear memory. The worker's SQLite module does not expose a global WASM `Memory` object to the probe; the attempted read returned `null`. The parsed WASM script URL proves loading, **not** WASM linear-memory size. Do not sum page and worker heaps as if they were all browser memory.

## Counter definitions and final sampled measurements

All sizes below use **MiB = 1,048,576 bytes**. `usedSize` is used JavaScript heap in an isolate; `totalSize` is allocated JavaScript heap in that isolate. The OS `PrivateMemorySize64` counter is private committed bytes for a disposable Chrome descendant; it is **not** the whole process's committed memory. `WorkingSet64` is resident pages for one PID; summing working sets can double-count shared pages. A per-process total commit counter, SQLite WASM linear memory, and an actual kernel high-water mark were **not available**. No Job Object or memory limit was applied. Each maximum is a **sampled maximum**, not an instantaneous peak.

The final run produced **115 page-heap samples, 115 worker-heap samples, and 26 OS process snapshots** over 24 ordinary operations. The largest observed gap between heap samples was **1,215 ms**, so the earlier design's 20 Hz goal was **not met** in this proof. Process snapshots were operation-boundary samples rather than the design's continuous 5 Hz goal. The relevant counters and sample timestamps are preserved per operation in the JSON file.

| Counter                                          | Highest sampled value |
| ------------------------------------------------ | --------------------: |
| Main-page used JavaScript heap                   |             35.72 MiB |
| Main-page allocated JavaScript heap              |             53.05 MiB |
| SQLite worker used JavaScript heap               |             12.43 MiB |
| SQLite worker allocated JavaScript heap          |             17.52 MiB |
| Disposable Chrome descendant-tree private bytes  |            462.73 MiB |
| Sum of descendant working sets (may share pages) |            800.57 MiB |
| Actual kernel peak / Job Object peak             |       **Unavailable** |
| SQLite WASM linear-memory bytes                  |       **Unavailable** |

Each cycle includes generate, download request, verify, and independent inspect. Duration sums only the instrumented controller actions; they exclude fixture preparation, download completion/readback, and process-snapshot overhead. Heap maxima use samples timestamped within each cycle's action span; tree private maxima use the cycle's operation-boundary OS snapshots.

| Cycle                 | Four action durations total | Page used heap max sample | Worker used heap max sample | Tree private max sample |
| --------------------- | --------------------------: | ------------------------: | --------------------------: | ----------------------: |
| Small synthetic       |                     24.0 ms |                  6.80 MiB |                    1.79 MiB |              312.04 MiB |
| Exact 1 MiB           |                     78.2 ms |                 12.44 MiB |                    3.78 MiB |              350.30 MiB |
| Exact 5 MiB           |                    303.9 ms |                 20.61 MiB |                   10.60 MiB |              462.73 MiB |
| Repeat 1, exact 5 MiB |                    319.0 ms |                 35.68 MiB |                   10.60 MiB |              436.05 MiB |
| Repeat 2, exact 5 MiB |                    292.3 ms |                 35.72 MiB |                    9.85 MiB |              438.12 MiB |
| Repeat 3, exact 5 MiB |                    301.7 ms |                 25.67 MiB |                   12.43 MiB |              447.00 MiB |

At the idle baseline, sampled page/worker used heap was **6.80/1.79 MiB** and tree private bytes **307.96 MiB**. After the six cycles, the corresponding idle sample was **5.56/12.43 MiB** and **400.07 MiB**. The synthetic dataset grew from one task and no pages to one task and six pages with about 5.24 million content characters. No explicit GC or long retention window was used, so these endpoints **do not establish a leak or a retained-memory threshold**.

## Process-tree coverage and cleanup

The verification-only [PowerShell census](../verification/phase6d3/process-snapshot.ps1) uses a read-only Windows process-parent snapshot rooted at the spawned disposable Chrome PID. It queries private bytes and working set **only for that root and its observed descendants**. The CDP browser PID matched the spawned root. Across 26 snapshots, up to **12 descendant processes** were observed, including CDP-labeled browser, renderer, GPU, network, and storage processes. The census recorded **13 first observations**, **one later disappearance**, and no observed reparenting. Two descendant PIDs across snapshots had no CDP role label; no PID that remained present in consecutive CDP snapshots was absent from the OS descendant census. These mismatches may reflect CDP omissions or process churn, and the sparse snapshots cannot prove that every short-lived or reparented child was captured. **Complete Chrome process-tree coverage: NOT READY.** The unattributed descendants remain in the sampled aggregate; no normal Chrome session's memory was queried.

The final JSON records **zero command/sampler errors**, six distinct downloads, exact 1 MiB and five exact 5 MiB files, and successful SHA-256 verification and independent inspection for every file. The synthetic database fingerprint before and after reload matched exactly (one task, six pages). Browser and server exited; no previously observed disposable Chrome PID remained; the disposable profile was removed. Chrome's ordinary owner profiles and records were never opened. This does not establish a global absence of other files.

## Readiness and next gate

| Decision                       | Status                                                 | Basis                                                                                                                          |
| ------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| SQLite worker attribution      | **READY**                                              | Parent page session, worker bundle/WASM script, distinct isolate, reload lifecycle.                                            |
| Worker heap measurement        | **READY** for isolate JavaScript heap                  | 115 successful samples and successful post-reload query; WASM linear memory remains unavailable.                               |
| Chrome process-tree coverage   | **NOT READY** for complete coverage                    | Untyped descendants and snapshot gaps; no continuous kernel process events.                                                    |
| Instrumentation infrastructure | **NOT READY** for constrained-memory acceptance        | Worker heap is reliable in this run, but 20/5 Hz goals, complete tree coverage, WASM bytes, and kernel peak remain unresolved. |
| Windows Job Object proof       | **BLOCKED** pending owner approval and coverage design | No Job helper, assignment, limit, or kernel peak was used. A non-stress membership proof should precede any limit.             |

The next proposed action is a separately approved **non-stress process-tree/Job membership proof** that resolves untyped descendants and process churn, demonstrates safe helper launch and cleanup, and records effective membership without a memory cap. If an owner later approves caps, retain the existing [Phase 6D-3.2 acceptance thresholds](PHASE6D3_2_CONSTRAINED_MEMORY_DESIGN.md) and stop conditions. No production decision follows automatically.

**Preserved status:** Phase 6D-3.1 human acceptance **CLOSED / PASS**; isolated scrolling defect **RESOLVED**; overall low-memory readiness **UNVERIFIED**; 5 MiB production policy **NOT APPROVED**; production backup **BLOCKED**; production restore **NO-GO**; Android/iOS **UNVERIFIED**. Prior 192 MiB page heap cap, 45.82 MiB sampled page heap, 487.62 MiB sampled tree private bytes, and supplementary evidence limitations remain unchanged. Phase 6D-4 remains unstarted.
