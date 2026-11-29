# ADR 0012 — Notes repository command semantics

Status: Accepted for Phase 3C, 2026-11-18.

## Context

The Phase 3A Notes model and Phase 3B schema approve revision-guarded writes, active-parent integrity, explicit active-sibling ordering, and retained tombstones. The repository needs concrete command results and transaction behavior before a UI consumes it.

## Decision

- Use the existing feature-data connection, FIFO coordinator, and root Web Lock. Every Notes write is one transaction on that coordinator. No independent Notes connection or storage ownership mechanism is added.
- Return typed command outcomes: `ok`, `missing`, `deleted`, `inactiveParent`, `conflict`, and `duplicateId`. Invalid arguments and SQLite failures throw. A stale expected revision or stale complete sibling list returns `conflict`; no write in that transaction is committed.
- Require the expected direct-parent revision for child creation and child reorder. Child membership or order changes advance that parent's revision once. A Page text edit advances only the Page revision.
- Treat a reorder with the same complete order and contiguous positions as a no-op. For a changed order, use unused temporary positions and then contiguous final positions; advance revisions only on entities whose final position changes. Position compaction counts as a change.
- Clamp a new child's creation/modification timestamp to at least the current direct parent's modification timestamp. Other modified timestamps never move backward. A subtree soft delete uses one timestamp at least as recent as every affected active row, marks descendants before the parent, and retains every row.
- Normal reads exclude tombstones and rows with inactive ancestors. Page lists and recent results contain metadata only; `getPage` retrieves full content.

## Consequences

Concurrent callers can retry after reading current revisions and order. Failures remain visible to a future editor; Phase 3C has no autosave or production UI. Retained tombstones require a reviewed recovery and backup path before a future UI exposes subtree deletion. Large sibling lists and subtrees still need performance validation. Android/iOS remain unverified.
