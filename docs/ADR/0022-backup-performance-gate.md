# ADR 0022 — Backup export performance gate

**Status:** Proposed for a later production-export decision, 2026-11-21. No runtime cap or production behavior changes in Phase 6B-3.

## Context

The approved v1 format has a 50 MiB final-byte ceiling. A disposable installed Chrome 157 run on Windows succeeded at exactly 50 MiB, but sampled roughly 289–333 MB of main-page JS heap in isolated near-limit exports. A back-to-back no-GC run sampled 636 MB. The SQLite worker, browser process, and low-memory devices were not measured.

## Proposal

Keep the format ceiling as specified, but defer a general production 50 MiB file handoff. Use 10 MiB as a conservative candidate operating cap for a future release review, then validate on low-memory Web, Android, and iOS targets and measure worker/process memory. Decide whether to lower the cap or build a bounded encoder from those results. A successful single high-memory Chrome run is insufficient for a cross-platform safety claim.

## Consequences

No application behavior changes now. The proposed cap is not an implemented limit or a guarantee for untested hardware. Phase 6C still requires explicit approval and separate file-handoff and restore safety work.
