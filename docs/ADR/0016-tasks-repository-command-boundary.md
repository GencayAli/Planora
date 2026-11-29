# ADR 0016 — Tasks repository command boundary

**Status:** Accepted for Phase 4C on 2026-11-20.

The Tasks application owns platform-free use cases and validation. Its repository contract returns explicit `ok`, `missing`, `deleted`, `conflict`, or `duplicateId` outcomes. SQLite errors propagate. The infrastructure implementation uses the existing shared feature-data coordinator and its FIFO. Each write runs in one SQLite transaction; revision comparisons occur inside it. No production route composes the repository until Phase 4D approval.

Task creation appends after the highest stored `sortOrder`, including tombstones, to avoid reusing an order. The sequence is global across owners and completion states. Reordering requires the caller's complete active ID order and a permutation of those IDs, compares current order inside the transaction, and writes a new sequence atomically. A request that retains the same order is a no-op. Equal stored order values use ID as a deterministic read tie breaker.

Read filters are Work, Personal, or All ownership combined with Today, Planned, Important, Active, Completed, or All views. Today includes open tasks due on or before the supplied local date. Planned means open tasks with a due date; Important means open priority-2 tasks. Active means all open tasks. All includes both completion states. Every view excludes tombstones and orders by `(sortOrder, id)` without mutating records.

See [Phase 4C acceptance](../PHASE4C_TASKS_REPOSITORY_ACCEPTANCE.md). Legacy import, UI wiring, native runtime checks, and backup/export remain separate decisions.
