# Calendar SQLite data design — Phase 2A final architecture

**Phase:** 2A design, now implemented only as the Phase 2B-2A SQLite foundation. The SQL below is version 1 of the Calendar migration in [`calendar-schema.ts`](../src/features/calendar/infrastructure/calendar-schema.ts). It is not connected to production Calendar UI or repository CRUD. See [acceptance](PHASE2B2A_SQLITE_FOUNDATION_ACCEPTANCE.md).

## Storage boundary

The first approved production feature schema would live in a Planora feature database, separate from the existing `expo-sqlite/kv-store` design preference. The Settings key `planora.settings.design.v1` and its adapter remain untouched. Calendar infrastructure would map rows to the [domain model](CALENDAR_DOMAIN_MODEL.md); no SQL enters domain, application, presentation, or `src/app`.

`work` and `personal` are constrained text values on an appointment row. There is no Profiles table in this proposal. `all` is never persisted; it selects the unfiltered read query. Adding custom profiles later would require a new reviewed schema and an explicit migration.

## Proposed first table

The initial migration uses a `STRICT` table to reject incorrect SQLite storage classes. SQLite introduced `STRICT` in 3.37.0. Synthetic Node SQLite testing passed; this exact migration remains unverified on Expo web, Android, and iOS. The domain and application still validate real dates, time zones, UUIDs, text normalization, and offset/instant agreement; SQL constraints are a second line of defense. [SQLite `STRICT` documentation](https://sqlite.org/stricttables.html), [CREATE TABLE constraints](https://www.sqlite.org/lang_createtable.html).

```sql
-- Approved as the initial Phase 2B-2A migration.
CREATE TABLE calendar_appointments (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  title TEXT NOT NULL
    CHECK (instr(title, char(0)) = 0 AND length(title) BETWEEN 1 AND 200),
  description TEXT
    CHECK (description IS NULL OR
      (instr(description, char(0)) = 0 AND length(description) <= 10000)),
  profile_key TEXT NOT NULL CHECK (profile_key IN ('work', 'personal')),
  time_zone_id TEXT NOT NULL CHECK (length(time_zone_id) BETWEEN 1 AND 128),

  start_local_date TEXT NOT NULL
    CHECK (start_local_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  start_local_time TEXT NOT NULL
    CHECK (start_local_time GLOB '[01][0-9]:[0-5][0-9]' OR
           start_local_time GLOB '2[0-3]:[0-5][0-9]'),
  start_offset_seconds INTEGER NOT NULL
    CHECK (start_offset_seconds BETWEEN -86400 AND 86400),
  start_utc_ms INTEGER NOT NULL,

  end_local_date TEXT NOT NULL
    CHECK (end_local_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  end_local_time TEXT NOT NULL
    CHECK (end_local_time GLOB '[01][0-9]:[0-5][0-9]' OR
           end_local_time GLOB '2[0-3]:[0-5][0-9]'),
  end_offset_seconds INTEGER NOT NULL
    CHECK (end_offset_seconds BETWEEN -86400 AND 86400),
  end_utc_ms INTEGER NOT NULL,

  created_at_utc_ms INTEGER NOT NULL,
  modified_at_utc_ms INTEGER NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  deleted_at_utc_ms INTEGER,

  CHECK (end_utc_ms > start_utc_ms),
  CHECK (modified_at_utc_ms >= created_at_utc_ms),
  CHECK (deleted_at_utc_ms IS NULL OR deleted_at_utc_ms >= created_at_utc_ms)
) STRICT;

CREATE INDEX idx_calendar_active_end_start
  ON calendar_appointments (end_utc_ms, start_utc_ms, id)
  WHERE deleted_at_utc_ms IS NULL;

CREATE INDEX idx_calendar_active_profile_end_start
  ON calendar_appointments (profile_key, end_utc_ms, start_utc_ms, id)
  WHERE deleted_at_utc_ms IS NULL;

CREATE INDEX idx_calendar_active_start
  ON calendar_appointments (start_utc_ms, id)
  WHERE deleted_at_utc_ms IS NULL;
```

`TEXT` holds fixed-format local components and identifiers; `INTEGER` holds signed Unix milliseconds, offset seconds, and revision. Fixed-width ISO date text sorts lexically, but its `GLOB` pattern does **not** prove Gregorian validity; the application resolver must do that. The release date range is deliberately not baked into the table. The time pattern rejects hours 24–29, which the earlier draft allowed. SQLite `CHECK` can pass a `NULL` result, so required fields also have `NOT NULL`. The ID primary key and three proposed indexes target lookup, overlapping-range reads, filtered reads, and upcoming-start order. Index choice and query plans require synthetic fixture measurements before approval. [SQLite constraints](https://www.sqlite.org/lang_createtable.html).

The table cannot implement the full Unicode normalization policy or prove that local fields, offset, zone, and instant agree. The domain write and import boundary is authoritative. It checks rule-independent endpoint arithmetic for saved records and current zone-rule agreement for newly entered or explicitly changed times; a later zone-rule change must not make a saved row unloadable. SQL catches simple corruption: storage class, missing values, shape, range, and NUL. `length()` stops at the first NUL, and SQLite's default `trim()` removes only ASCII space; the proposal therefore checks for NUL and no longer treats SQL `trim()` as title validation. `STRICT` can still losslessly coerce a value to a declared type; it is not a substitute for bound-value validation. SQLite's 64-bit integers can exceed JavaScript's safe-integer range, so the mapper must reject unsafe values on read and guard revision increments on write. The migration passed synthetic Node SQLite tests; actual Expo web and native runtime execution remains unverified. [SQLite functions](https://sqlite.org/lang_corefunc.html), [SQLite NUL behavior](https://www2.sqlite.org/nulinstr.html), [SQLite `STRICT`](https://sqlite.org/stricttables.html).

## Query and repository mapping

The application contract is in [Calendar domain model](CALENDAR_DOMAIN_MODEL.md). Day, Week, Month, and Year queries use a zone-aware half-open UTC interval from the [time strategy](CALENDAR_TIME_STRATEGY.md):

```sql
-- All profiles. The filtered form adds: AND profile_key = ?
SELECT ... FROM calendar_appointments
WHERE deleted_at_utc_ms IS NULL
  AND start_utc_ms < ?     -- range end, exclusive
  AND end_utc_ms > ?       -- range start, inclusive
ORDER BY start_utc_ms, id;
```

Use two query shapes, one without a profile condition for All and one with `profile_key = ?` for Work or Personal. Filtering is read-only and never rewrites profile associations. Every value is bound as a parameter. Trusted static migration SQL is the only proposed use of raw `execAsync` text.

`create` uses a plain `INSERT`; duplicate IDs fail rather than replacing a row. `update` uses `WHERE id = ? AND revision = ? AND deleted_at_utc_ms IS NULL`, increments `revision`, and checks that exactly one row changed. Zero changed rows trigger a read **inside the same transaction** to classify missing, already deleted, or stale revision. `markDeleted` uses the same revision guard, sets `deleted_at_utc_ms` and `modified_at_utc_ms`, and excludes the row from normal reads. A stale revision returns a conflict to the use case and UI for reload and intentional retry; there is no silent merge or overwrite. No `INSERT OR REPLACE`, implicit cascade, automatic purge, or background profile rewrite is proposed. A permanent purge requires a later explicit retention and backup decision.

## Atomic writes and cross-platform transactions

One appointment command is one atomic transaction: validate and resolve before opening it, execute the bound `INSERT`/`UPDATE`, inspect the affected-row result, then commit or roll back. Infrastructure must route **all** reads, writes, migrations, and exports on its connection through one serialized access path, since Expo's cross-platform `withTransactionAsync` is documented as nonexclusive and can include queries issued outside its callback. An in-process queue cannot serialize another process, browser tab, or uncoordinated connection. Busy/locked errors need a bounded, idempotence-aware retry or a visible failure, never an unbounded spin. A retry must not regenerate an ID or reapply a command after an uncertain commit without checking its outcome. Native `withExclusiveTransactionAsync` is not supported on web and is **not** the common foundation. [Expo SQLite API](https://docs.expo.dev/versions/latest/sdk/sqlite/), [SQLite transactions](https://www.sqlite.org/lang_transaction.html).

The [Phase 2B-1A investigation](PHASE2B1A_TRANSACTION_INVESTIGATION.md) verified that the installed web OPFS VFS does not enforce cross-connection write locks: two physical Expo connections both accepted a stale revision update, and one reported success was lost after restart. Therefore a revision predicate and assumed SQLite locking are **insufficient on web** when independent connections can write. The [Phase 2B-1C ownership gate](PHASE2B1C_STORAGE_OWNERSHIP_ACCEPTANCE.md) now protects Settings startup, and Phase 2B-2A adds a single-handle Calendar FIFO coordinator. Actual Expo Calendar migration and native transaction behavior remain unverified; repository writes are still deferred.

Enable and verify `PRAGMA foreign_keys = ON` outside transactions on each applicable connection once foreign keys exist. The first Calendar table has none, but future link tables may. Expo's exclusive transaction may use a new connection, so connection settings cannot be assumed to carry over. Do not rely on SQLite's default foreign-key setting. [SQLite foreign keys](https://sqlite.org/foreignkeys.html), [Expo SQLite API](https://docs.expo.dev/versions/latest/sdk/sqlite/).

## Schema versioning and migration safety

The Calendar **feature database** uses `PRAGMA user_version` as its app-controlled schema version. It is independent of the existing Settings key-value database. Its initializer inspects both `user_version` and the schema catalog. Version 0 with unexpected objects, or any unknown newer version, fails closed without creating or altering tables. SQLite does not manage `user_version` for the app. [SQLite PRAGMA reference](https://www.sqlite.org/pragma.html).

Migrations are append-only and sequential. Never edit an applied migration. Each version runs schema changes, any data transform, integrity assertions, and its `user_version` increment in one serialized transaction. A failure before commit rolls back that version. Verify row counts, `PRAGMA integrity_check`, and `PRAGMA foreign_key_check` as appropriate; integrity check alone does not detect foreign-key errors. For a committed migration that later proves wrong, prefer a forward corrective migration. Restore a verified pre-migration backup only through an explicit user-controlled recovery path, since restoring may discard writes made after that backup. Destructive transformations require a tested backup/export path and synthetic old-version fixtures before release. The exact native/web file and transaction APIs are still a gate. [SQLite PRAGMA reference](https://www.sqlite.org/pragma.html).

## Preservation, deletion, backup, and export

The proposed deletion marker preserves a deleted appointment until a separate, user-controlled purge policy is reviewed. Ordinary list queries omit it; a future export/restore process can include it. No automatic retention timeout is approved. This minimizes accidental loss but creates a privacy and storage-retention decision before shipping.

A future user-controlled backup/export must be transaction-consistent and include IDs, profile keys, both local endpoints, zone, offsets, UTC instants, timestamps, revision, and deletion markers. A versioned export needs a format version, source schema version, integrity digest, and documented import conflict policy. A checksum detects accidental damage; it is not an authenticity proof. A live database file must not simply be copied while writes are active; use a verified SQLite backup API or transaction-consistent logical export supported by the runtime. Import must validate the entire input through the same domain and time consistency rules, including endpoint arithmetic, and reject unsupported versions and ID collisions unless the user explicitly selects a reviewed merge policy. Current zone-rule agreement is required for newly created or deliberately retimed appointments, but not for faithful restoration of an older valid snapshot; unresolved rule differences must be surfaced while preserving its instant and original local fields. Import must avoid partial visible changes. Restore should stage and validate an isolated copy before promotion, with the previous data preserved until success. The feasible atomic promotion mechanism on native and web is **unresolved**. Calendar restore must not silently overwrite the existing Settings preference database. Backup/export and restore/import need synthetic round-trip, corruption, interruption, rule-change, and rollback tests on native and web before any data-bearing feature ships. [SQLite online backup API](https://sqlite.org/c3ref/backup_finish.html).

The PWA service worker continues to cache app assets only; it must not cache appointment rows. This proposal adds no cloud synchronization or user accounts. Local SQLite supports offline writes but does not by itself guarantee durable web storage. Browser quota, eviction, private browsing, multi-tab behavior, and platform database location remain validation risks before release; the UI must not promise backup protection that has not been tested.
