# ADR 0029 — stop restore integration at the root Notes lifecycle gate

**Status:** Accepted stop decision for Phase 6C-2C.2D. **Date:** 2026-11-28.

## Finding

Each direct route renders a new `Index` and `PrototypeApp`. `PrototypeApp` owns `useNotesController`, and that hook registers its Notes consistency participant in an effect. The effect cleanup unregisters the participant on route unmount. It does not transfer the editor draft, pending autosave timer, in-flight promise, or callback generation to a root-owned coordinator. The normal in-app `leaveNotes()` path flushes before changing screens, but route unmount, direct navigation, and reload do not pass through that function. `beforeunload` may warn about an editor draft; it is not a verified save or restore barrier.

`backupAdmission.begin()` requires a registered Notes participant. This fails closed when none exists, but a newly mounted route participant cannot attest to a draft lost by an earlier route instance. The barrier's participant epoch detects registration changes _during_ a snapshot; it does not prove continuity _between_ route instances. The root `RecoveryGate` blocks startup until recovery succeeds, but it has no live maintenance state that hides every normal route during a restore. The synthetic probe's local `visible` toggle is not a root application boundary.

## Decision

Do not connect the isolated destructive restore bridge to the production root. Do not relax the participant requirement, treat a new route participant as evidence for an old one, or rely on a browser unload warning. Phase 6C-2C.2D stops at its explicit safety precheck. Production final gate remains **NOT READY**; Web production restore remains **NO-GO**. Android and iOS remain **UNVERIFIED** and are not enabled.

Before a new implementation phase, review a root-owned Notes lifecycle contract that can identify every live editor and in-flight save across route changes, flush/read back or retain a conflicted draft, freeze new callbacks, and prove old controller disposal before the barrier releases. Review a root maintenance visibility boundary above Settings and all routes, including fail-closed unresolved recovery. Then test the full repository-operation concurrency and crash matrices in disposable stores. This ADR authorizes no schema, screen, route, or restore-execution change.
