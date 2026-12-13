# Phase 7A-1.1 — browser driver recovery

**Date:** 2026-12-05. **Scope:** verification-only, bounded diagnostics and exactly one complete matrix cell. **Decision:** the old driver blocker was localized to sandboxed Chrome startup; an unsandboxed verification run reached the app. The one cell was evaluated and **FAIL** for a missing Web navigation selected state, with a separate nonblocking favicon 404. No production code, schema, owner profile, backup/restore gate, or Phase 7A-2 work changed.

## Baseline and evidence preservation

Reviewed [Phase 7A-1 reconciliation](PHASE7A_1_EVIDENCE_RECONCILIATION.md), [owner runbook](PHASE7A_1_OWNER_MANUAL_ACCEPTANCE.md), [Phase 7A acceptance](PHASE7A_WEB_USABILITY_ACCEPTANCE.md), the original [0/225 browser result](../verification/phase7a/browser-results.json), the previous [startup probe](../verification/phase7a/chrome-startup-result.json), the original [browser driver](../verification/phase7a/browser-acceptance.mjs), and the [earlier Chrome diagnostics](PHASE6D3_2B2A_CHROME_STARTUP_DIAGNOSTICS.md). Those records were not overwritten. The owner-confirmed same-profile restart and persistence scenario remains **PASS**; it was not repeated.

The new [bounded one-cell driver](../verification/phase7a/one-cell-recovery.mjs) creates a uniquely named disposable automation profile under the system temp directory. It does not open or delete the owner `Planora-Phase7A1-*` profile or the regular Chrome Default profile. It uses the normal `dist` export on a separate loopback port, and removes only its own resolved temp profile after stopping its own Chrome and server processes.

## Driver changes

- Captures Chrome executable/version, effective flags with the profile path redacted, root PID, bounded stdout/stderr, exit code/signal and elapsed exit time. External extension IDs and user-home/profile paths are redacted before retaining logs.
- Requests Chrome's ephemeral CDP port (`--remote-debugging-port=0`), reads `DevToolsActivePort` from the newly created profile, matches the browser endpoint, and verifies `Browser.getBrowserCommandLine` reports that profile. No fixed CDP port or foreign endpoint is trusted.
- Records stages A–H separately with finite waits: process, CDP endpoint, CDP connection, blank navigation, local export HTTP, Planora navigation, app mount, and Today controls. CDP commands have timeouts and pending commands reject on WebSocket disconnection. Navigation failures, runtime exceptions, console errors, failed network requests and target crashes are captured.
- Waits for mounted controls before judging the cell. The older assumption that the first nav element immediately has its final accessible state was not valid. Results and screenshots from future runs receive unique timestamped names so a retry cannot overwrite previous evidence. The historical 225-cell runner was not executed or modified.

No browser sandbox, site isolation, GPU sandbox, extension security, Windows setting, registry value, or driver was changed. `--enable-automation` is used only so CDP can confirm the launched command line and disposable profile.

## Bounded startup stages

The first run inside the command sandbox reached stages **A–C** with Chrome 158.0.8127.91, a unique profile and CDP ownership confirmed. At **D, blank-page navigation**, `Page.enable` was rejected because the page WebSocket disconnected (`1006`). The root exited `2147483651` (`0x80000003`) about 2.56 seconds after start. Captured Chrome stderr in that attempt reported repeated GPU child exits `-1073741790` (`0xC0000022`, access denied) and `FATAL ... GPU process isn't usable. Goodbye.` No Planora navigation occurred. The first attempt's JSON path was reused by the subsequent bounded retries before unique naming was added; this stage account is transcribed from the tool output, not presented as a preserved raw artifact. No screenshot was produced for that failure.

Two approved bounded retries outside the command sandbox, with the same Chrome executable and security-relevant flags, reached **A–G**: Chrome/CDP, blank page, local export HTTP 200, Planora navigation and mounted app. The first H assertion ran immediately; the second waited 10 seconds for `aria-selected`, which never appeared. This prompted a verification-driver timing improvement followed by a real Web state finding, not a basis for a PASS.

The final bounded run used Chrome 158.0.8127.91 and a new disposable profile. Its [machine-readable result](../verification/phase7a/one-cell-result.json) records all **A–H stages PASS** and one completed cell. Chrome was stopped by the driver (`SIGTERM`) after evidence capture; the local server stopped and the disposable profile was removed. CDP browser/page connections closed normally (`1000`) during cleanup. The exact denied GPU resource inside the command sandbox remains **UNKNOWN**. The comparative evidence establishes that this command-sandbox execution context can trigger a fatal Chrome GPU startup failure before Planora loads; it does not establish a general Chrome limitation or an application startup defect.

## Exactly one matrix cell

| Field        | Recorded value                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Theme        | Modern Minimal, fresh-profile default from `DEFAULT_DESIGN`; screenshot visibly shows its desktop left navigation and green palette |
| Language     | English, fresh-profile default; document `lang="en"`, English navigation and copy                                                   |
| Viewport     | 1280×800 CSS px                                                                                                                     |
| Destination  | Today                                                                                                                               |
| Screenshot   | [one-cell-today-1280x800.png](../verification/phase7a/one-cell-today-1280x800.png)                                                  |
| Final result | **FAIL** — 1 evaluated, 0 PASS, 224 not evaluated                                                                                   |

The [result JSON](../verification/phase7a/one-cell-result.json) contains the expected assertions, measurements and actual booleans. Today, Up next and To do were present; Calendar and All tasks actions had accessible names and measured at least 44×44 CSS px. Document and body widths were exactly 1280 px; no horizontal overflow was measured. The screenshot was reviewed: visible Today content and primary actions showed no apparent clipping. No JavaScript exception was captured. These passing subassertions do **not** make the cell PASS.

The selected Today tab had `role="tab"`, `aria-label="Today"` and keyboard `tabindex="0"`, but **no `aria-selected` attribute**. A bounded 10-second wait did not make it appear. The active designs use `accessibilityState={{ selected: ... }}`; the installed `react-native-web` DOM-prop mapper reads `aria-selected` or `accessibilitySelected`, not `accessibilityState`. The screen-reader navigation-selection requirement therefore fails in this Web cell and likely affects other selected controls that use the same prop. This is a **mandatory Phase 7A accessibility blocker requiring a separately authorized production code fix**. No production change was made.

Chrome also logged `404 http://127.0.0.1:47473/favicon.ico`; the export has no `favicon.ico`. This is recorded as a console/resource error. It did not prevent app initialization or produce a JavaScript exception. It is an output/verification-server asset gap, not the cause of the missing selected state. The cell remains FAIL irrespective of how that 404 is classified. Browser zoom, Narrator and full WCAG acceptance were not inferred from this cell.

## Validation and gates

`npm.cmd run check`, `npm.cmd run build:web` and `git diff --check` were run after the verification-only change. The normal export still has seven routes and 38 offline shell assets; no verification route or script is included in production output. The service-worker shell and backup/restore gates were not changed. The previous owner restart result stays **PASS**; the old automated driver result stays **BLOCKED, 0/225** as historical evidence. Current formal matrix coverage is **1 evaluated FAIL / 0 PASS / 224 untested**. Phase 7A-1.1 stops here pending owner approval for the production accessibility fix and any wider automation run. Phase 7A-2 remains unstarted.
