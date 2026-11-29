# Tasks data design — Phase 4B foundation

**Status:** Shared SQLite schema version 3 implemented on 2026-11-20. Legacy import, repository commands, and UI integration remain deferred.

## Storage inventory

| Store                        | Role                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legacy `planora.db`          | Its existing `tasks` table has ID, Work/Personal profile, title, description, optional due day, priority, completion time, creation time, and deletion time. It has no revision, modification timestamp, or stored order. The old connection and data are unchanged. Historical rows may exist; no real records were inspected. |
| Shared `planora-calendar.db` | One lazy FIFO-coordinated feature connection under the root Web Lock. Version 1 created Calendar; version 2 added Notes; version 3 appends `tasks_items` and four indexes. The historical filename remains.                                                                                                                     |
| Settings                     | Design preference remains in the existing `expo-sqlite/kv-store` store, protected by the root Web Lock.                                                                                                                                                                                                                         |

## Version-3 table

`tasks_items` is a `STRICT` table with `id` as a stable text primary key, trimmed 1–200-codepoint `title`, exact default-empty `description` up to 1 MiB UTF-8, `profile_key` constrained to Work/Personal, nullable canonical `due_local_date`, priority 0/1/2, nullable completion and soft-deletion timestamps, nonnegative `sort_order`, creation and modification timestamps, and positive revision. Timestamp checks prevent modification, completion, or deletion before creation. The table does not require UUID-only IDs because future controlled legacy import must preserve opaque old IDs. Future new-ID generation is validated as UUIDv4 in the domain boundary.

SQLite uses `length(title)` for Unicode codepoint count, the same ECMAScript trim codepoint set for stored canonical title, and `length(CAST(description AS BLOB))` for UTF-8 byte size. Domain validation trims titles before write and rejects invalid Unicode or over-limit text; description content is preserved exactly. Date syntax and Gregorian day validity are checked at both boundaries. There is no total-task-count cap and no automatic purge.

| Index                            | Purpose                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| `idx_tasks_active_order`         | Active global `(sort_order, id)` ordering; equal values use ID as deterministic tie breaker. |
| `idx_tasks_active_profile_order` | Active Work/Personal filtering without a separate ordering sequence.                         |
| `idx_tasks_active_due`           | Active due-date reads.                                                                       |
| `idx_tasks_active_completed`     | Active completion-state reads.                                                               |

All four indexes exclude soft-deleted rows. They do not rewrite order on completion, reopening, or filter changes. Reordering is a future atomic repository command. Version 3 is appended transactionally after verified version 2. Startup verifies the combined catalog, exact Tasks definitions, integrity, and foreign keys; unknown newer versions fail closed. Calendar and Notes SQL definitions were not changed.

## Legacy preservation and future migration

Phase 4B neither opens nor imports `planora.db`. It is not deleted, reset, overwritten, or renamed. Soft-deleted legacy rows and non-UUID IDs remain there. Soft deletion in the new table retains tombstones indefinitely and is not a backup. Restore UI, backup, export, and permanent deletion are deferred by the 2026-11-20 decision.

A later controlled import must first prove safe source detection and read access under the root ownership boundary using synthetic disposable fixtures, including Expo Web's OPFS file limit. It must preflight every source row, including tombstones, against exact destination representation. Rows outside new-write text limits must not be truncated or silently omitted; they require an approved preservation or exception policy. Import should be restartable and idempotent, preserve source IDs and values, verify row counts and content fingerprints, and mark completion only after transactional target verification. The source file remains intact. Cross-file atomicity is unavailable; fail closed on uncertainty. Historical modification time is not recorded by the legacy schema and must not be presented as a factual last-edit time.

The source-access method, Web backup/export, exceptional-row policy, and import batching remain future gates. Android and iOS are **UNVERIFIED**. See [the acceptance report](PHASE4B_TASKS_SQLITE_ACCEPTANCE.md) and [domain model](TASKS_DOMAIN_MODEL.md).
