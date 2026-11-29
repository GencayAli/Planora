# ADR 0003: Five primary destinations in the Phase 1 prototype

**Status:** Accepted for prototype implementation; visual acceptance pending.  
**Date:** 2026-11-15  
**Supersedes:** The six destination phone navigation decision in ADR 0002.

## Context

The initial prototype exposed Note Editor as a top level destination. Visual review approved the three design directions but requested a shorter mobile navigation and a discoverable notebook hierarchy.

## Decision

Expose Today, Calendar, Notes, Tasks, and Settings as the five primary destinations. Keep the Note Editor within the synthetic Notes → Notebook → Section → Page → Editor flow. Opening a notebook shows sections; it does not create or open a page automatically. Recent pages can enter the page preview directly. The Notes tab remains selected throughout this flow.

All three designs share these navigation and interaction states in `src/prototype/`, while retaining their own layout, type, and component composition. The three phone navigations occupy one row. No production feature or persistence boundary changes.

## Consequences

Navigation height decreases on phones. Returning to Notes from the primary tab shows the library. The sample notebook, section, and page content is fixed. Month selection, task drafts, paper style, and editor previews remain session only. The existing design preference is still the sole persisted value.
