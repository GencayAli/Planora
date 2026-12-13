# Phase 7A.1 — owner manual acceptance preparation

**Current execution guide, 2026-12-06:** Use the [structured Turkish checklist](PHASE7A_1_STRUCTURED_HUMAN_ACCEPTANCE_PREPARATION.md) for the current build. It preserves all T01–T16 criteria and updates post-polish labels and the 225-cell human ledger. The historical instructions below remain evidence of their original build and do not authorize a new profile, fixture reset, or reduced coverage. Begin with T00 in the new guide; the original owner-profile worker and records still need visible confirmation.

**Phase 7A-1 localization polish update (2026-12-06):** The owner reports completing a visual EN/DE/TR sweep of Today, Calendar, Notes, Tasks, and Settings and supplied specific wording corrections. The [new-build acceptance report](PHASE7A_1_LOCALIZATION_POLISH_ACCEPTANCE.md) distinguishes that report from missing per-cell screenshots and post-change human checks. Current export `planora-shell-ea5a41940280` passed 31 suites / 218 tests and focused disposable-profile paper/focus/offline checks. This runbook's earlier English/DE/TR expected labels are historical; the current catalog inventory and acceptance report supersede wording such as Turkish “Randevu ekle” (now “Etkinlik ekle”). The original owner profile and origin were not inspected or reset. Keep T01–T16 open where complete criteria lack evidence.

**Phase 7A-1.6 update (2026-12-05):** Use the [focused localization/UI review and five-session owner plan](PHASE7A_1_6_LOCALIZATION_UI_REVIEW.md) after confirming the original profile is controlled by build `planora-shell-4ec1fa4fbe1d` and still shows the known synthetic records. The current server responds at the original origin, but owner-profile cache/data were not inspected by this review. Six active startup/storage/recovery notices remain English outside the complete 256-key EN/DE/TR catalog; Turkish Digital Workspace uppercase is a confirmed source defect. Proposed wording is not yet applied. T01–T16 and the three current-build formal cells remain PENDING human review except the prior narrower restart PASS; 222 cells are UNTESTED. Preserve all earlier evidence.

**Phase 7A-1.5 update (2026-12-05):** The [paper and focus remediation](PHASE7A_1_5_PAPER_AND_FOCUS_REMEDIATION.md) corrected the Notes grid on a new build and supplied before/after screenshots plus 45 focused paper checks. Three new-build formal cells are PENDING human review; the old build's 1 PASS / 104 PENDING / 120 UNTESTED record remains historical. Review the corrected paper screenshots and unresolved keyboard focus, language, assistive, zoom, contrast, reduced-motion, and T01–T16 evidence. The owner same-profile restart PASS and owner profile remain untouched. Do not treat focused checks as full matrix acceptance or repeat already evidenced human actions.

**Phase 7A-1.4 update (2026-12-05):** [Automated matrix evidence](PHASE7A_1_4_AUTOMATED_BROWSER_MATRIX.md) now covers all 90 mandatory destination cells and all 15 preselected spot-check cells with screenshots. The ledger is **1 fully accepted PASS / 104 PENDING human review / 120 UNTESTED**, with no current cell FAIL or BLOCKED. The 104 new screenshots and automated assertions can replace repeat DOM and geometry checks, but they do not pass T01–T16 visual, native-language, screen-reader, zoom, contrast, or reduced-motion criteria. The current-build Notes grid-paper width defect is confirmed. Reconcile existing owner observations before repeating manual actions; preserve the owner same-profile restart PASS and profile. The historical coverage figures below describe earlier phases.

**Phase 7A-1.3 update (2026-12-05):** The [favicon/document-language report](PHASE7A_1_3_WEB_LANGUAGE_AND_FAVICON.md) records the first fully passed formal cell: Modern Minimal / English / 1280×800 / Today. The current 225-cell ledger is **1 PASS / 0 current FAIL / 224 untested**. Focused automation also passed EN/DE/TR document attributes, offline German switching, synthetic Unicode preservation, and an automation-profile restart. These results do not mark any T01–T16 owner row PASS. The separate owner-confirmed same-profile restart/persistence scenario remains PASS; keep the owner profile and its data intact for remaining manual acceptance.

**Phase 7A-1.2 update (2026-12-05):** The [navigation fix and focused browser retest](PHASE7A_1_2_NAVIGATION_ACCESSIBILITY.md) establish selected/inactive Web tab semantics, localized names, and keyboard focus in synthetic automation. The original Today cell remains **FAIL** on its separate favicon console error; the formal 225-cell ledger remains **0 PASS / 1 FAIL / 224 untested**. The static Web document language remains English during DE/TR UI selection and needs separate accessibility review. No T01–T16 owner row is promoted by this automated smoke. The confirmed same-profile restart/persistence scenario stays PASS; do not repeat or reset the owner profile.

The later [Phase 7A-1.1 driver recovery](PHASE7A_1_1_BROWSER_DRIVER_RECOVERY.md) evaluated Modern Minimal / English / 1280×800 / Today as **FAIL** for missing Web `aria-selected`; the current matrix is **0 PASS / 1 FAIL / 224 untested**. This does not change the owner-confirmed restart PASS or imply any additional manual observation.

The [evidence reconciliation and automation blocker analysis](PHASE7A_1_EVIDENCE_RECONCILIATION.md) separates already supported assertions from missing observations. Inventory existing owner evidence before repeating any manual check. It proposes no new test execution or driver change without approval.

**Prepared:** 2026-12-04. **Execution:** owner-operated Windows Chrome only. **Scoped browser restart and persistence scenario: PASS by owner confirmation. Full T01–T16 checklist: PENDING.** The previous automated Chrome run completed 0/225 browser cells and remains **BLOCKED**. The owner can continue manual checks in the original disposable profile.

## Local production-export environment

Use the normal `dist` export and its generated service worker. The existing verification-only server binds to loopback and serves the export with the Web isolation headers needed by the SQLite worker. Phase 7A.1 corrected its JSON/manifest MIME handling. The dedicated origin is **http://127.0.0.1:47871/**. Keep that exact scheme, host, and port for the whole run: changing any of them creates different browser storage. No sign-in or synchronization is needed. Use synthetic data only. Do not visit an existing Planora origin or open a personal Chrome profile.

In **PowerShell window A**, from the repository root, build and keep the server in the foreground:

```powershell
Set-Location -LiteralPath 'C:\Planora'
npm.cmd run build:web
$env:PLANORA_WEB_PORT = '47871'
node .\verification\calendar\serve-expo-dist.mjs
```

Leave window A open. Its expected line is `temporary Expo export on http://127.0.0.1:47871`. If the port is occupied, stop and choose a new dedicated port before creating records; record the replacement URL and use it unchanged throughout.

In **PowerShell window B**, create one fresh profile and manually open visible Chrome. Keep this window and its `$phase7aProfile` variable until cleanup. The profile path is intentionally under the current user's temporary directory, outside the repository and outside existing Chrome profiles:

```powershell
$phase7aProfile = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ('Planora-Phase7A1-' + [guid]::NewGuid().ToString('N')))).FullName
$phase7aChrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
if (-not (Test-Path -LiteralPath $phase7aChrome)) { throw 'Chrome was not found at the expected path.' }
$phase7aUrl = 'http://127.0.0.1:47871/'
Write-Host "Disposable profile: $phase7aProfile"
Start-Process -FilePath $phase7aChrome -ArgumentList @("--user-data-dir=`"$phase7aProfile`"", '--no-first-run', '--no-default-browser-check', '--disable-sync', '--new-window', $phase7aUrl)
```

Do not sign into Chrome. Do not enable Sync. For **T09 restart**, close every window using this disposable profile, leave the server running, then run this in the **same window B**. Do not make a new profile:

```powershell
Start-Process -FilePath $phase7aChrome -ArgumentList @("--user-data-dir=`"$phase7aProfile`"", '--no-first-run', '--no-default-browser-check', '--disable-sync', '--new-window', $phase7aUrl)
```

For **T10 offline**, first load the app online and wait until Chrome DevTools → Application → Service Workers shows an activated worker for the dedicated origin. Confirm Application → Cache storage contains a `planora-shell-*` cache. In DevTools → Network, select **Offline**, reload the same URL, switch language, and navigate the five destinations. Return Network to **No throttling** afterward. These are browser controls; do not stop the local server as a substitute for offline mode.

After all owner observations, close every disposable Chrome window. In window A press **Ctrl+C** to stop the server. In window B, inspect the path and remove only that profile:

```powershell
$phase7aResolved = (Resolve-Path -LiteralPath $phase7aProfile).Path
$phase7aTempRoot = (Resolve-Path -LiteralPath $env:TEMP).Path
if ((Split-Path -Parent $phase7aResolved) -ne $phase7aTempRoot -or (Split-Path -Leaf $phase7aResolved) -notlike 'Planora-Phase7A1-*') { throw 'Refusing to remove a path outside the dedicated temporary profile.' }
Write-Host "Removing disposable profile: $phase7aResolved"
Remove-Item -LiteralPath $phase7aResolved -Recurse -Force
```

Keep the profile until T08–T11 and any failure retests are finished. If its path variable is lost, recover the exact path from the earlier `Disposable profile` output and verify it before cleanup. No production or historical database is accessed by these commands. The server is a local verification tool and is not included in the exported app.

## Synthetic fixture, entered through the app

Start with the fresh profile. In English and Modern Minimal, use the application's visible controls. Record the date chosen in Calendar as **D** (a valid future local date). Use one owner scope consistently, preferably **Personal**. Do not import a database or paste into browser storage.

| Record              | Supported UI actions                                                                                                          | Exact synthetic content to enter                             | Completion evidence                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Appointment         | Calendar → select D → **Add appointment** or **New appointment** → enter title, 13:00–13:30, Personal → **Add appointment**   | `Calendar Grüße – Çalışma Şule`                              | Appointment row on D; record date/time and screenshot. |
| Task                | Tasks → **Add a task** field → enter title → **Add task**; optionally edit to add due date D                                  | `Tasks Straße – Çağrı İpek`                                  | One task row; record exact title and completion state. |
| Notebook            | Notes → **New notebook** → name → **Create notebook**                                                                         | `Notizbuch Grüße – Çalışma`                                  | One notebook tile with exact title.                    |
| Section             | Open that notebook → **New section** → name → **Create section**                                                              | `Bölüm München – Şule`                                       | One section row with exact title.                      |
| Page and typed text | Open section → **New page** → name → **Create page** → open page → **Open editor** → type text; remain until status **Saved** | Page: `Notes für İpek – ışıltı`; body: `Calendar Tasks Notes | Grüße Straße Ä Ö Ü ß                                   | İ ı Ş ş Ğ ğ Ç ç` | Exact page title and body, **Saved** status, then reopen and compare. |

The words `Calendar`, `Tasks`, and `Notes` in these records are deliberately user content. They must stay byte-for-byte as entered when interface language or design changes. Record initial counts (one appointment, one task, one notebook, one section, one page) and the text before testing switches. If the task is filtered out, select **All** and **All statuses** before treating it as missing. If the appointment is not visible, return to D and the chosen profile scope. Do not delete, complete, rename, or reorder fixture records during acceptance.

## Catalog reference for exact labels

These are source values from `src/prototype/i18n.ts`; the language choices themselves are `English`, `Deutsch`, and `Türkçe` in `src/prototype/LanguageChoices.tsx`. Design-specific headings differ, so use navigation and controls as the common reference.

| English key                          | German                                      | Turkish                              |
| ------------------------------------ | ------------------------------------------- | ------------------------------------ |
| Today                                | Heute                                       | Bugün                                |
| Calendar                             | Kalender                                    | Takvim                               |
| Notes                                | Notizen                                     | Notlar                               |
| Tasks                                | Aufgaben                                    | Görevler                             |
| Settings                             | Einstellungen                               | Ayarlar                              |
| Language                             | Sprache                                     | Dil                                  |
| Display language                     | Anzeigesprache                              | Görüntüleme dili                     |
| Application design                   | App-Design                                  | Uygulama tasarımı                    |
| New appointment                      | Neuer Termin                                | Yeni randevu                         |
| Add appointment                      | Termin hinzufügen                           | Randevu ekle                         |
| New notebook                         | Neues Notizbuch                             | Yeni defter                          |
| New section                          | Neuer Abschnitt                             | Yeni bölüm                           |
| New page                             | Neue Seite                                  | Yeni sayfa                           |
| Create notebook                      | Notizbuch erstellen                         | Defter oluştur                       |
| Create section                       | Abschnitt erstellen                         | Bölüm oluştur                        |
| Create page                          | Seite erstellen                             | Sayfa oluştur                        |
| Add task                             | Aufgabe hinzufügen                          | Görev ekle                           |
| Saved                                | Gespeichert                                 | Kaydedildi                           |
| Preview only                         | Nur Vorschau                                | Yalnızca önizleme                    |
| Pen / Eraser / Highlighter           | Stift / Radierer / Textmarker               | Kalem / Silgi / İşaretleyici         |
| Drawing tools are not available yet. | Zeichenwerkzeuge sind noch nicht verfügbar. | Çizim araçları henüz kullanılamıyor. |

## Evidence and result rule

Use a private evidence folder outside the repo containing only synthetic screenshots and a text observation log. For each test record **date/time, Chrome version, profile path, URL, theme, language, viewport/zoom, actions, observed result, and evidence filename**. Never capture personal tabs or accounts. **PASS** requires the listed expected result and evidence. **FAIL** means a reproducible mismatch; record exact steps and a synthetic screenshot. **UNVERIFIED** means the action or observation could not be completed, with the reason. Every row below is **PENDING** until the owner reports it; PENDING is not PASS. A test may have several required observations and passes only when all are met.

## Owner observation and checklist reconciliation

**Owner-confirmed, screenshot-reviewed observation (2026-12-04):** The owner restarted Chrome using the original `Planora-Phase7A1-*` disposable profile and `http://127.0.0.1:47871/`. English remained selected. The synthetic task, notebook, section, and note page remained available. Note content, German and Turkish special characters, and the extra lowercase `c` entered by the owner were preserved. The editor displayed **Saved**. This **tested same-profile browser restart and persistence scenario is PASS**. The owner reports screenshot review; no screenshot artifact or full cell metadata was added to this repository. No browser storage or real-user data was inspected by the agent.

Opening the same URL in regular Chrome Default had shown an empty app because it used a different profile storage area. Reopening the original disposable profile restored visibility of the synthetic records. Record this as a **test-environment profile mismatch**, not an application data-loss defect. No reset, migration, or fixture regeneration occurred.

| Checklist item                  | Reconciled status                                          | Evidence boundary                                                                                                                                                      |
| ------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T01 startup                     | **PENDING**                                                | App startup and Saved status observed; five-destination, service-worker/cache, and complete fixture baseline not reported.                                             |
| T02–T06 languages               | **PENDING**                                                | English persisted at restart; German/Turkish selection and five-destination localization not reported.                                                                 |
| T07 themes                      | **PENDING**                                                | No three-theme visual or same-record comparison reported.                                                                                                              |
| T08 reload                      | **PENDING**                                                | Browser restart observed; a separate page reload check not reported.                                                                                                   |
| T09 restart                     | **PENDING for full T09; scoped persistence scenario PASS** | Language, task, Notes hierarchy/content, Unicode, extra `c`, and Saved observed. Theme and Calendar appointment after restart, plus before/after counts, not reported. |
| T10 offline                     | **PENDING**                                                | Offline service-worker and language-switch flow not reported.                                                                                                          |
| T11 content preservation        | **PENDING; restart subset PASS**                           | Exact task/Notes text and characters survived restart; appointment, all theme/language switches, offline and full baseline comparison not reported.                    |
| T12–T16 usability/accessibility | **PENDING**                                                | Viewports, zoom, keyboard, screen readers, and disabled preview controls not reported.                                                                                 |

The owner observations alone do not provide a complete theme × language × viewport × destination cell. The later automated Phase 7A-1.1 run completed one **FAIL** cell with a screenshot and diagnostics; it does not erase the narrower owner restart PASS. Do not mark the remaining checklist items PASS by inference.

## Owner checklist — full criteria still PENDING

### T01 — Application startup

- **Preconditions:** Fresh disposable profile; window A serves the current production export.
- **Actions:** Open the exact URL; visit Today, Calendar, Notes, Tasks, and Settings; check DevTools Application for an activated service worker and `planora-shell-*` cache. Then enter the synthetic fixture above through the UI.
- **Expected:** Five destinations load without a blocking error; seven-route export is reachable; fixture saves, including the typed page's **Saved** status.
- **Evidence:** Startup and service-worker/cache screenshots, URL and profile path, fixture baseline counts and text.
- **Result:** PENDING. PASS if every expected item is observed; FAIL for an app/storage/worker or save error; UNVERIFIED if startup or a required inspection cannot be completed.

### T02 — German language selection

- **Preconditions:** T01 fixture saved; Settings visible.
- **Actions:** Choose **Deutsch** under **Display language**; stay on Settings.
- **Expected:** Selection changes immediately; Settings navigation is **Einstellungen**, **Language** is **Sprache**, and the label is **Anzeigesprache**. No preference error appears.
- **Evidence:** Before/after Settings screenshots and selection announcement or state.
- **Result:** PENDING. PASS if all labels and selected state update without reload; FAIL for wrong or delayed UI, or an error; UNVERIFIED if selection cannot be operated or inspected.

### T03 — German localization of all five destinations

- **Preconditions:** German selected; fixture present.
- **Actions:** Visit all five destinations. Check navigation **Heute / Kalender / Notizen / Aufgaben / Einstellungen**. Open Calendar appointment form, Notes creation flow, and Tasks entry; submit each with a blank title to inspect validation without creating a record. Inspect month/weekday names, form labels, empty copy, Settings preview copy, and loading copy if it appears.
- **Expected:** Catalog labels include **Neuer Termin** or **Termin hinzufügen**, **Neues Notizbuch**, **Neuer Abschnitt**, **Neue Seite**, **Aufgabe hinzufügen**, and **Nur Vorschau** in the relevant states; dates and weekdays follow German presentation. Synthetic record text remains exact.
- **Evidence:** Five destination screenshots, form and validation screenshots; record any loading state not encountered as not observed.
- **Result:** PENDING. PASS if all five destinations, forms, and triggered validation states are localized and legible; FAIL for wrong/missing labels, truncation, or changed user content; UNVERIFIED for a required destination, form, or validation state not inspected.

### T04 — Turkish language selection

- **Preconditions:** German selected and fixture saved.
- **Actions:** In Settings choose **Türkçe**.
- **Expected:** Selection changes immediately; Settings navigation becomes **Ayarlar**, **Language** becomes **Dil**, and the label becomes **Görüntüleme dili**. Turkish characters render correctly.
- **Evidence:** Settings screenshot and selected state.
- **Result:** PENDING. PASS for immediate correct labels and selected state; FAIL for incorrect glyphs, stale UI, or error; UNVERIFIED if selection cannot be observed.

### T05 — Turkish localization of all five destinations

- **Preconditions:** Turkish selected; fixture present.
- **Actions:** Visit all five destinations and relevant Calendar, Notes, Tasks forms; submit blank titles to inspect validation without creating records; inspect month/weekday names and any loading feedback that appears.
- **Expected:** Navigation reads **Bugün / Takvim / Notlar / Görevler / Ayarlar**; relevant controls show **Yeni randevu** or **Randevu ekle**, **Yeni defter**, **Yeni bölüm**, **Yeni sayfa**, **Görev ekle**, **Yalnızca önizleme**. Turkish dotted/dotless I and other characters display correctly; stored user text is exact.
- **Evidence:** Five destination screenshots, form and validation screenshots; note any loading state not encountered.
- **Result:** PENDING. PASS for all five destinations, forms, triggered validation copy, and dates; FAIL for wrong labels, rendering, or changed content; UNVERIFIED for a missing required destination, form, or validation observation.

### T06 — English localization

- **Preconditions:** Turkish selected.
- **Actions:** Choose **English** in Settings; visit all five destinations and inspect Calendar, Notes, Tasks actions.
- **Expected:** Navigation reads **Today / Calendar / Notes / Tasks / Settings**; **Display language**, **Add task**, and **Preview only** appear in relevant states; locale dates follow English presentation. Synthetic text remains unchanged.
- **Evidence:** Five destination screenshots, Settings selection, one date and action sample.
- **Result:** PENDING. PASS for all five destinations and selected state; FAIL for stale/mixed UI or changed data; UNVERIFIED if a destination or relevant action is uninspected.

### T07 — All three theme identities

- **Preconditions:** Fixture saved; use the same profile and language.
- **Actions:** In Settings select **Modern Minimal**, **Elegant Planner**, and **Digital Workspace** in turn; visit all five destinations in each.
- **Expected:** Distinct layout, type, palette, and navigation presentation remain recognizable; the same synthetic records and use cases remain available. Design choice persists after returning to Settings.
- **Evidence:** At least Today, Calendar, Notes, Tasks, Settings screenshots per theme and record counts.
- **Result:** PENDING. PASS for all three distinct identities and unchanged records; FAIL for missing controls/data or an unintended shared generic layout; UNVERIFIED for an unvisited theme/destination.

### T08 — Language persistence after reload

- **Preconditions:** Fixture saved; choose **Deutsch**; record current theme.
- **Actions:** Reload the URL with Ctrl+R; revisit Settings and a second destination.
- **Expected:** **Deutsch** remains selected, German labels remain, theme and fixture remain unchanged.
- **Evidence:** Before/after Settings and destination screenshots plus fixture counts.
- **Result:** PENDING. PASS for retained language/theme/data; FAIL for fallback, error, or data loss; UNVERIFIED if reload is not completed.

### T09 — Language persistence after browser restart

- **Preconditions:** T08 complete; keep server and exact profile path; note current language/theme and fixture.
- **Actions:** Close all disposable-profile Chrome windows; run the restart command above in window B; open Settings, Calendar D, Tasks, and the typed note.
- **Expected:** Same selected language and theme; all five fixture records and exact note text remain. No new profile or origin is used.
- **Evidence:** Profile path and URL before/after, Settings screenshot, fixture count/text comparison.
- **Result:** Full T09 **PENDING**. The owner-confirmed same-profile restart subset is **PASS** for English, task, Notes hierarchy/content, Unicode, extra `c`, and Saved. Theme and Calendar appointment after restart and complete before/after counts remain UNVERIFIED. Full T09 passes only when every expected item is evidenced; FAIL for preference or record loss.

### T10 — Offline language switching

- **Preconditions:** T09 complete; production service worker activated and shell cached online.
- **Actions:** In DevTools Network choose **Offline** and reload; navigate all five destinations; switch from current language to **Türkçe**, then **Deutsch**; enter and reopen a short synthetic typed note change, waiting for **Gespeichert** if the write succeeds; restore **No throttling**.
- **Expected:** Shell loads offline, navigation and language changes work without network, and supported local writes remain available. Note text survives reload after **Saved**. If the offline write fails, preserve the draft and record the error without claiming PASS.
- **Evidence:** DevTools Offline state, service-worker/cache state, before/after language screenshots, saved note text after offline reload.
- **Result:** PENDING. PASS only for offline shell, switches, navigation, and saved local data; FAIL for a reproducible failure; UNVERIFIED if the worker/cache or offline condition cannot be established.

### T11 — Synthetic user-content preservation

- **Preconditions:** Fixture baseline recorded; no deliberate edits/deletions except the T10 appended note text.
- **Actions:** Compare appointment, task, notebook, section, page title, and page body after language and theme changes, reload, offline use, and restart. Return to D and use **All** filters where needed.
- **Expected:** Exact user-entered strings and counts remain; UI words inside titles/body are not translated. Only the intentional T10 appended text differs from the original body.
- **Evidence:** Baseline and final text/count table and screenshots for each record.
- **Result:** PENDING. PASS for exact match; FAIL for altered/missing/duplicated records; UNVERIFIED if any record cannot be reopened or compared.

### T12 — Narrow viewport and mobile layout

- **Preconditions:** Fixture present; DevTools responsive mode available.
- **Actions:** Set 360×640 and 390×844; in each theme and language visit all five destinations at 390×844, then follow the 360×640 spot-check matrix below. Scroll every screen and open appointment, task, and note forms.
- **Expected:** No unintended horizontal overflow; navigation, primary actions, inputs, and scrolling are reachable; long German labels and Turkish characters are readable without shrinking to tiny text.
- **Evidence:** Width/height, theme/language/destination cell log, screenshots of each required cell and any overflow.
- **Result:** PENDING. PASS for all mandatory 390×844 cells and required 360×640 samples; FAIL for any overflow or inaccessible action; UNVERIFIED for a missing required cell.

### T13 — Browser zoom

- **Preconditions:** Fixture present; desktop viewport at 1280×800.
- **Actions:** Set Chrome page zoom to 200% (Ctrl++ until the displayed zoom is 200%); visit the five destinations in each theme/language as part of the 1280×800 matrix; open representative forms. Reset to 100% afterward.
- **Expected:** Text, navigation, forms, and actions remain readable and operable; content scrolls without clipping or unintended horizontal overflow.
- **Evidence:** Zoom indicator and screenshots with viewport/theme/language/destination log.
- **Result:** PENDING. PASS for all required zoom observations; FAIL for clipping or unreachable controls; UNVERIFIED if zoom level or a required cell was not checked.

### T14 — Keyboard navigation and visible focus

- **Preconditions:** App loaded; use keyboard without pointer for this test.
- **Actions:** Tab and Shift+Tab through navigation, Settings language/theme radios, Calendar date controls and appointment form, Tasks form, Notes hierarchy/editor; activate with Enter/Space; open/leave inline editors. Repeat representative paths in all themes and at least EN/DE/TR.
- **Expected:** Logical order, visible focus, operable controls, sensible focus on form entry and return, selected states exposed; no keyboard trap. Record any dialog/focus-management gap.
- **Evidence:** Short screen recording or sequential screenshots with focused element and action log.
- **Result:** PENDING. PASS for all exercised paths and no focus loss/trap; FAIL for unusable keyboard path; UNVERIFIED for an untested required path.

### T15 — Windows Narrator accessibility

- **Preconditions:** Narrator available; fixture and app loaded.
- **Actions:** Start Narrator (Win+Ctrl+Enter); navigate all five destinations; inspect selected navigation, language/theme radios, form names, validation/error announcements, Notes save status, and disabled drawing tools. Repeat key labels in DE/TR; stop Narrator afterward. Also perform a separate check with another relevant screen reader before any broad accessibility closure claim.
- **Expected:** Controls have understandable names and states; errors and save status are announced; disabled tools are identified; navigation changes remain understandable. Log any missing announcement verbatim.
- **Evidence:** Narrator observation log and short recording if feasible; second-reader identity/result kept separate.
- **Result:** PENDING. PASS requires the Narrator paths and the separate screen-reader check; FAIL for a reproducible unlabeled/inoperable/incorrectly announced control; UNVERIFIED if either reader or a required state is not tested.

### T16 — Disabled preview controls and explanations

- **Preconditions:** Open typed note editor; Settings accessible; test EN/DE/TR across three themes.
- **Actions:** Inspect **Pen**, **Eraser**, and expanded **Highlighter**; try keyboard and pointer activation. Inspect Settings start view, profile view, and data controls. Observe the accessibility hint with a screen reader.
- **Expected:** Drawing tools remain disabled and do not enter a drawing mode; hint is **Zeichenwerkzeuge sind noch nicht verfügbar.** in DE and **Çizim araçları henüz kullanılamıyor.** in TR. Settings unavailable rows show **Nur Vorschau** or **Yalnızca önizleme** as appropriate. No backup/restore control appears.
- **Evidence:** Screenshots and accessibility state/hint log for each language/theme sample.
- **Result:** PENDING. PASS for accurate disabled/preview states and no unavailable action; FAIL for a misleading active control or missing explanation; UNVERIFIED for an uninspected theme/language or announcement.

## Coverage matrix and closure rule

The original plan remains **3 themes × 3 languages × 5 viewports × 5 destinations = 225 cells**. Every cell starts **UNTESTED**. Do not copy a PASS from another language, theme, size, or destination. Each recorded cell needs theme, language, viewport, destination, observed result, and evidence filename.

| Tier                              |                                         Cells | Owner action                                                                                                                                                                                                                                                | Current result                                        |
| --------------------------------- | --------------------------------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Mandatory destination coverage    |                                            90 | Every theme × every language × all five destinations at both 390×844 and 1280×800. Check form/scroll/navigation behavior, German length, Turkish glyphs, and horizontal overflow.                                                                           | 1 PASS / 0 current FAIL / 89 UNTESTED                 |
| Representative visual spot-checks |                  At least 15 of remaining 135 | At 360×640, 768×1024, and 1920×1080, cover all five destinations at each size. Rotate theme/language so every theme and language appears across the 15 samples; prioritize long DE labels and TR glyphs. Record the exact 15 cells selected before testing. | 0 PASS; 15 selected samples UNTESTED                  |
| Supplementary matrix coverage     | Remaining up to 120 after the minimum samples | Additional combinations, especially any adjacent to a failure or a layout change. Record individually; these are not inferred from representative samples.                                                                                                  | 0 PASS; all 135 nonmandatory cells currently UNTESTED |
| Cross-cutting mandatory checks    |                                       T01–T16 | Offline, reload, same-profile restart, fixture preservation, 200% zoom, keyboard, Narrator and another reader, reduced motion and contrast observations.                                                                                                    | 16 PENDING                                            |

The 15 representative cells are a **minimum spot-check**, not a reduction of the 225-cell plan. The owner may run more or all 225. The proposed limited Phase 7A human closure can be considered only after all 90 mandatory destination cells, at least 15 documented spot-check cells, and T01–T16 pass with evidence; any failure must be fixed and retested. For the prior accessibility requirements, also use Chrome DevTools Rendering to emulate `prefers-reduced-motion: reduce` while navigating and opening forms, and record whether motion is suppressed. Inspect representative text/control color pairs with Chrome's contrast ratio tool in each theme and record measured ratios against WCAG 2.2 AA targets. Obtain DE/TR native-speaker review and the second screen-reader observation before broader multilingual/accessibility readiness. Representative coverage alone is **insufficient** for Phase 7A closure and never supports a claim that all 225 cells passed or that WCAG 2.2 AA is fully met. Any untested cell remains visibly UNTESTED in the final record.

The proposed **15 spot-check cells** are below. `MM` = Modern Minimal, `EP` = Elegant Planner, and `DW` = Digital Workspace. These are selections for the owner to test, not results. All 15 are currently **UNTESTED**.

| Viewport  | Today | Calendar | Notes | Tasks | Settings |
| --------- | ----- | -------- | ----- | ----- | -------- |
| 360×640   | MM/DE | EP/TR    | DW/DE | MM/TR | EP/EN    |
| 768×1024  | DW/EN | MM/DE    | EP/TR | DW/DE | MM/TR    |
| 1920×1080 | EP/TR | DW/EN    | MM/DE | EP/DE | DW/TR    |

## Preserved gates

Preparation validation passed on 2026-12-04: `npm.cmd run check` (30 suites, 206 tests, architecture boundaries, typecheck and lint), `npm.cmd run build:web` (seven normal routes and 38 offline assets), and `git diff --check`. A server-only HTTP smoke check returned 200 for `/`, `/calendar`, `/manifest.json` (`application/json`), and `/sw.js` (`text/javascript`); the preparation server was stopped. No Chrome profile was created by this smoke check. The export listed no verification route, and active app route/prototype source contains no backup or restore entry point.

Phase 6D-3.1 human acceptance remains **CLOSED / PASS**. Overall low-memory readiness **UNVERIFIED**; 5 MiB production policy **NOT APPROVED**; production backup **BLOCKED**; production restore **NO-GO**; Android/iOS **UNVERIFIED**. This preparation introduces no feature schema, migration, production backup/restore entry point, Chrome security change, VM, Job limit, GPU investigation, dependency, commit, or push. The original automated Phase 7A driver remains **BLOCKED, 0/225** as historical evidence; Phase 7A-1.1 completed **1 FAIL / 224 untested**, and overall owner human acceptance is **PENDING** after the scoped restart PASS. Stop before Phase 7A-2 or Phase 7B pending owner approval.
