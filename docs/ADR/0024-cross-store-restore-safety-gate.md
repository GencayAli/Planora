# ADR 0024 — Stop restore writes at the cross-store safety gate

**Status:** Accepted safety-gate decision, 2026-11-21.

## Context

Planora's five user tables live in one version-3 SQLite database; its design preference lives in a separate SQLite key-value database. The root Web Lock and Phase 6B-1 admission barrier coordinate a live owner but do not persist recovery state across a crash. The current startup sequence reads Settings without first reconciling a restore. The reviewed restore design proposes a durable Settings intent, feature-database receipt, and startup recovery gate, but those mechanisms have not been implemented or verified.

## Decision

Stop Phase 6C-2 before any restore write or schema change. A single feature transaction cannot make the separate Settings update logically atomic after process death. Document the missing receipt migration, Settings intent and durability gate, pre-render recovery gate, verified pre-restore handoff, informed confirmation, and stale-controller invalidation. Resume implementation only after the safety protocol is approved and its crash boundaries can be tested with synthetic disposable stores.

## Consequences

Phase 6C-1 validation and preview remain available as read-only APIs. No full-replacement restore is exposed. A later phase must test that every interrupted operation opens to either the original state or fully restored state, and fails closed when repair is impossible. Browser-origin deletion and native behavior need separate evidence.
