# Notes editor strategy — Phase 3A proposal

**Status:** Phase 3B approved committed Page text without a draft journal; the existing editor remains a disposable prototype.  
**Date:** 2026-11-18

## Typed text first

Use one plain Unicode text string per Page. Preserve text and line breaks exactly; do not turn typing into blocks, Markdown, HTML, or rich-text markup. Empty text is a valid saved page. Plain text matches the current multiline `TextInput`, is straightforward to export and diff, and keeps the first production editor independent of future handwriting. Rich text would add selection rules, format spans, paste sanitization, migration, and multi-platform rendering before any approved use case requires them.

The approved schema limit is **1 MiB of UTF-8 per page**. Reject a paste or edit that exceeds it with a clear message while preserving the prior saved content and the user's attempted draft for recovery; do not truncate. Validate well-formed Unicode and disallow NUL. Preserve intentional spaces, combining marks, and `\n` line breaks; no automatic spell correction, normalization, whitespace trimming, or title rewriting by the application. Measure large-text editing, memory, and accessibility on web and native before connecting an editor. Later search can index titles and text through a separately reviewed FTS5 migration, after checking tokenizer behavior and platform availability; full-text indexing is not needed for initial typed notes. [SQLite FTS5](https://www.sqlite.org/fts5.html).

## Autosave and visible state

The editor keeps an immediate in-memory draft and a separate last committed Page revision. A proposed 600 ms idle debounce, capped at 3 seconds during continuous typing, sends one write at a time. A new edit while a save is in flight is queued/coalesced and saved against the returned revision; it must not be discarded by a late response. Each content write is an atomic compare-and-swap by Page ID and expected revision through the shared connection. The UI says **Saved** only after the transaction resolves successfully. It otherwise says **Unsaved**, **Saving**, **Conflict**, or **Save failed**. These timings are design targets to validate under native and web input load, not a promise of zero loss.

On leaving the editor, switching pages or designs, or app backgrounding, request a flush and await its result where the platform permits. If a save fails, keep the draft visible and keep the user in the editor with Retry and Copy text actions; never silently navigate away or replace the draft. Browser unload or a process kill cannot reliably await an asynchronous SQLite write. After an interruption, reopen the last committed revision; any text typed since the last confirmed commit may be lost. The UI must communicate this limit. If the product requires recovery of every pending keystroke, a durable draft journal and its cleanup/replay semantics need their own reviewed design and migration before release.

The current Undo/Redo history is in React state and keyed by title/path. Production editor history should be keyed by Page ID, bounded in memory, and remain session-only unless a later review approves durable version history. Undo/Redo changes the draft and follows the same autosave path. It must not imply that deleted or overwritten committed versions can be restored. A normal soft-deleted page retains its last committed text for a future Trash flow.

## Concurrent edits and interruption recovery

The root Web Lock permits one active web storage owner at a time, but revision checks remain necessary for stale editor state, native multi-window behavior, reloads, and future imports. On a revision conflict, pause autosave, keep the local draft intact, load the latest committed page for comparison, and require an explicit user choice to copy or reconcile. Do not silently merge, overwrite, or retry against a new revision. Missing/deleted parents or pages also stop autosave and preserve the draft. Storage quota, unavailable database, or a failed transaction is a visible save failure, not a success. An uncertain commit result must be resolved by reading the Page ID and revision before a retry.

The future UI should expose save status to screen readers, preserve keyboard focus and selection while saving, allow multiline input and copy, meet touch target sizes, and respect reduced motion. These behaviors can be added inside the existing design shells without changing the approved Notebook → Section → Page → Editor navigation.

## Handwriting extension, separate from typed notes

A later versioned migration may add an ink asset table keyed to Page ID. Keep typed `contentText` on the Page and store strokes separately so a pen edit does not rewrite the text body. A candidate asset contains a format version, logical canvas width/height and units, page ID, asset/stroke order, tool, color, width, and an ordered stream of points in logical page coordinates. Each point may include x/y, pressure, tilt, and time where the device provides them. Rendering maps those coordinates to viewport pixels; zoom and orientation must not change stored geometry. Treat stylus and touch input as sources of the same logical stroke format, with explicit eraser semantics.

Store assets in bounded chunks or an attachment/blob strategy selected after testing size, write amplification, and backup portability on actual devices. Do not embed base64 stroke payloads in the Page text row, use screen pixels as permanent coordinates, or require ink support to open a typed page. Export/restore must include each ink asset, format version, dimensions, ordering, and integrity digest. Orphan checks and deletion/restore behavior must match the owning Page. The current paper patterns are display choices; whether to persist one per Page is an open decision. Pen, Eraser, and Highlighter remain nonfunctional previews until a separate renderer, stylus, coordinate, accessibility, and storage review authorizes them.

## Alternatives and open decisions

| Alternative                                  | Tradeoff and decision                                                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rich text or block editor now                | More expressive, but adds complex selection, serialization, migrations, and cross-platform parity. Defer.                                         |
| Save on every keystroke                      | Smaller unsaved window, but potentially heavy SQLite traffic and input lag. Test before considering.                                              |
| Debounced autosave only, no navigation guard | Simple, but can silently lose a draft. Reject.                                                                                                    |
| Durable draft journal                        | Stronger crash recovery, but requires another write path, reconciliation, retention, and restore rules. Gate if stronger guarantees are required. |

Phase 3B approved committed Page text in SQLite without a durable draft journal and the 1 MiB UTF-8 schema cap. When an editor is later connected, pending/failed saves must remain visible and must never silently discard the in-memory draft; uncommitted keystrokes cannot be described as durable. The debounce target, large-text editing performance, and input accessibility still need device validation. A draft journal would require a later reviewed migration. Backup/restore and browser eviction claims also need evidence before user-facing durability promises.
