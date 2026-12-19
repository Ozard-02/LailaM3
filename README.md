<p align="center">
  <img src="assets/icon.png" alt="Laila icon" width="112">
</p>

# Laila

**A self-hosted music client for Android and the web.** Built for Navidrome and
OpenSubsonic, with Segue handoff and a calm, adaptive interface inspired by
[Cassette](https://github.com/CassetteLab/cassette).

Laila talks directly to your server. No account, no cloud, no analytics and no
backend of its own.

> **Status: alpha.** Android release builds and the web export are usable today.
> There is no store release yet. See [`ROADMAP.md`](ROADMAP.md) for what is
> verified and what is still being tested.
>
> **Last updated:** 2026-12-19.

## Screenshots

| Home | Library | Player |
|---|---|---|
| [![Home](docs/screenshots/home.png)](docs/screenshots/home.png) | [![Library](docs/screenshots/library.png)](docs/screenshots/library.png) | [![Player](docs/screenshots/player.png)](docs/screenshots/player.png) |

<p align="center"><sub>Home, Library and Player — captured with the bundled mock server, not a real library.</sub></p>

## What is Laila?

Laila is a music client for people who keep their music on their own hardware.
It is **Android-first** — phone, tablet and foldable — with the same codebase
running as a web app on Linux. Firefox is the primary web target; Chromium is
supported as a secondary browser.

The interface borrows Cassette's calm organisation and Apple Music's sense of
motion, but the layout is built around window size rather than device type. One
library, one player, one queue, whether the window is a phone, a split-screen
tablet or a desktop browser.

## Why Laila?

- **Android first, not Android only.** The same screens adapt from a compact
  phone layout to a tablet rail and a desktop sidebar.
- **Segue-native.** Device discovery, remote transport, “Play on” transfer and a
  launch-time “Continue here” handoff are part of the client.
- **Offline that behaves like a library.** Downloaded albums and playlists are
  reconciled with the server, with covers, manifests, collection sidecars and
  integrity checks, backed by SQLite on Android.
- **A real queue.** Reorder, play next, shuffle, repeat, radio top-up and
  exclusions that survive across album, playlist and library playback.
- **Listening history that stays yours.** Stats read Navidrome's native scrobble
  history and OpenSubsonic playback reports; mood mixes are written back as
  ordinary server playlists.
- **Quiet by default.** No third-party requests at runtime, no remote fonts, no
  analytics, no error trackers.
- **Keyboard-first on the web.** Space, arrows, `n`/`p`, `s`/`r`, `f`, `q`,
  `g h`/`g l`/`g d`/`g s` and `?` for help.

## Features

### Listening

- Streaming from Navidrome or any OpenSubsonic-compatible server.
- Original FLAC and server-side transcoding to Opus or MP3.
- Play, pause, seek, previous/next, volume, repeat and shuffle.
- A persistent queue with drag reorder (Alt+↑/↓ keyboard fallback on web).
- The queue pre-mounts off-screen, opens on the playing track and stays aligned
  while scrolling. Up Next and repeat mode are mirrored onto the native queue.
- Background playback and lock-screen/media controls on Android through the
  bundled Media3 module.
- Media Session and keyboard transport on the web.
- Lyrics: OpenSubsonic structured lyrics, LRC fallback and synced auto-scroll.
- Listening stats from Navidrome scrobble history plus precise OpenSubsonic
  playback reports, merged with Segue hub sessions when available.
- Mood mixes generated from listening history and written back as tagged
  Navidrome playlists; server smart playlists appear as scrollable pills on Home.

### Library

- Albums, artists, playlists, genres and favourites.
- Artist shuffle starts with top songs and appends the rest of the discography
  in the background if the queue has not changed.
- Favourites is virtualised and shows downloaded starred tracks while the server
  response refreshes.
- Server-wide search plus local accent folding, pinyin and initials.
- Pinned albums, playlists and favourites on Home.
- Recently played, recently added and downloaded-only views.
- Album/playlist actions: play next, add to queue, add to playlist, pin.
- Playlist management in-app: create (empty or from selected tracks), rename,
  delete, public/private, add tracks with a picker, remove one or many tracks.
- Multi-select on album, playlist and favourites track lists with batch queue,
  playlist, download and remove actions.
- Search, Library tab, playlist filter and scroll positions restore on Back;
  recent searches are session-only.
- Server-side playlist covers: change the cover from the device; album artwork
  always comes from the server.

### Downloads and local storage

- Offline albums, playlists and individual tracks on Android.
- Original, Opus 128 or MP3 192 downloads.
- Size estimate, free-space check and byte-size integrity verification.
- Sidecar manifests so a lost index can still recover downloaded metadata.
- Album/playlist grouping survives an app update or force-stop through
  collection sidecar manifests.
- Downloaded playlists reconcile when opened: new tracks are queued, removed
  tracks are cleaned up, and files are deleted only when no other collection uses
  them.
- SQLite (`laila.db`, schema v7) backs queue, offline data, pins, exclusions,
  settings and server preferences on Android. Downloads page from keyset
  queries; library lists use aggregate queries; the runtime store keeps a
  compact lookup.
- A local download budget with an explicit Free up space action; collections show
  their on-disk size.
- Pre-migration and rotating weekly backups, startup health checks, read-only
  diagnostics and an explicit recovery gate that can restore the latest backup
  or rebuild the database from downloaded files.
- Local data is excluded from Android cloud backup and device transfer.

### Devices and Segue

- Segue hub discovery, device presence, remote transport and volume.
- “Play on” transfer between real devices, including queue and position.
- A launch-time “Continue here” pill for a playing or paused remote device.
- `getNowPlaying` polling fallback when no hub is configured.
- DLNA/UPnP speaker discovery and AVTransport casting on Android, verified on a
  real smart TV.
- Android long-press shortcuts: shuffle the library or a pinned playlist; the
  same shortcuts are available in Samsung Routines.
- Settings → Account → Services shows Navidrome and Segue status. Segue reuses
  the Navidrome login; its hub is auto-discovered and the manual URL stays under
  Advanced unless discovery fails.

### Privacy and security

- API-key authentication preferred; token + salt supported as a fallback.
- Reverse-proxy headers for Authelia, Cloudflare Access and similar gateways.
- Credentials stay on the device in SecureStore on Android; header values are
  never logged.
- The service worker caches only the app shell, never audio or authenticated API
  responses.
- The production web export ships a content-security-policy meta tag; see
  [`docs/csp.md`](docs/csp.md).
- Multi-server instances can be bound to a Wi-Fi SSID or cellular network.
- Add the same username and password to several servers in one pass; each server
  keeps its own saved session.

## Platform support

| Platform | Status |
|---|---|
| Android phone | Primary target, release builds |
| Android tablet / foldable | Supported, window-size adaptive |
| Web on Linux (Firefox) | Supported, first-class |
| Web (Chromium) | Supported, secondary |
| iOS / iPadOS | Future, not v1 |
| macOS / Windows / native Linux | Future, not v1 |
| Android TV / Auto | Future, not v1 |
| Multi-room / stereo pairing | Out of scope for v1 |

## What's next?

- Stabilisation and efficiency: no new features. Close SQLite M3 device parity
  and remove the remaining legacy JSON writes after one stable release.
- Finish the Trash hard-delete design and prerequisites.
- Complete the Media3 device matrix (notification, lock screen, Bluetooth, audio
  focus, gapless, codecs) and verify queue behaviour on hardware.
- DLNA edge cases (notification sync/GENA events) if a device needs them; the
  DLNA cast path itself is verified on a real smart TV.
- Fix the open cover-swipe artifact and complete a full screen-reader and
  contrast pass.
- Signed, store-ready Android builds and a reproducible release pipeline.
- More server and codec validation against real libraries.

See [`ROADMAP.md`](ROADMAP.md) for the current, honest status.

## Segue compatibility

Segue is an upstream protocol for moving playback between a user's devices.
Laila implements the client side:

- discovers the hub next to Navidrome, or uses a manually configured hub URL;
- joins with the same media-server credentials and publishes its device state;
- shows other online devices, their current track and capabilities;
- sends `play`, `pause`, `toggle`, `stop`, `previous`, `next`, `seek`, `jump`,
  `setVolume`, `setQueue`, queue edits, repeat and shuffle;
- receives `setQueue` transfers and resumes the queue, index, position, repeat,
  shuffle order and covers;
- keeps a last-playback record for “Continue here” and for opening the app when
  another device had the music;
- falls back to `getNowPlaying` polling when there is no hub.

Important limits, by design or by the upstream hub:

- Segue's hub expects **one playing device at a time**. A party/multi-room group
  is not implemented; a hub-initiated transfer stops the other player.
- A hub restore without a requesting device is loaded **paused**, so opening the
  app never starts a track by itself.
- DLNA casting is a separate Android output path, not a Segue group.
- Jellyfin id translation and cross-API libraries are out of scope for v1.

## Requirements

- Node.js 22 and npm.
- Android Studio / Android SDK for native builds.
- A Navidrome or OpenSubsonic server.
- Optional: a Segue hub reachable from the devices.
- Web: Firefox on Linux is the reference browser.

## Quick start

```sh
npm install

# terminal 1 — mock Subsonic server + mock Segue hub
npm run mock

# terminal 2 — Expo dev server
npm run web
```

Sign in to the mock with:

- server: `http://localhost:4545`
- username: any value
- password / API key: any value

For a production-like web check:

```sh
npm run build:web
npm run serve:web   # http://localhost:4174
```

### Android release

Use the build script: it sets **JDK 17** and the Android SDK, and builds only
the ARM ABIs that real devices use.

```sh
npm run build:android          # arm64-v8a: phone/tablet
npm run build:android:lenovo   # armeabi-v7a: Lenovo TB-7305X
npm run build:android:all      # both ARM ABIs in one Gradle run
npm run build:android:test     # fast, unminified test APK for arm64
```

APKs are written to `android/app/build/outputs/apk/release/`. The release split
does not include `x86_64`: keep it out so emulator-only native work cannot slow
or break a device build.

JDK 17 is required. With JDK 27 the Kotlin plugin falls back to JVM 24 while
the Java tasks target 17, and `:react-native-image-colors:compileReleaseKotlin`
fails with an inconsistent JVM-target error. Override `JAVA_HOME`,
`ANDROID_HOME` or `ANDROID_SDK_ROOT` if the defaults do not match your machine.

For UI iteration do **not** rebuild a release APK every time: use `npm run web`
or a debug build with Metro. Use the release build only for the final device
smoke. Build once and install on both devices with `adb install -r`; see
[`docs/testing.md`](docs/testing.md) for JDK/cache notes and device status.

## Tests

```sh
npm run typecheck
npm run lint
npm test              # Vitest unit tests
npm run test:e2e      # Playwright default matrix
npm run test:e2e:smoke # 11 critical desktop checks
npm run test:e2e:grep -- "playlist|cover" # focused run
npm run test:e2e:full  # default plus opt-in animation/visual timing checks
npm run test:e2e:all   # full desktop × mobile matrix
```

Current baseline: **435 unit tests in 68 files**, **94 default E2E checks**
(82 Chromium desktop, 11 mobile, one Firefox seek check), plus an **11-check
desktop `@smoke` tier**. Typecheck, lint, unit tests, the production web export
and the default E2E suite pass. See [`docs/testing.md`](docs/testing.md) for
coverage, codec/browser matrices and device status. The mock server is a
development fixture and never holds real credentials.

## Architecture

Laila uses a **core / ports / adapters** split:

```text
app / components / stores
        │
        ▼
      ports  ◄──── adapters (native / web)
        ▲
        │
      core (pure)
```

- `src/core` — Subsonic, Navidrome native API, queue, offline, storage
  repositories, Segue, search, stats, playlist and validation. No React, React
  Native, audio engine or browser imports.
- `src/ports` — interfaces for audio, storage, offline files, network and DLNA.
- `src/adapters` — native, web and SQLite/localStorage implementations.
- `src/stores` — Zustand state built on the pure core.
- `src/components`, `src/ui`, `app` — screens and design-system primitives.
  See [`STRUCTURE.md`](STRUCTURE.md) for the source layout and layer rules and
  [`DESIGN.md`](DESIGN.md) for architecture detail.

### Stack

- TypeScript strict, Expo, React Native, React Native Web, Expo Router.
- StyleSheet + design tokens, Reanimated + Gesture Handler.
- React Query for server data; Zustand for player and local state.
- Valibot at the server boundary.
- Android audio: local Expo Media3 module (`modules/laila-player`, Apache-2.0)
  with a native media session and queue mirror.
- Web audio: `HTMLAudioElement` and the Media Session API.
- Images: `expo-image`; artwork palette extraction with a neutral fallback.
- Storage: SQLite (`laila.db`, schema v7) behind typed repositories on Android
  for queue, offline data, pins, exclusions, settings and server preferences;
  JSON/localStorage stays for web behind the same contracts and for migration,
  diagnostics and recovery sidecars. SecureStore holds credentials on Android.

## Documentation

| File | Contents |
|---|---|
| [`ROADMAP.md`](ROADMAP.md) | Implemented, verified and remaining work |
| [`DESIGN.md`](DESIGN.md) | Architecture, audio, storage, Segue and UI system |
| [`STRUCTURE.md`](STRUCTURE.md) | Source layout and layer rules |
| [`docs/testing.md`](docs/testing.md) | Test commands, matrices and device status |
| [`docs/changelog.md`](docs/changelog.md) | Dated implementation history |
| [`docs/storage.md`](docs/storage.md) | SQLite schema, repositories, backups and recovery |
| [`docs/listening.md`](docs/listening.md) | Listening stats, playback reports, mixes and smart playlists |
| [`docs/android-shortcuts.md`](docs/android-shortcuts.md) | Launcher and Samsung Routines shortcuts |
| [`docs/performance.md`](docs/performance.md) | Library profiling and measured performance work |
| [`docs/csp.md`](docs/csp.md) | Web content-security notes |
| [`docs/accessibility.md`](docs/accessibility.md) | Keyboard and screen-reader notes |
| [`docs/dlna.md`](docs/dlna.md) | DLNA/UPnP discovery and casting |
| [`docs/server-switching.md`](docs/server-switching.md) | Wi-Fi/cellular server instances |
| [`docs/motion.md`](docs/motion.md) | Motion spec and performance rules |
| [`CONTRIBUTORS.md`](CONTRIBUTORS.md) | People and tools that shaped Laila |

## Contributing

Small fixes and focused pull requests are welcome. Before a larger change,
open an issue or discussion first. Keep the core pure, avoid new dependencies
unless they replace something substantial, and run typecheck, lint, unit tests
and the default E2E suite before opening a PR.

## License

Laila is released under the MIT License. See [`LICENSE`](LICENSE) for the full
text.

The Android audio engine is built on AndroidX Media3, which is licensed under
Apache-2.0.

## Acknowledgments

- [Navidrome](https://www.navidrome.org) and the
  [OpenSubsonic](https://open.subsonic.org) community, for the server and API
  that make this possible.
- [Cassette](https://github.com/CassetteLab/cassette), for the organisation and
  presentation ideas that shaped the interface.
- The Segue protocol and hub authors, for the device-handoff model.
- The Expo, React Native, Reanimated and React Native Web communities.
