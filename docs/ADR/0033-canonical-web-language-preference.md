# ADR 0033: Canonical Web language preference

**Status:** Accepted for Phase 7A, 2026-12-04

## Decision

The five active destinations use a dedicated EN/DE/TR UI catalog in `src/prototype/i18n.ts`. Active components translate only interface copy. Titles, descriptions, note text, record identifiers, ISO fields, and user-entered values pass through unchanged. An unknown translation key displays its English source. Uppercase design captions use a locale-aware uppercase translation of the matching key.

Language is a separate Settings preference under `planora.settings.language.v1` in the existing Expo SQLite key-value store. The root composes `LanguageProvider` after the existing storage, recovery, maintenance, and design gates. Writes use the existing Settings backup admission path and a maintenance epoch lease. The language selector displays English, Deutsch, and Türkçe in all three design identities. Changing the language rerenders the active views without changing feature records or the design preference.

The default is English when no language preference exists or reading fails. An unrecognized stored value is **not rewritten**: English is displayed with a visible Settings error until a user chooses a supported language. A failed write leaves the prior selection visible and reports an error.

Locale-aware `Intl.DateTimeFormat` formats presentation dates, month names, weekdays, and Today copy. Stored ISO dates, zone identifiers, and appointment instants do not change. Date text inputs continue to use their existing ISO contract.

## Boundaries and consequences

No feature database schema or migration changes. The language key is a device UI preference; the current backup-only payload has no language field. Phase 7A does not change backup or restore semantics or expose a production file operation. Recovery and Web Lock gates remain mounted before Settings. The existing legacy `src/core/i18n.ts` catalog remains for unmounted code; this ADR does not reconnect that code.

Installed-web browser acceptance, real screen reader behavior, zoom and native parity require separate evidence before broad multilingual or WCAG claims. See [Phase 7A acceptance](../PHASE7A_WEB_USABILITY_ACCEPTANCE.md).
