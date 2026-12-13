# ADR 0036: Deterministic early Web language

**Date:** 2026-12-06. **Status:** Accepted for the authorized Phase 7A-1 remediation. This supersedes the browser-language fallback in [ADR 0035](0035-early-storage-notice-localization.md).

## Context

The static Web shell declares `lang="en"`. Ownership and recovery gates render before SQLite can safely supply the saved application language. The earlier browser-language fallback rendered a German waiting notice in an English static document when the export host exposed `navigator.language=de-DE`.

## Decision

Before the saved preference is available, a storage notice uses the current supported document language and otherwise English. The static shell and its waiting notice therefore both use English. After the existing storage, recovery, maintenance, and preference gates complete, `LanguageProvider` uses the saved EN/DE/TR preference and updates `<html lang>` with the visible application language. No browser-language guess or second preference store is introduced. A brief English safety notice may precede a saved German or Turkish application; the interactive destinations remain gated until the saved language is ready.

The order of Web Lock ownership, recovery, database initialization, and maintenance is unchanged. The safety meanings of the notices and all persisted records remain unchanged. Actual screen-reader announcements and the perceived transition remain Phase 7A-1 human acceptance work.

## Verification

The `planora-shell-1353c34f1f02` export declares English and contains an English waiting notice on all five application HTML routes. Disposable-profile Chrome checks passed fresh English startup, saved EN/DE/TR reload and browser restart, offline startup, and synthetic record fingerprint preservation. The original owner profile was not inspected or reset.
