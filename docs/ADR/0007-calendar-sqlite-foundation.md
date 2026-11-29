# ADR 0007: Calendar SQLite foundation

**Date:** 2026-11-17  
**Status:** Accepted for Phase 2B-2A only

## Decision

Use a separate, lazily opened `planora-calendar.db` connection for Calendar. The existing Settings key-value database and key are unchanged. The Calendar coordinator owns one connection per JavaScript module instance and passes all operations through a FIFO promise chain. Callers must not bypass it with another Calendar connection. On web, the existing root Web Lock must be acquired before any Calendar use; Phase 2B-2A does not yet mount Calendar storage in the app.

Apply the approved initial `calendar_appointments` `STRICT` table and three indexes as version 1. Read `PRAGMA user_version` and the schema catalog before migration. Reject unknown newer versions and unexpected version-0 objects. Run DDL, catalog and integrity assertions, and the version increment in one transaction. A failed initialization closes the connection and stays failed for that coordinator instance; it does not reset or delete the database. Committed migrations are immutable; corrections use a later version.

Keep saved-record validation in the platform-free Calendar domain. SQL constraints catch coarse corruption, while the domain checks Unicode normalization, UUIDv4 shape, Gregorian dates, offset/instant arithmetic, positive duration, and safe integers. Current IANA rules are intentionally outside this saved-record validator and remain a later application boundary concern.

## Consequences and limits

No Calendar repository CRUD or UI connection is added. A future repository must use the coordinator and bound values, with no independent connection on web. The in-process queue cannot coordinate another process or a caller that bypasses it. Node SQLite synthetic tests establish migration behavior and file persistence; actual Expo migration and rollback still need native and web runtime verification before data-bearing Calendar flows. Backup/export, restore/import, quota behavior, and zone resolution remain later gates.

See [Phase 2B-2A acceptance](../PHASE2B2A_SQLITE_FOUNDATION_ACCEPTANCE.md).
