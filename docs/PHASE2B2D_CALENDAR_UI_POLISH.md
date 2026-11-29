# Phase 2B-2D Calendar UI polish

**Date:** 2026-11-18  
**Scope:** Calendar layout and responsive correction only.

## Findings and corrections

| Design            | Root cause and before result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Correction and after result                                                                                                                                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Modern Minimal    | The appointment row had no vertical text padding or explicit line height. The row was readable with a short title, but time and title spacing was tight. After closing the contextual form, the scroll area could retain its offset and hide the Calendar eyebrow.                                                                                                                                                                                                                                                     | Added modest vertical padding and line heights to the existing row. Closing the form or changing screens restores the scroll area's top. No decoration or title transformation was added.                                                                                                        |
| Elegant Planner   | The weekday labels were present in the previous mobile capture, but their 11 px, regular weight, single-letter rendering was faint. The weekday row started 1 px left of the bordered grid. The shared retained scroll offset could also clip the page heading after the form closed.                                                                                                                                                                                                                                  | Kept the same muted color and planner type style, increased the labels to 12 px bold, and gave the weekday row the same left border as the grid. The shared scroll correction restores the heading. At 360 px, weekday column and grid cell positions now match exactly in Chrome.               |
| Digital Workspace | The top navigation and brand header are ordinary layout siblings of the ScrollView; neither the weekday row nor navigation uses sticky positioning or a competing z-index. The form intentionally scrolled the content to its end, but closing it did not restore the scroll position. That left the Calendar heading partly clipped beneath the scroll viewport's top edge and made the weekday header appear close to navigation in a subsequent capture. At 1440 px, the agenda title also crowded its event count. | Reset the existing ScrollView on form close and screen change; no fixed top offset was introduced. The weekday row stays inside its calendar panel and aligns with the grid. A 290 px minimum width for the agenda panel applies only in the wide two-column layout, separating title and count. |

The shared scroll correction is in the prototype view hook. Calendar data models, SQLite schema, repository, Settings persistence, and appointment title values were not changed.

## Files changed

- [`src/prototype/useAppointmentFormScroll.ts`](../src/prototype/useAppointmentFormScroll.ts): restore scroll position after form close or screen change.
- [`src/prototype/designs/ModernMinimal.tsx`](../src/prototype/designs/ModernMinimal.tsx): appointment row readability and Calendar heading test marker.
- [`src/prototype/designs/ElegantPlanner.tsx`](../src/prototype/designs/ElegantPlanner.tsx): weekday visibility and grid alignment, plus heading test marker.
- [`src/prototype/designs/DigitalWorkspace.tsx`](../src/prototype/designs/DigitalWorkspace.tsx): wide agenda panel spacing and heading test marker.
- [`verification/calendar/calendar-ui-web-driver.mjs`](../verification/calendar/calendar-ui-web-driver.mjs): stronger responsive geometry, form accessibility, and unchanged-record assertions.
- This report and [`docs/ROADMAP.md`](ROADMAP.md): verification and phase status.

## Responsive browser results

The [Expo Web driver](../verification/calendar/calendar-ui-web-driver.mjs) used a new disposable Chrome profile and synthetic appointments. It checked the real Expo Web app at 844 px height, including the initial Calendar and the state after opening and canceling the form. The screenshots are in [before](phase2b2d-before-screenshots/) and [after](phase2b2d-after-screenshots/). Previous mobile captures showed the clipped headings; the new captures show the headings and weekday rows fully visible.

| Design            | 360 px | 390 px | 768 px | 1440 px |
| ----------------- | ------ | ------ | ------ | ------- |
| Modern Minimal    | Pass   | Pass   | Pass   | Pass    |
| Elegant Planner   | Pass   | Pass   | Pass   | Pass    |
| Digital Workspace | Pass   | Pass   | Pass   | Pass    |

For all twelve combinations, the driver verified seven visible weekday labels, weekday/grid column alignment, Calendar heading and weekday row within the scroll viewport, no navigation overlap, appointment row presence, no horizontal document overflow, Calendar navigation, navigation/date/filter touch targets, labels on every form input, save button role, form control heights, and save visibility after scrolling. It then canceled the form and repeated the header visibility/alignment checks. Visual review covered the mobile after-cancel captures and the 1440 px layouts. The synthetic appointment's detail text stayed identical across all three designs and twelve responsive checks.

The actual browser flow also passed creation, Today preview, date selection, details, edit, soft deletion, Work/Personal/All filters, validation and draft retention, reload and browser restart persistence, offline write and readback, and a two-tab Web Lock handoff. The waiting tab created zero SQLite workers.

`npm run check`: **PASS** — typecheck, lint/format, architecture boundaries, and 9 Jest suites / 31 tests.  
`npm run build:web`: **PASS** — Expo Web export and offline shell generation.

## Remaining risks

Responsive evidence is from desktop Chrome viewport emulation with a disposable profile, not physical mobile touch or native Android/iOS. Screen reader, keyboard-only, reduced-motion, browser quota/eviction, and backup/restore behavior were not revalidated in this layout pass. The existing Calendar data and platform risks in [Phase 2B-2C acceptance](PHASE2B2C_CALENDAR_UI_ACCEPTANCE.md) remain. Notes development is not started.
