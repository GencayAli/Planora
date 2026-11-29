# Test strategy

Phase 0 gates are `npm run typecheck`, `npm run lint`, `npm run boundaries`, `npm test`, and `npm run build:web`. Unit tests exercise the settings use case through a synthetic repository, including unknown values and storage failures. The architecture test runs the import-boundary checker. A React Native Testing Library test exercises design switching and persistence through the shell. Avoid snapshots that merely mirror markup.

Later, test domain rules with table-driven cases, especially calendar daylight-saving transitions, all-day ranges, profile visibility, task due dates, note ordering, and ink coordinate transforms. Test each SQLite repository against a temporary synthetic database and migration fixtures. Test autosave and process interruption. Component tests should cover accessible names, keyboard actions, and narrow/wide layout behavior. Run PWA install/offline/update checks in a real browser and Android/iOS flows on suitable emulators/devices before claiming platform validation.

Test data must be fabricated. Do not inspect or import archived Planora records or browser stores.
