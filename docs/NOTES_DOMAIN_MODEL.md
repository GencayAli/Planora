# Notes domain model — Phase 3A proposal

**Status:** Phase 3A model; Phase 3B added platform-free record validators and an empty SQLite schema. No production Notes records or CRUD exist.  
**Date:** 2026-11-18

## Existing experience to preserve

All three designs render the shared `NotesFlow` and `NoteEditorFlow` under their own shell. The approved route is **Notebook library → Notebook sections → Section pages → Page preview → Editor**. Creation is contextual at the library, notebook, and section levels; a recent-page link opens its page. The editor offers Text, Pen, Eraser, Undo, and Tools; the latter reveals Highlighter, Redo, and paper backgrounds. Pen, Eraser, and Highlighter are selection previews, not durable ink. The Modern Minimal cards, Elegant Planner shelf, and Digital Workspace panel should keep their existing composition.

Today, `PrototypeApp` uses notebook and page titles as keys, static recent-page rows, and in-memory text histories. Duplicate titles, rename, and restart would make those keys unsafe. The production model will use IDs; prototype samples are **not** seed data and will not be copied into storage.

## Aggregate boundaries and records

```text
Notebook (id) 1 ── 0..n Section (id, notebookId)
Section (id)  1 ── 0..n Page    (id, sectionId)
Page (id) owns one typed-text document in Phase 3B.
```

| Entity   | Required fields                                                                              | Ownership and meaning                                                                   |
| -------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Notebook | `id`, `title`, `position`, `createdAtUtcMs`, `modifiedAtUtcMs`, `revision`, `deletedAtUtcMs` | Top-level container. Many notebooks may exist. No profile or account owner is proposed. |
| Section  | The common fields plus `notebookId`                                                          | Belongs to exactly one notebook. Many sections may exist per notebook.                  |
| Page     | The common fields plus `sectionId`, `contentText`                                            | Belongs to exactly one section. Many pages may exist per section. Empty text is valid.  |

IDs are securely generated UUIDv4 strings and never derived from titles or positions. Foreign keys establish the permanent parent relationship. Moving an item to another parent is outside the initial use cases; if later approved, it must be an explicit atomic command that preserves the ID. Titles are user-defined, may repeat even within one parent, and are preserved exactly as entered. Domain validation rejects an empty or whitespace-only title, NUL, invalid Unicode scalar sequences, and titles above 200 Unicode code points; it does not silently trim, case-fold, or rename a title. `contentText` stores the user's Unicode text and line breaks without automatic formatting. A content size limit is defined in [the editor strategy](NOTES_EDITOR_STRATEGY.md).

`position` is a nonnegative integer unique among active siblings, sorted ascending with ID as a defensive tie-break for corrupt data. It is not required to be gapless. A create appends after the current maximum active position. Reorder accepts a complete sibling ID list and writes a new 0-based sequence in one transaction. Position is presentation order, not identity. The repository must reject unsafe integer values and overflow.

All timestamps are UTC epoch milliseconds from an injected clock and must be safe integers. `createdAtUtcMs` never changes; `modifiedAtUtcMs` changes when that entity's title, content, position, or deletion marker changes. Child membership changes also advance the direct parent's modification time and revision. A page content edit does not rewrite its section or notebook merely to update a descendant count. Each entity starts at revision 1; every successful mutation increments it once. Recent pages sort active pages by page modification time, then ID, and exclude pages under deleted ancestors.

## Deletion and retention

Delete means **soft delete**, never physical removal in the initial release. Deleting a section marks that section and all its pages deleted in one transaction. Deleting a notebook marks its sections and pages too. Each row keeps its ID, title, content, parent ID, position, timestamps, and deletion marker for future user-controlled recovery and backup. Normal list/get operations exclude tombstones and descendants of tombstoned parents. A stale request returns a conflict; a request against a deleted item returns a deleted result. No automatic purge, cascade hard-delete, or age-based retention is proposed. Storage growth and a future Trash/restore policy remain open release decisions.

The delete UI must identify the affected descendants and require an explicit confirmation for a notebook or section. Soft deletion protects the stored bytes, but without a restore path the user still cannot recover them. Do not ship enabled subtree deletion until a reviewed Undo or Trash/restore flow is available; the repository delete contract can be tested with synthetic data before that UI gate.

Foreign keys can prevent orphaned hard-deleted rows, but they do not express whether a referenced parent is soft-deleted. The repository must preserve the active-ancestor invariant within each transaction and verify it on reads/imports. Restoring a subtree, moving items, and permanent purge need separate reviewed use cases and backup behavior.

## Invariants and boundaries

- Domain: validate UUID, title, Unicode text, safe timestamps, revision, position, parent ID shape, content byte limit, and deletion marker chronology; remain platform-free.
- Application: use repository, secure ID generator, and clock contracts; implement the use cases and classify errors without UI or SQLite imports.
- Infrastructure: map SQLite rows to validated domain values, use bound parameters and the one shared serialized data connection, and reject corrupt rows instead of silently repairing them.
- Presentation: the three existing designs call application-facing Notes state and use IDs for selection; it must not import infrastructure. Material design changes are not part of Phase 3A.

## Alternatives and open decisions

| Choice                                    | Recommendation and tradeoff                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Title uniqueness                          | Allow duplicates; IDs prevent ambiguous navigation. A uniqueness rule would surprise users and complicate restore.               |
| Explicit position vs alphabetical order   | Store position; it preserves deliberate organization across devices and backups. Reordering needs an atomic sibling transaction. |
| Physical cascade delete vs tombstones     | Use tombstones, including descendants, to protect against accidental loss. A later purge policy is required to bound storage.    |
| Page body in Page vs separate content row | Keep one text body on Page initially. Separate ink assets can be added later without changing typed text.                        |

Phase 3B approved indefinite tombstone retention, the 200-code-point title cap, and committed Page text without a draft journal. Exact Trash/restore UX, backup/export, whether paper background is per page or a display preference, large-text input behavior, and any stronger crash-recovery guarantee remain for later review. See [Phase 3B acceptance](PHASE3B_NOTES_SQLITE_ACCEPTANCE.md).
