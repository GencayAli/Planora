# ADR 0026 — Explicit v1 source-schema extension

**Status:** Accepted design contract, 2026-11-21. Format/validation and synthetic export mapping implemented in [Phase 6C-2B.1](../PHASE6C2B1_COMPATIBILITY_ACCEPTANCE.md), 2026-11-22. The schema-4 migration and installed Web export were verified in [Phase 6C-2B.2](../PHASE6C2B2_RECOVERY_ACCEPTANCE.md). Full restore and native behavior remain unapproved/unverified.

## Context

The current backup JSON v1 envelope requires `sourceSchemaVersion: 3`; the exporter reads only physical `PRAGMA user_version=3`, and the verifier accepts only source 3. [ADR 0025](0025-feature-db-restore-recovery-log.md) proposes a feature-database recovery table that would raise the physical schema to 4 without changing the five user tables or their 53 backed-up columns. Emitting source 3 from that database would misreport provenance, while leaving the code unchanged would disable pre-restore export after migration.

## Decision

Explicitly extend backup format v1 to accept **source schema 3 or 4**, retaining the actual physical source version in the existing envelope field. `formatVersion` stays 1. The canonical JSON, SHA-256 rule, exact five datasets/53 columns, Settings structure, tombstones, and technical file ceiling stay unchanged. Schema 4 is eligible only when its reviewed migration adds solely the internal recovery table and all backed-up user table definitions remain identical. The recovery table and row are never exported or imported. Existing source-3 v1 files and digest vectors remain unchanged. New source-4 files have a different `sourceSchemaVersion` byte and therefore a newly computed digest.

## Consequences

The implemented format/data mapping is separate from the allowed physical source set, preserves the parsed version in canonical reconstruction, and updates the exporter/preview to carry both source values. The version-4 migration now verifies the exact recovery-table definition, and export rejects a nonterminal recovery row. A schema-3 or schema-4 v1 file may be considered for restore into an approved schema-4 target after complete validation and the separate safety gates. Unknown source/format versions and unexpected fields fail closed. Future schema changes do not automatically join the accepted set. This ADR resolves format policy only; it does not approve restore writes, and Android/iOS remain unverified.
