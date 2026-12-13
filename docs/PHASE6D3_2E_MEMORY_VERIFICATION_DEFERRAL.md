# Phase 6D-3.2E — constrained-memory verification deferral

> **Checkpoint evidence location:** Linked Phase 6D3 result JSON files are local-only historical evidence and are not included in the Phase 7A-1 Git checkpoint. See [evidence retention](PHASE7A_1_CHECKPOINT_EVIDENCE_RETENTION.md).

**Date:** 2026-12-04. **Decision:** defer the Windows Job Object approach and constrained-memory acceptance. This is a documentation and roadmap decision. No browser, memory-limit, VM, user-data, production feature, schema, or system-setting operation was performed in this phase.

## Formal status

| Item                         | Status                   | Evidence and meaning                                                                                                                                                                                        |
| ---------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 6D-3.2B.2 Job proof    | **BLOCKED**              | [The failed startup](PHASE6D3_2B2_JOB_OBJECT_PROOF.md) established suspended root assignment and kernel peak-counter access, but not a working Chrome workflow or full process coverage.                    |
| Phase 6D-3.2B.2A             | **DIAGNOSTICS COMPLETE** | [The bounded A/B/C comparison](PHASE6D3_2B2A_CHROME_STARTUP_DIAGNOSTICS.md) reproduced the GPU crash without the additional Job. The denied resource is unknown.                                            |
| Windows Job Object approach  | **DEFERRED**             | Further investigation in the current execution environment is not recommended. Assignment did not cause the common A/B/C failure, but sandbox-compatible operation and complete membership were not proven. |
| 1024 MiB acceptance          | **NOT EXECUTED**         | No Job cap or fixed-RAM guest was used.                                                                                                                                                                     |
| 768 MiB acceptance           | **NOT EXECUTED**         | No Job cap or fixed-RAM guest was used.                                                                                                                                                                     |
| Overall low-memory readiness | **UNVERIFIED**           | The previous V8 page-heap observation and sampled process values do not constrain whole-browser or device memory.                                                                                           |

The original [B.2 machine result](../verification/phase6d3/job-object-results.json) and separate [B.2A comparison](../verification/phase6d3/chrome-startup-diagnostics.json) remain unchanged. The B.2A failure is infrastructure evidence, **not** successful memory acceptance. Its GPU child exit `0xC0000022` means access denied, but the log does not identify the denied object. No cause is attributed to Planora application code.

## Preserved acceptance and limitations

Phase 6D-3.1 owner human acceptance remains **CLOSED / PASS** for the isolated Windows Chrome workflow, and its scrolling defect remains **RESOLVED**. The [B.1 instrumentation proof](PHASE6D3_2B1_INSTRUMENTATION_PROOF.md) keeps SQLite worker attribution **READY** and worker-isolate JavaScript heap measurement **READY**. Its ordinary synthetic backup files passed byte length, digest, independent inspection, reload/worker reattachment, and synthetic database fingerprint checks; the earlier [isolated memory workflow](PHASE6D3_1_LOW_MEMORY_VERIFICATION.md) keeps its exact-size, one-byte rejection, offline/lifecycle and failure-recovery observations. These results were not repeated or promoted to whole-browser low-memory acceptance.

The 115 B.1 page/worker samples, 26 process snapshots, 1,215 ms largest heap gap, incomplete 20/5 Hz goals, unavailable WASM linear bytes, and lack of an instantaneous process-tree peak remain limitations. The B.2 kernel `PeakJobMemoryUsed` readback is valid counter-access evidence, not a successful capped workflow. The B.2A short-lived process census cannot establish complete Chrome coverage or no escape. Supplementary human evidence limits recorded in the [Phase 6D-3.1 closure](PHASE6D3_1_HUMAN_ACCEPTANCE_CLOSURE.md) remain open without undoing mandatory checklist closure.

## Conditions for a future resumption

Constrained-memory verification can resume only after all of the following are concrete and approved:

1. A suitable isolated execution environment with known resources, disposable profiles and synthetic data, bounded paging, scoped cleanup, and no effect on owner browser sessions. The existing [Windows fixed-RAM VM design](PHASE6D3_2_CONSTRAINED_MEMORY_DESIGN.md) and [Windows/Linux alternative assessment](PHASE6D3_2A1_ALTERNATIVE_ENVIRONMENTS.md) remain candidates; neither is an authorization to create a VM.
2. Stable Chrome startup with normal renderer, GPU, and site-isolation protections, demonstrated before Planora navigation and without security-weakening flags. The current A/B/C environment fails this gate.
3. Verified membership and lifecycle coverage for browser, renderer, GPU, network, utility and other associated processes; direct membership checks and kernel events must resolve short-lived or reparented descendants. If a Job is used, its limit and effective enforcement need separate readback and proof.
4. Reliable worker attribution and measurement in the chosen environment. B.1 isolate JavaScript-heap attribution is ready for its isolated build; sampling frequency, WASM memory and whole-process counters require truthful treatment.
5. Owner-approved resource limits, safety thresholds and stop conditions for that environment. Neither the 1024 MiB nor the 768 MiB design threshold has been accepted or executed.
6. Explicit owner approval of a concrete execution plan before any constrained-memory acceptance run.

No additional diagnostic subphase is opened. Do not retry the same GPU crash with speculative flags or weaken Chrome security. The [project inventory and proposed sequence](PROJECT_STATUS_AND_NEXT_MILESTONES.md) identifies work that can proceed independently under its own approval.

**Unchanged product gates:** 5 MiB production policy **NOT APPROVED**; production backup **BLOCKED**; production restore **NO-GO**; Android and iOS **UNVERIFIED**; Phase 6D-4 unstarted. Stop and wait for owner approval before implementing another phase.
