# Phase 6C-2C.2D.2 — root Notes lifecycle acceptance

**Date:** 2026-11-28. **Scope:** Root Notes draft/autosave ownership, route attachment, Notes operation leases, and backup consistency participation. No live maintenance gate, destructive restore, production restore UI, route, schema, or backup format was added.

## Baseline and changed files

Before source edits, `npm run check` passed typecheck, lint/format, boundaries (86 source files), and 23 suites / 151 tests. `npm run build:web` passed with seven routes. The pre-existing working tree included staged and untracked project work; it was preserved without reset or cleanup.

| File                                                                                         | Change                                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/features/notes/application/notes-draft-coordinator.ts`                                  | Platform-free owner for one page draft, revision, save status, timer, in-flight write, readback, retry, and consistency flush.                                     |
| `src/features/notes/presentation/RootNotesProvider.tsx`                                      | Mounts one coordinator after startup recovery, registers one persistent Notes participant, and owns visibility/background/unload hooks.                            |
| `src/features/notes/presentation/useNotesController.ts`                                      | Keeps route browsing/forms/history; delegates editor state and writes to the root coordinator. Retires route callbacks on disposal and selection changes.          |
| `src/composition/notes-dependencies.ts`, `src/app/_layout.tsx`, `src/app/index.tsx`          | Reuse one Notes repository instance in root and route composition. Root order is Web Lock → startup recovery → Notes provider → Settings provider → normal routes. |
| `tests/notes-draft-lifecycle.test.ts`, `tests/root-notes-provider.test.tsx`                  | Synthetic draft, lease, save, failure/retry, ownership, in-flight freeze, and actual route-hook unmount coverage.                                                  |
| `verification/notes/notes-ui-web-acceptance.mjs`                                             | Adds installed-browser navigation during pending autosave to the existing synthetic-profile Notes regression.                                                      |
| This report, `docs/ROADMAP.md`, `docs/ADR/0030-root-notes-draft-and-maintenance-boundary.md` | Record implemented scope and remaining gates.                                                                                                                      |

## Ownership and autosave contract

One root coordinator owns the active page ID, draft and committed text, expected revision, save status/error, latest conflict row, dirty timestamp, timer, and in-flight save promise. A route-owned controller retains notebook/section/page selection, forms, local undo history, and the three design presentations. A route receives a handle. Disposal retires the handle synchronously; it does not cancel the root timer or admitted save. Reattaching to the same page reads the retained draft. Opening another page is refused while the first draft is dirty, failed, conflicted, or in flight. No draft journal was introduced: an uncommitted in-memory draft is **not** promised across process termination.

The root scheduler keeps one timer and the original approximately 600 ms check with the 3-second dirty-age cap. One in-flight write uses the existing revision-guarded Notes repository. A newer edit is saved after the first write settles; uncertain write failures receive a readback before classification. Failed/conflicted text remains in memory and backup flush fails closed. Retry is explicit. Invalid oversized/unsupported text stays visible as a failed draft and cannot be persisted or silently truncated. Background/hidden-page flush and unload warning are owned by the root provider, including when the Notes route is absent.

## Operation leases and consistency

Each route controller gets an attach/detach lease. A detached callback cannot edit; after a replacement controller attaches to the same page, the old editor cannot overwrite its text. Selection generation checks reject callbacks from an earlier notebook, section, page, or stage at command entry. Async Notes creation checks its lease again after parent reads and before the repository mutation. Admitted repository calls remain ordered by the existing shared feature FIFO. These leases cover the Notes refactoring; app-wide Calendar/Tasks/Settings maintenance-generation leases belong to the later live maintenance phase.

The root provider registers exactly one stable `backupAdmission` participant after startup recovery. Route unmount does not unregister it. Backup still freezes edits, waits for an in-flight save, flushes through `invokeNotesFlush` during quiescence, reads the saved Page back, and checks text, revision, and edit generation before a snapshot can proceed. A failed or uncertain flush rejects the backup. No nested feature FIFO reservation was introduced.

## Verification

After implementation, `npm run check` passed typecheck, lint/format, architecture boundaries (89 source files), and **25 suites / 159 tests**. `npm run build:web` passed with the seven normal routes. The installed Chrome Notes script ran in a disposable profile using synthetic Calendar/Notes records. It passed normal editing, pending-autosave navigation, all three designs at 360/390/768/1440 px, offline save, reload, browser restart at `/notes`, two-tab ownership handoff, keyboard action activation, and Calendar/Settings preservation. The first browser run exposed a same-stage lease invalidation on direct `/notes` restart; the code was corrected and two subsequent full browser runs passed, including the added pending-navigation case. The disposable profile was removed by the driver.

| Contract                                                                                            | Result         | Evidence / limit                                                                                                          |
| --------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Draft retained after route-hook unmount; backup with no Notes route                                 | **PASS**       | Root provider synthetic route-hook test; one participant remains registered.                                              |
| Dirty draft, detach/reattach, older editor callback                                                 | **PASS**       | Synthetic coordinator tests; same-page draft retained and old edit rejected.                                              |
| Timer and in-flight save across detach; newer edit                                                  | **PASS**       | Synthetic scheduler/deferred-write tests; two ordered writes, final text verified.                                        |
| Failed write, explicit retry, other-page refusal                                                    | **PASS**       | Synthetic fault injection and repository readback.                                                                        |
| Conflict and oversized draft retention                                                              | **PASS**       | Existing backup handshake and prototype interaction regressions.                                                          |
| Backup freeze during in-flight Notes write                                                          | **PASS**       | Synthetic barrier test; first write drains and newer revision flushes under quiescence.                                   |
| Web editing, pending-navigation save, designs, offline, reload/restart, two-tab handoff             | **PASS**       | Installed disposable Chrome regression. Reload/restart checks committed text only.                                        |
| Direct installed-browser route unmount with an unsaved, failed, or in-flight draft                  | **UNVERIFIED** | Root/route behavior is covered synthetically; no installed route-disposal fault probe.                                    |
| Installed-browser rapid page switches, failed SQLite save/retry, backup while Notes route unmounted | **UNVERIFIED** | Synthetic contracts pass; no installed fault-injection/backup UI probe in this phase.                                     |
| All competing Calendar/Tasks/Settings writes during Notes quiescence                                | **UNVERIFIED** | Shared FIFO and existing consistency regressions pass; full cross-feature race matrix remains for later maintenance work. |
| Android/iOS lifecycle, background suspension, storage and file behavior                             | **UNVERIFIED** | No personal device or native run used.                                                                                    |
| Root live maintenance visibility and app-wide stale-operation leases                                | **UNVERIFIED** | Outside this phase; no production destructive transaction connected.                                                      |

## Remaining blockers and decisions

The root Notes service is suitable for the isolated Web lifecycle foundation, but installed route-disposal fault injection and native suspension remain open. A live root maintenance visibility gate and generation leases for Calendar, Tasks, Settings, and all Notes structural commands must be implemented and proved before any production restore connection. Full crash, memory/quota, cross-feature race, and native matrices from earlier phases also remain open. The seven routes, schema version 4, JSON backup version 1, five feature datasets, and 53 persisted fields were not changed.

- **Root Notes lifecycle: READY** for this isolated Web/synthetic phase.
- **Notes operation lease protection: READY** for route disposal and page-draft replacement; app-wide maintenance leases remain unimplemented.
- **Root maintenance implementation: RECOMMENDED** as the next separately approved phase.
- **Production final gate: NOT READY.**
- **Production restore: NO-GO.**

Stop after Phase 6C-2C.2D.2. Implement the live root maintenance boundary only after explicit approval.
