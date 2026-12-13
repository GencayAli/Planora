# ADR 0032 — isolated backup-only verification UI

**Status:** Decision for Phase 6D-3 verification only. **Date:** 2026-12-02.

## Context

[ADR 0031](0031-backup-only-production-gate.md) blocks production backup integration until delivery, cancellation, human reselection, and a conservative size policy pass review. It requires the normal route and build to remain free of backup UI. Phase 6D-3 explicitly authorizes a controlled, isolated user interface to gather that missing evidence; it does not approve production activation.

## Decision

Compose the existing consistent exporter, Web download adapter, selected-file reader, and bounded validator in an ephemeral verification controller. Use 5,242,880 bytes for export, readback, and read-only inspection in this verification flow. Keep the 50 MiB technical exporter ceiling, 10 MiB handoff/validator protection limits, schema, backup format, and production routes unchanged.

The verification launcher creates `src/app/phase6d3-verify.tsx` only while exporting to `verification/phase6d3/.web-build`, removes it in `finally`, and serves that isolated build on loopback with a disposable Chrome profile. The normal `dist/` build is separate. The UI shares one state machine and the three existing design token sets. It displays metadata only; it has no restore/import/replacement command. A saved-file result requires exact bytes, whole-file SHA-256, and structural validation. An inspection result concerns only the selected unrelated file. Neither result authorizes restore or guarantees future file retention.

## Consequences

The page can observe synchronous initiation errors and local file-picker results. It cannot observe ordinary browser save completion, destination choice, manual save cancellation, asynchronous download failure, or later external file changes. Those cases remain unverified until a person reselects the saved file. The 5 MiB limit is an acceptance candidate, not an approved production policy. Human interaction, low-memory evidence, and separate native decisions remain release gates. Production restore remains **NO-GO**.
