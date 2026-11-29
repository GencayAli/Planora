# ADR 0005: Calendar model and storage proposal

**Status:** Product architecture reviewed; implementation gated on explicit Phase 2B approval and native/web verification.  
**Date:** 2026-11-16

## Context

Phase 1B used disposable synthetic appointments. Phase 2A is authorized to design a production Calendar model and persistence architecture, while production code, tables, and migrations remain out of scope. The existing Settings design preference uses a separate SQLite-backed key-value adapter.

## Proposed decision

Model a timed Appointment with a stable UUIDv4 ID, title, optional description, Work or Personal profile association, resolved start/end, UTC creation/modification timestamps, revision, and optional explicit-deletion marker. Store the entered local date/time and IANA zone with the chosen UTC offsets and resolved instants. Reject skipped DST times and require a choice for repeated times. Use instant interval overlap for day queries; treat All as an unfiltered view. Preserve the appointment's original time intent when device or zone rules change rather than silently rewriting records.

Propose a separate feature database with a versioned, constrained `calendar_appointments` table and indexes, subject to native/web SQLite compatibility and backup review. Use narrow application contracts, infrastructure mapping, a serialized access path, SQLite locks, and revision-guarded writes. Generate UUIDv4 IDs from an offline platform CSPRNG. Keep text normalization and safe-integer checks in the domain write/import boundary and SQL constraints as safeguards. Validate saved endpoint arithmetic independently of current zone rules; only new or explicitly changed times require a current resolver match. Preserve older valid snapshots through rule changes and surface conflicts. The single-interval view query remains a platform test gate for unusual date transitions. No Calendar feature imports another feature. [Domain model](../CALENDAR_DOMAIN_MODEL.md), [time strategy](../CALENDAR_TIME_STRATEGY.md), [data design](../CALENDAR_DATA_DESIGN.md), and [final decisions](../PHASE2A_FINAL_DECISIONS.md) hold the details.

## Alternatives considered

- UTC-only storage loses the originally entered wall time and named zone, which matter for later rule changes and user review.
- Local text without a resolved instant makes ordering, overlap queries, and repeated-hour disambiguation ambiguous.
- An `all` stored profile or separate per-design records would duplicate data and make filters mutate ownership.
- Native-only exclusive transactions do not provide a web persistence strategy with the current Expo SQLite API.

## Consequences and gate

The model retains enough information to detect time-zone rule conflicts and support stable offline records, at the cost of duplicated time representations that must be validated together. Soft deletion preserves data without automatic purge; manual trash and purge policy remains open. The appointment model is ready for synthetic feasibility work after approval, while production schema and CRUD remain gated on verified cross-platform resolver, CSPRNG, SQLite, transaction, and backup/restore behavior.

The [Phase 2B-1A transaction investigation](../PHASE2B1A_TRANSACTION_INVESTIGATION.md) found a web same-row lost update across two physical Expo SQLite connections. A one-connection FIFO prototype passed in isolation. Lifetime browser-tab ownership and integration with the unchanged Settings layout remain unverified, so no transaction implementation decision is accepted for production yet.
