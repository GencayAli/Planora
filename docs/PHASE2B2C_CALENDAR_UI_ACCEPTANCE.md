# Phase 2B-2C Calendar UI acceptance

**Date:** 2026-11-17  
**Status:** Calendar UI integrated and verified on Expo Web. Stop before another phase.

## Integration

The Calendar tab in Modern Minimal, Elegant Planner, and Digital Workspace now reads the same SQLite appointments through the Phase 2B-2B application use cases. The Today schedule previews in all three designs use the same Calendar records. The initial month and Today action follow the device's current IANA viewing date. The existing date grid, agenda placement, contextual entry row, navigation, and distinct visual layouts remain. No permanent Calendar plus button was added.

One shared Calendar controller owns loading, date selection, Work/Personal/All filters, create, details, edit, delete, and feedback. UI components have no SQL. The root Web Lock and Settings readiness gate still wrap the app; the Calendar database remains lazy and uses its single serialized connection. The app composition supplies the repository, IANA resolver, viewing-zone projection, clock, and secure UUIDv4 generator. A missing browser CSPRNG causes a visible save error instead of an insecure ID fallback.

The appointment form supports separate start/end dates, IANA zone, Work/Personal, optional description, and explicit earlier/later choices for repeated local times. A skipped local time, invalid title, invalid time, missing appointment, revision conflict, or database error produces feedback. Failed saves retain the draft. Deletion needs a second inline press. Title/profile/description edits preserve saved endpoint snapshots; changing one endpoint resolves that endpoint under current rules and preserves the other if it is unchanged. Changing the zone resolves both. Saved records are never silently retimed by IANA rule changes.

## Files changed

| File or group                                                                                                                                                                                                   | Change                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [`src/app/index.tsx`](../src/app/index.tsx)                                                                                                                                                                     | Composition only; supplies Calendar dependencies.                                                                                   |
| [`application/appointments.ts`](../src/features/calendar/application/appointments.ts), [`application/calendar-view.ts`](../src/features/calendar/application/calendar-view.ts)                                  | Preserves unchanged endpoints on a one-sided time edit; defines the viewing-zone projection contract.                               |
| [`infrastructure/intl-calendar-view.ts`](../src/features/calendar/infrastructure/intl-calendar-view.ts)                                                                                                         | Projects the visible local month into UTC day segments for overlap grouping.                                                        |
| [`presentation/useCalendarController.ts`](../src/features/calendar/presentation/useCalendarController.ts)                                                                                                       | Shared Calendar interaction state and application use-case calls.                                                                   |
| [`src/prototype/PrototypeApp.tsx`](../src/prototype/PrototypeApp.tsx), [`src/prototype/types.ts`](../src/prototype/types.ts), [`src/prototype/data.ts`](../src/prototype/data.ts)                               | Replaces ephemeral Calendar records with the shared controller; retains Notes and Tasks prototype behavior; uses the current month. |
| [`AppointmentEditor.tsx`](../src/prototype/AppointmentEditor.tsx), [`CalendarInteractions.tsx`](../src/prototype/CalendarInteractions.tsx)                                                                      | Contextual form, filters, details, feedback, and inline delete confirmation shared by all designs.                                  |
| [`ModernMinimal.tsx`](../src/prototype/designs/ModernMinimal.tsx), [`ElegantPlanner.tsx`](../src/prototype/designs/ElegantPlanner.tsx), [`DigitalWorkspace.tsx`](../src/prototype/designs/DigitalWorkspace.tsx) | Bind the existing Calendar and Today layouts to shared state and make agenda rows open details.                                     |
| [`prototype-interactions.test.tsx`](../tests/prototype-interactions.test.tsx), [`calendar-view.test.ts`](../tests/calendar-view.test.ts), [`calendar-repository.test.ts`](../tests/calendar-repository.test.ts) | Synthetic UI, viewing-zone, and one-sided DST edit checks.                                                                          |
| [`calendar-ui-web-driver.mjs`](../verification/calendar/calendar-ui-web-driver.mjs)                                                                                                                             | Actual Expo Web acceptance with a disposable Chrome profile and synthetic records.                                                  |

## Verification results

`npm run check` passed typecheck, lint/format, architecture boundaries, and 9 Jest suites / 31 tests. `npm run build:web` passed with the original three routes. Synthetic tests cover create/details/edit/delete and filters in each design, draft retention after database failure and revision conflict, Berlin DST resolution, one-sided DST edits, 23/25-hour viewing days, and a skipped Apia date.

The actual Expo Web app passed the [disposable Chrome driver](../verification/calendar/calendar-ui-web-driver.mjs) with only synthetic appointments. It exercised the installed Expo SQLite runtime through the real UI: creation, Today previews in each design, navigation, design switching, validation and draft retention, details/edit/filter/delete, DST gap and overlap feedback, reload, browser restart, offline write and readback, and a two-tab Web Lock handoff followed by a write. The waiting tab created **zero** SQLite workers. No existing user browser profile or record was inspected.

For each design at **360, 390, 768, and 1440 px**, the driver checked Calendar navigation, appointment display, no horizontal overflow, date and filter touch targets, form controls, save visibility after scrolling, and captured [Calendar and form screenshots](phase2b2c-screenshots/). Visual inspection of the 360 and 1440 px captures found no clipping in the three layouts. The contextual form remains in the existing agenda area.

## PASS / FAIL / UNVERIFIED

| Requirement                                                             | Result                                   | Evidence or limit                                                                          |
| ----------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| Shared Calendar data and use cases across three designs                 | **PASS**                                 | One controller; synthetic tests and actual Expo Web design switching.                      |
| Date selection, agenda, create/details/edit/delete, profile filters     | **PASS**                                 | UI tests in each design and actual browser flow.                                           |
| No silent draft loss on validation, storage error, or revision conflict | **PASS**                                 | Synthetic UI checks and browser invalid-title/DST checks.                                  |
| Navigation, design, reload, restart persistence                         | **PASS**                                 | Disposable browser readbacks.                                                              |
| Offline repository write and readback                                   | **PASS**                                 | Chrome network emulation with the app already open, followed by reload after reconnection. |
| Two-tab ownership handoff with repository write                         | **PASS**                                 | Waiting tab had zero workers; write succeeded after owner tab closed.                      |
| 360/390/768/1440 layout, form, touch, scrolling                         | **PASS on tested Chrome viewport sizes** | Geometry checks and screenshots for all 12 design-width combinations.                      |
| `npm run check`, `npm run build:web`                                    | **PASS**                                 | Final commands.                                                                            |
| Android and iOS                                                         | **UNVERIFIED**                           | No native device or emulator was used.                                                     |
| Other historical or sub-15-minute zone transitions                      | **UNVERIFIED**                           | Month projection samples at 15-minute intervals; Berlin and skipped Apia cases passed.     |
| Live device-zone change without navigation or reload                    | **UNVERIFIED**                           | Navigation/reload recomputes the view; no live OS zone-change listener.                    |
| Browser quota/eviction, backup/restore, native CSPRNG                   | **UNVERIFIED**                           | Outside this web UI acceptance.                                                            |

## Remaining risks and stop point

The `Intl` viewing-zone projection is verified for the stated synthetic transitions and Chrome runtime; a zone transition shorter than the 15-minute sampling step needs a broader conformance suite or different algorithm before unrestricted historical-date support. Native SQLite, time-zone data parity, and secure ID availability are unverified. Browser data remains vulnerable to quota or eviction without a reviewed backup/restore path. Notes, Tasks, and Settings persistence were not changed. Reminders, recurrence, cloud synchronization, and accounts were not added. Stop after Phase 2B-2C pending explicit approval for another phase.
