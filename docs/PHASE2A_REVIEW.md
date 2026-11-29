# Phase 2A Calendar architecture review

**Date:** 2026-11-16  
**Status:** Final architecture documentation reviewed; critical native/web gates remain. Explicit approval is required before Phase 2B. No production Calendar feature, table, or migration was implemented.

## Deliverables

| Document                                                | Purpose                                                                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [Calendar domain model](CALENDAR_DOMAIN_MODEL.md)       | Entity, validation, Work/Personal ownership, repository contracts, clean boundaries, future extension seams |
| [Calendar time strategy](CALENDAR_TIME_STRATEGY.md)     | Local dates and times, IANA zones, DST, crossing midnight, device-zone changes, and rule-change policy      |
| [Calendar data design](CALENDAR_DATA_DESIGN.md)         | Proposed SQLite table, types, indexes, constraints, transactions, versioning, deletion, backup, and export  |
| [ADR 0005](ADR/0005-phase2a-calendar-model-proposal.md) | Material design choice and alternatives                                                                     |
| [Final decisions](PHASE2A_FINAL_DECISIONS.md)           | Accepted product rules, amendments, open gates, Phase 2B tests, and readiness assessment                    |

## Proposed decisions

1. A timed Appointment has a CSPRNG-generated UUIDv4 identity, normalized title, optional description, one `work` or `personal` profile key, start/end zoned endpoints, UTC creation/modification timestamps, revision, and an optional deletion marker. All is a read filter, never a stored profile.
2. Each endpoint keeps the entered local date/time, named IANA zone through the appointment, chosen offset, and resolved UTC instant. Saved endpoints must satisfy zone-independent local/offset/instant arithmetic. Newly entered or explicitly changed times must also match current IANA rules. The domain is platform free; an application time-resolver contract handles zone rules through infrastructure.
3. Skipped local times are rejected. Repeated local times require an earlier/later choice. An appointment may cross midnight; only the UTC instant order determines positive duration. A device-zone change changes the view, not the record.
4. The proposed SQLite table belongs to a future feature database and leaves the existing Settings key-value preference untouched. Active Day/Week/Month/Year queries use half-open interval overlap and optional profile predicates. Writes use bound values, revision guards, and a serialized transaction path.
5. Deletion is explicit and marks a record rather than immediately purging it. A stale edit returns a conflict for deliberate reload/retry. No automatic purge, cloud sync, user accounts, reminders, recurrence, all-day events, or task integration is part of Phase 2A.
6. The date selection reveals the agenda and a contextual appointment entry, without a permanent floating add button. The presentation may suggest a 60-minute duration; the domain does not enforce it.

## Risks and decisions required before schema approval

| Topic                 | Proposed direction                                                                                                          | Approval or evidence still needed                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Supported dates       | 1970-01-01 through 2100-12-31 proposed as an initial release limit                                                          | Confirm product range; it is not a permanent SQLite constraint                                                                              |
| Time-zone resolver    | Named IANA zones, explicit gap/overlap results                                                                              | Choose and test one cross-platform implementation and rule source, including midnight transitions, skipped/repeated dates, and rule changes |
| Rule changes          | Preserve saved instant, wall time, and zone even if current rules differ or the ID becomes unrecognized; surface a conflict | Decide how a user later resolves future appointments before reminders exist; test faithful export/import across rule updates                |
| Calendar viewing zone | Current device zone by default; details show original appointment zone                                                      | Confirm travel behavior and whether a separate viewing-zone preference is needed later                                                      |
| Deletion retention    | Marker with no automatic purge                                                                                              | Agree on trash visibility, manual restore/purge, privacy, and export policy before shipping                                                 |
| SQLite `STRICT`       | Use only if every bundled SQLite runtime supports it                                                                        | Verify versions on iOS, Android, and web before writing a migration                                                                         |
| Transactions          | One serialized access path, SQLite locks and revision guards                                                                | Prove rollback, isolation, busy response, and multi-connection/tab conflicts on native and web                                              |
| Backup and recovery   | User-controlled consistent snapshot, versioned export, staged restore                                                       | Select tested native/web backup and atomic promotion methods; preserve prior data and Settings                                              |
| Secure identity       | Offline UUIDv4 from a platform CSPRNG                                                                                       | Verify native and web availability and collision behavior                                                                                   |
| Unicode and SQL       | Domain normalization with SQL as a coarse safeguard                                                                         | Test NUL, Unicode spaces, code-point limits, and proposed SQL on target SQLite runtimes                                                     |
| Browser durability    | Offline local writes with user-controlled export                                                                            | Test quota, eviction, private mode, and multi-tab behavior; define accurate user messaging                                                  |
| Query performance     | Partial indexes for active interval and profile reads                                                                       | Prove the one-interval range contract and measure plans against synthetic old/new/overnight fixture sets                                    |

These are design gates, not work started in this phase. In particular, the SQL in the data design is illustrative and was not run.

## Validation and scope audit

`npm run check` passed after the final documentation edits: TypeScript, ESLint, Prettier, import boundaries (18 source files), and Jest (3 suites, 8 tests). This review changes no source imports; the boundary gate ran as part of the full check. No runtime Calendar behavior or migration can be validated in this phase. Production source, database files, migrations, and the Settings preference were not modified. No browser store or archived Planora project was accessed. Existing tests use synthetic data.

The next approved implementation phase should begin with the synthetic platform gates listed in [final decisions](PHASE2A_FINAL_DECISIONS.md) before creating production tables. **Production schema and CRUD are not implementation-ready. Stop after Phase 2A and wait for explicit approval.**
