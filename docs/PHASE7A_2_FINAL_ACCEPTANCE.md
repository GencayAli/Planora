# Phase 7A-2 combined acceptance and final closure

**Decision, 2026-12-20: COMPLETE / PASS — VERIFIED WEB SCOPE.** The owner accepted the Phase 7A-2.1 and 7A-2.2 results, then accepted the Phase 7A-2.3 result and Recommendation A. The combined 7A-2.5 review exposed a previously untested mandatory failed-draft copy-selection gap. The owner then authorized targeted Phase 7A-2.4 remediation. The corrected installed Web fault proof now passes the original retry/copy criterion, and Phase 7A-2.4 is **IMPLEMENTED / VERIFIED**. The earlier conditional skip decision and failing result remain preserved as historical evidence.

## Baseline and evidence

The working repository is `C:\Planora`, branch `main`, HEAD `c7ab8d1a8fdae6c70b5b75a0dbedc5ba4b9582cd`. The historical accepted Web checkpoint tag is `phase-7a1-accepted-web-2026-12-13` at `607661925fd595ebd56b243cbef67a8d87f87ff0`. All 3,915 historical local-only verification files remain in place. The approved [technical design](PHASE7A_2_TECHNICAL_DESIGN.md) sets the acceptance scope and conditions. Earlier milestone identities remain in their original records and are not rewritten.

The implementation and verification records are [7A-2.1](PHASE7A_2_1_SHARED_DATE_LIFECYCLE.md), [7A-2.2](PHASE7A_2_2_DATE_CONSUMER_INTEGRATION.md), [7A-2.3](PHASE7A_2_3_NOTES_FAILURE_VERIFICATION.md), and [7A-2.4](PHASE7A_2_4_DRAFT_SELECTION_REMEDIATION.md). The reusable, synthetic browser evidence is the [date probe and result](../verification/phase7a/phase7a22-date-consumer-browser.mjs) ([JSON](../verification/phase7a/phase7a22-date-consumer-acceptance.json)), the originally accepted [Notes probe and result](../verification/phase7a/phase7a23-notes-failure-browser.mjs) ([JSON](../verification/phase7a/phase7a23-notes-failure-acceptance.json)), the historical [copy failure](../verification/phase7a/phase7a25-notes-copy-probe.mjs) ([JSON](../verification/phase7a/phase7a25-notes-copy-gap.json)), and the [remediation probe](../verification/phase7a/phase7a24-notes-selection-browser.mjs) ([PASS JSON](../verification/phase7a/phase7a24-notes-selection-acceptance.json)). All use disposable Chrome profiles; the Notes fault is injected only into copied exports. No probe reads browser stores or real records.

## Combined acceptance matrix

| Criterion                                                            | Evidence and result                                                                                                                                                                                                                                                                                                                                                                             | Classification                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| One shared date lifecycle                                            | Root provider, immutable date/zone revision, one timer and event source, generation cleanup; 14 deterministic lifecycle tests.                                                                                                                                                                                                                                                                  | PASS, 7A-2.1                                                    |
| Midnight, month/year, leap, DST, zone, clock jumps, sleep/foreground | Injected clock/zone/scheduler tests cover 23/25-hour Berlin days, skipped civil day, leap boundary, delayed timers, forward/backward clock and zone changes, foreground reconciliation, and stale callback rejection. The host clock and zone were untouched.                                                                                                                                   | PASS, 7A-2.1 and Calendar interval tests                        |
| Today, Tasks, and Calendar share the snapshot                        | Ten mounted-app consumer tests cover Today appointment refresh and counters, task due/overdue transitions, completed/reopened behavior, Calendar current-day indicator, month grids and titles, offline projection, and zone reprojection. Synthetic record fingerprints remain unchanged.                                                                                                      | PASS, 7A-2.2                                                    |
| Intentional Calendar state and asynchronous queries                  | Tests preserve a browsed absolute month, selected ISO date, and open appointment draft across rollover; stale results from the prior date/zone are dropped.                                                                                                                                                                                                                                     | PASS, 7A-2.2                                                    |
| Three themes and installed date continuity                           | Disposable Web probe passed Modern Minimal/English, Elegant Planner/German, and Digital Workspace/Turkish rollover. A focused combined-acceptance extension passed reload and browser restart with the synthetic task/appointment retained and January projection restored.                                                                                                                     | PASS, verified Web scope                                        |
| Root Notes draft, autosave, revision, retry                          | Existing root provider/coordinator tests plus five focused new tests cover debounce, in-flight newer edits, failed and successful retry, uncertain commit readback, conflict, exact saved revision, and stale handles.                                                                                                                                                                          | PASS in synthetic tests                                         |
| Installed Notes failure, navigation, isolation, Saved state          | Copied-export fault probe passed three-theme EN/DE/TR failed autosave/retry, blocked ordinary navigation, direct route child unmount/reentry, page/notebook isolation, simulated hidden-event failure, and no false Saved.                                                                                                                                                                      | PASS, 7A-2.3 Web probe                                          |
| Failed draft selection for copying                                   | The historical probe reproduced focus with a collapsed range. After targeted 7A-2.4 correction, the installed probe confirmed focus, `selectionStart = 0`, `selectionEnd = draft.length`, exact selected text, and selection after render in all three themes/languages, including multiline Unicode. Selection survived a responsive rerender. Enter activation and intercepted Ctrl+C passed. | **PASS, 7A-2.4; historical FAIL preserved**                     |
| Notes offline, reload, restart                                       | Installed probe saved offline and reopened exact Saved content after reload and Chrome restart. Abrupt termination recovered the last Saved text, as designed for a memory-only dirty draft.                                                                                                                                                                                                    | PASS for committed content; platform limit for uncommitted text |
| Data and safety boundaries                                           | Source diff contains no database schema, migration, stored date transformation, Notes coordinator/storage, FIFO/Web Lock, backup, or restore change. The targeted Notes UI selection action caused no repository write; synthetic fingerprints and unrelated page checks passed. Full regression includes existing ownership and safety tests.                                                  | PASS at scoped, synthetic Web evidence level                    |
| Production export                                                    | Seven normal routes, 39/39 present offline assets, no verification-only HTML route, and no production fault-injection branch.                                                                                                                                                                                                                                                                   | PASS                                                            |

The installed Notes probe did not exercise an external revision conflict, actual OS suspension, or a real backup. Those mechanisms have focused synthetic tests; production backup remains **BLOCKED** and restore **NO-GO**. No duplicate date provider, timer, lifecycle listener, clock abstraction, or data migration was added beyond the approved 7A-2.1 root design.

## Human acceptance and limitations

The approved 7A-1 owner observations for Narrator, NVDA, localized wording, and three-design usability remain credited at their original build and scope. No new human observation is claimed. The 7A-2.2 integration does not add a Calendar control, change its focus behavior, or introduce a new visible rollover phrase. The 7A-2.4 selection correction keeps the existing named Notes control and focuses the same editor it focused before; it changes the text range, not visible wording or the focus target. Installed keyboard and actual DOM range checks are automated. The approved conditional owner view/reader gate was therefore not triggered. Actual speech of refreshed date labels and new Notes failure states remains **UNVERIFIED**; this is not a claim that a reader spoke those states correctly.

- Abrupt process termination may lose uncommitted edits held only in memory. The last acknowledged Saved content survived the installed probe.
- Graceful shutdown with an unresolved Notes draft remains unverified. The current beforeunload warning and best-effort flush are not a durability guarantee.
- Actual screen-reader announcement of updated date labels and actual speech in the new Notes failure scenarios remain unverified.
- Unattended long-duration behavior and Android/iOS execution remain unverified.
- Cross-location byte-for-byte build reproducibility remains open. This acceptance checks the normal `C:\Planora` Web export, not another build location.

None of these listed limitations is a mandatory blocker for the approved **Web** continuity scope: process-death dirty-draft recovery was explicitly excluded from the Notes design; native, long-duration, and cross-location identity were not approved exit gates; the conditional new human gate was not triggered. The installed failed-draft retry/copy criterion, which did block the previous combined decision, now passes without revision. A stronger platform or reader guarantee requires a separately approved acceptance plan. The immediate return-to-failed-draft shortcut noted in 7A-2.3 remains an improvement opportunity.

## Final validation and safety audit

`npm.cmd run check` passes typecheck, lint/Prettier, architecture boundaries, and **36 suites / 282 tests**. `npm.cmd run build:web` passes with **seven normal routes**, **39/39 offline assets**, and shell identity **`planora-shell-b9c0deaa82a1`**. The normal export contains no verification-only route or production Notes fault control. The date reload/restart proof and earlier Notes continuity proof remain credited. The targeted 7A-2.4 browser run checked the installed selection, keyboard copy event, no selection-induced repository write, retry, and unrelated page. Existing Web Lock, SQLite FIFO/transactions and revision checks, backup admission, restore gates, and retention boundaries remain as before. No database schema, migration, or user record was changed.

The earlier focused Notes copy probe exits **FAIL** at draft selection and remains retained. The corrected probe exits **PASS** across the full installed Notes sequence. The prior 7A-2.3 PASS result remains valid at its original scope. No owner record or production profile was used in any run.

## Proposed selective Git checkpoint audit

**Proposal only; nothing is staged, committed, or pushed.** Review the listed diff and evidence content once more before an owner-authorized checkpoint. Stage only these Phase 7A-2 paths:

```text
src/app/_layout.tsx
src/app/index.tsx
src/core/date-lifecycle.ts
src/composition/DateLifecycleProvider.tsx
src/composition/date-lifecycle-platform.ts
src/features/calendar/application/calendar-view.ts
src/features/calendar/infrastructure/intl-calendar-view.ts
src/features/calendar/presentation/useCalendarController.ts
src/features/tasks/presentation/useTasksController.ts
src/prototype/Phase1BViews.tsx
src/prototype/notes-draft-selection.ts
src/prototype/PrototypeApp.tsx
src/prototype/data.ts
src/prototype/types.ts
src/prototype/designs/DigitalWorkspace.tsx
src/prototype/designs/ElegantPlanner.tsx
src/prototype/designs/ModernMinimal.tsx
tests/date-lifecycle.test.ts
tests/date-lifecycle-platform.test.ts
tests/date-lifecycle-provider.test.tsx
tests/date-consumers.test.tsx
tests/calendar-view.test.ts
tests/language-preferences.test.tsx
tests/prototype-interactions.test.tsx
tests/notes-draft-lifecycle.test.ts
tests/notes-draft-selection.test.ts
docs/ADR/0038-root-shared-date-lifecycle.md
docs/ADR/0039-absolute-calendar-selection-and-shared-date-consumers.md
docs/PHASE7A_2_1_SHARED_DATE_LIFECYCLE.md
docs/PHASE7A_2_2_DATE_CONSUMER_INTEGRATION.md
docs/PHASE7A_2_3_NOTES_FAILURE_VERIFICATION.md
docs/PHASE7A_2_4_DRAFT_SELECTION_REMEDIATION.md
docs/PHASE7A_2_FINAL_ACCEPTANCE.md
docs/ROADMAP.md
docs/PROJECT_STATUS_AND_NEXT_MILESTONES.md
verification/phase7a/phase7a22-date-consumer-browser.mjs
verification/phase7a/phase7a22-date-consumer-acceptance.json
verification/phase7a/phase7a23-notes-failure-browser.mjs
verification/phase7a/phase7a23-notes-failure-acceptance.json
verification/phase7a/phase7a24-notes-selection-browser.mjs
verification/phase7a/phase7a24-notes-selection-acceptance.json
verification/phase7a/phase7a25-notes-copy-probe.mjs
verification/phase7a/phase7a25-notes-copy-gap.json
```

The approved technical design and ADR 0030 are already tracked at HEAD, so the manifest does not re-add them. The eight curated verification files contain synthetic check descriptions, loopback/disposable-profile probe logic, and no user records or credential content. The historical FAIL result includes only a workspace path in its stack trace. Exclude all `.scratch/` output, disposable profiles/exports, and all 3,915 historical local-only verification files. Keep those historical files intact. Inspect the eventual staged diff before any commit; this document is not approval to stage or publish.

## Recommended next development decision

Phase 7A-2.4 remediation and the installed retry/copy retest are complete. Recommend a separately authorized **Phase 7B / CAL-REGION-001 design and data review** before implementation. Define regional Calendar data separately from user appointments; review country and federal-state selection (all 16 German states, with Thüringen as an initial scenario), versioned offline public-holiday and school-vacation sources, weekend and working-day semantics, overlap precedence with today/selection and Work/Personal appointments, Settings persistence and backup/retention compatibility, EN/DE/TR labels, non-color-only indicators across all three themes, accessibility, and compatibility with the current absolute-month/IANA date projection. No source, schema, or data-set decision is made here.

Keep **Quick Notes** a separate future track. Its design must cover direct creation without a supplied title, generated titles, a reviewed default notebook/section location, reuse of the root draft coordinator, safe move semantics with parent/revision/order integrity, and preservation of the Notebook → Section → Page hierarchy. Persistence, retention, backup, and safety behavior require review before implementation. Neither Phase 7B nor Quick Notes was started.
