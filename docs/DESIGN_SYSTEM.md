# Phase 1 design system

The three stable design IDs select presentation compositions over the same synthetic sample content. The only saved value is the existing design preference. Core palette and minimum control tokens live in [`src/prototype/tokens.ts`](../src/prototype/tokens.ts); screen composition stays in the three design components.

| Design            | Type and hierarchy                                                    | Navigation                                                    | Calendar                                            | Notes and tasks                                                                   |
| ----------------- | --------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------- |
| Modern Minimal    | System sans, large direct headings, generous whitespace, green accent | Bottom tabs on phone; slim icon rail on desktop               | Open month grid, event dots, agenda underneath      | Color coded notebook tiles, broad writing canvas, plain checkbox list             |
| Elegant Planner   | Georgia editorial headings, fine rules, warm paper and burgundy       | Single row contents strip on phone; booklike rail from tablet | Folio cells, slim event bars, dated agenda          | Numbered notebook shelf, paper page, dated daily checklist                        |
| Digital Workspace | Compact system sans, navy and blue, dense hierarchy                   | Single row workspace navigation on phone; sidebar from tablet | Structured grid, numeric event counts, agenda panel | Notebook and recent page modules, editor tree on desktop, operational task panels |

## Shared rules

- Content precedes optional context. Each screen has one main purpose and its own composition.
- The five primary destinations are Today, Calendar, Notes, Tasks, and Settings. Note editing belongs to the Notes → Notebook → Section → Page → Editor sample flow.
- Navigation, month and date selection, task editing, and editor tool selection have the same meaning in every design.
- Interactive prototype state lives in `src/prototype/`. The editor sample can be typed into but is discarded when the view remounts. Pen, Highlighter, Eraser, Undo, Redo, and autosave remain previews.
- Primary text uses a dark ink on a light surface. Muted copy supports context; it does not carry the only essential meaning.
- Main calendar cells and editor tools use at least the shared 44 px minimum target token. Navigation and task rows exceed that minimum.
- No animation is required for any interaction, so reduced motion does not remove information.

## Responsive composition

At 360 and 390 px, all five navigation destinations are visible on one row. Modern Minimal keeps a bottom bar. Elegant Planner and Digital Workspace use compact top rows. At 768 px, Planner and Workspace shift to left rails; Minimal retains its bottom bar until the 1100 px breakpoint, where it uses a slim rail. At 1440 px, Workspace uses side by side modules and an editor tree; Minimal keeps a centered reading width; Planner retains a folio column and rail.

The [Phase 1 refinement review](PHASE1_REFINEMENT_REVIEW.md) contains the updated gallery, test evidence, accessibility findings, and known limits. Visual acceptance remains pending review.
