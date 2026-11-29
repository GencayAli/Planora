# Phase 5B — Integrated corrections acceptance

**Date:** 2026-11-20. **Scope:** Three approved Phase 5A findings only. All browser records were synthetic in a disposable Chrome profile. No schema, historical data, or Settings persistence changes were made.

## Root causes and corrections

| Finding           | Before                                                                                                                                                                                                 | After                                                                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct routes     | `/calendar` and `/settings` registered legacy screens that call `useApp()` without an `AppProvider` and import `src/db`. Phase 5A verified this in source and deliberately did not execute the routes. | Both routes render the same `Index` dependency composition as the working routes, with `calendar` or `settings` as the initial screen. The legacy source remains present but is not mounted by production routes. The shared feature connection and root Web Lock are preserved. |
| Today owner scope | Calendar Today queried All appointments; Tasks Today followed its separate task scope.                                                                                                                 | One in-memory scope in `PrototypeApp` drives both existing filter controls and both Today projections. All shows both owners; Work and Personal each show only matching appointments and Tasks. Scope changes issue reads and projections, not record writes.                    |
| Today actions     | Phase 5A measured Modern Minimal links at 19 px high and Elegant Planner's View list at 17 px.                                                                                                         | A shared Today action preserves the text treatment, sets a minimum 44 × 44 px target, and has a visible web focus outline. The verification server now serves the generated CSS with the correct content type.                                                                   |

The route and scope decision is recorded in [ADR 0018](ADR/0018-canonical-direct-routes-and-shared-today-owner-scope.md). A fresh direct route starts at All; the shared owner scope is intentionally session state, not a stored Settings value.

## Files changed

- `src/app/calendar.tsx`, `src/app/settings.tsx`: canonical route registration.
- `src/prototype/PrototypeApp.tsx`: shared owner scope.
- `src/features/calendar/presentation/useCalendarController.ts`, `src/features/tasks/presentation/useTasksController.ts`: consume the same scope; Calendar Today query applies it.
- `src/prototype/TodayAction.tsx`, `TodayActionBase.tsx`, `TodayAction.web.tsx`, `today-action.css`, `today-action-css.d.ts`, and the three design components: accessible Today actions.
- `tests/prototype-interactions.test.tsx`: synthetic All, Work, and Personal Today projection in each design.
- `verification/phase5b/integrated-corrections-web.mjs`, `verification/calendar/serve-expo-dist.mjs`: installed Expo Web regression and correct CSS serving.
- This report, ADR 0018, and `docs/ROADMAP.md`.

## Direct route evidence

The Phase 5B browser driver opened the built `/calendar` and `/settings` URLs directly in each of Modern Minimal, Elegant Planner, and Digital Workspace. Each route rendered its canonical screen; each passed a browser reload. After a browser restart and two-tab handoff, direct route loading, Today-to-Calendar and Today-to-Tasks actions, and navigation between modules still worked. The build exported all seven normal routes. Source review confirms the active route files no longer import legacy screens, `AppProvider`, or `src/db`. No legacy database was opened, inspected, renamed, reset, or migrated.

## Today owner filter matrix

Two synthetic due-today appointments and two synthetic active Tasks, one Work and one Personal each, were created through the production UI. The driver changed scope through both Calendar and Tasks existing controls.

| Scope                          | Today Calendar    | Today Tasks       | Result   |
| ------------------------------ | ----------------- | ----------------- | -------- |
| All                            | Work and Personal | Work and Personal | **PASS** |
| Personal, selected in Calendar | Personal only     | Personal only     | **PASS** |
| Work, selected in Tasks        | Work only         | Work only         | **PASS** |

Three Jest cases repeat this matrix for all three designs. Task completion removed the completed item from Today and reopening restored it. No filter operation invokes a write use case.

## Touch and responsive measurements

The installed Expo Web export was measured at 360, 390, 768, and 1440 CSS px in all three designs. Both Today actions were keyboard-focusable and changed from no outline to a solid outline with Chrome focus emulation enabled. At all four widths, the measured rectangles were:

| Design            |      Calendar action |         Tasks action |
| ----------------- | -------------------: | -------------------: |
| Modern Minimal    |         74.1 × 44 px |         70.8 × 44 px |
| Elegant Planner   |         81.0 × 44 px |         78.6 × 44 px |
| Digital Workspace | At least 318 × 51 px | At least 318 × 51 px |

Automated geometry checks found no document horizontal overflow or new scroll issue on Today, Calendar, Notes, Tasks, or Settings across the twelve design-width combinations. These DOM checks do not replace visual inspection with a physical touch device, actual keyboard traversal, or screen reader testing.

## Regression and durability results

The disposable Chrome workflow used the actual installed Expo Web SQLite runtime. It created Work/Personal Tasks and Calendar appointments, completed and reopened a Task, created a Notes notebook, section, and page, performed twelve rapid text edits, and waited for saved content. It switched all designs, navigated all modules, reloaded, restarted Chrome with the same disposable profile, saved Notes while offline, reopened offline, wrote an offline Task, and handed ownership to a second tab. The waiting tab created zero SQLite workers before handoff; records remained available afterward. The profile was removed after the run. Existing synthetic repository and presentation tests cover CRUD, revision conflicts, and autosave behavior more deeply; Phase 5B did not alter those contracts.

| Check                                                                      | Result                     | Evidence / limit                                                                                 |
| -------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------ |
| Direct `/calendar` and `/settings`, reload, restart, all designs           | **PASS**                   | Installed Expo Web driver; normal seven-route export.                                            |
| Today All/Work/Personal consistency                                        | **PASS**                   | Browser matrix and three design-specific Jest cases.                                             |
| Today 44 × 44 targets, keyboard focus styling                              | **PASS**                   | Measured DOM rectangles and focus outline at all twelve design-width combinations.               |
| Calendar, Notes, Tasks CRUD and Notes autosave                             | **PASS**                   | Synthetic Jest repository/UI suite plus integrated browser create/edit/save/completion workflow. |
| Settings design persistence and design switching                           | **PASS**                   | Browser restart and cross-design readback. Settings storage code unchanged.                      |
| Offline writes, offline reopening, browser reload/restart, two-tab handoff | **PASS**                   | Disposable Chrome profile, installed Expo Web runtime, zero workers in waiting tab.              |
| Horizontal overflow caused by corrections                                  | **PASS**                   | Five destinations × three designs × four widths; no document overflow measured.                  |
| Historical `planora.db` records and import                                 | **UNVERIFIED / UNTOUCHED** | No legacy database access or import. Historical rows may exist.                                  |
| Android, iOS, physical touch, screen reader                                | **UNVERIFIED**             | No device or assistive-technology run.                                                           |
| Large data, quota/eviction, abrupt unsaved-draft termination               | **UNVERIFIED**             | Small synthetic browser workload only.                                                           |
| `npm run check`                                                            | **PASS**                   | Typecheck, lint/format, boundaries (75 source files), and 13 Jest suites / 65 tests.             |
| `npm run build:web`                                                        | **PASS**                   | Expo export and generated offline shell.                                                         |

## Remaining risks

Historical Tasks records may exist in `planora.db`; a separately approved, non-destructive import plan remains necessary. Owner scope resets to All on a fresh route load because no persistent profile preference was approved. Date rollover while a tab stays open, large Tasks lists, browser quota/eviction, native SQLite parity, backup/recovery, and real assistive technology remain outside this verification. No Phase 6 work was started.
