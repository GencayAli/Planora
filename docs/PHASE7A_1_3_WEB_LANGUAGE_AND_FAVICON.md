# Phase 7A-1.3 — Web document language and favicon

**Date:** 2026-12-05. **Scope:** two approved Web corrections, focused browser checks, and retest of the same Modern Minimal / English / 1280×800 / Today cell. **Decision:** that cell is now **PASS**. Formal coverage is **1 PASS / 0 current FAIL / 224 untested**. Earlier FAIL results remain historical. Phase 7A.1 owner acceptance is still **PENDING**.

## Baseline and root causes

The [Phase 7A-1.1 result](../verification/phase7a/one-cell-result.json) records the first Today **FAIL**: the active tab had no `aria-selected`, and `/favicon.ico` returned HTTP 404. The [Phase 7A-1.2 result](../verification/phase7a/one-cell-result-2026-12-04T23-37-59-214Z.json) and its screenshot record that the tab semantics were corrected, while the cell remained **FAIL** because its no-console-error criterion still encountered the favicon 404. Both result/screenshot pairs are preserved. The owner-confirmed same-profile restart and persistence **PASS** is also preserved and was not repeated or accessed.

Chrome requested `/favicon.ico` because the Web document had no favicon declaration and the production export contained no file at that path. The existing PWA manifest had the genuine Planora 192×192 and 512×512 “P” icons, but the manifest does not supply a `/favicon.ico` response. The verification server already supported the `image/x-icon` MIME type; its 404 reflected the missing exported asset, not a server mapping bug.

The initial static HTML set `lang="en"` in `src/app/+html.tsx`. `LanguageProvider` owns the effective EN/DE/TR language and hydrates it from the existing Settings preference. Before this phase, selection rerendered application labels without updating `document.documentElement.lang`. The same mismatch persisted after reload of a saved German or Turkish choice.

## Corrections

`public/favicon.ico` is a valid ICO container with the exact existing `public/icon-192.png` Planora image embedded as PNG; the logo was not redrawn. The Web document declares `<link rel="icon" type="image/x-icon" href="/favicon.ico">`. Expo copies the public asset into `dist`, and the existing service-worker generator includes it in the offline shell. This raises the shell asset count from **38 to 39**; no service-worker policy change was needed.

The shared language provider now calls one guarded Web document-language synchronizer. Its mapping is the effective language ID itself: English `en`, German `de`, Turkish `tr`. It updates the root attribute when language state changes and immediately after a saved choice hydrates, before marking the application ready. Failed reads and unsupported stored values follow the existing English fallback. The helper does nothing on native platforms. No second preference, storage key, schema, user-content transformation, routing change, or backup/restore entry point was introduced.

**Startup limit:** the static response starts at `lang="en"`, appropriate for a new/default profile. With a saved German or Turkish choice there is a transient `en` document before client-side preference hydration; the synchronizer applies the saved value before the application ready state. The duration of that interval was not measured, and an assistive announcement during the initial shell remains a human acceptance question. There is no client preference available to the static export without adding a separate mechanism.

## Rendered Web and favicon evidence

The final [machine-readable result](../verification/phase7a/one-cell-7a13-result-2026-12-04T23-55-47-357Z.json) uses Chrome 158.0.8127.91, the production export at `http://127.0.0.1:47473/`, an ephemeral CDP port with disposable-profile ownership verified, and a fresh automation profile. The driver stopped its browser/server and removed only that automation profile. It did not open the owner or personal Chrome profile.

| Check                             | Before                                 | Final observed result                                                                                                             |
| --------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Initial default `<html lang>`     | `en`                                   | `en`                                                                                                                              |
| German interface after selection  | `lang="en"`                            | `lang="de"` and localized Settings name `Einstellungen`                                                                           |
| Turkish interface after selection | `lang="en"`                            | `lang="tr"` and localized Settings name `Ayarlar`                                                                                 |
| Restored preference               | Static `en` remained after app load    | German `de` after same-profile reload and Chrome restart; Turkish `tr` after five direct-route reloads                            |
| Favicon                           | `/favicon.ico` HTTP 404, console error | HTTP **200**, `image/x-icon`, 1,135 bytes; browser-linked image decoded at **192×192**; no favicon or other browser console error |

The ICO header is valid and its embedded PNG bytes match the existing Planora 192 px icon. The browser's `<link rel="icon">` points to it; Chrome successfully decoded the image. Headless Chrome does not show tab chrome in the captured page screenshot, so the tab-strip appearance itself remains a visual owner observation rather than an invented screenshot claim. Offline, the activated `planora-shell-*` cache served `/favicon.ico` with HTTP 200 and a decodable 192×192 image.

The document-language check passed **63/63 recorded assertions**: the preserved 59 navigation snapshots across three themes, three languages, five destinations, nested Notes, keyboard navigation, direct routes and reloads; three runtime language selections; and a German reload after an offline switch. All **59/59 navigation semantic checks** still passed: tablist/panel relationship, exactly one selected tab, four inactive states, localized accessible names, and keyboard focus. The original Today keyboard assertion recorded focus, `:focus-visible`, and a 3 px outline.

## Persistence, offline, and synthetic content

Inside the disposable automation profile, supported UI operations created a task, notebook, section, typed page and note containing `Grüße Straße Ä Ö Ü ß | Çağrı İpek Şule ı ğ ç`. Seven UI-based comparisons passed: after Turkish direct-route reloads; after runtime English, German and Turkish changes; while offline in German; after returning online and reloading; and after stopping and restarting Chrome with **the same automation profile and origin**. Each comparison found the exact task, notebook, section, page and note text, the localized Saved status, and the expected document language. The owner fixture and real user records were never read or changed.

The service worker controlled the page, its shell cache existed, offline German switching worked across all five destinations, and the favicon remained available offline. No JavaScript exception, console error, failed network request, or target crash was recorded in the final run. The existing invalid-preference fallback test confirms an unsupported value stays untouched and resolves to effective English; focused tests also verify the English document mapping and native platform isolation. The browser run did not inject an invalid value into SQLite.

## One formal matrix cell

The final [Today screenshot](../verification/phase7a/one-cell-7a13-today-2026-12-04T23-55-47-357Z.png) was visually reviewed. At 1280×800, Today content, left navigation, focus ring, and primary actions are readable without apparent clipping. The recorded document and body widths are 1280 px. Calendar and All tasks actions have English names and are at least 44×44 CSS px. Today, Up next and To do are visible; the document language is `en`; Today alone is selected; keyboard focus is visible; the favicon returns 200; and there are no console errors or JavaScript exceptions. All documented cell assertions passed, and the visual review completed the cell as **PASS**. The focused checks are not additional complete matrix cells.

| Formal 225-cell ledger | Current count |
| ---------------------- | ------------: |
| PASS                   |             1 |
| Current FAIL           |             0 |
| UNTESTED               |           224 |

## Validation and remaining work

`npm.cmd run check` passed typecheck, lint, boundaries, and **30 suites / 210 tests** (the prior 206 remain passing). `npm.cmd run build:web` passed with seven normal routes and a 39-asset offline shell. `git diff --check` passed. The exported `favicon.ico` is present, and verification-only files are excluded from the production output. No database schema, new preference key, backup/restore gate, or unrelated production code changed in this phase.

The recovered driver still requires the approved unsandboxed command path on this Windows host; command-sandbox Chrome previously failed at blank-page navigation before Planora. The exact denied GPU resource remains **UNKNOWN** and was not investigated in this phase. The owner T01–T16 checklist, 89 remaining mandatory destination cells, at least 15 specified visual spot checks, actual Narrator and second screen-reader behavior, browser zoom, contrast, reduced motion, native platforms, and broad WCAG acceptance remain open. A synchronized document language does not prove correct pronunciation of mixed-language user content. **Do not close Phase 7A.1 or start Phase 7A-2 without owner approval.**
