# Phase 7A-2.2 shared date consumer integration

**Status:** Implemented and validated in `C:\Planora` on 2026-12-20; owner acceptance pending. Phase 7A-2.1 is accepted as COMPLETE / PASS. The accepted 7A-2.1 workspace shell identity was `planora-shell-e1a0aa774175` on the owner's recovery check; its earlier implementation record retained `planora-shell-388e9bcd811a` as historical evidence. This milestone does not rewrite either record.

## Integrated consumers and date semantics

`PrototypeApp` subscribes once through the existing root `useDateSnapshot` hook and passes the immutable snapshot to the Calendar and Tasks controllers. The root provider, platform adapter, timer, and foreground listeners from 7A-2.1 are reused. The Tasks application contract, where needed, obtains its local date from that same root store. Appointment and task write clocks still provide absolute UTC timestamps for user-initiated writes.

Calendar's `IntlCalendarView` now projects an explicit absolute month key and viewing IANA zone. The Calendar controller keeps a displayed `YYYY-MM` month and selected `YYYY-MM-DD` date separate from the current date. It follows the current month and day initially and after the Today action. A user-selected day, month navigation, or open appointment draft pins the selection; a rollover does not move it. Saving an appointment selects its saved local date. The three themes use absolute-month helpers for headings, grids, labels, and the localized current-day indicator. No module-level launch date remains in these helpers.

Today appointment rows are queried again on date or zone revision, and obsolete asynchronous results cannot appear under a new date. The visible Calendar month query reruns only for an affected month, zone, filter, or data refresh. Tasks project due buckets, overdue labels, Today items, and counts from the snapshot without a rollover write or redundant list query. Completed tasks receive a neutral due-date label; reopened tasks regain the appropriate due state. Stored appointment instants and zones, task due-local-date strings, and form drafts remain unchanged.

## Verification

Deterministic mounted-app integration tests use injected clocks, zones, schedulers, synthetic appointments, and synthetic tasks. They cover Today appointment rollover, current-day indicator and month/year rollover in all three themes with representative English/German/Turkish cases, intentional month/date selection, open draft preservation, Today navigation, leap day, overdue transitions, completion/reopening, delayed timer and foreground reconciliation, DST/zone changes, same-date zone reprojection, offline operation, stale asynchronous month results, record fingerprints, and subscription/timer cleanup. Existing Calendar interval tests still cover 23/25-hour Berlin days and the skipped Apia civil date.

`npm.cmd run check` passed **35 suites / 270 tests** (260 pre-existing plus 10 integration tests), including architecture boundaries. `npm.cmd run build:web` exported seven normal routes and a 39-asset offline shell. No verification-only route was exported. The Phase 7A-2.2 workspace shell identity is `planora-shell-c5468324df9f`.

The [targeted browser result](../verification/phase7a/phase7a22-date-consumer-acceptance.json) records PASS in a fresh disposable Chrome profile. The [probe](../verification/phase7a/phase7a22-date-consumer-browser.mjs) used a page-scoped fake clock and UTC zone; it did not alter the host clock or zone. It created a synthetic appointment and task through the actual Web UI, then verified rollover in Modern Minimal/English, Elegant Planner/German, and Digital Workspace/Turkish. It checked Today appointment removal after rollover, Calendar month/current-day labels, task continuity, and overdue wording where displayed. The profile was removed after the run. The later combined acceptance run also verified reload and browser restart retained the synthetic records and January date projection. This focused browser proof does not repeat the Phase 7A-1 human matrix.

## Limits and next step

The root lifecycle detects silent clock or zone changes at the next active bounded heartbeat; a suspended app reconciles on foreground return. Offset-only DST changes within the same local date and zone do not publish a revision. Android and iOS execution, screen reader announcement of the updated current-day suffix, and long-duration unattended browser behavior remain unverified. The previously documented cross-location build byte-identity finding remains open; build tooling was not changed.

No database schema, Notes draft lifecycle, backup/restore, CAL-REGION-001, Quick Notes, or Phase 7B work was done. Phase 7A-2.3 remains a separate installed Notes fault proof requiring owner authorization. No files were staged, committed, or pushed.
