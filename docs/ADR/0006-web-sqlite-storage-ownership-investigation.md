# ADR 0006: Web SQLite storage ownership investigation

**Status:** Accepted for the minimal web Settings ownership gate in Phase 2B-1C; production Calendar implementation remains blocked  
**Date:** 2026-11-16

## Context

The installed Expo SQLite web VFS allowed a lost update across two physical connections in Phase 2B-1A. Phase 2B-1B reproduced an OPFS first-open conflict when the existing Settings provider and a synthetic Calendar database initialized concurrently. A Calendar-only Web Lock did not protect Settings, because Settings opened the shared Expo worker first.

## Proposed direction

Before any web Expo SQLite initialization, obtain one origin-wide ownership lock for the page's storage lifetime. A tab waiting for ownership must not open Settings or Calendar SQLite. Within the owner, initialize the existing Settings storage before Calendar, and route every Calendar database operation through one connection and a FIFO queue. Failed ownership or failed OPFS initialization must block writes. Keep Settings and Calendar as separate named databases and contracts; do not change Settings persistence as part of this decision.

## Evidence and limits

The [Phase 2B-1B report](../PHASE2B1B_STORAGE_INTEGRATION.md) records a disposable two-tab prototype: a waiting tab did not initialize Settings, took ownership after the first tab closed, updated revision 1 to 2 once, and rejected a stale retry. That probe did not establish production safety, Android/iOS behavior, crash recovery, unsupported-browser behavior, or full PWA lifecycle safety. Its temporary layout wrapper was restored after the test.

Phase 2B-1C integrated the app-level gate before Settings and verified two-tab handoff, five rapid turnover cycles, Settings persistence after reload/restart, and offline reopening in disposable Chrome. See [acceptance evidence](../PHASE2B1C_STORAGE_OWNERSHIP_ACCEPTANCE.md). The proposal is accepted only for this minimal web gate. Calendar connection sequencing, FIFO transactions, Android/iOS, and the other Phase 2B-2 gates remain unapproved.
