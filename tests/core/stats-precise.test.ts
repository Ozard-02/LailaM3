import { describe, expect, it } from 'vitest';
import { computeStats } from '@/core/stats/compute';
import {
  mergePreciseSessions,
  type PreciseStatsSession,
  type ScrobblePlay,
} from '@/core/stats/precise';

const base = new Date(2026, 0, 10, 20, 0).getTime();

function scrobble(
  id: number,
  trackId: string,
  playedAt: number,
  title = `Track ${trackId}`,
): ScrobblePlay {
  return {
    scrobbleId: id,
    trackId,
    playedAt,
    track: { id: trackId, title, artist: 'Artist', album: 'Album', duration: 180 },
  };
}

function session(
  id: string,
  trackId: string,
  startedAt: number,
  options: Partial<PreciseStatsSession> = {},
): PreciseStatsSession {
  return {
    id,
    deviceId: 'tablet',
    deviceName: 'Laila · Tablet',
    track: { id: trackId, title: `Track ${trackId}`, artist: 'Artist', durationMs: 180_000 },
    startedAt,
    endedAt: startedAt + 180_000,
    listenedMs: 180_000,
    positionMs: 180_000,
    completed: true,
    skipped: false,
    ...options,
  };
}

describe('mergePreciseSessions', () => {
  it('replaces the matching scrobble instead of counting twice', () => {
    const merged = mergePreciseSessions([scrobble(1, 'a', base)], [session('s1', 'a', base)]);

    expect(merged.plays).toHaveLength(1);
    expect(merged.matchedScrobbles).toBe(1);
    expect(merged.standaloneSessions).toBe(0);
    expect(merged.plays[0]).toMatchObject({
      playedAt: base,
      listenedMs: 180_000,
      precise: true,
      countsAsPlay: true,
      deviceName: 'Laila · Tablet',
    });
  });

  it('matches a scrobble submitted at the threshold, mid-track', () => {
    const merged = mergePreciseSessions(
      [scrobble(1, 'a', base + 90_000)],
      [session('s1', 'a', base)],
    );

    expect(merged.plays).toHaveLength(1);
    expect(merged.matchedScrobbles).toBe(1);
    expect(merged.plays[0]?.playedAt).toBe(base);
  });

  it('adds a precise session with no scrobble', () => {
    const merged = mergePreciseSessions([], [session('s1', 'a', base)]);

    expect(merged.plays).toHaveLength(1);
    expect(merged.standaloneSessions).toBe(1);
    expect(merged.plays[0]?.track.title).toBe('Track a');
  });

  it('keeps a short session in time but not in plays', () => {
    const merged = mergePreciseSessions(
      [],
      [
        session('s1', 'a', base, {
          endedAt: base + 20_000,
          listenedMs: 20_000,
          positionMs: 20_000,
          completed: false,
          skipped: true,
        }),
      ],
    );

    expect(merged.plays).toHaveLength(1);
    expect(merged.partialSessions).toBe(1);
    expect(merged.skippedSessions).toBe(1);

    const summary = computeStats(merged.plays);
    expect(summary.plays).toBe(0);
    expect(summary.partialPlays).toBe(1);
    expect(summary.skippedPlays).toBe(1);
    expect(summary.estimatedMs).toBe(20_000);
  });

  it('counts a matched skip as the server play it already is', () => {
    const merged = mergePreciseSessions(
      [scrobble(1, 'a', base)],
      [session('s1', 'a', base, { skipped: true, completed: false, listenedMs: 20_000 })],
    );

    expect(merged.plays[0]?.countsAsPlay).toBe(true);
    expect(computeStats(merged.plays).plays).toBe(1);
  });

  it('does not match a different track or a far scrobble', () => {
    const merged = mergePreciseSessions(
      [scrobble(1, 'b', base), scrobble(2, 'a', base + 10 * 60_000)],
      [session('s1', 'a', base)],
    );

    expect(merged.matchedScrobbles).toBe(0);
    expect(merged.plays).toHaveLength(3);
  });

  it('uses the closest session when the same track repeats nearby', () => {
    const merged = mergePreciseSessions(
      [scrobble(1, 'a', base + 5_000)],
      [
        session('s1', 'a', base, { endedAt: base + 10_000 }),
        session('s2', 'a', base + 15_000),
      ],
    );

    expect(merged.matchedScrobbles).toBe(1);
    expect(merged.plays.some((play) => play.playedAt === base + 15_000)).toBe(true);
    expect(merged.plays.some((play) => play.playedAt === base)).toBe(true);
  });

  it('reports precise time and devices in the summary', () => {
    const merged = mergePreciseSessions(
      [],
      [
        session('s1', 'a', base, { listenedMs: 42_000 }),
        session('s2', 'b', base + 200_000, {
          listenedMs: 90_000,
          deviceId: 'phone',
          deviceName: 'Laila · Phone',
        }),
      ],
    );

    const summary = computeStats(merged.plays);
    expect(summary.plays).toBe(2);
    expect(summary.precisePlays).toBe(2);
    expect(summary.estimatedMs).toBe(132_000);
    expect(summary.devices.map((device) => device.label)).toEqual([
      'Laila · Phone',
      'Laila · Tablet',
    ]);
    expect(summary.devices[0]?.plays).toBe(1);
  });

  it('sorts the merged history by play time', () => {
    const merged = mergePreciseSessions(
      [scrobble(1, 'a', base + 300_000)],
      [session('s1', 'b', base)],
    );

    expect(merged.plays.map((play) => play.playedAt)).toEqual([base, base + 300_000]);
  });
});
