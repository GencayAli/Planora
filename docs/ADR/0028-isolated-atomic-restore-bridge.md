# ADR 0028 — reserve the feature FIFO across isolated restore execution

**Status:** Accepted for Phase 6C-2C.2C verification only. **Date:** 2026-11-28.

## Decision

The verification-only restore bridge uses the existing root Web Lock, `backupAdmission`, shared feature-database FIFO, handoff receipt, confirmation contract, and recovery state machine. Notes flush and Settings drain happen before FIFO reservation. The synthetic restore engine then reserves one FIFO callback for the frozen current-data read, final A/B/C check, durable `PREPARED`, Settings write/readback, replacement transaction with `COMMITTED`, and recovery verification. Calls already inside that callback use its database handle directly; they do not reenter the FIFO. The admission barrier remains frozen throughout and is released only after a verified terminal result and test UI remount. If recovery cannot settle, the barrier and test UI remain blocked.

The confirmation is consumed before the final identity checks. The validated target bytes must exactly match the detached bytes used by the synthetic restore engine. No reusable authorization grant escapes the callback. `PREPARED` is the durable boundary after which recovery, rather than a fresh restore attempt, determines the outcome. The only recovery states remain `PREPARED`, `COMMITTED`, `ABORTED`, and `FINALIZED`.

## Limits

All bridge and execution changes remain under `verification/`. A temporary test route was used for disposable Chrome evidence and removed before the normal build. The existing production root has no always-mounted Notes quiescence participant or restore visibility/remount boundary. The test probe supplies these conditions only while mounted. Installed Web evidence covers two process termination points, not every interruption or a second crash during startup recovery. Point-in-time V8 heap samples do not establish peak process memory or quota behavior. The production final gate remains **NOT READY**, and production restore remains **NO-GO**.
