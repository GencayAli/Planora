# Phase 6B — backup export foundation gate

**Status:** Historical Phase 6B implementation stop, followed by a 2026-11-21 **design resolution only**. Phase 6B export is still **not implemented or accepted**. Android and iOS remain **UNVERIFIED**.

## Decision resolution update

The user provisionally approved a lossless v1 row contract, canonical JSON with SHA-256, a 50 MiB initial size ceiling, a coordinated Settings write barrier, and a Notes flush handshake. [PHASE6B_DECISION_RESOLUTION.md](PHASE6B_DECISION_RESOLUTION.md) checks these against the actual schema and controllers. [BACKUP_FORMAT_DESIGN.md](BACKUP_FORMAT_DESIGN.md) now enumerates all 53 stored columns across five tables, fixes exact wire key order and decimal string integers, and gives two synthetic SHA-256 vectors. Calendar's schema-valid signed 64 bit integers require `CAST(... AS TEXT)` before JS mapping; the former safe-JSON-number sketch was insufficient for a lossless contract.

The app-wide gate, raw Settings read, and registered Notes flush handshake are specified but do not exist in code. The installed Expo Web runtime has **not** been measured with a 50 MiB SQLite snapshot and encoder. The size ceiling therefore remains provisional; it is not a memory guarantee. No 50 MiB export safety claim or Phase 6B implementation acceptance is made. The next gate is a synthetic, disposable installed-Web memory/transaction test with a defined target budget, followed by export implementation and its own acceptance checks. This update does not authorize restore or Phase 6C.

| Current item                                 | Result                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Exact field contract and canonicalization    | **DESIGNED**; runtime byte/row proof pending.                                            |
| 50 MiB memory feasibility                    | **UNVERIFIED / IMPLEMENTATION GATE**; no lower cap is asserted without failure evidence. |
| Settings barrier and Notes flush             | **DESIGNED**; no application code changed or runtime proof yet.                          |
| Export, offline/restart/two-tab export tests | **NOT IMPLEMENTED / UNVERIFIED**.                                                        |
| `npm run check`, `npm run build:web`         | **PASS** for this documentation-only resolution; they do not test export.                |
| Android and iOS                              | **UNVERIFIED**.                                                                          |

## Historical design gate (before this resolution)

The initial Phase 6B request required stopping before implementation when a Phase 6A decision remained unresolved. The following table records that earlier gate. It is retained for traceability and is superseded for design detail by the linked resolution.

## Design gate result

| Required item                     | Phase 6A state                                                                                                                                                                                                                                    | Gate result                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Format identifier and version     | `planora-backup`, format v1 are proposed in `BACKUP_FORMAT_DESIGN.md`.                                                                                                                                                                            | Specified for a proposed v1.                                                                                                                |
| Data structure and field coverage | Five named datasets, Settings object, counts, and digest envelope are sketched. The document says each row maps all stored columns to _explicit stable field names_, but does not enumerate those final names and nullability in the v1 contract. | **Open:** exact interoperable row contract and unknown-field rule need approval.                                                            |
| Schema compatibility metadata     | `sourceSchemaVersion: 3` is proposed. Phase 6A says this is informational and future versions need reviewed upgrade rules.                                                                                                                        | Sufficient for a version-3-only export foundation if that scope is approved; future schema behavior remains open.                           |
| Timestamp representation          | Integer UTC milliseconds for creation, modification, deletion, Calendar instants, and backup creation; Calendar local dates/times and offsets are preserved separately. JSON safe integers required.                                              | Specified.                                                                                                                                  |
| Integrity strategy                | SHA-256 over canonical UTF-8 envelope without `digest`; accidental corruption only, not authenticity or confidentiality.                                                                                                                          | **Open:** canonical bytes and golden vectors are expressly deferred to Phase 6B. A digest cannot be implemented interoperably without them. |
| Settings representation           | An explicit `present` flag and nullable `value` preserve absence versus stored default.                                                                                                                                                           | Shape proposed; a raw presence-aware read and write freeze are not in the current Settings contract.                                        |
| Deterministic serialization       | Phase 6A explicitly leaves key order, array order, Unicode encoding, number serialization, and golden vectors undecided.                                                                                                                          | **BLOCKER:** no approved deterministic algorithm.                                                                                           |
| Backup size and memory limits     | Phase 6A explicitly leaves file, row, text, streaming, and memory limits open pending platform measurement.                                                                                                                                       | **BLOCKER:** no safe bound or behavior for oversized export is approved.                                                                    |

## Consistency blockers

The current feature coordinator offers one lazy connection and FIFO. It does not expose an app-wide mutation barrier. Settings writes use a separate `expo-sqlite/kv-store` adapter and can occur independently of a feature transaction. The root Web Lock protects **between tabs**, not concurrent operations inside the owning tab. Capturing Settings before or after the five-table read can produce a mixed-time backup unless Settings writes are frozen with feature writes. Phase 6A approves the _principle_ of a barrier, but not the interface, acquisition order, or failure behavior when an in-flight Settings write is present. The Phase 6B request requires the approved consistent strategy and prohibits changing Settings behavior.

The Notes editor has in-memory `unsaved`, `saving`, `failed`, and `conflict` states and a private `flush` callback. No export-facing contract currently lets a backup operation enumerate active editors, request a flush, and prove that every draft reached a committed revision. Reading SQLite alone can silently omit a pending edit. Phase 6A requires a safe flush or explicit failure, but the handshake and lifecycle behavior are not specified. A headless foundation could conservatively reject when it cannot prove no pending edit; it cannot report a complete application backup while an unobserved draft exists.

The installed Expo Web SQLite runtime and Web Lock were previously exercised with synthetic data, but no export operation, large payload, or cross-store freeze has been verified. The observed finite OPFS VFS pool also rules out casually adding temporary database files. These are validation gates, not evidence that the missing contracts are safe.

## Decisions needed before implementation

1. Approve the exact v1 row field names, types, nullable fields, dataset order, handling of unknown fields, and whether export is strictly limited to feature schema v3.
2. Approve a canonical JSON serialization algorithm and at least two golden byte/digest vectors, including Unicode, nulls, and deleted rows.
3. Approve a bounded export policy: maximum encoded bytes and records, memory/streaming approach, and an explicit failure result when actual committed data exceeds the limit. This must never truncate Notes or omit tombstones.
4. Approve an app-wide write barrier covering the feature FIFO and Settings selection, including in-flight operations and ownership loss, plus a Notes editor flush/status handshake. Specify whether a foundation invoked without an attached editor must fail closed or is allowed only after an independently verified clean-editor condition.
5. Confirm that Phase 6B may create a plaintext **foundation artifact** with no production UI or external file handoff. The security review leaves the policy for exposing plaintext Notes in a user-facing export open; no encryption is authorized in this phase.

## Files and verification

This phase added only this gate report and a roadmap status entry. No `src/` file, schema, UI, backup encoder, restore code, or legacy data was changed. No user records or browser stores were inspected. Export-specific tests, offline export, reload/restart, and two-tab export handoff were **not run** because the design gate stopped implementation.

The unchanged application baseline passed `npm run check` (typecheck, lint/Prettier, boundaries on 75 source files, 13 Jest suites and 65 tests) and `npm run build:web` (seven normal static routes and offline shell). These passes do not imply export acceptance.

The documentation-only decision resolution reran both commands with the same results: **PASS**, 13 suites / 65 tests, 75 source files within boundaries, and seven exported static routes. The two format vectors were additionally verified against SHA-256 computed from their literal UTF-8 code-block payloads. No installed Web 50 MiB memory test was run.

| Requested area                                                                     | Result           | Reason                                                                                  |
| ---------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| Export format, snapshot, Settings, Notes flush, integrity                          | **BLOCKED**      | Implementation-critical contracts above remain open.                                    |
| Synthetic coverage, deterministic output, corruption, concurrency, failed snapshot | **UNVERIFIED**   | No export code exists.                                                                  |
| Installed Expo Web offline export, reload, restart, handoff                        | **UNVERIFIED**   | No export code exists; existing app persistence tests do not establish export behavior. |
| Android and iOS                                                                    | **UNVERIFIED**   | No platform run and none is claimed.                                                    |
| Restore                                                                            | **NOT IN SCOPE** | The Phase 6B request excludes it.                                                       |

At the time of this earlier gate, the key risk was false completeness: a file could be internally well formed while missing a pending Notes draft or reflecting Settings from a different instant. The linked decision resolution now specifies a protocol, but its implementation and runtime verification remain outstanding. No Phase 6C work is authorized by this report.
