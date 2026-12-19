# Listening stats, playback reports and mixes

> Status: **implemented** · Last verified 2026-12-05.

Laila reads Navidrome's native scrobble history and, when available, precise
OpenSubsonic playback reports and Segue hub sessions. It never writes a local
listening log and adds no SQLite schema for listening data.

## Native history

The Stats screen (Home → Stats or Settings → Account → Your listening) uses
the existing Navidrome native JWT session:

1. `GET /api/scrobble` pages the authenticated user's history (`from`, `to` in
   Unix seconds, `_start`/`_end`, sorted by submission time). `X-Total-Count`
   drives progress when available. Navidrome 0.64+ is required.
2. Unique media file ids are resolved in batches through `GET /api/song` with a
   JSON `_filters` id list; unresolved tracks remain in totals but are excluded
   from ranked lists.
3. When a Segue hub advertises stats, `client.queryStats` pages precise
   sessions (1,000 per page, capped at 50,000) and merges them with scrobbles.
4. `computeStats` computes year / last 30 days / all time: plays, listening time,
   artists, active days, longest streak, clock, weekday/month bars, top artists,
   tracks, albums and genres, plus a listening personality.

Limits and behaviour:

- Periods are local calendar periods; all-time history is capped at 20,000
  scrobbles, cached in memory for five minutes (at most three periods).
- Without a hub, listening time is estimated from track durations and the UI
  says so. With precise sessions, matched plays use exact `listenedMs`, skips
  and devices; unmatched scrobbles keep the estimate. Partial sessions count
  listening time but not as a full play.
- A missing/expired JWT opens the existing one-time password sheet. Passwords
  are never stored; the JWT may be remembered through the existing session
  setting (SecureStore on Android, memory on web).
- A Segue query reuses the existing WebSocket session; no second credential is
  stored or sent.

## Playback reports (`reportPlayback`)

- `src/core/subsonic/client.ts` sends OpenSubsonic `reportPlayback` with
  `mediaType=song`, `positionMs`, `state` (`starting`, `playing`, `paused`,
  `stopped`), `playbackRate=1` and `ignoreScrobble=true`.
- `src/services/navidromeFeatures.ts` probes `getOpenSubsonicExtensions` once
  per server and caches the result; Navidrome 0.62+ support is required and
  non-Navidrome servers are skipped.
- `src/stores/player/session.ts` reports after `markPlay`, sends a heartbeat
  every 30 s while playing, reports pause/resume, detects seeks by position
  jump and closes with `stopped`. An observation starts only after the feature
  probe resolves.
- `ignoreScrobble=true` keeps the classic `scrobble` path authoritative for play
  counts and recent-album invalidation.
- Web page teardown or a suspended Android process can miss the final
  `stopped`; the server's session expiry is the fallback.

## Segue precise sessions

When a connected hub advertises `stats`, the app queries sessions over the
existing Segue WebSocket and merges them with scrobble history. The hub contract
is simple: sessions are stored and paged by `(startedAt, id)` and each session
carries user, device, track, listened time, skip/completion flags and start/end
times. Without a server-side producer sending sessions, stats fall back to
scrobble history; the app is correct without it.

## Mood mixes and smart playlists

Locked tags in the playlist comment let Laila distinguish server-created
playlists while remaining ordinary playlists in other Subsonic clients:

```text
#laila-mix                   generic mood mix
#laila-mix:morning           specific mix / mood
#laila-mix:on-repeat
#laila-mix:rediscover
#laila-smart:<key>           server smart playlist family
```

- Library → Mixes reads tagged `#laila-mix` playlists, hides them from the
  normal Playlists grid and lets the user generate/refresh mixes from history.
- The deterministic planner uses the last 365 days of scrobbles (precise
  sessions refine skipped/partial plays when available), a 90-day half-life
  score for time-of-day mixes (Morning 05–11, Afternoon 12–16, Evening 17–21,
  Night 22–04), a 45-day half-life for On Repeat, and a 60-day-since-last-play
  rule for Rediscover. At most 30 tracks, minimum 8, at most 3 per artist
  (relaxed only to reach the minimum), avoid 30 s tracks and order by score
  with same-artist spreading.
- `generateMixPlaylists` updates matching tagged playlists in place, skips
  read-only playlists, never claims an untagged playlist with the same name and
  cleans up a newly created playlist if its tag/comment write fails.
- Smart playlists tagged `#laila-smart:` by a server-side producer are shown on
  Home as ordered scrollable pills (`Laila · ` prefix stripped by the app) and
  are hidden from normal Home/Library playlist grids. The app only reads them.
