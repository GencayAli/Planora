# Phase 7A-2.1 shared date lifecycle

**Status:** Implemented and validated for the approved Phase 7A-2.1 scope on 2026-12-17; owner approval is pending. The published Phase 7A-1 Web acceptance checkpoint remains the historical baseline. No Phase 7A-2.2 consumer integration, Notes lifecycle work, schema change, backup/restore activation, commit, or push is part of this milestone.

## Architecture and ownership

[ADR 0038](ADR/0038-root-shared-date-lifecycle.md) records the decision. [`date-lifecycle.ts`](../src/core/date-lifecycle.ts) is a platform-free store with injected clock, zone resolver, local-date projector, scheduler, and lifecycle event source. [`date-lifecycle-platform.ts`](../src/composition/date-lifecycle-platform.ts) supplies the system clock and IANA zone, `setTimeout`, Web focus/visibility events, and native `AppState` active/focus events. [`DateLifecycleProvider.tsx`](../src/composition/DateLifecycleProvider.tsx) creates one stable store. The root layout mounts it under storage ownership, recovery, live maintenance, language/design, and Web storage readiness gates, above the route stack. Its React hook uses `useSyncExternalStore`; the provider itself does not rerender every heartbeat.

The immutable snapshot is `{ nowUtcMs, zoneId, localDate, monthKey, revision }`. One reconciliation samples one instant and one validated zone before deriving the local ISO date. `nowUtcMs` is the instant of the **last published date/zone snapshot**, not a continuously advancing clock. The revision changes only when the local date or zone ID changes. A same-date clock change reschedules without notifying consumers.

## Scheduling and recovery

The next civil-date transition is found by 15-minute IANA-zone probes and a millisecond binary search, bounded to 72 hours. This handles 23-hour and 25-hour DST days and skipped local dates without adding a fixed 24 hours. One timer is armed for the earlier of that transition and a five-minute heartbeat. The heartbeat is a clock/zone safety recheck and does not cause a render when the date and zone are unchanged. Mount, visible/focus, native active/focus, and timer callbacks reconcile against the **actual current clock**. Delayed or suspended timers therefore do not replay stale dates.

Rescheduling clears the previous timer and advances a generation token. Unmount removes event listeners, clears the timer, and invalidates queued callbacks. Repeated start/notification calls do not duplicate subscriptions or publish unchanged snapshots. The store does not use a network service, database, or persistence write.

## Date semantics and current scope

The source projects a local calendar date from an absolute UTC instant and the current IANA zone. It does not reinterpret appointment instants or their selected time zones, task due-local-date strings, or any saved user record. It does not move a user-selected Calendar date or month. The existing Calendar, Today, Tasks, and three-theme projections still use their current date reads; this milestone introduces the shared source **without changing those consumers**.

Phase 7A-2.2 should subscribe via `useDateSnapshot`, use its `localDate`, `monthKey`, `zoneId`, and `revision` to invalidate affected read-only projections, and guard asynchronous results by revision. Calendar must use an absolute visible month key and selected ISO date with explicit follow-current-month state, preserving an intentional browsed month, selected date, and open form draft. Today, Tasks, and theme headings/grids should derive from the same snapshot. No stored date value needs migration.

## Tests and limitations

Deterministic synthetic tests cover midnight, month/year/leap boundaries, 23/25-hour DST days, a skipped civil day, time-zone changes, forward/backward clock changes, delayed timer and simulated sleep, repeated notifications, bounded heartbeat, offline operation, stale callbacks, root subscription, timer cleanup, and Web/native listener cleanup. They inject clock, scheduler, and event sources; the host clock and time zone are not changed.

Web and native runtimes cannot guarantee timer execution while the OS suspends an app. A silent clock or zone change may take up to the next active five-minute heartbeat to detect; a backgrounded app can take longer and reconciles on foreground return. IANA data availability depends on the platform runtime. Native Android/iOS execution has not been verified. Offset-only DST changes within the same date and zone do not publish a new revision. The bounded 72-hour transition search falls back to the heartbeat if an extraordinary zone rule has no detected change inside the horizon. Full date-consumer integration and long-lived-tab acceptance remain Phase 7A-2.2 work.

The published build-location reproducibility finding remains open: a temporary archive/junction export had a different shell hash from the accepted workspace export. This milestone does not change build tooling or claim cross-location byte identity.

## Validation record

The accepted checkpoint tag `phase-7a1-accepted-web-2026-12-13` resolves to `607661925fd595ebd56b243cbef67a8d87f87ff0`; implementation was verified from the expected post-design HEAD `c7ab8d1a8fdae6c70b5b75a0dbedc5ba4b9582cd`. `npm.cmd run check` passed 34 suites and 260 tests, including the 3 lifecycle suites and 14 new deterministic tests. The focused lifecycle command passed 3 suites and 14 tests. `npm.cmd run build:web` passed with seven normal HTML routes and 39 service-worker assets; every listed asset exists and no verification-only HTML route was exported. The current shell identity is `planora-shell-388e9bcd811a`.

The working tree contains the seven lifecycle/documentation additions plus the root provider wiring, and preserves all 3,915 pre-existing local-only verification files. No files were staged, committed, pushed, deleted, or relocated.
