# Planora

Planora is an offline-first personal productivity app for Android, iOS, and the web. This repository contains **Phase 0 only**: an Expo/React Native foundation, a small design-selection shell, quality gates, and architectural decisions. Calendar, Notes, Tasks, Dashboard, and Profiles have no product functionality yet.

## Start

Use Node.js **22.13 or newer** and npm. The existing machine-wide Node 20.17 is too old for Expo SDK 58.

```sh
npm ci
npm start
```

For a browser, run `npm run web`. For a production web bundle and offline shell, run `npm run build:web`. Installable PWA metadata and icons are in `public/`; the build generates `dist/sw.js` to cache static files. Hosting must send COOP and COEP headers (see `public/_headers`, supported by some static hosts), serve the app over HTTPS, and fall back to `index.html` for app routes.

Run checks with `npm run check`, or separately with `npm run typecheck`, `npm run lint`, `npm run boundaries`, and `npm test`. No emulator or physical-device validation is implied by these commands.

## Structure

```text
src/app/                        Expo Router entry and composition root
src/features/settings/          First concrete feature boundary: design preference
  domain/                       Design identifiers and validation
  application/                  Repository contract and use cases
  infrastructure/               SQLite-backed preference adapter
  presentation/                 Provider and temporary shell compositions
scripts/                         Import-boundary check and PWA build step
tests/                           Contract and architecture checks
docs/                            Requirements, decisions, risks, roadmap
public/                          PWA manifest, icons, hosting headers
```

New features should follow the conceptual `domain / application / infrastructure / presentation` split when each layer has real code. See [Architecture](docs/ARCHITECTURE.md) and [Roadmap](docs/ROADMAP.md). This repository does not read or import any prior Planora project or database.
