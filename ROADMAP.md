# Laila roadmap

Laila is an alpha Android-first client for Navidrome/OpenSubsonic, with a
first-class web build. This page is the public status summary. Architecture and
design decisions live in [`DESIGN.md`](DESIGN.md); test commands and device
status live in [`docs/testing.md`](docs/testing.md).

**Last updated:** 2026-12-19

## Current state

- Android release builds and the web export are usable today; there is no store
  release yet.
- The Android audio engine is the bundled local Media3 module
  (`modules/laila-player`, Apache-2.0) with a native media session and queue
  mirror. Web uses `HTMLAudioElement` and the Media Session API. Hardware
  validation of the Media3 matrix (notification, lock screen, Bluetooth, audio
  focus, gapless, codecs) is still pending.
- Playlist management, server-side playlist covers, multi-select, browse-state
  restoration and session-only recent searches are implemented. Album artwork is
  read-only; playlist covers are upload-only.
- SQLite local storage (`laila.db`, schema v7) backs queue, offline data, pins,
  exclusions, settings and server preferences on Android. M2 paged offline
  reads, M3 store writes and M4 health checks, backups, recovery gate and
  Android backup exclusion have landed; M3 device parity and removing legacy
  JSON writes remain.
- Listening stats read Navidrome native scrobble history and OpenSubsonic
  `reportPlayback` reports. When a Segue hub exposes precise sessions, the app
  merges exact listened time, skips and devices. Mood mixes are generated from
  history as ordinary tagged playlists; server smart-playlist tags appear as a
  scrollable Home pill row and stay out of the normal playlist grids.
- Settings uses an adaptive hub with a two-pane wide layout, multi-server login
  services and an Account → Services status card. UI refinements landed for
  contrast, the radius ladder, player progress/timer smoothing, the floating
  mini-player pill with a progress rail (no docked or merged chrome), Library
  search focus/restore and the player morph.
- Android launcher shortcuts shuffle the library or a pinned playlist and are
  available in Samsung Routines.
- DLNA/UPnP casting is verified on a real smart TV; DLNA edge cases remain.

## Implemented

### Playback and queue

- Streaming from Navidrome or any OpenSubsonic-compatible server.
- Original FLAC and server-side transcoding to Opus or MP3.
- Play, pause, seek, previous/next, volume, repeat and shuffle.
- Persistent queue with drag reorder, accessible Move up/down actions and
  Alt+↑/↓ keyboard fallback.
- Background playback and Android media notifications/lock-screen controls via
  the local Media3 module.
- Media Session and keyboard transport on the web.
- Queue trash with undo, shuffle/radio exclusions and per-server playlists.
- Queue pre-mount and alignment; row actions resolve from the live queue.
- Native queue sync mirrors Up Next and repeat mode without reloading the active
  item; auto-advance carries media id, index and reason.
- Playback reporting to Navidrome (`reportPlayback`) with a 30 s heartbeat,
  seek detection and `ignoreScrobble=true`.

### Library

- Albums, artists, playlists, genres and favourites.
- Artist shuffle from top songs with a background discography append.
- Virtualised Favourites with an offline-first fallback.
- Server-wide search plus local accent folding, pinyin and initials.
- Pinned albums, playlists and favourites on Home.
- Recently played, recently added and downloaded-only views.
- Album/playlist actions: play next, add to queue, add to playlist, pin.
- Playlist management in-app: create, rename, delete, public/private, search-based
  track picker and batch remove.
- Multi-select on album, playlist and favourites lists with batch queue,
  playlist, download and remove actions.
- Search, Library tab, playlist filter and scroll positions restore on Back.
- Server-side playlist covers via the Navidrome JWT; album artwork is read-only.
- Listening stats screen and Library Mixes filter with generated mood mixes;
  Home shows server smart playlists as scrollable pills.

### Downloads and local storage

- Offline albums, playlists and individual tracks on Android.
- Original, Opus 128 or MP3 192 downloads.
- Size estimate, free-space check and byte-size integrity verification.
- Sidecar manifests recover metadata after an index loss; collection manifests
  preserve album/playlist grouping.
- Downloaded playlists reconcile when opened: new tracks queue, removed tracks
  clean up, shared files stay until no collection uses them.
- Compact offline lookup, keyset-paged Downloads, aggregate library queries and
  paged collection reads backed by SQLite.
- Local download budget with Free up space; collections show their on-disk size.
- Pre-migration snapshot, weekly two-slot backups, startup health checks,
  diagnostics and an explicit recovery gate with latest-backup restore/rebuild.
- Android cloud backup and device transfer exclude Laila's local database,
  audio, covers and legacy JSON state.

### Devices, Segue and shortcuts

- Segue hub discovery, device presence, remote transport and volume.
- “Play on” transfer between devices, including queue and position.
- Launch-time “Continue here” handoff for a playing or paused remote device.
- `getNowPlaying` polling fallback when no hub is configured.
- Queue command validation and stable device names for identical Android
  models.
- DLNA/UPnP speaker discovery and AVTransport casting on Android, verified on a
  real smart TV.
- Android shortcuts: static “Shuffle library” plus one per pinned playlist, with
  Samsung Routines support.

### Privacy and security

- API-key authentication preferred; token + salt supported as a fallback.
- Native Navidrome API session (JWT) is kept in memory on web and SecureStore on
  Android when Remember is on; passwords are never stored.
- Reverse-proxy headers for Authelia, Cloudflare Access and similar gateways.
- Credentials and header values are never logged.
- App-shell-only service worker; `/rest/`, `/api/`, `/auth/`, `/connect/`,
  stream and download requests are never cached.
- CSP meta tag shipped in the single-file web export.
- Multi-server instances can be bound to a Wi-Fi SSID or cellular network; the
  same account can be added to several servers in one pass.

## Next

1. Close SQLite M3 device parity (restart, force-stop, reorder/shuffle/repeat,
   server switch) and remove the legacy JSON writes after one stable release.
2. Complete the Media3 device matrix and verify queue sync, repeat, auto-advance
   and notification controls on hardware.
3. Run the Trash hard-delete implementation once prerequisites are settled
   (explicit Empty trash, delete eligible audio/lyrics, rescan).
4. Finish the cover-swipe investigation fix and verify real-server playlist
   cover behaviour (including `EnableArtworkUpload=false`).
5. Complete a full screen-reader and contrast pass.
6. Build a signed, reproducible release pipeline and validate against real
   libraries, codecs and reverse proxies.

## Known gaps

| Item | State / next |
|---|---|
| Media3 device validation | Main release check: notification, lock screen, Bluetooth, audio focus, gapless, codecs and task-removal stop are pending on the new module |
| SQLite M3 device parity | Schema v7 storage is complete; restart/force-stop/reorder/server-switch device pass pending |
| Trash hard-delete | Planned design; read-only playlist guard already shipped |
| Queue-trash device test | Feature done; explicit device pass still pending |
| Cover-swipe artifact | Old-cover artifact on Android still open |
| Playlist cover real server | Upload verified on a real Navidrome; fallback when artwork upload is disabled still needs a real-server check |
| Artwork palette | Native/real-cover visual check pending |
| Accessibility | Web heading hierarchy, landmarks, skip link, focus styles and contrast tokens are in place; full screen-reader pass remains |
| Long-session performance | Long-session memory and 60 fps/device jank measurements pending |
| Native list performance | Library profile is web-only; native FlashList performance not measured |
| Raw stream / CORS | Real Navidrome `stream?format=raw` and CORS/proxy not re-verified |
| Lyrics full-text search | Out of scope; searches title/artist/album and pinyin |
| Segue edge cases | Add/move/remove commands validated; same-model names carry a stable suffix; last playback without a reachable hub remains |
| Segue remote control | Planned: “Play on” as remote-control mode with Play here / Stop remote |
| SQLite migration | M0–M4 landed, recovery device-tested; M3 device parity and legacy JSON cleanup remain |
| Multi-server track-id collision | Download index stays keyed by track id for LAN/WAN sharing; a future library key could separate distinct servers |
| Web offline | Out of scope v1; Android-only downloads |
| Trash prerequisites | Needs the external downloader endpoint, matching library root and scan access |

## Test baseline

- **435 unit tests in 68 files**.
- **94 default E2E checks**: 82 Chromium desktop, 11 mobile checks and one
  Firefox seek check.
- **11 desktop `@smoke` checks** via `npm run test:e2e:smoke`.
- Typecheck, lint, unit tests, the production web export and the default E2E
  suite pass. The opt-in slow/full desktop × mobile matrix has not been
  re-measured after the latest passes.
- Android prebuild succeeds with the local Media3, DLNA and shortcuts modules;
  hardware validation of the current native build is still pending.

See [`docs/testing.md`](docs/testing.md) for coverage and device status.
