# ADR 0008: Keep Calendar Web verification fixtures bounded

**Date:** 2026-11-17  
**Status:** Accepted for Phase 2B-2B-G2 verification

## Context

Expo's installed Web SQLite VFS starts with six physical OPFS file handles. In the Phase 2B-2B probe, each page load created new random rollback and unknown-version database files. Closing their SQLite pointers did not remove their persistent OPFS file associations. After a cross-tab handoff, a new fixture journal required a seventh file and failed with `SQLITE_CANTOPEN`. The root Web Lock and worker handoff operated correctly in the tested Chrome profile.

## Decision

Use two stable, short database names for the synthetic rollback and unknown-version fixtures. Execute the destructive rollback injection only on a fresh version-0 fixture, then verify the resulting version-1 schema on later loads. Keep the unknown-version fixture at version 2 and verify fail-closed behavior again on later loads. Do not reset any database or add a production VFS workaround for a test-only accumulation pattern.

## Consequences

The full Expo Web gate now passes across handoff, reload, restart, and offline reopening with the existing Settings and Calendar database names, single Calendar connection, FIFO coordinator, and root Web Lock. This does not establish unlimited VFS capacity. Future production databases, journal use, backup, and restore need a separate capacity and lifecycle review. See [G2 investigation](../PHASE2B2B_G2_HANDOFF_INVESTIGATION.md).
