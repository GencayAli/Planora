# ADR 0004: Contextual interactions in the Phase 1B prototype

**Status:** Implemented for prototype review; product acceptance pending.  
**Date:** 2026-11-15

## Context

Phase 1B requires simple direct interaction with dates, notes, and task rows across all three visual directions. The earlier prototype showed separate creation controls and visual only editing previews.

## Decision

- A selected calendar date owns its agenda and its single contextual appointment entry. The entry opens an inline editor with title, date, start, end, optional details, and cancel. There is no permanent calendar add control.
- Notes creation follows the current hierarchy level: notebook at the library, section inside a notebook, page inside a section. Opening a notebook never creates or opens a page. The page preview leads to the editor.
- The editor shows Text, Pen, Eraser, Undo, and one Tools menu. Highlighter, Redo, and paper background choices are inside the menu. Text and undo history are temporary per page. Pen and eraser are selection previews only.
- Tasks use an inline entry after today's list. The checkbox changes completion, while the title opens an inline title editor. Advanced fields are absent from this phase.
- All new prototype records and changes stay in React state under `src/prototype/`. The existing design preference remains the sole persistent value.

## Consequences

The three designs retain their navigation shells, calendars, type, and layout identity while sharing interaction rules. A prototype refresh discards appointments, note changes, and task changes. Production data models, SQLite feature tables, migrations, and CRUD are deferred to later approved phases.
