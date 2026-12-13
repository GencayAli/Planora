# ADR 0037: Evidence-based Phase 7A-1 Web acceptance

**Status:** Accepted by owner, 2026-12-07. **Scope:** Phase 7A-1 verification policy only.

## Decision

Use current-build automated assertions for objective Web criteria, Computer Use/rendered screenshots for visual and interaction observations, and a risk-based current-build visual sample in place of mandatory human inspection of every 225 viewport cell. Preserve the earlier owner 45/45 visual sweep as scoped owner evidence. Keep native-language judgment, subjective usability and two actual screen-reader announcement checks as human criteria. Keep objective and visual status separate for every matrix cell; never turn uninspected screenshots into Codex or owner observations.

## Context and consequences

The original 225 human-cell rule repeated objective checks already completed across all theme/language/viewport/destination combinations. The owner explicitly authorized this revision without relaxing data integrity, offline behavior, privacy or backup/restore gates. Shared-layout defects expand targeted regression across all affected cells. The [policy](../PHASE7A_1_EVIDENCE_BASED_ACCEPTANCE_POLICY.md), [ledger](../../verification/phase7a/delegated-acceptance-225-ledger-2026-12-07.csv) and [report](../PHASE7A_1_EVIDENCE_BASED_ACCEPTANCE_REPORT_2026-12-07.md) hold the thresholds, evidence and unresolved gates. No production code change or later phase is authorized by this decision.
