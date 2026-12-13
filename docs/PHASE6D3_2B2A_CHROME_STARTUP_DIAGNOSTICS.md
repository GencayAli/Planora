# Phase 6D-3.2B.2A — bounded Chrome startup diagnostics

> **Checkpoint evidence location:** Linked Phase 6D3 result JSON files are local-only historical evidence and are not included in the Phase 7A-1 Git checkpoint. See [evidence retention](PHASE7A_1_CHECKPOINT_EVIDENCE_RETENTION.md).

**Date:** 2026-12-04. **Scope:** one attempt each for the authorized A/B/C comparison, using Chrome 158.0.8127.91, fresh disposable profiles, identical Chrome flags, and no memory limit. The [machine-readable comparison](../verification/phase6d3/chrome-startup-diagnostics.json) and [runner](../verification/phase6d3/chrome-startup-diagnostics.mjs) are separate from the preserved [B.2 failed run](../verification/phase6d3/job-object-results.json). No real user records, production backup/restore flow, schema, VM, system setting, or elevated privilege was used.

## Controlled comparison

All three modes used `--headless=new`, `--disable-gpu`, `--disable-extensions`, `--no-first-run`, logging to the fresh profile, precise memory info, a fresh loopback CDP port, and `about:blank`. No `--no-sandbox`, `--disable-setuid-sandbox`, site-isolation change, renderer/GPU sandbox switch, or Job memory cap was used. CDP's browser PID was checked against the exact launched root before any page command. The only intended difference was process launch and assignment:

| Mode | Launch                                                         | Root PID | CDP                                                          | Startup result                       | Cleanup                                                         |
| ---- | -------------------------------------------------------------- | -------: | ------------------------------------------------------------ | ------------------------------------ | --------------------------------------------------------------- |
| A    | Normal Node `spawn`, no additional Job                         |     9328 | Briefly available; browser and network-service PIDs reported | **FAILED**; root exited `0x80000003` | Observed PIDs gone; profile removed                             |
| B    | `CreateProcessW` suspended, resume without new Job assignment  |    20280 | Briefly available; browser and network-service PIDs reported | **FAILED**; root exited `0x80000003` | Helper exited 0; observed PIDs gone; profile removed            |
| C    | Same suspended launcher, assign unrestricted Job before resume |     8200 | Briefly available; browser and network-service PIDs reported | **FAILED**; root exited `0x80000003` | Helper exited 0; Job empty; observed PIDs gone; profile removed |

Each profile was unique. The helper's recorded B/C command lines show matching Chrome flags; its `created` and `resumed` events show the intended assignment difference. B and C both reported `initialAnyJob: true` before our assignment, so the host execution context already placed the new root in a Job. A's inherited Job state was not queried. The comparison isolates the **additional verification Job**, not all host Job or sandbox effects.

All three logs show **six GPU subprocess exits** with `-1073741790` (`0xC0000022`, `STATUS_ACCESS_DENIED`) followed by Chrome's `GPU process isn't usable` fatal message. Windows defines `0xC0000022` as access denied ([Microsoft NTSTATUS reference](https://learn.microsoft.com/openspecs/windows_protocols/ms-erref/596a1078-e883-4972-9bbc-49e60bebca55)). The root process exit `2147483651` is `0x80000003` (`STATUS_BREAKPOINT`), consistent with Chrome's logged fatal termination; it does not identify the denied GPU resource ([Microsoft debugger reference](https://learn.microsoft.com/windows-hardware/drivers/debugger/bug-check-0x3b--system-service-exception)). Logs also show GPU persistent-cache sharing errors (`0x20`), a geolocation capability access denial, and a Google Update registry write denial. Their order and presence do **not** prove which operation caused the GPU child to exit.

**Confirmed:** the additional Job assignment and suspended launch are not necessary for this failure, because A fails with neither and B fails without the additional Job. The Chrome version, flags, and fatal GPU code match across A/B/C. CDP becoming briefly reachable is not stable startup: the socket closed or timed out as Chrome exited. No Planora route was navigated, so Planora application code was not involved in the observed startup failure.

**Unresolved hypotheses:** the host execution sandbox, inherited parent Job, Chrome's GPU sandbox, GPU persistent-cache contention, or another denied OS resource could account for the common failure. The available log does not identify the denied object or establish whether the same flags would fail in a normal interactive owner session. The earlier B.1 successful run outside this execution sandbox remains valid evidence for its own environment but is not a controlled fourth configuration in this phase. No security-weakening workaround was attempted.

## Helper lifecycle and process evidence

The [helper](../verification/phase6d3/job-helper/Program.cs) now supports a diagnostic no-assignment mode as well as the original Job mode. It polls the exact root process handle, emits `process-exited` and its exit code, handles the exit without waiting for stdin, and has a 35-second diagnostic lifetime bound. Its cleanup waits for the root; Job mode terminates only its owned Job and waits for an empty Job. No-assignment mode retains handles to any observed descendants and terminates only those exact process objects if they remain. The runner bounds CDP startup at 10 seconds, CDP commands at four seconds, and a helper stop request at five seconds; it stops the comparison on uncertain cleanup. B/C helper exits were observed with code 0, `rootWait=0`, and no remaining Job PIDs or observed child handles. The prior indefinite helper wait did not recur.

The B/C helper reported a parent Job at suspended creation. C set and read back only `KILL_ON_JOB_CLOSE` (`0x2000`), with `JobMemoryLimitBytes=0`, and received a `new-process` notification for its root. C's Job accounting showed nine total associations and a 64.95 MiB kernel peak, but its captured Job PID snapshot came **after** the fatal exit and listed no live processes. The CDP process information captured browser and network-service PIDs during the short startup. OS censuses occurred after those processes disappeared, so unlabelled descendants, reparenting, short-lived process membership, and escape absence were not proven. [Microsoft documents](https://learn.microsoft.com/windows/win32/procthread/job-objects) that ordinary Job completion-port notifications are not guaranteed. The original B.2 root-and-child membership evidence remains preserved, but complete membership is **NOT READY**.

The runner checked exact observed PIDs and removed each profile only after they were gone. No known disposable PID or `planora-phase6d3-job-*` temporary profile remained after the comparison. The short-lived no-assignment modes cannot prove that no unobserved, reparented process ever existed; no process was terminated by executable name alone. All three profiles were disposable and contained no user data. The isolated route build existed for a possible C smoke test, but C never met the startup gate. No synthetic backup or worker attachment was attempted in B.2A.

## Decision and validation

The comparison exhausted the useful A/B/C distinction in this execution environment with one attempt per mode. Repeating the same crashes or weakening Chrome security would not resolve the unknown denied resource. **Further Job Object investigation is NOT RECOMMENDED here** until an independently sandbox-compatible disposable Chrome startup can be demonstrated in an authorized environment. The Job approach is deferred, not disproved for all Windows environments. No 2048 MiB, 1024 MiB, or 768 MiB run occurred.

Validation: the offline helper compiled using installed .NET references. `npm.cmd run check` passed typecheck, lint, boundaries (93 source files), and 29 suites / 197 tests. `npm.cmd run build:web` produced the seven normal production routes. The temporary verification route files were absent; no diagnostic, Job helper, or heap-probe marker was found in the production bundle. `git diff --check` passed.

| Decision                         | Status                                            |
| -------------------------------- | ------------------------------------------------- |
| Chrome startup compatibility     | **NOT READY**                                     |
| Job Object membership            | **NOT READY** for the complete disposable browser |
| Complete process coverage        | **NOT READY**                                     |
| Memory-limit enforcement         | **UNVERIFIED**                                    |
| Further Job Object investigation | **NOT RECOMMENDED** in this execution environment |
| Overall low-memory readiness     | **UNVERIFIED**                                    |
| 5 MiB production policy          | **NOT APPROVED**                                  |
| Production backup                | **BLOCKED**                                       |
| Production restore               | **NO-GO**                                         |
| Android/iOS                      | **UNVERIFIED**                                    |

Phase 6D-3.1 human acceptance stays **CLOSED / PASS**; scrolling remains **RESOLVED**. B.1 SQLite worker attribution and worker JavaScript-heap measurement stay **READY**. The original B.2 failure, kernel peak-counter access, previous memory measurements, and supplementary limitations remain unchanged. Phase 6D-4 is unstarted. Stop and wait for owner approval.
