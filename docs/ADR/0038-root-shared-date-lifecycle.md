# ADR 0038: Root-owned shared date lifecycle

**Status:** Implemented for Phase 7A-2.1, 2026-12-13. **Scope:** Date source and lifecycle only; consumer integration remains Phase 7A-2.2.

## Decision

Provide one root-owned, read-only date snapshot with a sampled UTC instant, validated IANA zone, local ISO date, month key, and revision. A platform-free store owns reconciliation, next-civil-date scheduling, a bounded five-minute heartbeat, subscription, and stale-callback guards. A small Expo Web/React Native adapter supplies focus, visibility, and AppState notifications. Compose the provider once beneath the existing storage, recovery, maintenance, and readiness gates. Publish only when the local date or zone changes.

Use the existing Calendar interval implementation as a model for IANA `Intl.DateTimeFormat` projection and bounded transition search. Do not import Calendar infrastructure into the shared core, because that would reverse the feature boundary. Do not change stored appointment timestamps, appointment zones, task due dates, user-selected Calendar dates/months, or database schema.

## Consequences

The provider adds one bounded timer and platform event subscription while mounted, with no database or network work. Foreground return and a delayed timer resample the actual clock and zone; a silent clock or zone change is detected by the next active heartbeat. Background suspension can delay detection until the app resumes. `nowUtcMs` identifies the last published date/zone sample and is not a ticking clock. Today, Calendar, Tasks, and theme consumers retain their existing behavior until Phase 7A-2.2 attaches to the snapshot and adopts absolute selected dates/months. Android and iOS runtime behavior remains unverified.

See the [implementation and test record](../PHASE7A_2_1_SHARED_DATE_LIFECYCLE.md).
