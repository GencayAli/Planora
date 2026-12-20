# ADR 0039: Absolute Calendar selection and shared date consumers

**Status:** Implemented for Phase 7A-2.2, pending owner acceptance. **Date:** 2026-12-20.

## Decision

Today, Calendar, and Tasks consume the root `DateSnapshot` from ADR 0038. Calendar queries an absolute `YYYY-MM` month in the snapshot's IANA zone. Its displayed month and selected ISO date remain distinct from the current local date. An explicit follow-current-month state advances the displayed month and selection at rollover when the user has not navigated. Selecting a day, shifting a month, or opening an appointment form pins the absolute selection. The Today action resumes following the current date. Saving an appointment selects its saved local date. An open form keeps its draft across date or zone changes.

Calendar's month query reruns when the visible month, viewing zone, profile filter, or data refresh changes. A date rollover while browsing a fixed month in the same zone does not repeat that query. The Today appointment query reruns on a date or zone revision. Obsolete asynchronous results are ignored. Task records remain loaded while their due buckets, overdue labels, and Today lists are projected from the new local date; rollover does not write or reload those records.

All three designs use the same month key, selected date, and current-day predicate. A current day receives an understated underline and a localized Today suffix in its accessible label. Theme date headings and grids use pure absolute-month helpers instead of a module-load date.

## Consequences

Stored appointment instants, appointment time zones, task due-local-date strings, and selected form values are not migrated or reinterpreted. The root lifecycle remains the sole date/zone publisher and timer owner. The existing Calendar interval projection still handles DST and skipped civil dates. A suspended process may reconcile only when it resumes; native Android/iOS behavior still needs separate execution proof. The build-location reproducibility finding remains open and is outside this decision.

See [Phase 7A-2.2 integration and verification](../PHASE7A_2_2_DATE_CONSUMER_INTEGRATION.md).
