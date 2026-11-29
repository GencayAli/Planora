# ADR 0018 — Canonical direct routes and shared Today owner scope

**Status:** Accepted for Phase 5B, 2026-11-20.

## Context

The direct `/calendar` and `/settings` files registered old screens that require an absent `AppProvider` and import `src/db`. In-app navigation already renders the canonical `PrototypeApp` with approved application dependencies. Calendar and Tasks kept separate owner filters, so Today mixed all-owner appointments with scoped Tasks.

## Decision

- Direct `/calendar` and `/settings` compose the same `Index` dependency root as `/`, `/notes`, and `/tasks`, selecting their initial screen. Legacy source files remain untouched and unmounted.
- `PrototypeApp` owns one ephemeral `all | work | personal` scope. Existing Calendar and Tasks filter controls update it. Both Today projections read it; filtering does not write records. Design switching retains the in-memory scope while the app remains mounted. A fresh route load starts at All.
- Today navigation actions share one minimum-size component and receive a web keyboard focus outline.

## Consequences

The five production routes use the approved Calendar, Notes, and Tasks application composition under the existing root Web Lock. The separate Settings KV preference and shared feature database remain unchanged. Historical `planora.db` data is neither opened nor migrated. Owner scope is not a persisted Settings preference. A future historical-data import and any persistent profile preference require separate review.
