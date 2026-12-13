# Phase 7A-1 checkpoint evidence retention

This document describes the selective local Git checkpoint. It does not change the Phase 7A-1 acceptance decision or the underlying observations. The checkpoint uses the exact paths in [the staging manifest](PHASE7A_1_CHECKPOINT_PROPOSED_STAGING_MANIFEST.txt).

## Repository-retained evidence

- The final acceptance report, T00–T18 reconciliation, human checklist, guided Narrator/NVDA session, decisions, defect records, and supporting architecture documents.
- Four 225-cell CSV ledgers, including the final navigation-correction ledger. The accepted current-build objective result is `matrix-7a14-result-2026-12-11T20-40-15-815Z.json`.
- Linked result JSON files and 41 individually reviewed screenshots. Fifteen of these are directly inspected current-build samples recorded as `CODEX OBSERVED PASS`; the rest support historical comparisons and targeted checks. The screenshots contain only the synthetic Planora verification interface. No claim is made that all 225 current-build screenshots were individually reviewed.
- Verification source scripts and test fixtures needed to rerun automated checks. The original-profile worker postcheck JSON contains loopback/build/worker readiness metadata only; it is retained without alteration.

Four acceptance documents had absolute local browser-profile paths replaced by explicit owner or speech-profile placeholders. Their test outcomes, build identities, and evidence classifications were not changed. The placeholders make those machine-specific commands non-executable until a tester supplies their own disposable profile path.

## Local-only evidence

All existing verification output remains in place. Timestamped screenshots and reports omitted from the manifest are local-only; they are not part of a clone of this repository. In particular, the other 210 individual screenshots referenced by the final 225-cell ledger are local-only, while its objective result JSON and 15 inspected samples are retained in Git.

The Phase 6D3 `chrome-startup-diagnostics.json`, `instrumentation-results.json`, `job-object-results.json`, and `memory-results.json` results are also local-only. Historical Phase 6D3 reports link to those files for the original local evidence set. Two contain absolute local paths, so none of the four are proposed for this checkpoint. The corresponding Phase 6D3 documents explicitly mark those links as local-only. Their original files have not been edited or removed.

Ignored `dist/` and `verification/phase6d3/.web-build/` exports are reproducible build artifacts. Dependency and tool caches are not acceptance evidence. Browser profiles, browser stores, and local databases are not checkpoint candidates and were not opened for this review.

## Reproduction limits

Run the retained verification scripts in a disposable synthetic profile and compare their outputs with the retained ledgers and result files. New runs may produce different timestamps and filenames. Owner-observed speech, wording, and usability judgments remain human evidence in the acceptance documents; automation cannot recreate those observations. No backup or restore operation is needed for this retention plan.
