# ADR 0027 — isolate restore confirmation and final-gate verification

**Status:** Accepted for Phase 6C-2C.2B verification only. **Date:** 2026-11-28.

## Decision

Keep the confirmation contract and final-gate experiment under `verification/phase6c2c2b/`. No normal route or production restore engine imports it. A confirmation refers to three identities: the current schema/rowset digest and raw Settings value; a live, exact-file-verified user-held protection handoff with whole-file and payload SHA-256; and a separately validated target file with whole-file and payload SHA-256. The confirmation carries the exact full-replacement scope and a 60-second expiry. It stores no backup contents and is never persisted.

The handoff gains a synchronous `assertReceiptLive()` method. A frozen final gate cannot call its asynchronous current-data recheck because that recheck would try to acquire another admission barrier. The gate instead compares the receipt from the same live handoff session against a fresh current identity supplied by the already-frozen critical section. It rereads the selected protection and target files and validates them again. Its one-use state is consumed before the first asynchronous final check. A test-only use callback runs before the injected critical section returns; no authorization token escapes.

## Limits

The test harness proves the contract's state transitions under an injected owner and barrier. The production consistency coordinator currently releases its barrier after a read, and no production component connects this contract to the privileged shared FIFO, recovery preparation, or replacement transaction. The injected `withFrozenGate` dependency must not be treated as proof that those components remain locked together. Production final-gate readiness is **NOT READY**, and production restore remains **NO-GO**.

The current identity is content based. A change followed by an exact reversal is indistinguishable from no change. SHA-256 detects accidental alteration but does not authenticate a file. A real UI must present the disclosure and collect affirmative action; the isolated callback is only a synthetic consent event.
