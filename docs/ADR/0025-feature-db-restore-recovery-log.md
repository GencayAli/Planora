# ADR 0025 — Feature-database restore recovery log

**Status:** Proposed design, refined by [Phase 6C-2A.1](../PHASE6C2A1_SAFETY_DECISIONS.md) on 2026-11-21. Recovery infrastructure was implemented in [Phase 6C-2B.2](../PHASE6C2B2_RECOVERY_ACCEPTANCE.md); full replacement was exercised only in isolated tests in [Phase 6C-2C.1](../PHASE6C2C1_SYNTHETIC_RESTORE_ACCEPTANCE.md), 2026-11-22. Production restore remains unapproved.

## Context

[ADR 0024](0024-cross-store-restore-safety-gate.md) stopped restore writes because a feature transaction cannot atomically update the separate Settings KV store. The earlier restore design proposed a Settings KV intent plus a feature-database receipt. Losing or corrupting the KV intent after a Settings change would leave an ambiguous state. The root Web Lock and in-memory admission barrier cannot resolve it after restart.

## Decision

Propose a single fixed-slot recovery record in an append-only feature-database migration. Commit `PREPARED` before changing Settings. In one feature transaction, replace all five user tables and change that same record to `COMMITTED`; this change is the durable receipt and decision point. On startup after ownership and before `DesignProvider`, `PREPARED` restores prior Settings and verifies original rows; `COMMITTED` completes target Settings and verifies target rows. Mark the verified pair `ABORTED` or `FINALIZED`. No full target-file staging is needed because recovery rolls back an uncommitted operation and rolls forward only a committed one. Keep a verified user-held pre-restore backup for unwanted commits or origin loss.

## Consequences

This proposal needs a reviewed version-4 migration, strict catalog updates, compatible backup format/export validation, startup gate, privileged presence-aware Settings operations, explicit confirmation and file handoff, and controller invalidation. The two nonterminal phases alone decide rollback versus roll-forward; `ABORTED` and `FINALIZED` close only a verified pair. It depends on installed-runtime evidence for SQLite commit atomicity and KV readback after abrupt termination. It offers logical application-boundary atomicity for ordinary interruption, not physical cross-store atomicity, authentication, recovery from corrupted/lost feature data, or native support.

**Compatibility gate:** The current v1 contract says `sourceSchemaVersion=3` is the physical source database version, and the exporter/validator reject any other value. The proposed receipt migration raises `user_version` to 4. The 53 user-data columns and exclusion of the internal recovery row can stay unchanged, but new exports cannot retain the literal v1/schema-3 envelope without falsely reporting the source version. An explicit v1 accepted-schema extension or new format version must be reviewed before migration. The provisional initial destructive flow also requires a verified user-held pre-restore backup at or below 10 MiB; larger current data blocks restore until a measured path is approved. Phase 6C-2 restore writes remain blocked.

[ADR 0026](0026-v1-source-schema-compatibility.md) subsequently selects the explicit v1 accepted-source-schema extension: 3 or 4 with the actual physical version in the envelope, unchanged 53-column payload, and no recovery metadata. This resolves the policy choice above, but production code, migration, file handoff, and crash verification remain blocked until separately approved.
