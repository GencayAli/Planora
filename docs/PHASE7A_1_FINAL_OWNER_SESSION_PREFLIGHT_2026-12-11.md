# Phase 7A-1 final owner session preflight — 2026-12-11

**Environment preflight: PASS. Guided human acceptance: NOT STARTED.** The current build is `planora-shell-6d6a46267824` at `http://127.0.0.1:47871/`. This read-only check reused the original disposable owner Chrome profile at `<OWNER_PROFILE_PATH_REDACTED>`. Its window was closed after inspection. No existing record was edited, storage cleared, or cache control changed.

## Direct observations

| Check                    | Observed result                                                                                                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Origin and worker        | Chrome showed the exact URL. DevTools → Application → Service workers showed `sw.js` **#16 activated and is running**, with `http://127.0.0.1:47871/` listed under Clients.                                                            |
| Exact cache identity     | The active worker's `sw.js` source declared `const CACHE = "planora-shell-6d6a46267824";`. DevTools → Application → Cache storage listed `planora-shell-6d6a46267824 - http://127.0.0.1:47871/`. No old Planora shell cache was shown. |
| Today counts             | **00 EVENTS TODAY**, **00 OPEN TASKS**, **01 NOTEBOOKS**. Calendar showed **No events on this date** for December 11. These are visible current-day counts, not a claim about all historical appointments.                             |
| Task                     | Tasks → **Completed** showed one checked synthetic task, `Tasks Straße – Çağrı İpek`, due December 4, 2026, owner **Personal**. The initial **Active** view showed **No open tasks**, consistent with Today.                           |
| Notes hierarchy          | **Notizbuch Grüße – Çalışma** showed **1 section**. Its section was **Bölüm München – Şule**, containing the page **Notes für İpek – ışıltı**.                                                                                         |
| Note body and save state | **Open editor →** showed `Calendar Tasks Notes                                                                                                                                                                                         | Grüße Straße Ä Ö Ü ß | İ ı Ş ş Ğ ğ Ç çc`and **Saved**. The final lowercase`c` matches the earlier owner-reported same-profile restart evidence. |
| Other destinations       | Today, Calendar, Notes, Tasks and Settings opened without a blocking startup error. The original profile displayed Digital Workspace and English; no preference was changed.                                                           |

The earlier [225-cell matrix and regression results](PHASE7A_1_NAVIGATION_CORRECTION_2026-12-11.md) and historical owner 45/45 visual coverage remain valid in their stated scopes. This preflight adds current-build owner-profile worker/cache and visible-record evidence. It does not claim heard screen-reader speech or native wording acceptance.

## Prepared guided session

Use the [final owner checklist](PHASE7A_1_SCREEN_READER_FINAL_CHECKLIST.md) in the separate empty speech-test profile. Give the owner **one test at a time**, record the exact spoken result in both Windows Narrator and NVDA, then proceed only after the owner reports that test's result. The sequence contains only remaining mandatory human judgments:

1. Startup language announcements in English, Deutsch and Türkçe after reload.
2. Full navigation names, selected/focused state and keyboard behavior in all three designs, including German **Einstellungen**.
3. Calendar form labels, actions and a validation error.
4. Task profile/status filter names and single checked state.
5. Completion and reopening of a new speech-test task, including the Overdue badge state.
6. Notes **Saved**, disabled **Pen**/**Eraser** and preview-only Settings hints.
7. Small native German/Turkish wording and subjective usability judgment across the three designs.

Use only new synthetic records in the speech-test profile. Do not repeat the 225-cell visual review or change the original owner profile. NVDA must not be installed by the agent without owner approval. The first guided test awaits owner confirmation. Phase 7A-1 remains **OPEN / PARTIAL** pending the two-reader and native-language judgments.
