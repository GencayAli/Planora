# Phase 3C workspace recovery and verification

**Date:** 2026-11-19  
**Scope:** Restore the current workspace's existing checks and reproduce Phase 3C Expo Web evidence. No new Notes feature or UI wiring was added or removed. Android and iOS were not tested.

## Original workspace state and errors

The branch has **no commits**. Most project files were untracked; some initial Expo template files were staged and then modified. There was no usable commit history to date the existing Notes UI connection or separate `src/db` code. The working tree was preserved; no reset, clean, or archive import was performed.

`package.json` and the version-3 `package-lock.json` root entry agreed, but both omitted `expo-localization` and `react-native-svg`. Neither package was installed. Existing `src/state/AppState.tsx` imports `getLocales` from `expo-localization`; existing Notes `Editor.tsx` and `InkLayer.tsx` import `react-native-svg`. The installed Expo 58 manifest (`node_modules/expo/bundledNativeModules.json`) specifies `expo-localization: ~58.0.5` and `react-native-svg: 15.16.0`. The original `npm run build:web` failed with `Unable to resolve "expo-localization" from "src\state\AppState.tsx"`.

The original `npm run typecheck` reported these errors under the existing strict `tsconfig.json` with `noUncheckedIndexedAccess`:

| Location                                            | Original error                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `src/core/dates.ts:17`                              | `TS2345` and `TS18048`: parsed date parts may be `undefined`.                                     |
| `src/db/database.ts:41`                             | `TS2345`: `MIGRATIONS[v]` may be `undefined`.                                                     |
| `src/features/calendar/CalendarScreen.tsx:21,28,42` | `TS2532` / `TS2345`: grid and week array indexes and inferred range endpoints may be `undefined`. |
| `src/features/calendar/parts.tsx:27`                | `TS2532`: first week may be `undefined`.                                                          |
| `src/features/notes/Editor.tsx:3`, `InkLayer.tsx:3` | `TS2307`: missing `react-native-svg`.                                                             |
| `src/features/notes/InkLayer.tsx:11`                | `TS2532`: first point may be `undefined`.                                                         |
| `src/features/settings/SettingsScreen.tsx:34`       | `TS2322`: indexed widget preferences may be `undefined`.                                          |
| `src/shells/WorkspaceShell.tsx:23`                  | `TS18048`: `NAV[0]` may be `undefined`.                                                           |
| `src/state/AppState.tsx:2`                          | `TS2307`: missing `expo-localization`.                                                            |

The original `npm run boundaries` reported seven violations: `CalendarScreen.tsx` importing `EventSheet` and `parts`; `HomeScreen.tsx` importing Calendar and `widgets`; `Editor.tsx` importing `InkLayer`; `NotesScreen.tsx` importing `Editor`; and `SettingsScreen.tsx` importing Home. The original full Jest run had 47 passes and one failing architecture test. Once the missing packages were installed, lint also identified 22 existing files that did not meet the repository's Prettier check. No lint rule, TypeScript option, or boundary rule was disabled or relaxed.

The exact original compiler diagnostics were:

```text
src/core/dates.ts(17,19): error TS2345: Argument of type 'number | undefined' is not assignable to parameter of type 'number'.
src/core/dates.ts(17,22): error TS18048: 'm' is possibly 'undefined'.
src/db/database.ts(41,26): error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
src/features/calendar/CalendarScreen.tsx(21,66): error TS2532: Object is possibly 'undefined'.
src/features/calendar/CalendarScreen.tsx(21,66): error TS2532: Object is possibly 'undefined'.
src/features/calendar/CalendarScreen.tsx(21,79): error TS2532: Object is possibly 'undefined'.
src/features/calendar/CalendarScreen.tsx(21,79): error TS2532: Object is possibly 'undefined'.
src/features/calendar/CalendarScreen.tsx(28,43): error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
src/features/calendar/CalendarScreen.tsx(42,29): error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
src/features/calendar/CalendarScreen.tsx(42,95): error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
src/features/calendar/parts.tsx(27,16): error TS2532: Object is possibly 'undefined'.
src/features/notes/Editor.tsx(3,27): error TS2307: Cannot find module 'react-native-svg' or its corresponding type declarations.
src/features/notes/InkLayer.tsx(3,27): error TS2307: Cannot find module 'react-native-svg' or its corresponding type declarations.
src/features/notes/InkLayer.tsx(11,40): error TS2532: Object is possibly 'undefined'.
src/features/notes/InkLayer.tsx(11,56): error TS2532: Object is possibly 'undefined'.
src/features/settings/SettingsScreen.tsx(34,6): error TS2322: Type 'WidgetPref | undefined' is not assignable to type 'WidgetPref'.
src/features/settings/SettingsScreen.tsx(34,15): error TS2322: Type 'WidgetPref | undefined' is not assignable to type 'WidgetPref'.
src/shells/WorkspaceShell.tsx(23,104): error TS18048: 'current' is possibly 'undefined'.
src/state/AppState.tsx(2,28): error TS2307: Cannot find module 'expo-localization' or its corresponding type declarations.
```

The exact boundary checker output was:

```text
features/calendar/CalendarScreen.tsx: CalendarScreen.tsx imports EventSheet
features/calendar/CalendarScreen.tsx: CalendarScreen.tsx imports parts
features/home/HomeScreen.tsx: imports another feature (calendar)
features/home/HomeScreen.tsx: HomeScreen.tsx imports widgets
features/notes/Editor.tsx: Editor.tsx imports InkLayer
features/notes/NotesScreen.tsx: NotesScreen.tsx imports Editor
features/settings/SettingsScreen.tsx: imports another feature (home)
```

## Corrections

- Added only the two imported Expo-compatible packages: `expo-localization@~58.0.5` and exact `react-native-svg@15.16.0`. Updated `package.json` and `package-lock.json` together; Expo and other direct dependency versions were not upgraded. The targeted install succeeded after sandboxed npm registry access stalled and the exact install was approved outside the sandbox. No lockfile deletion or whole-tree reinstall was used.
- Added narrowly scoped non-null assertions for fixed-size calendar/week arrays, checked widget swap entries, and retained existing runtime behavior. Calendar and Settings persistence logic was not changed.
- Moved existing Calendar, Home, Notes, and Settings screen files into their feature `presentation` directories and updated their imports and route export paths. Moved the shared widget preference hook to `src/state/widgets.ts` and the pure time-label helper to `src/core/dates.ts`. [ADR 0014](ADR/0014-workspace-recovery-presentation-placement.md) records the placement decision. The architecture checker itself is unchanged.
- Applied the existing Prettier format to the 22 files it flagged, including the moved screens, shared legacy modules, shell files, and `assets/expo.icon/icon.json`. These are format changes only except for the explicit corrections above.

Files with semantic edits: `package.json`, `package-lock.json`, `src/core/dates.ts`, `src/db/database.ts`, `src/features/calendar/presentation/CalendarScreen.tsx`, `parts.tsx`, `src/features/notes/presentation/InkLayer.tsx`, `src/features/settings/presentation/SettingsScreen.tsx`, `src/shells/WorkspaceShell.tsx`, `src/app/calendar.tsx`, `notes.tsx`, `settings.tsx`, `src/features/home/presentation/HomeScreen.tsx`, `src/state/widgets.ts`, and this report/ADR. The other moved screen files received relative-import path adjustments and formatting. No feature schema, Calendar repository, Settings persistence adapter, Notes repository, root Web Lock, or storage coordinator was modified.

## Notes UI audit

The connection predates this recovery; its introduction date is **unknown** because this branch has no commits. `src/app/index.tsx` composes `SqliteNotesRepository`, secure UUID generation, and a clock into `PrototypeApp`. `PrototypeApp` creates one `useNotesController` and passes its state to Modern Minimal, Elegant Planner, or Digital Workspace. That controller calls application use cases for active Notebook/Section/Page and recent reads, create operations, and revision-guarded Page text updates. It has an existing 600 ms idle autosave with a 3-second continuous-edit cap, in-memory undo, and visible pending/failure/conflict states. The three index-route designs therefore share one Notes application/data path.

There is also an existing, separate `/notes` route. Its `NotesScreen` and `Editor` directly call `src/db/repos.ts`, bypass the Phase 3C `NotesRepository`, and use the pre-existing `src/db/database.ts` connection to `planora.db`. That editor already has direct body and ink saves. This route is distinct from the index-route three-design controller and was not rewired. Its presence means the workspace as a whole has two Notes data paths and an additional existing database file path, despite the Phase 3C repository itself using only the shared `planora-calendar.db` connection. The separate route's functional and storage behavior was not verified in this recovery.

## Verification

The final normal web export has seven static routes and no temporary probe route. The Expo Web probe used its fixed feature database filename and a disposable Chrome profile. It wrote synthetic records only and verified Settings' design preference and a synthetic Calendar row. Its waiting tab created zero SQLite workers. The existing Calendar UI driver used another disposable profile, wrote only synthetic appointments, and stored screenshots under ignored `.tooling/` output.

| Check                                                          | Result                              | Evidence or limit                                                                                                                            |
| -------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Package/lockfile alignment and installed Expo versions         | **PASS**                            | Both direct dependencies installed at `58.0.5` / `15.16.0`; no Expo upgrade.                                                                 |
| `npm run check`                                                | **PASS**                            | Typecheck, ESLint/Prettier, boundaries (68 source files), 11 Jest suites / 48 tests.                                                         |
| Notes repository tests                                         | **PASS**                            | 9 synthetic Node SQLite tests, including rollback, limits, concurrency, and restart.                                                         |
| SQLite schema version 2 and shared Notes/Calendar connection   | **PASS on Node and Expo Web probe** | Existing foundation tests plus installed Expo Web repository operations on `planora-calendar.db`.                                            |
| `npm run build:web`                                            | **PASS**                            | Final production export: seven normal static routes; offline shell generated.                                                                |
| Expo Web Notes repository CRUD, reload, restart, offline write | **PASS**                            | Disposable profile; synthetic records and committed content readback.                                                                        |
| Two-tab root Web Lock ownership handoff                        | **PASS**                            | Waiting tab had zero SQLite workers; handoff read and write passed.                                                                          |
| Calendar record and Settings preference preservation           | **PASS in Expo Web probe**          | Synthetic Calendar row and `elegant-planner` preference survived Notes writes, reload, restart, and handoff.                                 |
| Existing Calendar UI regression                                | **PASS on Expo Web**                | Create, navigation, details/edit/delete, filters, DST feedback, reload/restart, offline write/readback, handoff, and 12 design-width checks. |
| Separate `/notes` route using `src/db`                         | **UNVERIFIED**                      | Audited source only; it remains a distinct pre-existing Notes data path.                                                                     |
| Android and iOS                                                | **UNVERIFIED**                      | No device or emulator used.                                                                                                                  |

## Remaining risks and stop point

The separate older `/notes` route and `src/db` connection are outside the approved Phase 3C repository path; changing them would alter Notes UI wiring and needs an explicit architectural decision. The current boundary checker passes the relocated screen imports but does not check imports from those screens into the global `src/db` layer. Browser quota/eviction, backup/restore, native parity, large Notes hierarchy performance, and actual screen-reader behavior remain unverified. No Phase 3D feature work was performed. Stop after this recovery and wait for explicit approval.
