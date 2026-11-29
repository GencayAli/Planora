# ADR 0019 — Versioned backup and safe replace proposal

**Status:** Proposed in Phase 6A; implementation requires Phase 6B approval.

## Context

Calendar, Notes, and Tasks share version-3 `planora-calendar.db`; Settings persists the design selection in a separate SQLite key value store. The web root Web Lock grants one document ownership. Normal repositories hide tombstones, and Notes autosave can leave text outside SQLite. The installed web runtime has shown a finite OPFS file pool. There is no backup or restore path today.

## Proposed decision

Export one versioned JSON file containing all five tables, including tombstones and full Notes text, plus an explicit design-preference state. Freeze writes and flush Notes, then capture Settings and one consistent feature transaction snapshot under the root owner. Validate before file handoff. Initial restore mode is explicit full replace from a validated preview; merge and legacy import require separate review. A future append-only feature migration would add a restore receipt, coordinated with a durable Settings intent and a startup recovery gate. The two stores cannot physically commit together, so the gate must provide verified logical atomicity or fail closed.

The [Phase 6B design resolution](../PHASE6B_DECISION_RESOLUTION.md) specifies the v1 row mapping, canonical JSON, SHA-256 boundary, and app-wide quiescence protocol. Persisted SQLite integers are decimal strings because Calendar's schema permits signed 64 bit values beyond JavaScript's exact integer range. The provisional 50 MiB final-file cap remains a feasibility gate, not a proven Web memory budget. This resolution does not authorize export implementation or change the ADR's proposed status.

## Consequences

The format is readable and portable but plaintext and potentially large. SHA-256 detects accidental corruption, not deliberate forgery. A failed pre-commit restore can roll back; after commit, recovery completes forward or uses a pre-restore export. No temporary SQLite file is needed for the initial Web path. Android/iOS file and restart behavior, encryption, large files, and crash boundaries remain gates. No existing migration, schema, code, or UI changes are made by this ADR.

## Alternatives

Raw SQLite excludes separate Settings and complicates web file/connection management. An archive adds compression and extension space but a parser and additional attack surface. Merge cannot be safe without conflict and tombstone precedence rules. See [format comparison](../BACKUP_FORMAT_DESIGN.md) and [restore protocol](../RESTORE_SAFETY_DESIGN.md).
