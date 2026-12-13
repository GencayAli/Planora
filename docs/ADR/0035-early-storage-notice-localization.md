# ADR 0035: Early storage notice localization

**Supersession:** The browser-language fallback below was replaced by the deterministic document-language/English policy in [ADR 0036](0036-deterministic-early-web-language.md) after the owner authorized startup language alignment on 2026-12-06. The static mismatch described here is the pre-remediation finding.

**Date:** 2026-12-06. **Status:** Accepted for Phase 7A-1 localization polish.

## Context

Web ownership and recovery gates render before the saved application language can be read from SQLite. The six safety notices previously appeared only in English. Moving the language provider ahead of storage ownership would change storage startup ordering and is outside this localization phase.

## Decision

The notices use the existing `translateUi` catalog. When `LanguageProvider` has loaded, `WebStorageReadinessGate` passes its effective language. Earlier ownership and recovery notices choose German or Turkish from an already localized document, then from the browser language, and otherwise use English. The saved preference is unavailable during export rendering. A 2026-12-06 read-only check of the actual export found a German waiting notice under static `lang="en"`, because the export host exposed `navigator.language` as `de-DE`. The original expectation of an English static fallback therefore does not hold for this build; the startup document-language mismatch is pending separate accessibility review and any correction needs new authorization.

No preference key, stored record, database schema, ownership gate, or recovery gate is changed. The safety meanings of “not opened” and “not changed” remain explicit in each translation. The browser-language fallback is a best effort before preference hydration; it is not evidence that the saved choice was read. Screen-reader behavior and native quality remain subject to human acceptance.
