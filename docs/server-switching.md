# Server instances and network switching

> Status: **implemented** · Last verified 2026-12-05.

Laila can hold several addresses for the **same library**: home Wi-Fi, cellular,
or a public reverse proxy. It switches automatically and keeps downloads valid
across addresses. The same login screen can also add the same username and
password to several servers in one pass; each saved server keeps its own secret
and JWT session.

## How it works

- `ServerConfig` has optional `name`, `network` (`SSID` or `__cellular__`) and
  server metadata (`serverType`, `serverVersion`).
- `useAuthStore` keeps `servers[]`, the active `server`, and a persisted
  `fallbackKey`. Switching updates the active instance and its stored session.
- `src/core/servers/switch.ts` is the pure decision function:
  - bound SSID/cellular wins;
  - leaving a bound network falls back to the remembered unbound instance, then
    any unbound instance;
  - unknown network → no change.
- `src/components/NetworkBridge.tsx` listens to
  `@react-native-community/netinfo` and app resume. Web is a no-op (browsers do
  not expose the SSID).
- `app/(main)/servers.tsx` lists instances, shows the active one, lets the user
  bind the current network, switch manually, or remove an instance.
- The login screen can name a server and bind it to the current Wi-Fi/cellular
  network. `app/multi-login.tsx` submits one username/password to multiple
  server URLs and reports per-server results; failures do not discard successes.
- `src/core/offline/index.ts` is keyed by **track id**; the SQLite storage
  adapter keeps that key global, so the downloaded flag survives an address
  change. There is no server field in a download entry.
- `src/stores/offline.ts` builds a download URL when a queued item starts, so a
  server switch re-points queued downloads automatically. An in-flight
  `DownloadTask` keeps the URL it started with.
- `PlayerSourceBridge` detects a change in the active server URL, credentials or
  proxy headers and calls `refreshSources()`. The native queue is rebuilt with the
  new absolute stream URLs while preserving the current index, position and
  play/pause state; otherwise the next track would try a stale URL.
- Token-auth servers are only usable after a reload if the user opted into
  "Remember this server" (token+salt stored, with a warning). Otherwise the app
  shows the unlock screen with URL/username prefilled.
- The native Navidrome JWT session is per server and cached; removing an instance
  clears its cached session and features/history.

## Tests

- `tests/core/server-switch.test.ts` — Wi-Fi, cellular, fallback, no-match.
- `tests/core/offline.test.ts` — downloads keyed by track id, shared-song removal.
- `tests/stores/auth-multi.test.ts`, `tests/stores/auth-caches.test.ts` —
  multi-server login results and per-server session/cache isolation.
- `tests/e2e/app.spec.ts` — saved server instances screen, multi-server login,
  unlock-after-reload and per-server calls.

## Device validation

Confirmed:

- SSID permission and SSID detection on Android 13+.
- Wi-Fi ↔ cellular transition while a track is playing. The native queue rebuilds
  its absolute stream URLs after the switch, so the next track keeps working.

Still to validate:

- Wi-Fi ↔ cellular transition during a download (queued re-point, in-flight keep).
- Fallback when the bound address is unreachable even if the network matches.
