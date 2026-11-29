# Working in Planora

- This repository starts fresh. Never copy or migrate the archived Planora code or records.
- Phase 1 visual prototypes are the current scope. Do not add production feature CRUD, schemas, or Phase 2 behavior before the relevant model review.
- Keep `src/app` thin: route registration and dependency composition only.
- Within each feature, `domain` is platform-free; `application` depends on contracts and domain; `infrastructure` implements contracts; `presentation` calls application code. `presentation` must not import infrastructure. Feature-to-feature imports need an explicit architectural decision.
- Use `npm run boundaries` after changing imports, and `npm run check` before a handoff.
- Use synthetic data in tests. Do not inspect browser stores or real user records during development checks.
- Keep Phase 1 sample data and ephemeral interactions inside `src/prototype/`; only the existing design preference is persisted.
- Add migrations only after a domain model and its retention/backup behavior are reviewed. Never edit an applied migration; append a new version.
- Keep mobile, tablet, desktop, keyboard, screen reader, and reduced motion needs in mind. The three designs may arrange content differently but share use cases and persistent records.
- Document material decisions in `docs/ADR/` and keep `docs/ROADMAP.md` current.
