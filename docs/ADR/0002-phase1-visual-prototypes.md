# ADR 0002: Isolate Phase 1 visual prototypes

**Status:** Accepted for implementation; visual acceptance pending.  
**Date:** 2026-11-15

## Context

Phase 0 established the Expo shell and one persisted design preference. Phase 1 asks for three full design directions and 18 sample screens before reviewing production domain models or retention behavior.

## Decision

Keep all sample events, notebooks, pages, task labels, and ephemeral interactions under `src/prototype/`. Select one of three screen compositions with the existing stable design ID. Each composition can arrange the same use cases differently while sharing screen IDs and sample data. Place common presentation tokens in `src/prototype/tokens.ts`; keep distinct layout and component composition within each design. Keep `src/app` as route and dependency composition only. Do not add feature repositories, schemas, or migrations.

On phones, show all six destinations without horizontal scrolling. Use a bottom bar for Modern Minimal and two row navigation for Elegant Planner and Digital Workspace. Planner and Workspace move to left rails at tablet width. Modern Minimal uses a narrow rail at desktop width. These layout choices support structural variety and immediate discoverability.

## Consequences

The design preference still persists through the existing settings adapter. Task completion, selected date, expanded panel, and editor tool remain temporary in the `PrototypeApp` session and can carry across design switches. Typed sample text remounts with the design and resets. Reloading resets all temporary states. The sample calendar is fixed to November 2026 for repeatable visual comparison. The prototype cannot establish future record preservation or model behavior; those belong to later review gates.
