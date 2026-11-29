# Notes SQLite and application data design — Phase 3A proposal

**Status:** Phase 3A proposal; Phase 3B implemented the version-2 schema with stronger SQL validation. The SQL below is a design sketch; the applied migration is in [`notes-schema.ts`](../src/features/notes/infrastructure/notes-schema.ts). No Notes repository or UI integration exists.  
**Date:** 2026-11-18

## Storage ownership and migration path

The existing Settings key-value database remains separate and unchanged. Calendar currently owns the `planora-calendar.db` file, a lazy one-connection FIFO coordinator, and schema version 1. Web startup already acquires the **root application Web Lock** before Settings and Calendar storage. Phase 3B should reuse that lock and the same physical feature-data connection and queue for Notes, even though the filename is historical. A new Notes database file or independent coordinator would increase Expo Web OPFS file pressure and recreate the cross-connection write risk found in Phase 2B.

Phase 3B extracted the existing Calendar connection/queue behind a neutral `src/storage` contract. Calendar and Notes feature modules do not import each other. Calendar's version-1 migration SQL remains **byte-for-byte immutable**. Sequential version 2 adds Notes tables to the same database. The shared runner verifies version 1 before upgrade and both schemas after version 2, while unknown newer versions and unexpected objects fail closed. See [ADR 0011](ADR/0011-notes-shared-data-connection-proposal.md) and [acceptance](PHASE3B_NOTES_SQLITE_ACCEPTANCE.md).

The following is the original proposed SQL shape, **not the exact applied migration**. Phase 3B added UUIDv4 shape, common blank-title, safe-integer, and UTF-8 connection checks. The installed Expo Web runtime passed `STRICT` and foreign-key verification; Android and iOS remain unverified. SQLite `STRICT` is available from 3.37.0 but does not replace domain validation. The shared connection enables and verifies `PRAGMA foreign_keys = ON` outside transactions. [SQLite STRICT tables](https://www.sqlite.org/stricttables.html), [foreign keys](https://www.sqlite.org/foreignkeys.html).

```sql
CREATE TABLE notes_notebooks (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  title TEXT NOT NULL CHECK (instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200),
  position INTEGER NOT NULL CHECK (position >= 0),
  created_at_utc_ms INTEGER NOT NULL,
  modified_at_utc_ms INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  deleted_at_utc_ms INTEGER,
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)
) STRICT;

CREATE TABLE notes_sections (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  notebook_id TEXT NOT NULL REFERENCES notes_notebooks(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  title TEXT NOT NULL CHECK (instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200),
  position INTEGER NOT NULL CHECK (position >= 0),
  created_at_utc_ms INTEGER NOT NULL,
  modified_at_utc_ms INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  deleted_at_utc_ms INTEGER,
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)
) STRICT;

CREATE TABLE notes_pages (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  section_id TEXT NOT NULL REFERENCES notes_sections(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  title TEXT NOT NULL CHECK (instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200),
  content_text TEXT NOT NULL DEFAULT ''
    CHECK (instr(content_text, char(0)) = 0 AND length(CAST(content_text AS BLOB)) <= 1048576),
  position INTEGER NOT NULL CHECK (position >= 0),
  created_at_utc_ms INTEGER NOT NULL,
  modified_at_utc_ms INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  deleted_at_utc_ms INTEGER,
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)
) STRICT;

CREATE UNIQUE INDEX idx_notes_notebooks_active_position
  ON notes_notebooks(position) WHERE deleted_at_utc_ms IS NULL;
CREATE UNIQUE INDEX idx_notes_sections_active_position
  ON notes_sections(notebook_id, position) WHERE deleted_at_utc_ms IS NULL;
CREATE UNIQUE INDEX idx_notes_pages_active_position
  ON notes_pages(section_id, position) WHERE deleted_at_utc_ms IS NULL;
CREATE INDEX idx_notes_pages_active_recent
  ON notes_pages(modified_at_utc_ms DESC, id) WHERE deleted_at_utc_ms IS NULL;
```

SQL checks are coarse: `length()` is not a complete user-visible title policy and stops at NUL, so the explicit NUL check is required. The BLOB cast measures bytes in the database encoding; verify that the existing database is UTF-8 before treating this SQL check as the proposed UTF-8 cap. The domain independently validates UUIDv4, Unicode scalar values, nonblank titles, UTF-8 byte length, safe integers, and ancestry. Bound values are required for every data query; static migration SQL is the only raw SQL string. Partial unique indexes constrain active sibling positions while allowing tombstones to retain their former position. [SQLite core functions](https://www.sqlite.org/lang_corefunc.html), [partial indexes](https://www.sqlite.org/partialindex.html), [encoding pragma](https://www.sqlite.org/pragma.html#pragma_encoding).

## Transactions, reads, and conflicts

Each create, rename, content save, delete, and reorder is one serialized transaction. Create checks its active parent and expected parent revision, generates one secure ID and one timestamp before the transaction, and appends at the next safe position. Rename/content edit/delete use `WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`, increment revision, and classify zero changed rows by reading missing/deleted/conflict inside the same transaction. Parent membership updates increment the direct parent's revision in that transaction. Soft-delete descendants before the parent, and never issue `DELETE` in the initial use cases. No `INSERT OR REPLACE` or silent last-write-wins update.

Reorder takes the complete current active sibling ID order and the requested permutation. Inside one transaction it verifies both membership and current order, then assigns unused temporary nonnegative positions before assigning 0-based final positions; this avoids immediate unique-index collisions. An intervening create/delete/reorder yields a conflict. Out-of-range positions or revision overflow fail visibly. List queries sort by position and ID and join ancestors to exclude tombstoned parent chains. `getPage` returns its current revision and content for editing; recent pages join active sections and notebooks. All read and export operations enter through the same coordinator. SQLite foreign keys cannot enforce soft-parent status; the application/repository must check it.

Recommended contract shape (names illustrative):

```ts
type WriteResult<T> = { kind: 'ok'; value: T } | { kind: 'missing' | 'deleted' | 'conflict' };
type NewNotebook = Omit<Notebook, 'position'>;
type NewSection = Omit<Section, 'position'>;
type NewPage = Omit<Page, 'position'>;

interface NotesRepository {
  listNotebooks(): Promise<Notebook[]>;
  listSections(notebookId: string): Promise<Section[]>;
  listPages(sectionId: string): Promise<PageSummary[]>;
  listRecentPages(limit: number): Promise<PageSummary[]>;
  getNotebook(id: string): Promise<Notebook | null>;
  getSection(id: string): Promise<Section | null>;
  getPage(id: string): Promise<Page | null>;
  createNotebook(value: NewNotebook): Promise<WriteResult<Notebook>>;
  createSection(value: NewSection, expectedNotebookRevision: number): Promise<WriteResult<Section>>;
  createPage(value: NewPage, expectedSectionRevision: number): Promise<WriteResult<Page>>;
  renameNotebook(
    id: string,
    expectedRevision: number,
    title: string,
  ): Promise<WriteResult<Notebook>>;
  renameSection(id: string, expectedRevision: number, title: string): Promise<WriteResult<Section>>;
  renamePage(id: string, expectedRevision: number, title: string): Promise<WriteResult<Page>>;
  savePageText(id: string, expectedRevision: number, text: string): Promise<WriteResult<Page>>;
  deleteNotebook(id: string, expectedRevision: number): Promise<WriteResult<void>>;
  deleteSection(id: string, expectedRevision: number): Promise<WriteResult<void>>;
  deletePage(id: string, expectedRevision: number): Promise<WriteResult<void>>;
  reorder(
    scope: SiblingScope,
    expectedIds: string[],
    orderedIds: string[],
  ): Promise<WriteResult<void>>;
}
```

The application exposes named use cases for each contract operation, validates inputs, obtains IDs and time from injected contracts, and returns typed outcomes: success, missing, deleted, conflict, validation error, storage unavailable, and quota/write failure. It does not mask uncertain commit outcomes with a blind retry. The presentation retains the user's draft on every unsuccessful save and offers reload/compare on conflicts. No Calendar or Settings feature import is needed.

## Migration safety and future backup

Version 2 should run DDL, catalog assertions, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, and `user_version = 2` as one serialized transaction; if any step fails, version 1 remains intact. An applied version must never be edited. Validate a synthetic version-1 database containing Calendar appointments, an empty database, a version-2 database, unknown future versions, and deliberate migration failure on actual Expo Web and native runtimes before connecting Notes UI. Explicitly test the existing Calendar repository after upgrade. SQLite foreign-key settings must be verified before transactions, because they are connection-specific. [SQLite PRAGMA reference](https://www.sqlite.org/pragma.html).

Future user-controlled export must capture Calendar and Notes from a consistent feature-data transaction, including Notes IDs, parent IDs, order, content, revisions, timestamps, and tombstones, with a format/schema version and integrity digest. Settings remains a separate database, so a combined backup cannot claim one cross-database atomic snapshot until a reviewed mechanism exists. Restore must validate the entire manifest, parent graph, limits, IDs, and collisions in isolated staging before promotion; partial restore and silent overwrite are unacceptable. No backup/restore code is proposed now. No automatic purge is proposed until retention, Trash, and backup recovery are reviewed. Browser quota/eviction and native database location remain release risks.
