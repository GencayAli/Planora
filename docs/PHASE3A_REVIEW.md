# Phase 3A Notes domain and data review

**Date:** 2026-11-18  
**Status:** Design documentation complete; Phase 3B requires explicit approval.

## Scope and evidence

Reviewed the shared Notes flow in `src/prototype/Phase1BViews.tsx`, its state and sample data in `PrototypeApp.tsx` and `data.ts`, the three design wrappers and Phase 1B Notes/editor captures, plus Calendar schema/coordinator and root web storage ownership. No archived project or real user records were used. This phase changed documentation only; production Notes UI, SQLite migrations, repository CRUD, Calendar, and Settings were not changed.

The approved path remains Notebook → Section → Page → Editor. Library cards/shelf/panel, recent-page shortcuts, contextual creation, page preview, and existing editor tools remain the presentation starting point. Prototype title/path keys and static recent rows are unsuitable as persistent IDs; production data will use UUIDs and queries rather than migrate sample records.

## Proposed architecture

| Layer                           | Phase 3B responsibility                                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/notes/domain`         | Platform-free Notebook, Section, Page entities and validation, soft-delete and ordering rules.                                               |
| `features/notes/application`    | Named create/rename/delete/list/get/reorder/content use cases; repository, ID, and clock contracts; typed outcomes.                          |
| `features/notes/infrastructure` | SQLite mapper/repository using the neutral shared feature-data coordinator and a version-2 migration. No independent Web Lock or connection. |
| `features/notes/presentation`   | Shared Notes controller for all three existing design compositions; save status, conflicts, and draft retention.                             |
| `src/app` and `src/storage`     | Dependency composition; root web ownership gate; neutral one-connection FIFO shared by Calendar and Notes. Settings stays separate.          |

The detailed proposals are [domain model](NOTES_DOMAIN_MODEL.md), [SQLite/data design](NOTES_DATA_DESIGN.md), [editor strategy](NOTES_EDITOR_STRATEGY.md), and [ADR 0011](ADR/0011-notes-shared-data-connection-proposal.md). All SQL and TypeScript interfaces in those documents are sketches, not deployed code.

## Recommended implementation order after approval

1. Resolve the open decisions below and prove the shared connection refactor on synthetic version-1 Calendar fixtures. Preserve Calendar records and behavior; verify version-2 upgrade and rollback on Expo Web, Android, and iOS.
2. Implement and test platform-free Notes records, validation, ID/time contracts, and repository outcomes with synthetic data. Add the reviewed append-only migration and repository through the existing serialized connection.
3. Implement use cases and revision-guarded transactions for hierarchy creation, rename, subtree soft deletion, list/get/recent, and ordering. Test conflicts, interruption, foreign keys, tombstones, and Calendar regression.
4. Connect the existing three Notes designs to one application controller by ID, with typed text editing, bounded in-memory undo, visible autosave state, draft retention, and conflict handling. Verify mobile/tablet/desktop, keyboard, screen reader, and reduced-motion behavior.
5. Complete user-controlled backup/restore feasibility and retention review before making durability or recovery claims. Handwriting remains a later independent phase.

## Alternatives and tradeoffs

Plain text is recommended for initial pages; rich text and blocks add cross-platform editor complexity. A shared feature-data connection avoids the known web file/connection risks; a separate Notes DB would require a new storage feasibility gate. Active-sibling positions support user ordering; title sorting cannot preserve intentional order. Soft-deleted subtrees prevent immediate permanent loss but retain data indefinitely until a reviewed Trash/purge policy exists. Debounced autosave balances write frequency and responsiveness but has an interruption window; the UI must show the last confirmed save.

## Open decisions and acceptance risks

- **Autosave guarantee:** Is the proposed bounded, visible unsaved window acceptable, or must Phase 3B include a durable draft journal? Browser unload cannot guarantee an asynchronous flush.
- **Recovery and retention:** Define confirmation and Undo/Trash/restore behavior for a deleted parent subtree, permanent purge policy, and backup prerequisite. Do not ship enabled subtree deletion without a recovery path; no automatic purge is proposed now.
- **Data limits and input:** Validate title and 1 MiB page limits, Unicode and large-text performance, keyboard behavior, and copy/retry paths on web and native.
- **Shared migration:** Version-1 Calendar catalog verification currently rejects newer versions; the version-2 runner must preserve existing files, reject unknown schemas, and prove rollback. Confirm `STRICT`, foreign keys, and transaction behavior on each installed runtime.
- **Backup:** Browser quota/eviction, native database location, consistent export across the shared data DB and separate Settings DB, restore staging, and collision policy remain unverified.
- **Future ink:** Logical coordinate format, stylus support, asset layout/limits, paper preference, and accessibility need a separate review. Basic typed notes do not depend on them.

**Stop point:** Phase 3A ends with these documents. No Notes persistence or production UI work starts until explicit Phase 3B approval.
