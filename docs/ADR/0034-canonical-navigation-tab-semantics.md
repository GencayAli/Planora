# ADR 0034: Canonical destination tabs

**Status:** Accepted for Phase 7A-1.2, 2026-12-05

## Decision

The five active destinations are a tab interface in the current `PrototypeApp`. Expo Router's seven normal Web routes each mount the same application with an `initialScreen`; selecting a destination afterward changes the component's `screen` state without navigating the URL. Notes notebook, section, page, and editor stages remain inside that Notes destination. Treating the controls as page links with `aria-current="page"` would describe a URL transition that the current interaction does not perform. This decision does not change routing.

A shared `NavigationTab` component supplies the semantics and keyboard behavior for all three visual themes. Each theme presents the five controls in a `tablist` and labels the active scroll panel as a `tabpanel`. Every tab has a localized accessible name, a stable ID and `aria-controls` relationship to that panel. The panel's `aria-labelledby` points to the active tab. The active tab exposes `aria-selected="true"` and `tabindex="0"`; four inactive tabs expose `aria-selected="false"` and `tabindex="-1"`. Arrow keys, Home, and End move focus and activate tabs on Web. Enter, Space, touch, and pointer activation continue through `Pressable`. The existing `accessibilityState.selected` remains for native, with React Native's typed `aria-selected` alias for Web output.

## Rationale and limits

The former three theme-specific `Pressable` implementations passed `accessibilityState={{selected: ...}}`. The installed React Native Web 0.21 DOM mapper did not render that property as `aria-selected`, so the active Today tab had a `role` and name but no selected state. `aria-selected` is a supported React Native accessibility alias and is forwarded by the Web mapper. Centralizing this contract prevents the themes from drifting while leaving each theme's visual styles and layout in place.

The correction is scoped to destination navigation. It does not repair other controls that may rely on `accessibilityState`, the static Web document `lang="en"`, or any routing, persistence, schema, backup, or restore behavior. Actual screen-reader announcements and native platform behavior remain acceptance work. See the [Phase 7A-1.2 report](../PHASE7A_1_2_NAVIGATION_ACCESSIBILITY.md).
