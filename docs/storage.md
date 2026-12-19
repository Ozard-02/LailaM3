# SQLite local storage

> Status: **implemented** (M0–M4; schema v7) · Last verified 2026-12-05.

Android keeps domain state in one transactional SQLite database, `laila.db`,
behind typed repositories. Zustand remains the in-memory UI cache; the web
build keeps localStorage and JSON behind the same repository contracts. The
database, audio downloads, covers and legacy JSON state are excluded from
Android cloud backup and device transfer.

## What lives where

| Data | Storage |
|---|---|
| Tracks metadata, download lookup, collection memberships, covers, offline paged queries | SQLite (`tracks`, `downloads`, `download_collections`, `download_collection_tracks`, `download_covers`) |
| Queue state and queue/up-next items | SQLite (`queue_state`, `queue_items`) |
| Pins and favourites metadata | SQLite (`pins`) |
| Shuffle exclusions and per-server metadata | SQLite (`exclusions`, `exclusion_meta`) |
| Settings and per-server preferences (for example hub URL, trash playlist ids) | SQLite (`preferences`, `server_preferences`) |
| Server credentials, remembered JWT | SecureStore on Android; memory/session on web |
| Offline audio files | FileSystem (`laila-downloads`) |
| Offline covers | FileSystem (`laila-covers`) |
| Recovery sidecars and legacy JSON | JSON files, retained for migration/export/recovery only |

## Core modules

- `src/core/storage/sql.ts` — the small `SqlDatabase` interface shared by
  expo-sqlite and Node `node:sqlite` tests, plus chunk/placeholder helpers.
- `src/core/storage/offlineSchema.ts` — schema v7, a single idempotent
  `CREATE TABLE IF NOT EXISTS` script; migrations are append-only.
- `src/core/storage/offlineRepository.ts` / `offlineRows.ts` — SQL
  implementation of the offline repository, compact lookup hydration, keyset
  paging, aggregate library queries, search and collection pruning.
- `src/core/storage/queueRepository.ts` — upserts changed track metadata, writes
  only changed queue sections and preserves positions for metadata patches.
- `src/core/storage/pinsRepository.ts`,
  `exclusionsRepository.ts`, `settingsRepository.ts` — contracts and SQL
  implementations for the remaining stores.
- `src/core/storage/health.ts`, `backup.ts`, `restore.ts` — startup health
  checks, pre-migration and routine backups, restore ordering and rebuild.
- `src/adapters/native/*Repository.native.ts` — expo-sqlite implementations,
  defensive parsing of legacy JSON and fallback handling.
- `src/adapters/web/*Repository.web.ts` and `src/adapters/storage/*.memory.ts` —
  localStorage/memory adapters with the same contracts; web never ships
  SQLite WASM.

## Offline repository

- The runtime store keeps a compact `trackId -> {fileUri, size, extension,
  downloadedAt}` lookup, a cover URI map and collection summaries. The full
  offline index is not held in memory on Android.
- Downloads use keyset pagination on `(downloaded_at DESC, track_id DESC)`.
- Albums, artists, genres and playlists use indexed aggregate queries; playlist
  membership is read on demand.
- `tracks.search_text` holds folded title/artist/album/genre text and is
  queried with bound `LIKE`; FTS5 remains optional for later.
- Sidecar manifests survive an index loss: collection sidecars restore
  album/playlist grouping and file manifests recover metadata from downloads.
- Batched multi-row writes and coalesced persistence keep large imports and
  deletes affordable; deleting a downloaded collection removes tracks only when
  no other collection references them.

## Queue and other stores

- Schema v3 added `queue_state` and `queue_items`; the player store loads and
  writes through `queueRepository` instead of a `laila.player` JSON blob on
  Android. The legacy file is imported once and kept as fallback.
- Exclusions are keyed by server and written transactionally; pins and settings
  are stored with typed repository contracts.
- The player store's playback position is not persisted across process
  restarts; the queue restores paused and `startPlayerPersistence` stops any
  orphaned native playback on launch.

## Migrations, health and recovery

- Every repository awaits one idempotent database-open promise. Opening applies
  WAL, `synchronous=FULL`, `secure_delete=ON`, foreign keys, busy timeout and
  schema migrations in order.
- A dirty start runs `quick_check` before migrations. Migrations take a
  pre-migration snapshot (`laila.db-backup`); routine backups run at most once
  a week into two alternating slots (`-backup-1`, `-backup-2`) via
  `VACUUM INTO`.
- A `laila.storage.backend` marker makes SQLite authoritative after the first
  successful open. If a later open fails, the app replaces normal UI with the
  storage recovery gate instead of silently falling back to stale JSON.
- The recovery gate can **restore the latest readable backup** (copying the
  failed database to `-backup-before-restore`, removing stale WAL/SHM first) or
  **rebuild** the database from downloaded files after deleting the failed DB.
  Audio files and backups are not deleted by rebuild; queue, pins and settings
  start empty.
- Diagnostics are read-only. Logs never include credentials, tokens or API keys.

## Verification

- Unit tests cover schema/row mapping, compact hydration, paged and aggregate
  queries, search, collection prune rules, queue repo diffs, pins/exclusions/
  settings repositories, health, backups, restore order and recovery state
  using Node 22 `node:sqlite`.
- Host benchmarks: 100k downloads hydrate in ~328 ms; first/deep pages ~1.4 /
  3.4 ms; offline song search ~34 ms; compact repository DB ~76 MB without WAL.
- Device passes: M1/M2 migration and thread/force-stop checks on SM-X730 and
  SM-F766B; M4 corrupt/restore/rebuild recovery on SM-F766B (2026-12-04).
  Remaining device work: M3 parity for queue/pins/exclusions/settings across
  restart, force-stop, reorder/shuffle/repeat and server switch, and removal of
  legacy JSON writes after one stable release.
