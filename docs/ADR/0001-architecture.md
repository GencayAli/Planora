# ADR 0001: Feature boundaries and local-first foundation

**Status:** Accepted for Phase 0  
**Date:** 2026-11-14

## Context

Planora must support several productivity features and three distinct visual designs while keeping records and rules shared. It must work offline on native and web platforms. The product's detailed domain and persistence schemas are not reviewed yet.

## Decision

Use TypeScript, React Native, Expo SDK 58, Expo Router, React Native Web, and SQLite. Organize code by feature with domain, application, infrastructure, and presentation boundaries. Compose concrete adapters only at the route/bootstrap edge. Treat a design ID as a Settings preference; select separate shell compositions through a typed registry. Persist that one preference with Expo's SQLite key-value store. Defer all feature schemas and migrations until domain review. Use Jest, React Native Testing Library, ESLint, Prettier, and an explicit import-boundary check.

## Consequences

Features can change their presentation without changing use cases or records. Repository contracts allow synthetic tests and later SQLite implementations. Some small wiring is required, but the architecture avoids a container or ORM. Web SQLite needs WebAssembly and cross-origin isolation headers; the PWA service worker must cache app assets without caching user records. Node 22.13+ is required by the chosen SDK. Native runtime, web SQLite persistence, offline installability, and handwriting performance remain unverified until appropriate platform tests.

## Revisit when

The first domain model and schema are approved, or a cross-feature workflow needs a documented integration boundary.
