# ADR 0011: Proposed shared feature-data connection for Notes

**Date:** 2026-11-18  
**Status:** Accepted and implemented for the Phase 3B SQLite foundation

## Context

Calendar uses the version-1 `planora-calendar.db` schema, one FIFO-coordinated connection, and the root Web Lock acquired before Settings storage. Expo Web investigations found cross-connection lost updates and a limited OPFS file pool. Notes needs related local SQLite records but must not create a feature-to-feature import or a second ownership path. Settings uses its existing separate SQLite-backed preference store.

## Proposed decision

In Phase 3B, retain the existing Calendar database file and physical connection, move its coordinator interface to a neutral `src/storage` boundary, and route both Calendar and Notes repositories through that one FIFO. The root Web Lock remains the only browser ownership gate. Add Notes tables in an append-only version-2 migration after extending the migration runner to recognize versions 1 and 2. Preserve the exact version-1 SQL and Calendar data behavior. Compose feature adapters at `src/app`; neither feature imports the other. Settings storage is unchanged.

## Alternatives and consequences

An independent Notes database and coordinator would isolate files but consume more OPFS capacity and require another validated cross-connection transaction story. A wholly new unified database would require migrating existing Calendar records, which is unnecessary and risky. Sharing the existing file means its name is historical and schema migration/catalog validation must become shared infrastructure. That refactor needs synthetic version-1 upgrade, rollback, Calendar regression, web handoff, and native tests before Notes UI writes are allowed.

No schema or code changes were made in Phase 3A. Phase 3B approved committed Page text, the title/content caps, and indefinite tombstone retention. The shared coordinator and version-2 migration now implement this decision; see [Phase 3B acceptance](../PHASE3B_NOTES_SQLITE_ACCEPTANCE.md). Backup/restore and Notes repository/UI behavior remain deferred.
