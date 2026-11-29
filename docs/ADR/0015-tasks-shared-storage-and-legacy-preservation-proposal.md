# ADR 0015 — Tasks shared storage and legacy preservation proposal

**Status:** Accepted for the Phase 4B SQLite foundation on 2026-11-20. Repository CRUD, legacy import, and UI integration are not approved by this ADR.

## Context

The three-design Tasks experience currently uses disposable prototype state. A separate legacy Tasks screen and `src/db/repos.ts` can write to the older `planora.db` Tasks table, although the route currently lacks its required provider. Existing stored rows may still exist. Calendar and Notes use the shared `planora-calendar.db` feature connection and FIFO under the root Web Lock.

## Proposed decision

Append a version-3 `tasks_items` schema to the existing feature-data coordinator. New Tasks will use UUIDv4; the table accepts stable opaque IDs so a later controlled import can preserve legacy IDs. Trim titles before validation and enforce 1–200 Unicode codepoints. Preserve descriptions exactly up to 1 MiB UTF-8. Use one persistent `sortOrder` domain across owners, completion states, and filters; completion and reopening must not change order. Retain soft-deleted rows indefinitely and exclude them from normal reads. Do not purge automatically. No arbitrary total-task cap is added. Keep `planora.db` intact and do not import it during Phase 4B. Do not connect the three-design UI to legacy `src/db` or make a second feature database.

## Gates before acceptance

Phase 4B verifies only the new schema and preservation of the current shared database. Restore UI, backup/export, permanent deletion, and legacy import are deferred. A future import must establish safe Web source-file detection and recovery, prove cross-file behavior under the OPFS file limit using synthetic fixtures, and fail closed on an uncertain or invalid source row. Android and iOS remain unverified.

The user authorized the Phase 4B foundation with the 2026-11-20 decisions above. See [Phase 4A audit](../PHASE4A_TASKS_AUDIT.md), [data design](../TASKS_DATA_DESIGN.md), and [Phase 4B acceptance](../PHASE4B_TASKS_SQLITE_ACCEPTANCE.md).
