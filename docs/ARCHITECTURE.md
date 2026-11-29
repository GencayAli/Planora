# Architecture

## Direction

Planora uses feature modules with four conceptual layers. Domain code defines entities, value rules, and invariants without React, Expo, or storage imports. Application code owns use cases and repository contracts. Infrastructure implements those contracts with local persistence. Presentation owns React components and calls use cases. `src/app` is the composition root that connects implementations to contracts and registers routes.

Dependency direction is `presentation → application → domain`, with `infrastructure → application/domain`. Only the composition root may import both presentation and infrastructure. `scripts/check-boundaries.mjs` enforces the current import graph. The check is deliberately small and should grow with real modules, not imagined ones.

The only concrete feature in Phase 0 is the design preference in Settings. Its domain validates stable design identifiers; application loads and saves through `DesignPreferenceRepository`; infrastructure uses `expo-sqlite/kv-store`; presentation displays the chosen composition. A failure to read shows a safe default and an error. A failure to write leaves the prior selection active. No domain record depends on the design identifier.

## Planned responsibilities

| Module    | Owns                                                          | Expected collaborators                          |
| --------- | ------------------------------------------------------------- | ----------------------------------------------- |
| Calendar  | Event lifecycle, local time rules, recurrence/reminders later | Profiles for filtering; Notes for links         |
| Notes     | Notebook, section, page hierarchy and content operations      | Calendar for links                              |
| Tasks     | Task lifecycle, completion, due dates, priority               | Profiles for filtering; Dashboard for summaries |
| Dashboard | Read-only daily composition                                   | Calendar and Tasks queries                      |
| Settings  | Preferences and design selection                              | Presentation shell                              |
| Profiles  | Work, Personal, All selection and visibility rules            | Calendar, Tasks, Dashboard                      |

Feature-to-feature imports are currently forbidden. Future cross-feature reads should use narrow application query interfaces or composition in Dashboard, with an ADR for ownership. No empty module directories are created yet.

## Notes direction

Notes now uses Notebook → Section → Page records in the shared feature SQLite database. Phase 3D connects the existing three design shells and `/notes` route to a single Notes presentation controller and the Phase 3C application/repository contracts. Typed Page content is exact plain Unicode text. The editor keeps a separate in-memory draft and committed revision, uses visible revision-guarded autosave, and blocks navigation on an unresolved failure or conflict. Background flush is best effort; uncommitted keystrokes are not durable after abrupt termination. Confirmed deletion uses retained soft-delete semantics; restore UI remains deferred.

Future ink should remain independently versioned from Page text. An ink adapter can use a drawing surface and expose document-coordinate operations while renderer pixels and pointer events stay in presentation/infrastructure. Ink needs its own schema, renderer, device, and accessibility review.

Handwriting risks include stylus pressure and tilt differences, pointer capture on web, high DPI scaling, zoom/pan transforms, large stroke counts, eraser hit testing, undo memory, and durable coordinates across phone/tablet/desktop sizes. Review normalized page coordinates, stroke format, and text/ink layering with synthetic prototypes before schema approval.

## Calendar direction

Use local civil dates separately from instants. Event storage needs explicit all-day semantics, time zone identifiers for timed events, and a defined daylight-saving policy. Day/week/month/year layouts must call the same query/use-case layer. Reminder scheduling will be a platform adapter, not domain logic. Event-note relationships should use stable IDs and defined deletion behavior.

The Phase 2A [Calendar domain proposal](CALENDAR_DOMAIN_MODEL.md), [time strategy](CALENDAR_TIME_STRATEGY.md), and [data design](CALENDAR_DATA_DESIGN.md) refine the timed-appointment portion of this direction. They are documentation proposals only; all-day, reminder, and relationship behavior remains deferred.

## Tasks direction

Keep task commands and filters simple and independent of list composition. Profiles should filter by an explicit association while All is a view across records, not a duplicate data store. The default presentation should remain a short, accessible to-do list.

## Directory growth

When a feature gains real behavior, create only the layer files it needs under `src/features/<feature>/`. Shared code belongs in `src/shared/` only after two modules need the same stable concept. Keep routes in `src/app/`; no SQL or business rules belong there. App-wide composition and database initialization can gain dedicated `src/core/` modules when the first approved schema exists.
