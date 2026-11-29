# ADR 0021 — Versioned JSON export engine

**Status:** Accepted for Phase 6B-2 engine scope, 2026-11-21. Production file handoff and restore remain unimplemented.

## Context

The reviewed v1 format fixes all 53 SQL column mappings, decimal-string integer representation, canonical JSON, SHA-256 input, and a 50 MiB final-file ceiling. Phase 6B-1 established the cross-store quiescence boundary. The installed Expo Web integer bridge can return a `bigint` for values beyond JavaScript's safe integer range.

## Decision

Read every persisted integer with SQLite `CAST(... AS TEXT)` inside the existing coordinated read transaction. Verify schema version, exact columns, integrity, foreign keys, counts, string Unicode, integer range, and all rows including tombstones. Build ordered v1 JSON bytes and a digest only from a detached, complete snapshot. Return no bytes on failure. Verify produced documents without adding a restore or file handoff path.

## Consequences

The logical export contract is implemented and tested on installed Expo Web with synthetic data. The in-memory encoder holds multiple representations of the payload. A 50 MiB output-size check is present, but peak memory at that ceiling is not measured or approved for production use. Android and iOS remain unverified. SHA-256 supplies corruption detection, not secrecy or authenticity.
