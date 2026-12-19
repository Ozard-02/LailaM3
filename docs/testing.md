# Testing

> Status: **living reference** · Last verified 2026-12-19.

Single source for test commands, counts, matrices and device status. Current
product status and priorities live in `ROADMAP.md`; the library profiler lives
in `docs/performance.md`.

## Commands

```sh
npm run typecheck
npm run lint
npm test              # Vitest unit tests
npm run test:e2e      # Playwright default matrix
npm run test:e2e:grep -- "playlist|cover" # only matching tests (development)
npm run test:e2e:smoke # 11 critical desktop checks
npm run test:e2e:full  # default + opt-in animation/visual timing checks
npm run test:e2e:slow  # desktop @slow checks
npm run test:e2e:all   # full desktop × mobile matrix
npm run build:web     # production web export with CSP/head injection
npm run build:android # arm64-v8a release APK
npm run build:android:all # both ARM ABIs
npm run profile:core  # large-input core benchmark (not part of `npm test`)
npm run profile:library # web library profiler against the mock server
```

## Current baseline — 2026-12-19

- **435 unit tests in 68 files**.
- **94 default E2E checks**: 82 Chromium desktop, 11 mobile checks and one
  Firefox seek check.
- **11 desktop `@smoke` checks** via `npm run test:e2e:smoke`.
- Typecheck, lint, unit tests, the production web export and the default E2E
  suite pass. `@smoke` passes. The opt-in `@slow` and full desktop × mobile
  matrix were not re-measured after the latest passes.
- `npx expo prebuild --platform android --no-install` succeeds with the local
  Media3, DLNA and shortcuts modules, the Android backup rules and the shortcut
  manifest/XML. The full Android device matrix for the current Media3 build is
  pending.
- The mock server is a development fixture and never holds real credentials.

## Unit coverage

Vitest covers the pure core and wiring contracts:

- Subsonic URL/query building, schemas, retries/backoff, redaction and error
  messages; Navidrome native API URL/auth headers/multipart uploads and JWT
  session handling.
- Pure queue reducer/move helper and the player store: auto-advance decisions,
  queue trash/restore, Media3 adapter state/queue mirror, and persistence.
- Segue discovery/state/handoff, queue command validation and stable device
  naming.
- Offline index/diff/rows/schema/repository contracts, collection manifests and
  recovery; SQLite repositories (offline, queue, pins, exclusions, settings) run
  against Node 22 `node:sqlite`, including migrations, health, backups, restore
  ordering and the recovery gate.
- Stats periods/compute/precise merge, mix planner, playlist access/tag rules
  and smart-playlist ordering.
- DLNA control/parsing, search text/pinyin folding, browser/server switching,
  coalesced storage, download progress and cover sizing.
- Theme contrast (WCAG AA tokens in both themes) and the large-input
  `profile:core` benchmark harness.

## Faster iteration

- During development run only the touched tests:
  `npm run test:e2e:grep -- "lyrics|playlist"` or
  `npx playwright test tests/e2e/app.spec.ts:838` for one test. Run the full
  suite before a commit.
- Playwright starts **one mock server per worker** (ports 4550 + worker index)
  and an auto fixture resets mutable playlist state before every test. No
  manual mock restart is needed.
- Workers default to half the CPU count, capped at **4**. Tests within a file
  also run in parallel. `E2E_WORKERS=1` for serial debugging.
- Prefer `expect.poll` for state that settles asynchronously. Fixed waits are
  kept only where a test samples animation frames or measures motion.

## E2E coverage

Playwright runs against the bundled Navidrome mock and Segue hub
(`scripts/mock-server.mjs`); it never holds real credentials.

- Chromium desktop runs all functional tests; the mobile viewport runs
  `@mobile` / `@both` checks; Firefox runs the native-range progress/seek check.
- A network guard fails unauthorized hosts across fetch, images, audio and
  WebSocket connections.
- The service-worker test asserts `/rest/`, `/api/`, `/auth/`, `/connect/`,
  `/stream` and `/download` never enter a cache.
- Keyboard, focus, player-dialog, skip-link and heading-level checks are part of
  the desktop suite.
- Media Session metadata and `playing` state are asserted after playback starts.
- `queue-align.spec.ts` plays the last album track and asserts opening and
  reopening the queue puts it at the top, including deep queues and scrolling
  without snapping back, on desktop and mobile.
- `motion.spec.ts` covers top-surface Escape, clear-queue parking, slow-swipe
  press guard, lyrics focus, cover-swipe bounds and live reduced motion.
- `performance.spec.ts` toggles Performance mode, checks persistence, that the
  parked player cover is not mounted and that the open cover requests 1x; a
  control keeps the full-size path in normal mode.
- `library-wishes.spec.ts` covers album/trash restore and artist shuffle with
  the background discography append.
- Playlist management E2E covers create (empty or with selected tracks),
  rename, public/private, delete, add/remove tracks, read-only playlists,
  multi-select and track picker; `library-mixes.spec.ts` covers the Mixes empty
  state and generation, keeping tagged mixes out of the Playlists grid.
- Search/browse E2E covers restored Search query, Library tab and search,
  per-playlist filter, and session-only recent searches after Back.
- The multi-server login E2E opens Login → Multiple servers, submits one good
  mock server and one unreachable URL, and asserts the per-server summary.
- `stats.spec.ts` loads mock native scrobble history after a password login,
  checks top artists/play count, exercises the password sheet when the native
  session is missing, switches to the 30-day window, and checks precise Segue
  sessions replace matching scrobbles with a device breakdown.
- `playback-report.spec.ts` plays, pauses, resumes and advances a track, then
  asserts the mock received `starting`, `playing`, `paused` and `stopped` with
  `ignoreScrobble=true`.
- `settings-mobile.spec.ts` navigates the Settings hub on a phone.
- `ui-resilience.spec.ts` covers rotation with the open player, cover-size and
  short landscape windows, mini-player mounting/covers, Settings two-pane draft
  and focus retention, light-theme controls, floating pill geometry and the
  radius ladder.
- `web-head.spec.ts` checks the built CSP, color-scheme, manifest link and
  apple-touch tags.
- `playback-report.spec.ts`, `stats.spec.ts`, `library-mixes.spec.ts`,
  `settings-mobile.spec.ts`, `ui-resilience.spec.ts` and `web-head.spec.ts`
  were added with the listening/storage/UI passes.

## Codec matrix

| Format | Android | Firefox Linux | Chromium Linux |
|---|---|---|---|
| FLAC 16/44.1 | Pending Media3 pass | Pending | Pending |
| FLAC 24/96 | Pending Media3 pass | Pending | Pending |
| FLAC 24/192 | Pending Media3 pass | Pending | Pending |
| MP3 | Pending Media3 pass | Pending | Pending |
| AAC | Best effort | Best effort | Pending |
| Ogg/Opus | Pending Media3 pass | Pending | Pending |

The current Android engine is the local Media3 module; re-run the codec matrix
on hardware before treating these formats as verified. Web codecs are still a
manual matrix; do not claim full web codec support until run.

## Browser matrix

| Feature | Firefox Linux | Chromium Linux |
|---|---|---|
| HTMLAudioElement | Decided | Decided |
| Media Session | Pending | Pending |
| MPRIS / `playerctl` | Pending | Pending |
| CORS direct | Pending | Pending |
| Segue WebSocket | Pending | Pending |
| LAN discovery | Limited | Limited |

## Build and device matrix

Use the wrapper script; it sets JDK 17, Android SDK and ABI:

```sh
npm run build:android          # arm64-v8a: phone/tablet
npm run build:android:lenovo   # armeabi-v7a: Lenovo TB-7305X
npm run build:android:all      # both ARM ABIs in one Gradle run
npm run build:android:test     # fast unminified arm64 test APK
```

- `build:android:test` skips R8/resource shrinking/lintVitalRelease; use it for
  throwaway smoke APKs only.
- Release split contains only `arm64-v8a` and `armeabi-v7a`; `x86_64` is
  emulator-only and intentionally absent. Per-ABI splits live in
  `plugins/withAndroidAbiSplits.js`.
- JDK 17 is required: with JDK 27 Kotlin can fall back to JVM 24 while Java
  tasks target 17, breaking `react-native-image-colors` compilation.
- Keep Gradle incremental/cache warm; do not `clean` between normal builds.
- Build once and install on both devices with `adb install -r`.
- `expo prebuild --platform android --no-install` regenerates `android/`
  (ignored by git) and validates local module/config-plugin wiring.
- Platforms: Android + web/Linux Firefox only. Foldables adapt by window size;
  no hinge/posture detection in v1.

## Device passes

Confirmed on the phone/tablet for earlier builds:

- lock-screen transport and Android notification controls;
- task-removal stop;
- offline restart;
- Wi-Fi ↔ cellular server switching;
- Android codec matrix;
- DLNA casting on a real smart TV;
- gapless playback (user-confirmed);
- Android long-press shortcuts and Samsung Routines picker;
- SQLite M1/M2 migration and force-stop persistence; M4 corrupt/restore/rebuild
  recovery (SM-F766B, 2026-12-04);
- playlist cover upload against real Navidrome (SM-X730/SM-F766B, 2026-11-29),
  pending the 403 `EnableArtworkUpload=false` path.

Still pending:

- Media3 device matrix: notification, lock screen, Bluetooth, audio focus,
  becoming-noisy, gapless, codecs, task-removal stop and offline restart on the
  current module;
- SQLite M3 device parity for queue/pins/exclusions/settings (restart,
  force-stop, reorder/shuffle/repeat, server switch) and legacy JSON cleanup;
- Trash hard-delete prerequisites and queue-trash device test;
- cover-swipe artifact;
- second-device stats/playback and real-library history pagination;
- full screen-reader and contrast pass;
- real-Navidrome web codec/browser and reverse-proxy matrix.

## Rules

- Run typecheck, lint, unit tests and the default E2E suite before a commit.
- Every bug fix gets a test that reproduces it first.
- Keep `src/core` pure; test pure logic in `tests/core` and web flows in
  `tests/e2e`.
- The mock fixture resets mutable playlist state before every test; each worker
  owns its mock port.
