# Android shortcuts and Samsung Routines

> Status: **implemented** · Last verified 2026-11-26.

Laila publishes Android dynamic shortcuts for the launcher long-press menu. The
same long-lived shortcuts are available to automation apps such as Samsung
Routines.

## What is published

- **Shuffle library** — static shortcut, always present.
- **Shuffle <playlist>** — dynamic shortcut for each **pinned** playlist, up to
  the platform limit (currently four dynamic entries plus the static one).

Pin the playlist you want to shuffle from a routine. Unpinning it removes the
shortcut on the next publish.

## Intents

- `laila:///shuffle?target=library&shortcut=shuffle-library`
- `laila:///shuffle?target=playlist&id=<playlistId>&shortcut=<shortcutId>`

`shortcutId` is a stable hash of the playlist id, so the intent never contains
the playlist name or credentials. The native module reports shortcut usage back
to Android for ranking.

## Behaviour

- If the app is signed in and the server secret is remembered, the shortcut
  starts playback and opens the player.
- If the server is saved without a secret, the shortcut opens the unlock/login
  screen and resumes the shuffle after sign-in.
- If the playlist is downloaded and the app is offline, the shortcut shuffles
  the local copy. Otherwise it fetches the playlist from the server.
- The shortcut never stores a password or token; it only carries the target.

## Implementation

- `modules/shortcuts` — local Expo module using `ShortcutManagerCompat`; no new
  dependency beyond AndroidX Core.
- `src/services/appShortcuts.native.ts` — maps pinned playlists to shortcuts.
- `src/components/AppShortcutsBridge.tsx` — republishes when pins or the server
  change.
- `src/components/ShortcutLaunchBridge.tsx` + `src/services/pendingShortcut.ts`
  — resume a shortcut after sign-in.
- `app/shuffle.tsx` — validates the target, shuffles, and opens the player.
- `plugins/withAndroidShortcuts.js` — static XML and manifest meta-data for
  `Shuffle library`.

## Verification

- `adb shell dumpsys shortcut | grep -A 30 "Package: app.laila.music.media3"` must list
  the static `Shuffle library` and the pinned playlist shortcuts.
- Long-press the app icon on the Samsung launcher: the shortcuts appear in the
  popup.
- Samsung Routines → add action → App shortcut → Laila lists the same entries
  (user-confirmed 2026-11-26).
