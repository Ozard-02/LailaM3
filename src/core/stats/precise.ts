import type { StatsPlay } from './types';

/** How far a scrobble's timestamp may sit from the precise session it describes. */
const MATCH_BEFORE_MS = 15_000;
/** A client may scrobble at the threshold, after the session's start. */
const MATCH_AFTER_MS = 60_000;

export interface ScrobblePlay {
  scrobbleId: number;
  trackId: string;
  playedAt: number;
  track: StatsPlay['track'];
  metadataMissing?: boolean;
}

export interface PreciseStatsTrack {
  id: string;
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  genre?: string;
  durationMs?: number;
}

/** A finalized session as the Segue hub returns it. Times are milliseconds. */
export interface PreciseStatsSession {
  id: string;
  deviceId?: string;
  deviceName?: string;
  track: PreciseStatsTrack;
  startedAt: number;
  endedAt: number;
  listenedMs: number;
  positionMs: number;
  completed?: boolean;
  skipped?: boolean;
  interrupted?: boolean;
  playbackRate?: number;
}

export interface MergedStats {
  plays: StatsPlay[];
  /** Scrobbles replaced by a matching precise session. */
  matchedScrobbles: number;
  /** Precise sessions with no scrobble, added as plays. */
  standaloneSessions: number;
  /** Precise sessions that were too short to count as a play. */
  partialSessions: number;
  /** Precise sessions marked as skips. */
  skippedSessions: number;
}

function preciseTrack(session: PreciseStatsSession, fallback?: ScrobblePlay): StatsPlay['track'] {
  const snapshot = session.track;
  const title = snapshot.title?.trim() || fallback?.track.title || 'Unknown track';
  const artist = snapshot.artist?.trim() || fallback?.track.artist;
  const album = snapshot.album?.trim() || fallback?.track.album;
  const genre = snapshot.genre?.trim() || fallback?.track.genre;
  const durationMs = snapshot.durationMs;
  const duration =
    typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
      ? durationMs / 1000
      : fallback?.track.duration;

  return {
    id: snapshot.id,
    title,
    artist,
    artistId: fallback?.track.artistId,
    album,
    albumId: fallback?.track.albumId,
    coverArt: fallback?.track.coverArt ?? fallback?.track.albumId ?? snapshot.id,
    genre,
    duration,
  };
}

function fromPrecise(
  session: PreciseStatsSession,
  fallback: ScrobblePlay | undefined,
  countsAsPlay: boolean,
): StatsPlay {
  return {
    playedAt: session.startedAt,
    track: preciseTrack(session, fallback),
    metadataMissing: !session.track.title?.trim() && !fallback?.track.title,
    listenedMs: Math.max(0, session.listenedMs),
    precise: true,
    skipped: session.skipped === true,
    countsAsPlay,
    deviceId: session.deviceId,
    deviceName: session.deviceName,
  };
}

/**
 * Merge precise sessions into the scrobble history. A scrobble is replaced by
 * a session for the same track whose time range contains it, so a play is
 * never counted twice. Sessions without a scrobble are added; short partial
 * sessions keep their listening time but do not count as plays.
 */
export function mergePreciseSessions(
  scrobbles: readonly ScrobblePlay[],
  sessions: readonly PreciseStatsSession[],
): MergedStats {
  const byTrack = new Map<string, number[]>();
  scrobbles.forEach((play, index) => {
    const list = byTrack.get(play.trackId);
    if (list) list.push(index);
    else byTrack.set(play.trackId, [index]);
  });

  const used = new Uint8Array(scrobbles.length);
  const merged: StatsPlay[] = [];
  let matchedScrobbles = 0;
  let standaloneSessions = 0;
  let partialSessions = 0;
  let skippedSessions = 0;

  for (const session of sessions) {
    if (session.skipped) skippedSessions += 1;

    let match = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const index of byTrack.get(session.track.id) ?? []) {
      if (used[index]) continue;
      const scrobble = scrobbles[index];
      if (!scrobble) continue;
      if (
        scrobble.playedAt < session.startedAt - MATCH_BEFORE_MS ||
        scrobble.playedAt > session.endedAt + MATCH_AFTER_MS
      ) {
        continue;
      }
      const distance = Math.abs(scrobble.playedAt - session.startedAt);
      if (distance < bestDistance) {
        bestDistance = distance;
        match = index;
      }
    }

    if (match >= 0) {
      used[match] = 1;
      const scrobble = scrobbles[match] as ScrobblePlay;
      matchedScrobbles += 1;
      // The server already counted this as a play; the precise session only
      // improves its time and device.
      merged.push(fromPrecise(session, scrobble, true));
      continue;
    }

    const countsAsPlay = session.completed === true || session.skipped !== true;
    if (countsAsPlay) standaloneSessions += 1;
    else partialSessions += 1;
    merged.push(fromPrecise(session, undefined, countsAsPlay));
  }

  scrobbles.forEach((scrobble, index) => {
    if (used[index]) return;
    merged.push({
      playedAt: scrobble.playedAt,
      track: scrobble.track,
      metadataMissing: scrobble.metadataMissing,
      countsAsPlay: true,
    });
  });

  merged.sort((a, b) => a.playedAt - b.playedAt);

  return { plays: merged, matchedScrobbles, standaloneSessions, partialSessions, skippedSessions };
}
