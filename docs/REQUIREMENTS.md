# Requirements

## Product intent

Planora combines Calendar, Notes, Tasks, a daily Dashboard, Settings, and Work/Personal/All profiles. It should work offline, feel simple despite capable features, and serve Android, iOS, web, and Windows desktop through an installable PWA. Accessibility and responsive behavior are required across the three designs.

## Phase 0 acceptance

- A clean Expo Router/React Native/TypeScript project exists with strict type checking.
- The app boots to a small, accessible shell. Modern Minimal, Elegant Planner, and Digital Workspace change composition rather than only color. Selection is stored through a SQLite-backed preference contract.
- No Calendar, Notes, Tasks, Dashboard, or Profiles behavior or production feature schemas are implemented.
- ESLint, Prettier, import-boundary validation, Jest, and React Native Testing Library are configured. Tests use synthetic values.
- Web export includes a manifest, icons, and a generated static-asset service worker. Native runtime and installed PWA behavior require later device/browser validation.
- Architecture, data, design, testing, risks, and next phases are documented.

## Later product requirements

Calendar: day/week/month/year, event CRUD, all-day/local time, reminders, profile filters, note links. Notes: notebook/section/page, text, ink/drawing/eraser, undo/redo, paper types, autosave. Tasks: CRUD, completion, due date, priority, filters, profile assignment. Dashboard: compact daily overview. Settings: preferences and personalization. Profiles: Work, Personal, All. These are **requirements for later phases**, not Phase 0 deliverables.

The owner-requested [Calendar holiday and school-vacation backlog item](PRODUCT_BACKLOG.md) is a future requirement. Its regional data, preference persistence, backup, accessibility, and rendering decisions require a separate review before implementation.

## Exclusions

No cloud service, authentication, analytics, telemetry, Supabase, end-to-end encryption, old Planora migration, or real user data access. No feature schema before model review. No Phase 1 implementation without explicit approval.
