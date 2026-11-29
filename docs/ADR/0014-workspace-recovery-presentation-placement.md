# ADR 0014 — Presentation placement during workspace recovery

**Date:** 2026-11-19  
**Status:** Accepted for Phase 3C workspace recovery

## Context

The workspace contained older feature screens at feature roots. Those screens imported sibling files that the architecture checker could not classify as a layer. Home imported a Calendar display helper, and Settings imported a Home widget preference hook. The repository also contains the separate Phase 3C Notes application and the already connected later Notes UI. Recovery must retain existing route behavior and wiring.

## Decision

Place the older Calendar, Home, Notes, and Settings screen files under their respective `presentation` directories. Keep the route exports and component behavior the same. Place the shared widget preference hook in `src/state/widgets.ts`, where both Home and Settings can use it without a feature-to-feature import. Place the pure event time label helper in `src/core/dates.ts`, where Calendar and Home can use it without a feature-to-feature import. Keep the existing boundary rules unchanged.

## Consequences

Typecheck and the boundary checker can validate the existing source placement. This is a structural recovery, not an approval of the older `src/db` route data layer: the separate `/notes` route still calls it directly and can open the pre-existing `planora.db`. The Phase 3C Notes repository and the three design compositions on the index route continue to use the shared `featureDatabase` path. Consolidating or removing the older route/data layer would change Notes UI wiring and requires a separate decision; this recovery does not do it.
