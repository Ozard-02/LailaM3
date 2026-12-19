# STRUCTURE — Laila

> Status: **living reference** · Last verified 2026-12-19.

Public source layout and layer rules.

```text
laila/
├── app/                     # Expo Router routes (login, multi-login, main shell, settings hub, stats, shuffle, player, queue, devices)
├── src/
│   ├── core/                # pure TypeScript: no React/RN/audio/browser APIs
│   │   ├── audio/           # duration, seek, progress helpers
│   │   ├── device-tier.ts   # low-memory / performance-mode decision
│   │   ├── dlna/
│   │   ├── exclusions/
│   │   ├── http/
│   │   ├── lyrics/
│   │   ├── models/
│   │   ├── navidrome/       # native API: scrobble history, metadata, covers
│   │   ├── offline/         # index logic, diff, schema and repository contract
│   │   ├── playlist/        # access rules, mix/smart tags, mix planner
│   │   ├── queue/           # pure reducer and move helper
│   │   ├── search/
│   │   ├── segue/           # protocol, commands, discovery, state, device names
│   │   ├── servers/
│   │   ├── stats/           # periods, compute, precise-session merge
│   │   ├── storage/         # SQL schema, row mappers, repositories, health/backup/restore
│   │   ├── subsonic/
│   │   ├── trash/
│   │   └── utils/
│   ├── ports/               # interfaces: audio, storage, offline files, network, DLNA
│   ├── adapters/            # native, web and storage implementations
│   │   ├── native/          # Media3 audio, SQLite repositories, SecureStore, files, DLNA
│   │   ├── web/             # HTMLAudioElement, localStorage repositories, no-op adapters
│   │   └── storage/         # coalesced JSON, memory repositories, web fallback
│   ├── services/            # wiring: query client, auth/session, storage, audio, network, shortcuts
│   ├── stores/              # Zustand stores built on the pure core (player/ helpers)
│   ├── hooks/               # React hooks for library, stats, mixes, lyrics, chrome
│   ├── theme/               # tokens, palette extraction, light/dark theme
│   ├── ui/                  # primitives and design-system components (settings/ kit)
│   ├── components/          # feature components (settings/, ServicesCard, sheets)
│   └── utils/               # formatting, haptics, download/search list items
├── modules/
│   ├── dlna/                # local Expo module: SSDP discovery and AVTransport
│   ├── laila-player/        # local Expo module: Media3 playback and media session
│   └── shortcuts/           # local Expo module: Android dynamic shortcuts
├── plugins/                 # Expo config plugins (ABI splits, backup rules, shortcuts XML)
├── scripts/                 # mock server, web head injection, Android build wrapper, profiler
├── tests/
│   ├── core/                # Vitest unit tests
│   ├── adapters/            # Media3 engine and native adapter tests
│   ├── stores/              # player/offline/auth store tests
│   ├── services/            # session/history/mix services tests
│   ├── theme/               # contrast tests
│   ├── bench/               # large-input `profile:core` harness
│   └── e2e/                 # Playwright desktop, mobile and Firefox checks
├── docs/                    # screenshots and public technical notes
├── assets/                  # bundled icons and splash images
├── public/                  # web manifest, service worker and static icons
├── app.json
├── package.json
├── playwright.config.ts
├── tsconfig.json
├── vitest.config.ts
└── vitest.bench.config.ts
```

## Layer rules

| Path | Owns | Must not |
|---|---|---|
| `src/core/subsonic` | Query building, parsing, errors, redaction | Import React/RN/audio |
| `src/core/navidrome` | Native API URLs, schemas, JWT session helpers | Import React/RN/stores |
| `src/core/queue` | Pure queue reducer and move helper | Import Zustand/audio/DOM |
| `src/core/playlist` | Playlist access rules, mix/smart tag parsing and planner | Import React/RN/stores |
| `src/core/segue` | Protocol, discovery, handoff, state mapping, command validation | Import React/RN/audio |
| `src/core/offline` | Index/metadata logic and repository contract | Touch FileSystem or expo-sqlite |
| `src/core/stats` | Pure listening periods, ranking, personality and precise merge | Import React/RN/stores or fetch |
| `src/core/storage` | SQL schema, row mappers, SQL repositories | Import React/RN/expo-sqlite; read files |
| `src/ports/*` | Interfaces only | Contain platform code |
| `src/adapters/native/*` | Media3 bridge, SQLite wiring, SecureStore, FileSystem, DLNA | Leak into core |
| `src/adapters/web/*` | HTMLAudioElement, localStorage, browser APIs | Leak into core |
| `src/adapters/storage/*` | In-memory/web repository implementations and coalesced JSON | Leak into core or screens |
| `src/services/*` | Wiring, session/repository singletons, side effects | Own pure logic |
| `src/theme/*` | Tokens, palette, motion | Contain navigation |
| `src/ui/*` | Primitives | Contain business logic |
| `src/stores/*` | Zustand state | Own pure queue logic |

## Refactor rules

- Keep changes incremental and measured; preserve user-visible behaviour while
  reducing CPU, memory, bundle or network cost.
- Move pure logic down into `src/core`; keep adapters and stores thin.
- Split files by responsibility, not by arbitrary line count. Audit before
  moving modules or renaming directories.
- Measure before and after with `npm run profile:core` or the library profiler;
  keep a change only when it reduces cost or clearly improves organisation
  without regression.
- Do not implement a wholesale performance rewrite; cherry-pick only candidates
  that address a measured bottleneck.

## Dependency direction

```text
app / components / stores
        │
        ▼
      ports  ◄──── adapters (native/web)
        ▲
        │
      core (pure)
```

- `core` never imports upward. ESLint enforces core purity.
- `adapters` implement `ports`; they do not import screens/stores.
- `stores` use `core` and `ports`; screens use `stores`/hooks.
- Platform selection uses `.native.ts` / `.web.ts` files.
- SQLite repositories live in `core/storage` behind a small `SqlDatabase`
  interface; `adapters/native` supplies expo-sqlite and `adapters/web` supplies
  JSON-backed implementations of the same contract.

## Native modules

- `modules/laila-player` owns the Android Media3 ExoPlayer, MediaSession,
  notification controls and native queue mirror. The JS adapter
  (`src/adapters/native/audio.native.ts`) calls it through the optional native
  module and maps snapshots/events to `AudioEngine`.
- `modules/dlna` owns SSDP discovery and UPnP AVTransport calls; web returns an
  empty renderer list.
- `modules/shortcuts` publishes Android dynamic shortcuts and reports usage;
  web is a no-op.
- Native source under each module's `android/` directory is tracked; the
  generated root `android/` folder is ignored and recreated by Expo prebuild.

## Related docs

- [`DESIGN.md`](DESIGN.md) — architecture, adaptive breakpoints, deployment and design system.
- [`docs/testing.md`](docs/testing.md) — test commands, matrices and device status.
- [`docs/performance.md`](docs/performance.md) — library profiling and the refactor baseline.
- [`docs/storage.md`](docs/storage.md) — transactional local storage.
- [`docs/listening.md`](docs/listening.md) — listening stats, mixes and smart playlist tags.
