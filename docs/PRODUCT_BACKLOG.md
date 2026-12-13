# Product backlog

## CAL-REGION-001 — Calendar holidays and school vacations

**Requested by owner:** 2026-12-06. **Status:** Future requirement; discovery and implementation are not authorized. **Proposed phase:** a dedicated Phase 7B Calendar regional context track, beginning with a design, data-source, persistence, backup, and accessibility review after the Phase 7A-1 acceptance gate. The owner must approve its scope before work starts.

### Required experience

- Visually distinguish Saturdays, Sundays, public holidays, school vacation periods, regular working days, today, selected dates, and Work versus Personal appointments across Modern Minimal, Elegant Planner, and Digital Workspace.
- Provide configurable country, state or administrative region, public-holiday visibility, school-vacation visibility, weekend highlighting, and first day of week.
- Support regional public-holiday differences across **all 16 German federal states**. **Germany / Thüringen** is an initial acceptance scenario.
- Provide English, German, and Turkish interface labels and holiday names.
- Use theme-aware semantic color tokens, with names or other accessible indicators so color is never the sole distinction. Define and test rendering precedence when holidays, school vacations, weekends, today, selection, and Work/Personal appointments overlap. The precedence is an open design decision, not settled by this backlog entry.
- Keep holiday and vacation display separate from user-created appointments. Derived calendar context must not create duplicate events or modify existing user data.

### Discovery and safety gates before implementation

1. Evaluate deterministic local public-holiday calculation for the intended countries and regions. Verify the legal and regional rule set before accepting it; do not assume one national rule covers all 16 German states.
2. Evaluate verified, versioned school-vacation datasets with source provenance, coverage, update procedure, and offline packaging. Do not fabricate dates when a region or period is unavailable. Runtime display must not depend on an external API.
3. Review the current Calendar architecture and decide how read-only holiday/vacation overlays remain distinct from persisted appointment records, filters, counts, and editing flows.
4. Review Settings preference persistence, defaults, migration implications if any, backup format compatibility, restore safety, and retention before proposing a schema or storage change. Preserve every existing production backup and restore gate.
5. Review responsive layouts, keyboard and screen-reader output, non-color indicators, three-theme token mapping, EN/DE/TR localization, date-boundary behavior, and overlap precedence. Create synthetic regression scenarios including Thüringen before implementation acceptance.

No holiday dates, dataset, schema, runtime service, or production feature is added by recording this requirement. Phase 7A-1 remediation and human acceptance continue on their existing scope; Phase 7A-2 is not started.
