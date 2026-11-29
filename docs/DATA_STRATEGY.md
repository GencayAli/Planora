# Local data strategy

`expo-sqlite` is the local database technology for eventual feature records. Phase 0 uses only Expo's SQLite-backed key-value store for the selected design; it declares **no Planora feature tables**. No previous database path is referenced. The browser implementation may rely on browser storage internally, but this project does not inspect Chrome OPFS, IndexedDB, localStorage, or actual user records during development.

After each domain review, define repository contracts in application code, map domain data in infrastructure, and add versioned, forward-only SQL migrations. A database initializer should read `PRAGMA user_version`, run pending migrations in a transaction, and refuse an unknown newer schema. Repositories should use bound parameters and translate storage errors into explicit application failures. Migration tests should start from synthetic old-version fixtures, verify preservation and rollback, and check web/native behavior separately. Design selection remains independent from feature tables.

Offline-first means reads and writes succeed locally without a network connection. A static web export caches app code and assets through its generated service worker; actual user records stay in the platform database and are never cached by that worker. Deployment must preserve the COOP/COEP headers required by SQLite web's `SharedArrayBuffer` support. Web storage eviction, private browsing, browser policy, quota limits, and PWA update behavior need browser validation. Native database location, backup/restore, and export/import policy need review before data-bearing features ship.

There is no synchronization in Phase 0. If sync is considered later, it requires a separate conflict and privacy design; local repositories must not assume a server.

The Phase 2A [Calendar data design](CALENDAR_DATA_DESIGN.md) proposes a separate feature database, appointment table, serialized transactions, and migration/backup gates. It is a review artifact and does not create a schema or change the existing Settings preference store.
