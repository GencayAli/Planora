# ADR 0009: Calendar repository and web time resolution

**Status:** Accepted for Phase 2B-2B web verification, 2026-11-17.

The Calendar application owns platform-free repository, ID, clock, and time-zone resolver contracts. Infrastructure implements those contracts with the existing single Calendar SQLite coordinator and web `Intl` zone data. No production screen composes them yet.

New or explicitly changed local endpoints resolve to possible instants under current IANA rules. A gap is invalid, and a repeated wall time needs an explicit earlier/later choice. Saved endpoint snapshots are validated arithmetically without current-rule re-resolution. This preserves records when IANA rules change. Native resolver parity is unverified and blocks native compatibility claims.

SQLite commands use bound values and the existing serialized connection. Each write runs in a transaction; update and delete guard both ID and expected revision and classify missing/deleted/conflict results. `create` uses a plain insert, and delete only sets a marker. The application exposes Work, Personal, and All query filters; All never becomes stored data. Calendar-view local date boundary resolution remains a separate reviewed task.

This decision keeps the root Web Lock ownership gate and Settings persistence unchanged. The temporary Expo Web repository probe passed first open, reload, and restart in a disposable profile, then was removed. Android/iOS and backup/restore remain unverified.
