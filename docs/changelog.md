# Changelog

Dated implementation history. Current status and priorities live in
`ROADMAP.md`; test commands and matrices live in `docs/testing.md`.

## 2026-12-18

Library search focus retention, player polish and final floating chrome.

- Library keeps one persistent `VirtualList` across browse tabs and search so the
  header search input never unmounts; the restored query shows complete results
  without a partial frame, and focus/keyboard state survives query clearing.
- Player close restored threshold-timed 140 ms surface/scrim/details fades while
  the spring drives position/scale; the compact progress rail pauses while the
  full player is open.
- Removed the mini-player swipe hint text and dropped the dead non-compact bar
  branch; the floating mini-player pill stays above the bottom tabs.
- Test baseline: 435 unit tests, 94 default E2E checks, 11 smoke checks.

## 2026-12-16

UI preview: radius ladder, docked wide bar and phone merged dock experiments.

- Radius tokens standardised: artwork 10, card 16, sheet 22, pill full. Sheets,
  cards, artwork, rows, skeletons and controls moved off ad-hoc radii.
- Docked wide bar and merged phone player+tabs concepts were previewed and
  rejected/reverted; the floating pill + tabs layout stays everywhere.
- Radius ladder and floating-pill geometry coverage added to UI E2E.

## 2026-12-15

Settings hub, multi-server services and UI resilience.

- Settings split into an adaptive hub with a two-pane wide layout
  (`app/(main)/settings/`): Account, Playback, Downloads and storage,
  Appearance, Gestures, About. Drafts and focus survive crossing the two-pane
  threshold.
- Account → Services shows Navidrome and Segue status with auto-discovered hub
  details; manual hub URL stays under Advanced unless discovery fails.
- Multi-server login adds the same username/password to several servers in one
  pass and reports per-server results; auth server verification is deduped and
  sessions/caches are per-server.
- UI resilience: rotation-safe player morph, cover-size/short landscape player,
  light-theme soft surfaces, 44 px targets, bucketed covers, persistent mini
  player, two-pane Settings persistence, Lilac accent, and a steady 60 fps
  player close on SM-X730.

## 2026-12-05

Smart playlists on Home.

- Server playlists tagged `#laila-smart:<key>` are shown as an ordered,
  scrollable pill row on Home (`Laila · ` prefix stripped) and hidden from the
  normal Home/Library playlist grids. The app only reads them.
- Documentation index and status pages refreshed.

## 2026-12-04

Storage recovery hardening and stats fixes.

- SQLite M4 recovery verified on SM-F766B: corrupt database showed the recovery
  gate; restore kept queue/pins and a `-before-restore` copy; rebuild kept
  albums/audio and backups while resetting queue/pins/settings.
- Pre-migration/routine backups, dirty migration marker, clean-shutdown health
  checks, read-only diagnostics and backup exclusion fixed for plain paths and
  `file://` URIs.
- Listening time displays in minutes; Navidrome `/api/song` uses the `_filters`
  query parameter; playback timer/progress smoothing landed.

## 2026-12-03

Listening stats, mood mixes, SQLite M3, CSP and accessibility.

- Listening stats Phase 1: `/api/scrobble` history through the existing
  Navidrome JWT, stats screen with periods, top lists, clock, months and streak.
- Phase 2: OpenSubsonic `reportPlayback` with 30 s heartbeat, pause/resume,
  seek detection and `ignoreScrobble=true`; classic scrobble unchanged.
- Phase 3: precise Segue session merge (exact listened time, skips, devices)
  when the hub advertises stats; scrobble-only periods keep the estimate.
- Library Mixes filter and mood-mix generation (`#laila-mix[:mood]` playlists)
  from the last year of history, plus Home Stats entry.
- SQLite M3 storage: queue, pins, exclusions and settings in `laila.db`
  (schema v7); queue persistence moved out of the player JSON blob.
- Web CSP shipped in the single export via `scripts/inject-web-head.mjs`;
  queue Move up/down actions and Alt+Arrow reorder accessibility; Segue queue
  command validation and stable device names; one-ABI Android release scripts.
- Weekly two-slot SQLite backups, explicit recovery gate with latest-backup
  restore and rebuild from downloaded files.

## 2026-11-29

SQLite M3 and UI polish.

- Queue persisted to SQLite schema v3 (shared repository, batched diff writes,
  legacy `laila.player` import once, web JSON behind the same contract).
- Pins, exclusions and settings repositories; per-server `server_preferences`.
- Playlist covers verified against real Navidrome on SM-X730 and SM-F766B via
  native multipart upload; server stats/mixes and Android shortcuts docs synced.
- Heading hierarchy, contrast tokens, UI rhythm/Downloads summary polish.

## 2026-11-26

SQLite M2 paged offline reads and Android shortcuts.

- Compact offline lookup, paged Downloads, aggregate album/artist/genre/
  playlist queries and folded `search_text` search; sidecar manifest recovery.
- Node 22 `node:sqlite` repository tests and 100k host benchmark.
- Local `modules/shortcuts` Android module, `withAndroidShortcuts` config plugin,
  `app/shuffle.tsx` and pending-shortcut handling; static Shuffle library and
  pinned-playlist shortcuts for launcher/Routines.

## 2026-11-25

Playlist covers, SQLite M0/M1 and misc fixes.

- Server-side playlist cover upload via Navidrome JWT, native multipart client,
  one-time password sheet and remembered JWT session; album artwork stays
  read-only.
- SQLite M0 benchmark harness and M1 offline index migration (`laila.offline`
  imported once); schema/migrations and health checks.
- Offline collection grouping preserved through sidecar manifests after index
  loss; Android shortcuts doc and API error logging.

## 2026-11-24

Parallel E2E and local cover picker experiment.

- E2E suite runs fully parallel with one mock server per worker and seeded auth;
  local album-cover picker was later removed in favour of server-side playlist
  covers only.

## 2026-11-23

Playlist management, browse state and multi-select.

### Playlists

- Create a playlist from Library → Playlists or from the Add-to-playlist sheet
  with the selected tracks; rename, make public/private and delete from the
  playlist’s More menu.
- Search-based track picker inside a playlist; remove one track from its •••
  menu or several from selection mode.
- `createPlaylist` and `deletePlaylist` added to the client; `updatePlaylist`
  now carries `name` and `public`. `readonly`/`public` are mapped and enforced
  by a pure `canEditPlaylist` rule (also used by the Add-to-playlist and Trash
  pickers).
- Deleting a downloaded playlist removes its local collection, keeping tracks
  shared with another downloaded album or playlist.
- The mock server playlists are mutable and support create/update/delete,
  membership and a read-only fixture.

### Search and browse state

- Session-only browse store restores the Search query/deep scan, Library tab
  and search, per-playlist filter and per-tab scroll positions after Back.
- Recent searches are session-only (max 8, deduplicated, clearable).
- Library lists restore scroll offsets and reset them when the column count
  changes.

### Multi-select

- Select button or long-press enters selection mode on album, playlist and
  favourites track lists; ••• keeps the per-track menu.
- Batch Play, add to queue, add to playlist, download and remove-from-playlist
  in a floating bar; Escape/back exits.

## 2026-11-22

Forced dark theme by default.

- New Theme preference in Settings → Appearance: Dark (default), Light, System.
  Dark no longer follows the device appearance, so the app stays on the dark
  palette even when Android is in light mode.
- `ThemeProvider` resolves the stored preference; System keeps the previous
  `useColorScheme` behaviour.
- E2E checks the dark default under a light system scheme and switching to Light
  and back.

Lyrics landscape alignment and cover swipe.

- The lyrics cover, title, transport and progress now share one centred stack
  inside the unchanged 38% cover column.
- `MarqueeText` gained an opt-in `align="center"` for short titles; overflowing
  titles still scroll from the start.
- The lyrics cover now swipes to the previous/next track like the player cover,
  clipped to its own stage so it never slides over the lyric column.
- E2E covers the column centring, the 38% cap and the lyrics cover swipe.

Public release updated with upstream work of 2026-11-13…22.

### Performance mode

- New Auto/On/Off setting in Settings → Appearance. Auto enables on devices with
  2 GB of RAM or less; manual override always available. Off leaves the existing
  code path unchanged.
- Effective `reduceMotion` follows performance mode: instant player, queue and
  sheet transitions; no press scale, marquee, skeleton shimmer or image
  transitions; no swipe springs.
- No backdrop image or blur in performance mode; no `BlurView` in the bottom
  tabs; covers requested at 1x instead of 2x.
- The maximized player's large cover and progress subscription are skipped while
  parked; the morph overlay keeps its cover. Neighbour-cover prefetch is skipped
  while parked.
- Global per-track palette re-theming is skipped while browsing; the open player
  keeps the track palette. The palette is parked with the player on close.
- `expo-image` memory cache is cleared on background in performance mode.
- `expo-device` is used for `Device.totalMemory` on native. The web adapter
  returns no low-memory signal, so `ua-parser-js` stays out of the web bundle.
- Off/Auto-off no longer rebuilds the theme context when the player opens or
  closes; only an effective performance mode tracks that state. `PlayerBackdrop`
  uses narrow settings/device-tier selectors instead of the full theme, so a
  parked player does not re-render on every palette change. A track without a
  cover resets the palette instead of keeping the previous one.

### Queue, motion and keyboard

- Web Escape closes exactly one surface: the queue sheet first, then the player.
  A child modal (Add to playlist) owns Escape while open. Lyrics opens over the
  still-open player, and closing lyrics returns to it.
- Queue row actions resolve their index from the live queue when the swipe,
  remove, jump or trash runs, so a second action cannot hit a row that inherited
  a stale `DraggableFlatList` index.
- The queue pre-mounts off-screen after the player morph settles and aligns while
  hidden; the first open is only the sheet spring. Row pitch is measured from the
  first laid-out row (60 dp fallback), so deep indices and the last track land at
  the top. Scrolling the open queue no longer snaps back.
- Reduced motion is observed live: the player morph, queue sheet release, swipe
  return, row lift, lyric verse, route transitions and artwork fades snap when it
  is enabled.
- Cover-swipe boundaries, split-layout clipping, slow-swipe press guards, web
  progress scrubbing (one seek on release) and mini-player first/last-track
  bounds were aligned with the player behaviour.

### Library

- Settings sections are collapsible with an accessible header and a one-line
  summary. Account, Playback, Downloads, Appearance, Gestures & queue and About
  are all open by default; Reduce blur moved to Appearance.
- Artist pages gain **Shuffle**: top songs start immediately, then the rest of
  the discography is appended in the background if the queue has not changed.
  Offline shuffle uses downloaded tracks for that artist.
- Favourites renders a virtualised track list, shows downloaded starred tracks
  while `getStarred2` refreshes, and holds the starred query for five minutes
  (favourite mutations still invalidate it).

### Reliability and Media3

- Duration falls back to track metadata for transcodes that report
  `Infinity`/`NaN`/`C.TIME_UNSET`; web seeks clamp to the hinted duration.
- Subsonic retries are abort-aware, and stream URLs ask for
  `estimateContentLength` so browsers receive a finite duration.
- Offline downloads guard against cancel/remove/clear races, prune completed
  entries from the session journal, and read manifests in bounded batches.
- DLNA SOAP requests have an abort timeout; scrobbles are server-qualified;
  clearing or ending playback resets the last-play record.
- Shuffled reorders keep the unshuffled original order for Unshuffle.
- Favourites and Home subscribe to offline-index slices instead of the whole
  index; cards, artwork, lyrics and the toast host avoid needless renders.
- The Media3 module gains `syncQueue`, `skipToIndex`, `setRepeatMode` and
  auto-advance metadata (media id, index, reason). The adapter mirrors Up Next
  and repeat mode onto the native queue without reloading the active item, and
  pauses only when the store takes over.

### Tests and docs

- 235 unit tests in 33 files; 91 default E2E checks (78 Chromium desktop, 12
  mobile, 1 Firefox) and an 11-check desktop `@smoke` tier.
- The Media3 Kotlin module compiles; the new native queue sync still needs a
  hardware pass.
- `docs/motion.md` now describes the shipped springs, thresholds and live
  reduce-motion behaviour.

## 2026-11-16

- Track rows in albums, playlists, favourites, Library search and Search open a
  per-track menu on **long press** or from a trailing ••• button: Add to next,
  Add to queue, Add to playlist, Download, Open album (hidden inside that
  album), Open artist and **Move to Trash**. The old per-row “+” shortcut is
  gone; adding to a playlist goes through the same menu, so one control serves
  touch, mouse, keyboard and screen readers (`accessibilityActions: more`).
- Trash is now the same everywhere: `trashLibraryTrack(track)` shares the queue
  path (`trashOne`) instead of being queue-position only, the album menu gained
  **Move album to Trash** (`trashAlbum`/`undoTrashAlbum`, with the batch
  `updatePlaylist` support in `client.ts`/`params.ts`), and one
  `useTrashFeedback` helper gives queue rows, library rows and albums the same
  failure toasts and the same Undo.
- Horizontal swipes already applied the configured actions, but on the web a
  drag also landed as a click on the row, which replayed the whole album and
  wiped the queued track. `useSwipeRow` now reports when a press is the tail of
  a swipe (`consumeSwipePress`) and track and queue rows ignore that press.
- Tests: three store tests for `trashLibraryTrack`, five for `trashAlbum`, and
  E2E for album-row swipe, the long-press menu, the Library-search row
  (swipe + menu), trashing a row from its menu and trashing/restoring an album.

## 2026-11-12

- Large-library/offline performance pass: offline index mutations are batched,
  hydrate verifies downloads from one directory listing, persisted state writes
  are coalesced, search haystacks are folded once per data change, quadratic
  scans in queue/Segue/sheets are removed, library search and Downloads are
  virtualised, and cover pruning runs once per batch.
- Local download budget with an explicit Free up space action; downloaded
  collections show their on-disk size.
- Player/queue refinements: the queue opens on the playing track and is aligned
  before the panel becomes visible; trashing a track removes it from the native
  Media3 queue in place without restarting the current track; album header
  spacing is corrected.
- New `profile:core` harness (`tests/bench/core.bench.ts`) measures 20k-track
  paths against targets; it stays out of the normal unit run.
- Test baseline: 154 unit tests; 66 default E2E checks.

## 2026-11-10

- Project licensed under MIT. The public repository uses the local Media3
  audio engine; device validation is tracked in `docs/testing.md`.
- Web/tablet navigation is a 76 px icon rail: larger 56 px target buttons and 26 px
  icons, no app name/brand and no server card. Safe-area padding keeps the first
  icon below the tablet status bar.
- Web player is a centred pill instead of a full-width bar; it is larger than the
  phone/tablet pill (720 px max, 72 px high) and opens with the same morph.
- Settings are grouped into accent-headed sections: Account, Playback, Downloads,
  Appearance, Library & queue, About. The Red accent preset no longer washes out
  to pink; section borders/icons use the accent.
- Added “Continue with radio” (on by default): when a queue ends, random library
  songs continue only when enabled, respecting shuffle exclusions.
- Marquee text no longer ellipsizes when it fits: an explicit width is applied
  only when the text actually overflows.

## 2026-11-09

- Queue drag: a second drag is ignored until the previous drop spring and the
  list reset have finished, so it can no longer inherit the previous active row.
  The active row now scales and shows its shadow without being clipped; the swipe
  actions are clipped in a separate layer.
- Refactor: track and queue rows share one horizontal-swipe hook; `QueueRow`
  moved out of `QueuePanel`; playlist invalidation is centralised in
  `queryKeys`/`invalidatePlaylistQueries`; the Undo toast uses a selector instead
  of a store-wide subscription. Scrobble/session and stream-source helpers moved
  out of `src/stores/player.ts` into `src/stores/player/`.
- Queue trash: swipe left on a queue row to add it to a per-server Trash playlist,
  remove every queue occurrence, skip to the next track when it was current, and
  remove the favourite and local download. Swipe right moves a non-current row to
  Up next. Undo restores the queue only and removes the playlist entry.
  Selecting a Trash playlist adds the existing `#<user>-exclusive` tag, so shuffle
  and radio exclude it on every app instance. Also available from the player’s
  More options and the `Delete` shortcut. The queue header uses X to close and
  ListX to clear the queue. The Undo toast lasts four seconds and disappears on
  the next queue interaction.

## 2026-11-08

- Segue transfers with shuffle active keep their artwork after unshuffling:
  remotely hydrated covers are now applied to `queue`, `originalQueue` and
  `upNext`, not only the visible queue.
- Icons are imported one module per icon through `src/ui/icons.ts` instead of
  the `lucide-react-native` barrel, which bundled all ~2,000 icons. Web common
  JS 4328 KB → 2062 KB. Lint rejects the barrel import.
- `pinyin-pro` (484 KB) loads on demand the first time a local filter meets CJK
  text; Library, Search and playlist filters re-render when it arrives. Until
  then CJK text still matches by its characters. Web common JS 2062 → 1578 KB.
- Android release: R8 minify and resource shrinking pinned in `app.json`
  (`expo-build-properties`). arm64 APK 38 MB → 35 MB with the bundle changes.

## 2026-11-07

- Lyrics lines are now horizontally centred instead of left-aligned, on both
  phone and landscape layouts; vertical follow and centring are unchanged.
- New pixel-heart app icon cropped from the supplied artwork and rebuilt for
  iOS/Android adaptive, splash, favicon and PWA maskable assets.
- Queue drag: “add to next” now moves the track out of the queue instead of
  duplicating it; the currently playing track cannot be moved. The move is
  committed on touch release instead of waiting for the snap-back animation.
- Handoff pill changes reverted to the previous implementation.
- Unit suite: 105 tests.

## 2026-11-06

- Recently played now updates at the end of a track. Subsonic scrobbles send
  `time` in milliseconds, a successful scrobble invalidates the album queries,
  and Home refetches `recent` on mount.
- Network/server switches rebuild the native queue's absolute stream URLs through
  `PlayerSourceBridge` and `refreshSources()`, preserving index, position and
  play/pause.
- Release APK installed on the tablet and phone; 102 unit tests and 56 default E2E
  checks pass.
- Refactor pass: split the web Media Session bridge from `PlayerBridge`, moved
  live download progress into a throttled transient store, centralized query
  keys and narrowed recent-album invalidation, and added windowed web lists for
  Library tabs and track lists. FlashList is no longer in the web bundle.
- Documentation reorganized: test data in `docs/testing.md` and dated history
  here.

## 2026-11-05 — Segue and device pass

### Phase 6 additions

- Added Segue client, store, discovery, state mapping, devices screen, mock hub.
- Added settings for a manual hub URL.
- Added E2E Playwright config and 12 tests (desktop + mobile).
- Added ESLint flat config; zero errors/warnings.
- Validated Android prebuild (`expo prebuild --platform android --no-install`)
  after adding background-audio permissions.
- Fixed a React hook-order crash in the now-playing bar.
- Fixed transfer index handling and paused-transfer autoplay.

### Device-test fixes

- Android release now allows cleartext HTTP (`expo-build-properties`), so a LAN
  Navidrome at `http://192.0.2.x:4533` can be used. The login form warns when the
  URL starts with `http://`; HTTPS remains the default recommendation.
- Login fields expose Android autofill hints (`username`, `current-password`,
  `importantForAutofill`), so Bitwarden/Google can fill server credentials.
- Native audio items now carry an explicit MIME type derived from the track suffix
  (or the requested transcode). `/rest/stream` URLs have no file extension, and
  ExoPlayer benefits from the hint.
- Release APK built and installed on the connected Z Flip; first launch verified.
- Still to verify: real playback on the device, local-Wi-Fi login, autofill sheet.

### Security/UX additions

- `remember` now controls persistence of the API key/token. Without it, the
  persisted server has no secret, and a reload shows the unlock screen with the
  URL/username prefilled.
- Remembered token sessions store a replayable token+salt, with a warning in the
  login form.
- PWA manifest + service worker cache only the app shell.
- Focus-visible outline and reduced-motion CSS on web.

## 2026-11-04

- Added per-ABI Android release packaging through a config plugin; arm64-v8a APK
  drops from 105 MB universal to 38 MB.
- Added a shared `ActionSheet` used by the player and album screens; album top bar
  now exposes Add album to next/queue and Open artist.
- Fixed album/playlist "+" to append to the queue end.
- Removed the seek/30 s skip buttons from the Android notification; only
  play/pause and previous/next remain.
- Added web keyboard-first transport (`/`, Space, arrows, Escape) and restored
  focus-visible rings on inputs.
- Hardened the Playwright network guard and added an app-shell-only service worker
  cache test.
- Added add-to-playlist: `updatePlaylist` client, shared multi-select sheet with
  Favourited pseudo-playlist, duplicate skip and read-only owner handling.
- Player is now an overlay sheet: the mini-player drag moves its top edge 1:1 and
  release past 75% snaps it open.
- Rebuilt `MarqueeText` as a seamless two-copy loop; width is measured through a
  hidden horizontal ScrollView so it works on native and web.
- Synced the native queue with the UI queue items, restoring the Android
  notification previous/next buttons (queue size is no longer 1).
- Reduced the horizontal swipe rebound with a 170 ms timing reset.
- Intercepted native auto-advance so title/cover/lyrics follow the track that
  actually started; normal transitions update without reloading.
- Add-to-playlist now marks playlists that already contain the track and refreshes
  membership after an add; toggling a checked playlist removes the track (and
  Favourited toggles star/unstar).
- The maximised player title uses the one-line marquee, with longer still pauses
  (4.5 s initial, 6 s between passes).
- Real offline mode: automatic on no network, manual toggle in Downloads, offline
  Home/Library/detail screens, paused React Query traffic and queue skipping.
- Hardening: Valibot envelope/model schemas, CSP meta + `docs/csp.md`, progress
  labels/heading roles/focus E2E, retrying Subsonic reads with backoff, and a
  600-track queue stress test.
- Scale/UX: pinned albums/playlists, recently added section, songs in Library
  search, load-more albums, `docs/motion.md` and a dev component gallery.
- Favourites: `getStarred2`, a Favourited card in the Playlists section and a
  dedicated screen with offline fallback.
- Downloads: active transfer speed/progress and loose-track filtering.
- Downloads: parallel count setting, downloaded/total collection counters and
  auto-download of tracks added to a downloaded playlist.
- Favourites can be pinned and is downloadable as the `__favourites` collection;
  starring/unstarring syncs that collection, and Home shows the card in both
  Pinned and Your playlists.
- The queue sheet is now above the player's shared cover/title/play; the cover
  swipe is restored after the morph.
- Add-to-playlist shows shuffle-excluded playlists with a Shuffle badge.
- Mini player → player uses a measured shared-element morph: background grows
  from the pill, artwork/title/play fly to measured expanded rects, expanded
  content fades late; 1:1 drag and no squashed layout. Transform-only background,
  radius compensation, hardware textures released at rest, deferred blur, a soft
  scrim, marquee pause only while moving and hysteresis on the details fade keep
  the drag smooth.
- Animation/gesture deep dive: isolated 2 Hz playback progress into
  `PlaybackProgress`, pre-mounted the player surface, combined morph reactions,
  time-based scrim/details opacity, memoized lyric rows and split `LyricsBody`,
  shared skeleton pulse and `startTransition` for artwork palettes.
- The morph keeps its shared overlays for the whole transition; the queue-only
  element swap happens when the queue opens, and memoized `PlayerScreen` avoids
  the full-player refresh at the end.

## Initial scaffold

- Scaffolded Expo 58 + RN 0.88 + Expo Router + TypeScript strict.
- Added design tokens, theme provider, artwork palette, UI primitives.
- Added adaptive shell (tabs/rail/sidebar) and persistent player bar.
- Added Subsonic client and auth store.
- Added library, search, album, artist, playlist, genre screens.
- Added pure queue reducer + tests and Zustand player store.
- Added web audio adapter and native audio adapter.
- Added player modal, queue modal, drag-and-drop + keyboard fallback.
- Added mock Subsonic server with generated covers and WAV audio.
- Verified web build and main flows with Playwright at desktop and mobile sizes.
- Fixed a React hook-order crash in the now-playing bar after starting playback.
