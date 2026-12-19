# DESIGN — Laila

Status: **living architecture note**, last verified 2026-12-19. It documents the
architecture, audio, storage, Segue and UI decisions behind Laila. See
`ROADMAP.md` for what is implemented and verified, and [`STRUCTURE.md`](STRUCTURE.md)
for the current source tree.

## 1. Shape

```text
Android / Web (Firefox, Chromium)
   │
   ├── Expo / React Native / React Native Web
   │
   ├── Subsonic API ──────► Navidrome   (/rest/*, audio streams, covers)
   │
   ├── Navidrome native API ──► /api/*  (JWT: scrobble history, covers, metadata)
   │
   └── Segue (optional) ──► hub         (/connect/v1/*, WebSocket)
```

One app, one design system, one application model. Audio always comes from the
media server; the hub only relays control. No backend of our own.

## 2. Three-layer architecture (DECISA)

```text
app/            Expo Router routes
src/
├── core/       pure TypeScript: subsonic, navidrome, segue, queue, offline,
│               storage, stats, playlist, models and utils
├── ports/      interfaces: AudioEngine, KVStore, OfflineFiles,
│               NetworkMonitor and DlnaDiscovery
├── adapters/   native/, web/ and storage/ implementations
├── services/   wiring: query client, storage, audio, network, native sessions
├── stores/     Zustand stores
├── hooks/      React hooks
├── theme/      tokens, palette, typography, motion
├── ui/         primitives and design-system components
├── components/ feature components
└── utils/      formatting and haptics
```

Rules:

- `core/` must not import React, React Native, Zustand, audio libraries, browser
  APIs or platform modules; ESLint enforces this.
- `ports/` defines contracts only; no platform code.
- `adapters/native/` and `adapters/web/` implement ports via `.native.ts` /
  `.web.ts` files.
- One package; no monorepo/workspaces preventively.
- Queue is a pure reducer; Zustand uses it, the reducer never imports Zustand.
- The application queue model is authoritative; the native player keeps a
  technical queue that stays synchronised with the model.

### Ports

| Port | Android | Web |
|---|---|---|
| AudioEngine | local Media3 module (`modules/laila-player`) | HTMLAudioElement |
| KVStore | SQLite-backed repositories; SecureStore for secrets | localStorage |
| OfflineFiles | FileSystem | not in v1 |
| NetworkMonitor | NetInfo + SSID | no-op (browser SSID unavailable) |
| DlnaDiscovery | local Expo module (SSDP) | not supported |

## 3. Stack (DECISA unless noted)

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript strict | Shared logic, safety at boundaries |
| Framework | Expo + React Native + React Native Web | Android-first, real web |
| Routing | Expo Router | File routing, real URLs, deep links, nested layouts |
| Styling | StyleSheet + design tokens | No NativeWind/CSS framework |
| Motion | Reanimated + Gesture Handler | 1:1 gestures, springs, kinetic feel |
| Server data | React Query | Cache, invalidation, refetch, loading states |
| App state | Zustand (player, UI, local shared) | Small, no provider pyramid |
| Validation | Valibot | Typed schemas at response boundaries |
| HTTP | native fetch | No heavy Subsonic SDK |
| Lists | FlashList on native; windowed FlatList on web | Virtualisation, 60 fps |
| Images | expo-image | Caching, placeholder, auth-friendly |
| Storage | SQLite (`laila.db`) behind typed repositories on Android; localStorage on web; SecureStore for credentials | Transactional local state, paged reads, isolated secrets |
| Audio Android | local Media3 module (`modules/laila-player`) | Background, media session, New Architecture; Apache-2.0 |
| Audio web | HTMLAudioElement | Simpler, CORS-friendly, Media Session |
| Tests | Vitest, Playwright | Core and web; Android passes are manual |
| i18n | English UI in v1; i18next deferred | No runtime i18n dependency yet |

No Tauri, no React Native Windows/macOS, no native Linux packaging in v1.
No Flutter, no Capacitor, no Next.js. Native code is limited to the local Media3,
DLNA and shortcuts modules.

## 4. Design system

### 4.1 Principles

- One visual identity; adaptive layouts driven by window size, not device type.
- Apple Music feel, Cassette organisation; not a copy of Cassette.
- Motion is part of the product, not decoration.
- Accessibility, focus, contrast and reduced motion are requirements.

### 4.2 Tokens

- Color: base palette + artwork-derived palette
  `{background, wash, elevated, accent, on, onVariant, divider}`. Neutral
  fallback when extraction fails (CORS, decode error). Text contrast is checked
  against WCAG AA in both themes.
- Typography: system font; weight-based hierarchy; negative tracking on display
  titles; no `bold` everywhere.
- Spacing: 4-based scale.
- Radius ladder: artwork 10, card 16, sheet 22, pill full. Use the nearest rung
  instead of ad-hoc 8/12/14/18 surface radii.
- Elevation: layered surfaces, hairline borders, subtle shadows; not fully flat.
- Motion: defined durations/curves/springs; reduce-motion variant.
- Blur: avoid heavy real-time blur. Use a 32px cover upscaled + `blurRadius` +
  tint, with solid fallback.

### 4.3 Adaptive navigation

| Window width | Navigation |
|---|---|
| < 600 | Bottom tabs |
| 600–899 | Navigation rail |
| >= 900 | Sidebar |

- Phone: bottom tabs; full-screen player. The mini player is a floating pill
  above the tab bar, with horizontal skip swipes and a 2px progress rail along
  its bottom edge. Phone mini player and tabs stay separate (no merged dock).
- Tablet: navigation rail; two-pane detail when space allows; the mini player
  stays a floating pill.
- Desktop web: sidebar; persistent floating pill; keyboard-first.
- Wide and short-wide windows also keep the floating pill; no docked
  now-playing bar.
- Foldable: window-size adaptive; no hinge-posture detection in v1.
- Z Flip outer display: compact layout at small width and short height, with a
  compact player and Home/Login hero; full layout unfolds.
- Short-height fallback is driven by window height, not platform checks.

### 4.4 Motion and gestures

- 1:1 finger tracking: element follows the finger without perceptible lag.
- Scaled transforms: press ~0.96–0.98; drag lift ~1.02–1.05.
- Queue drag-and-drop: Gesture Handler + Reanimated; long-press lift, haptic
  ticks, spring settle. Keyboard alternative: Alt+↑ / Alt+↓.
- Player morph uses measured rects and springs for position/scale; surface,
  scrim and details fade on threshold-timed 140 ms timings.
- Cover swipe supports previous/next with clipped stages; lyrics cover swipes
  within its column.
- Respect `prefers-reduced-motion` / system reduce motion; performance mode
  forces the reduced-motion path and disables blur/2x covers.

### 4.5 Keyboard (web/desktop)

- Space: play/pause.
- Arrows: navigation or seek by context.
- Enter: open/confirm.
- Esc: close/back (queue sheet before player; child modal owns Escape).
- `/`: search.
- Alt+↑/↓: reorder queue.
- Document conflicts with browser/input fields; no keyboard trap.

### 4.6 Settings

- Adaptive hub + detail. `app/(main)/settings/` has `_layout` (two-pane shell at
  ≥ 920dp), `index` (phone hub) and `[section]` (detail). Wide screens keep the
  category list (320dp, 380dp at ≥ 1200dp) beside the detail pane (720px content
  column); narrow screens drill in with a back button.
- The detail wrapper keeps a stable keyed slot across the threshold so drafts
  and focus survive rotation; two-pane keyboard focus stays on the selected
  category row.
- Hub rows carry live value summaries. Categories: Account, Playback, Downloads
  and storage, Appearance, Gestures, About.
- `SettingsCard` is the only card surface; `SettingRows` keeps rows contiguous
  with hairline separators; card titles step from h3 to h2 through
  `SettingsCardHeadingContext`.
- Short enums use `OptionGroup` pills; hinted or long lists use `SelectRow`.
  Text inputs commit explicitly, and every other control applies immediately.
- Account → Services shows Navidrome and Segue status; the Segue hub URL stays
  under Advanced unless discovery fails.

## 5. State and data

- React Query owns server data (library, album, playlist, search, now playing,
  stats).
- Zustand owns player, queue view state, UI state and local shared state.
- `core/queue` is a pure reducer: `queue`, `index`, `upNext`, `originalQueue`,
  `repeat`, `shuffle`.
- Persist the queue, index, repeat, shuffle, originalQueue and volume through
  the queue repository (SQLite on Android, JSON behind the same contract on
  web). Playback position is not persisted across a process restart; restore
  the queue paused and load explicitly on play.
- Shuffle/unshuffle restores original order and re-finds the current track;
  `upNext` drains before `queue[index+1]`.
- Optional `savePlayQueue` is for continuity; it is never the source of truth.
- Smart playlists tagged `#laila-smart:<key>` by the server are read-only in the
  app: Home shows them as ordered scrollable pills and normal grids hide them.
  Mood mixes tagged `#laila-mix` are generated in-app and written back as
  ordinary playlists.

## 6. Authentication and storage

### 6.1 Auth

- Preferred: OpenSubsonic API key (revocable); detect `apiKeyAuthentication`.
- Fallback: token + salt (md5). One stable salt per session, also for image cache.
- Custom HTTP headers for reverse proxies.
- Never store password. Logout clears credentials, queue, caches.
- Multiple saved instances of the same library (home Wi-Fi, cellular, public URL)
  may carry a `network` binding (`SSID` or `__cellular__`); switching falls back
  to the remembered unbound instance.
- The login screen can add the same username and password to several servers in
  one pass; each server stores its own session.
- The Navidrome native API uses a JWT via `X-ND-Authorization`. The JWT stays in
  memory on web; Android stores it in SecureStore when Remember is on and
  refreshes it from response headers. A missing or expired session opens the
  one-time password sheet; the password is not stored.
- The download index is keyed by **song id**, not server URL, so downloaded
  state survives address changes. Queued downloads use the current address;
  in-flight ones keep theirs.

### 6.2 Storage

| Data | Android | Web |
|---|---|---|
| Settings, preferences, per-server trash ids | SQLite `preferences` / `server_preferences` | localStorage |
| Secrets (server auth, Segue device id, remembered JWT) | SecureStore | memory/session; remember-me opt-in for token+salt |
| Queue, offline index, pins, exclusions | SQLite (`laila.db`, schema v7) | JSON/localStorage behind the same repository contract |
| Offline audio | FileSystem (`laila-downloads`) | not in v1 |
| Covers | FileSystem (`laila-covers`) + image cache | HTTP/image cache |
| Backups / recovery | `laila.db-backup`, `-backup-1`, `-backup-2` plus recovery sidecars | n/a |

- `KVStore` is async even if a backend is sync, for a uniform contract.
- SecureStore is for credentials only; domain state lives in SQLite on Android.
- SQLite runs WAL with `synchronous=FULL`, `secure_delete=ON` and
  `foreign_keys=ON`. A dirty/unclean start runs `quick_check` before migrations.
- Schema migrations are append-only. A pre-migration snapshot and two rotating
  weekly backups protect recovery; the database and local files stay out of
  Android cloud backup and device transfer.
- JSON state remains only for migration, export, diagnostics and recovery
  sidecars. A `laila.storage.backend` marker makes SQLite authoritative after
  the first successful open; a later failure shows the explicit recovery gate
  instead of falling back to stale JSON.

See [`docs/storage.md`](docs/storage.md) for schema, repositories and recovery.

## 7. Audio

### 7.1 Android

- Local Expo module `modules/laila-player` built on AndroidX Media3 1.11.0
  (`media3-exoplayer` + `media3-session`, Apache-2.0), New Architecture.
- `LailaPlaybackService` owns the ExoPlayer and MediaSession; the JS adapter
  (`src/adapters/native/audio.native.ts`) talks to it through a controller and
  mirrors the effective queue without reloading the active item.
- Development Build required; Expo Go is not the reference.
- Background playback, lock-screen/media controls, seek, next/previous, gapless
  and resume after background are supported; the full device matrix is pending.
- The JS player store remains authoritative for queue, shuffle, repeat and
  Up Next; `syncQueue` aligns the native queue, `skipToIndex` guards against a
  stale native queue and `setRepeatMode` mirrors repeat.

### 7.2 Web / Linux

- One HTMLAudioElement; no Web Audio as main engine.
- Media Session API for metadata/actions.
- Verify MPRIS via `playerctl` on real Firefox; do not promise identical
  behaviour everywhere.
- Test minimize/close, hardware keys, multiple audio tabs.

### 7.3 FLAC, streaming, quality

- Test FLAC 16/44.1, 24/96, 24/192; MP3; Ogg/Opus; AAC best effort.
- Use original streaming or server-side transcoding to Opus/MP3; verify with
  `ffprobe`, Range and seek.
- Network quality: original on Wi-Fi; mobile optional transcode with
  `maxBitRate`.
- Never claim bit-perfect output; the OS may resample.
- Gapless: native Media3 is the target; web HTMLAudioElement is not guaranteed.
- Playback reports (`reportPlayback`) send starting/playing/paused/stopped with
  a 30 s heartbeat and `ignoreScrobble=true` so classic scrobbling remains the
  source of play counts.

### 7.4 Errors

- Retry re-resolves stream URL; tokens/salts may have changed.
- Show codec/transcode fallback when a format fails.
- Never log auth parameters.

## 8. Offline (Android v1)

- `OfflineRepository` holds the compact runtime lookup, cover map, collection
  summaries and paged queries; `OfflineFiles` handles audio files.
- SQLite on Android; web keeps a JSON-backed adapter behind the same contract.
- Downloads use the `download` endpoint (original file) or server transcoding.
- Before download: estimated size, free space, cancel, optional quality.
- After: size, integrity verification, readability, repository update.
- Parallel downloads, pause/resume/cancel, speed, shared-song semantics, cover
  cache and index sync.
- Sidecar manifests recover metadata after an index loss; collection sidecars
  preserve album/playlist grouping across update or force-stop.
- Offline mode shows/plays only downloaded content; a local budget and Free up
  space action control disk use.
- Ports are designed so web can add offline later.

## 9. Segue

- Pure TypeScript in `core/segue`; no React/RN/Zustand/audio imports.
- Discovery: probe `B/connect/v1/info`, manual URL, cache per sign-in.
- Device identification, hello, state reporting, device list, last playback,
  move here, play on and transfer via `setQueue`.
- Queue commands (`add`, `move`, `remove`) validate ids, bounds and integer
  indices; invalid commands report failure. Identical Android models carry a
  stable device name suffix.
- `getNowPlaying` polling fallback works without a hub.
- Optional stats extension: when a Segue hub advertises stats, the app pages
  precise playback sessions and merges them with scrobble history. Without it,
  stats use scrobble history and track-length estimates.
- Multi-room/stereo pairing is out of scope v1.
- Use upstream; track releases; fork only if a needed feature is missing/broken.

## 10. Network, CORS, security

- Rule: no requests to hosts other than those explicitly configured by the
  user (Navidrome, Segue hub, declared endpoints). No CDNs, remote fonts,
  analytics, trackers, third-party images or telemetry.
- CORS: do not assume Navidrome allows it; preferred solution is a same-origin
  reverse proxy. No proprietary backend to bypass CORS.
- Without CORS: palette extraction falls back to neutral; ReplayGain via Web
  Audio unavailable; volume via HTMLAudioElement only.
- CSP: the policy ships in the single-file web export via post-export head
  injection (`scripts/inject-web-head.mjs`); see [`docs/csp.md`](docs/csp.md).
  Do not widen it with wildcards beyond the bounded user-host origins.
- Playwright network guard: fail on unauthorized hosts; cover fetch/img/audio/ws;
  assert no secrets in logs.
- Redact `t`, `s`, `apiKey`, `p` in URLs, query strings and error messages.
- HTTPS only in production; `http://localhost` for dev.
- No `dangerouslySetInnerHTML` with untrusted data; treat metadata as untrusted.
- Native API errors log stage names and status codes, never credentials.

## 11. Lists, images, i18n

- FlashList on native; the web Library uses a windowed `FlatList`
  (`AlbumShelf.web.tsx`). TanStack Virtual is not currently installed.
- `expo-image` with lazy loading, placeholder, server-side size; stable salt.
- English-only UI in v1; keep copy out of components where a future i18n pass
  needs to extract it. No remote fonts; system font.

## 12. Testing

Commands, current counts, codec/browser matrices and device status live in
[`docs/testing.md`](docs/testing.md). Architecture-level rules:

- Vitest tests the pure core: Subsonic parsing, Navidrome native API, queue
  transitions, Segue mapping, SQL repositories, offline logic, stats, mix
  planner and palette math.
- Playwright tests web flows against the mock server: login, multi-server,
  browse, playback, playback reports, stats, mixes, queue edits, covers,
  settings, player/queue layout, reload/resume, logout and the network guard.
- Android passes are manual on phone/tablet.
- Every bug fix gets a test that fails before the fix.

## 13. Performance and background

- Current direction (2026-12-19): incremental, measured refactors; no new
  features. See [`docs/performance.md`](docs/performance.md).
- Background playback keeps audio engine + minimal state; pause animations,
  blur, palette extraction, image decoding, prefetch and polling cadence.
- Web: `visibilitychange` pauses animation loops and heavy work.
- Android: foreground service for playback; release when stopped.
- Bounded LRU caches for images/palettes/library; release bitmaps on eviction.
- Measure peak RSS and frame times on mid-range Android; set budgets.
- Profile long sessions for leaks.

## 14. Deployment

- Web: static bundle, servable from a subpath; router base and asset base must
  match. Default: same origin as Navidrome via reverse proxy.
- No runtime env vars; server URL is entered by the user.
- Android: local Gradle release builds via `scripts/build-android.sh`
  (`npm run build:android` / `build:android:all`), ARM-only by default.
- Desktop native packaging: out of scope for v1.

## 15. Extensions

Laila v1 ships no runtime plugin loader, marketplace or remote code loading.
All behaviour is part of the reviewed bundle; any future extension mechanism
needs a sandbox and signing decision first.
