# Phase 2B-1C web storage ownership acceptance

**Date:** 2026-11-16  
**Status:** Minimal web ownership gate integrated and verified in disposable Chrome. Phase 2B-2 remains **BLOCKED**.

## Implementation and scope

The root [app layout](../src/app/_layout.tsx) now composes [StorageOwnershipGate](../src/storage/StorageOwnershipGate.tsx) outside the unchanged `DesignProvider`, followed by a web-only Settings readiness gate. The [ownership controller](../src/storage/web-storage-ownership.ts) requests one exclusive Web Lock, `planora.webSqliteStorage.v1`, on web. It is held by a deliberately unsettled request callback for the lifetime of the document. The controller is stored on the page's `window` under a stable symbol, so React remounts and module reevaluation reuse the same request rather than opening another owner. Component unmount does **not** release the lock because Expo's SQLite worker and cached Settings connection can outlive a React component.

The gate mounts no Settings provider, route stack, or other SQLite consumer until ownership is acquired. A second tab sees: “Planora is open in another tab. This tab is waiting to protect your data.” It continues automatically when the owner tab closes. No buttons or dialogs were added. If Web Locks are unavailable or acquisition rejects, the tab displays a storage-unavailable message and never mounts Settings. If Settings initialization fails after ownership, the readiness gate displays a storage failure message and does not mount the app routes. No recovery write or automatic retry is attempted in a failed worker session.

On native, `Platform.OS !== 'web'` bypasses the ownership gate and the web Settings readiness gate. The existing Settings adapter, key `planora.settings.design.v1`, database name `ExpoSQLiteStorage`, schema, stored format, and successful selection flow are unchanged. No Calendar storage is opened by production code. No Calendar table, migration, or CRUD was added.

## Exact initialization and lock lifecycle

1. Static web render emits only the waiting notice; it does not mount `DesignProvider` or call SQLite.
2. On browser hydration, the page controller is created or reused and calls `navigator.locks.request(..., { mode: 'exclusive' })` once. Until the callback is granted, only the waiting notice renders.
3. When granted, the callback changes state to `owned` and awaits a promise that does not settle during the document's lifetime. This keeps the lock held while Expo's worker or Settings connection may be active.
4. React mounts `DesignProvider`; its existing effect calls the unchanged Settings repository. The web readiness gate keeps the route stack unmounted until that load succeeds. On a load error, routes remain unmounted.
5. The browser ends the page context on close or reload, which releases the Web Lock and terminates that page's worker. A waiting tab can then acquire ownership and initialize Settings. React remount alone does not release ownership.

This implementation protects the **currently integrated Settings storage**. The [Phase 2B-1B finding](PHASE2B1B_STORAGE_INTEGRATION.md) still applies to future Calendar code: a root lock prevents cross-tab Expo initialization, but Calendar must also sequence its first open after Settings and use one connection with a FIFO queue. No such production Calendar service exists yet.

## Browser validation

The [CDP acceptance driver](../verification/calendar/storage-ownership-acceptance.mjs) exercised the exported actual app on `127.0.0.1` in disposable headless Chrome profiles. A script installed before app navigation counted `Worker` constructions in waiting tabs. It did not read browser stores or personal records. The only persisted choice was a synthetic `digital-workspace` design selection made through the app in a disposable profile. The profiles were closed and deleted after testing.

- One-tab startup reached the real app. Selecting the design through Settings succeeded without a save error.
- A second actual app tab showed the waiting message, had no app controls, and constructed **zero** Workers before ownership. Closing the first tab let the waiting tab construct one Expo worker, mount the app, and show the selected design.
- Page reload retained the selected design. Five further rapid wait/close/handoff cycles each observed **zero** Workers and no app controls in the waiter, then one worker and the app after takeover.
- After a full browser close and restart using the same disposable profile, the design selection persisted. A subsequent CDP offline reload also reopened the app with that selection.
- With `navigator.locks` made unavailable before app load, the tab showed storage unavailable, no app controls, and **zero** Workers. An injected lock request rejection produced the same fail-closed result.
- In a separate disposable profile, a synthetic `Worker` constructor failure during Settings initialization produced the storage failure message and no app controls. No actual Settings data was changed in this test.

These are runtime observations for the installed Expo web stack in one Chrome build. The worker spy verifies constructor calls in the waiting document; it does not inspect OPFS contents. The restart and offline tests verify this synthetic design choice, not browser retention guarantees under eviction or private mode.

## Failure handling and remaining limits

| Case                                      | Implemented behavior                                          | Remaining limit                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Another tab owns storage                  | Wait without mounting Settings or creating an Expo worker     | A background owner can keep the lock as long as its page context lives; no forced takeover                                    |
| Web Locks API missing                     | Show unavailable state; mount no SQLite consumer              | Users of unsupported web environments cannot access stored data through this build                                            |
| Lock request throws or rejects            | Show unavailable state; mount no SQLite consumer              | A browser abort after a grant was not forcibly induced in Chrome; controller unit test covers an unexpectedly settled request |
| Owner close or reload                     | Browser releases page lock; next tab acquires and initializes | Browser crash and unusual PWA suspend/resume paths were not executed                                                          |
| Settings read/worker initialization fails | Show storage failure and block app routes                     | Failed Expo worker is not repaired in place; manual browser reload after resolving the cause is required                      |
| React remount or module reevaluation      | Reuse page controller; never release from component cleanup   | Hot reload with an already opened Expo worker was not exercised end to end                                                    |
| Native startup                            | Bypass Web Locks branch by platform                           | Android and iOS runtime startup remain unverified                                                                             |

## Verification matrix

| Requirement                                 | Platform             | Method                                                | Result           | Evidence                                                                      | Remaining risk                                 |
| ------------------------------------------- | -------------------- | ----------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------- | ---------------------------------------------- |
| Ownership before SQLite                     | Web Chrome           | Actual app, second tab with pre-navigation Worker spy | PASS             | Waiter: no app, `Worker` count 0; after grant: app and count 1                | Other browsers and PWA lifecycle untested      |
| Single-tab startup                          | Web Chrome           | Fresh disposable profile, exported app                | PASS             | App controls loaded; Settings selection worked                                | Only Chrome tested                             |
| Two-tab wait and handoff                    | Web Chrome           | Two actual tabs, close owner                          | PASS             | Waiter acquired after close, Settings loaded                                  | Browser crash not simulated                    |
| Page reload                                 | Web Chrome           | Reload owner after design selection                   | PASS             | App reopened with selected design                                             | No forced mid-transaction reload               |
| Browser restart                             | Web Chrome           | Close browser, reopen disposable profile              | PASS             | Selected design visible through app                                           | Eviction/private browsing untested             |
| Offline reopening                           | Web Chrome           | CDP offline network, reload exported PWA              | PASS             | App and selected design reopened                                              | Other offline cache and update states untested |
| Rapid tab turnover                          | Web Chrome           | Five successive wait/close/handoff cycles             | PASS             | Every waiter had zero Workers; every new owner loaded one                     | Stress beyond five cycles untested             |
| Web Locks unavailable                       | Web Chrome           | Pre-navigation API removal                            | PASS             | Unavailable state, zero Workers, no app controls                              | Unsupported browser is unusable by design      |
| Lock acquisition rejected                   | Web Chrome           | Injected rejected request                             | PASS             | Unavailable state, zero Workers, no app controls                              | Post-grant browser abort untested              |
| Storage initialization failure              | Web Chrome           | Injected Worker constructor failure                   | PASS             | Failure state, no app controls                                                | Real quota and OPFS error recovery untested    |
| Duplicate request and unexpected settlement | Unit                 | Controller tests with fake requester                  | PASS             | One request despite repeated start; unexpected settlement marks failed        | Unit test is not browser crash evidence        |
| Native composition branch                   | Jest native renderer | Render native child through gate                      | PASS for branch  | No Web Locks call needed in test                                              | Actual Android/iOS startup UNVERIFIED          |
| Android runtime                             | Android              | No isolated emulator executed                         | UNVERIFIED       | No runtime evidence                                                           | Native SQLite and startup still open           |
| iOS runtime                                 | iOS                  | No isolated simulator executed                        | UNVERIFIED       | No runtime evidence                                                           | Native SQLite and startup still open           |
| Node engine                                 | Windows host         | `node --version`, `where.exe node`, package engine    | FAIL environment | Node 20.17.0 installed; project requires >=22.13.0; no supported Node on PATH | Rerun gates on supported Node                  |

## Quality gates and readiness

`npm run check`: **PASS**. TypeScript, ESLint, Prettier, and architecture boundaries passed; 5 Jest suites and 12 tests passed. The first attempt found a test harness type error, which was corrected before the full passing rerun.  
`npm run build:web`: **PASS with warning**; exported three static routes and a 30-asset offline shell. Expo warned that Node 20.17.0 is unsupported and requires >=22.13.0.

No project engine, dependency, or package version changed. A supported Node executable was not available on the current PATH. Install an official Windows Node LTS satisfying `>=22.13.0`, reopen the terminal, verify `where.exe node` and `node --version`, then rerun both gates before a supported-environment handoff.

**Phase 2B-2 remains BLOCKED.** The web gate now protects existing Settings startup in tested Chrome cases, but Calendar production storage has not been built or approved. Android/iOS runtime verification, the native/web time strategy, secure IDs, `STRICT` compatibility, future Calendar queue integration, backup/restore, quota, and broader browser lifecycle tests remain gates. Explicit approval is required before Phase 2B-2.
