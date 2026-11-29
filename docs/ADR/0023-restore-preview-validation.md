# ADR 0023 — Read-only restore preview validation

**Status:** Accepted for Phase 6C-1, 2026-11-21. Restore writes remain unimplemented.

## Context

The v1 export file is plaintext and untrusted input. Its checksum detects corruption but is not authentication. Phase 6B-3 proposed 10 MiB as a conservative production candidate for a future flow; the export engine retains a 50 MiB technical file ceiling. The applied feature schema allows some historical records that current creation paths would not generate.

## Decision

Validate a supplied `Uint8Array` with a 10 MiB preparse byte bound, v1 structural-depth guard, canonical/digest verification, exact stored-field and SQLite-constraint checks, Notes foreign keys and active-position uniqueness. Preserve schema-valid Calendar length-36 IDs, legacy Task IDs, Task order ties, and tombstones. Return an immutable, content-minimal preview with totals, deleted counts, Settings presence, and a warning count for active Notes descendants hidden by deleted ancestors. Do not open a database or write any data.

## Consequences

The preview can reject malformed or inconsistent files without touching the current stores. It does not prove file authenticity, guarantee low-memory safety across platforms, or authorize replacement. Phase 6C-2 must bind confirmation to revalidated bytes and implement the separately reviewed two-store crash-recovery protocol before any restore write.
