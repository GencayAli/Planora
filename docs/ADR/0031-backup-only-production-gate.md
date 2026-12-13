# ADR 0031 — separate backup-only release gate

**Status:** Decision for Phase 6D-1 audit; no production implementation authorized. **Date:** 2026-12-01.

## Context

The v1 exporter and bounded validator can operate without the isolated destructive restore engine. The current Web handoff was designed to establish a pre-restore protection receipt: it uses a fixed filename, permits a browser download request without completion evidence, and requires the current data identity to remain unchanged when the saved file is reselected. A later user edit should not invalidate the integrity of an already saved backup. A controlled repeated Chrome download reused the filename and overwrote the previous file. The technical 50 MiB export ceiling is larger than the 10 MiB Web handoff bound and is not a production memory budget.

## Decision

Defer production restore without weakening its acceptance criteria. Treat backup creation, file delivery verification, and metadata-only inspection as a separate proposed application flow. Reuse the current consistent exporter, bounded selected-file reader, canonical validator, and whole-file byte/SHA-256 comparison. Do not reuse the pre-restore current-data identity check as the ordinary backup success criterion. A backup receipt attests only the reselected file at the time of readback, never future retention or restore authorization.

Production backup integration remains blocked until repeated delivery cannot silently reuse an app-generated name, cancellation and asynchronous failure have honest UI states, a conservative operating cap is approved and tested, and a human saved-file reselection flow passes on the intended desktop Web environment. Recommend 5 MiB for cap review based on export-specific measurements; do not change the existing 50 MiB technical or 10 MiB handoff/validator limits in this phase. Keep the Settings interface as a design proposal across the three existing themes.

## Consequences

The export consistency precondition may commit a pending Notes draft and drain already admitted Settings writes; the exporter itself performs no replacement. A plaintext backup can contain deleted and sensitive content, so show that fact before export and avoid content-derived filenames or Notes text in inspection. The normal route/build remains free of backup UI and restore execution. Desktop Web file delivery is not ready; broader Web/PWA and native file handling require independent evidence. [Phase 6D-1 readiness](../PHASE6D1_BACKUP_ONLY_READINESS.md) holds the detailed matrix. Production restore stays **NO-GO**.
