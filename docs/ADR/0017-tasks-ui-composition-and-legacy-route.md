# ADR 0017 — Tasks UI composition and legacy route

**Status:** Accepted for Phase 4D on 2026-11-20.

The app route composes one Tasks application dependency set using `SqliteTaskRepository`, UUIDv4 generation, a clock, and the local-date provider. The shared `useTasksController` projects repository records into the existing three designs and Today previews. All UI commands call application use cases. The controller owns ephemeral filters and drafts; only Tasks records are persisted in the shared feature database.

The direct `/tasks` route now opens the same three-design entry point at the Tasks destination. This removes its active dependency on the old `TasksScreen`, `AppProvider`, `src/db`, and `planora.db` without opening or modifying the historical file. The old `TasksScreen` and unmounted `HomeScreen` remain in source but have no active route. Their historical records may exist and are not imported or displayed. The Tasks screen states this boundary so those records are not silently represented as deleted. Import and recovery require a separate reviewed decision.

In All scope, the inline creator shows an explicit Work or Personal owner choice. A task created in the Today entry receives the device-local today date. Task edits expose title, description, owner, due date, and priority without changing the three design layouts. Reordering uses the complete active ID list even when a filtered subset is visible. Today previews use open due-today and overdue records in the same owner scope as the Tasks screen. A stale edit retains the draft and requires an explicit review action before it can be applied to the latest revision; only fields actually changed in the draft are sent.

See [Phase 4D acceptance](../PHASE4D_TASKS_UI_ACCEPTANCE.md). Legacy import, backup/export, native runtime checks, and later product phases remain separate gates.
