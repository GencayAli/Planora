# Tasks domain model — Phase 4B foundation

**Status:** The Phase 4A proposal was amended and approved for the SQLite foundation on 2026-11-20. Repository commands and UI integration remain future work.

## Task record

| Field              | Approved meaning                                                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | Stable opaque ID in storage. New Tasks must receive lowercase UUIDv4 IDs. Future legacy imports preserve old non-UUID IDs exactly; a table-level UUID-only check would prevent that.                                    |
| `title`            | Required. Trim before validation and storage, then require 1–200 Unicode codepoints. Reject NUL or invalid Unicode explicitly; do not truncate.                                                                         |
| `description`      | Optional plain text represented as `''` when absent. Preserve the entered content exactly, up to 1 MiB of UTF-8 bytes. Reject invalid Unicode and oversize text; do not trim or truncate.                               |
| `owner`            | `work` or `personal`; `all` is a read filter only.                                                                                                                                                                      |
| `dueLocalDate`     | Optional canonical Gregorian `YYYY-MM-DD` date, without time zone or reminder.                                                                                                                                          |
| `priority`         | Existing `0` normal, `1` medium, `2` high values are retained for future legacy compatibility.                                                                                                                          |
| `completedAtUtcMs` | `null` means open; a timestamp means completed. Reopening clears it.                                                                                                                                                    |
| `sortOrder`        | One persistent ordering domain across owners, completion states, and filters. Completion, reopening, and filtering do not change it. Equal values are ordered by stable ID. No separate sequence per profile or status. |
| `createdAtUtcMs`   | Valid nonnegative UTC millisecond timestamp, immutable after creation.                                                                                                                                                  |
| `modifiedAtUtcMs`  | Valid timestamp no earlier than creation. Future mutations advance it monotonically. Historic legacy edit times are not available.                                                                                      |
| `revision`         | Positive integer starting at 1. Future writes compare the expected revision and advance it on change.                                                                                                                   |
| `deletedAtUtcMs`   | Nullable soft-deletion time. Tombstones are retained indefinitely, excluded from normal queries, and never purged automatically.                                                                                        |

The domain is platform-free. The new validation helpers normalize titles with JavaScript `trim()`, count Unicode codepoints for title length, and count UTF-8 bytes for descriptions. The SQLite table checks the same title length and trim character set and uses `length(CAST(description AS BLOB))` for the byte limit. There is no arbitrary limit on total Task count. An index on `(sort_order, id)` supplies deterministic order without requiring unique `sortOrder` values.

No Tasks repository CRUD, restore UI, backup/export, permanent deletion, reminders, recurrence, accounts, or cloud synchronization is implemented in Phase 4B. Soft deletion is not a backup.

## Future legacy import and UI decisions

The Phase 4B schema does **not** read or import `planora.db`. A later controlled import must preserve IDs, field values, and tombstones or stop for review; it must not silently coerce older titles or descriptions that exceed the approved new-write limits. The historical source remains intact. How to represent a legacy modification time, how to handle exceptional legacy rows, and owner selection from the All view remain open for later review. The three-design prototype's `Low` priority label has no direct stored legacy equivalent; no prototype sample is migrated.

See [data design](TASKS_DATA_DESIGN.md), [application contracts](TASKS_APPLICATION_CONTRACTS.md), and [Phase 4B acceptance](PHASE4B_TASKS_SQLITE_ACCEPTANCE.md).
