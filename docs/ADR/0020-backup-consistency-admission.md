# ADR 0020 — Backup consistency admission

**Status:** Accepted for Phase 6B-1 infrastructure, 2026-11-21. Export and restore remain unimplemented.

## Context

The feature database uses one lazy SQLite connection and FIFO, while Settings uses a separate key value store. The root Web Lock excludes other tabs but does not stop same-tab writes. Notes autosave can hold uncommitted text in memory. A backup snapshot must not observe a mixed Settings/feature state or silently omit a pending draft.

## Decision

Add one short-lived admission gate at the neutral storage boundary. It blocks new feature FIFO entries and Settings writes after quiescence begins, but allows a registered Notes controller to flush through the existing application and repository path before the gate becomes fully frozen. Settings writes accepted earlier are serialized and drained. Read the raw Settings key, then run a caller-supplied read transaction on the existing feature FIFO. Check Web Lock ownership before and after the operation. Always release the gate after settled success or failure. No second database, backup file, schema change, or production UI is introduced.

## Consequences

The coordinator can establish a consistent read boundary, and pending Notes text must be committed and verified or the operation fails. Newly invoked feature reads also receive a busy error during the short barrier; a future production backup flow needs explicit busy UX. A nonsettling SQLite or autosave promise cannot be safely abandoned while releasing the barrier, so hard interruption behavior remains a gate. This ADR does not claim that JSON export, a 50 MiB file, or native behavior works.
