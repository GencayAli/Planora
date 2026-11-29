# ADR 0030 — root-owned Notes draft with route-owned presentation

**Status:** Approved architecture; Notes lifecycle implemented in Phase 6C-2C.2D.2, live maintenance boundary and app-wide leases in Phase 6C-2C.2D.3, and isolated synthetic bridge integration in Phase 6C-2C.2D.4. Production restore remains blocked. **Date:** 2026-11-28; implementation update 2026-11-29.

## Context

ADR 0029 stopped production restore integration because Notes draft/autosave state and its consistency participant live in each route-owned `useNotesController`. A route unmount unregisters that participant without a root owner for its draft or pending callback. Startup `RecoveryGate` blocks initial access but does not hide all routes during a live restore. Normal in-app navigation already awaits `leaveNotes()`; direct route disposal and old async callbacks require separate guarantees.

## Decision

Keep browsing, forms, and the three design presentations in route controllers. Extract only Notes draft text, revision, save status, autosave scheduling, and in-flight save/readback into one root-owned Notes application coordinator. Compose it once after startup recovery and register one stable participant with the existing `backupAdmission`. A route attaches to the root draft and detaches synchronously; detachment never discards dirty text. A failed or conflicted draft remains root-owned and blocks restore before PREPARED.

Add a root live maintenance visibility gate above `DesignProvider` and all routes but below startup recovery and the persistent Notes coordinator. It hides the whole normal tree before PREPARED and remounts one fresh generation after verified terminal recovery. Introduce generation-scoped operation leases captured at command entry and checked at the existing feature/Settings admission points. Old route callbacks cannot acquire the new generation after an await. The lease is an invalidation guard, not a second storage lock.

The order is Web Lock → root command admission close → existing Notes freeze/flush → Settings drain → frozen admission → hide/retire old routes → one feature FIFO reservation → final A/B/C validation → PREPARED → Settings readback → replacement transaction/COMMITTED → recovery verification → release FIFO → invalidate state/advance generation → release admission → fresh mount. Failure before PREPARED retains drafts and returns to verified original data. Unresolved recovery remains blocked.

## Alternatives

Moving the whole Notes controller to the root would also move route-specific lists, forms, navigation, and history, expanding the regression surface. A disposal-time handoff keeps safety dependent on route cleanup timing and overlapping controllers. The chosen split gives one stable owner to the data at risk while preserving route presentation contracts. It still requires generic leases for Calendar, Tasks, Settings, and Notes structural commands.

## Consequences and gates

No schema, JSON format, recovery phase, production restore route, or UI is authorized here. Notes ownership, live visibility, stale-operation protection, and isolated bridge integration are now separate testable milestones. Preserve the seven routes, three designs, offline operation, schema 4, v1 backup, and 53 fields. The [Phase 6C-2C.2D.4 acceptance](../PHASE6C2C2D4_INTEGRATED_RESTORE_ACCEPTANCE.md) records the small installed Web path and its incomplete concurrency, crash, memory, and quota gates. Production final gate remains **NOT READY** and production restore **NO-GO**; Android and iOS remain **UNVERIFIED**.
