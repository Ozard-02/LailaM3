import { describe, expect, it } from 'vitest';
import { computeStats } from '@/core/stats/compute';
import { formatEstimatedTime, resolveStatsPeriod } from '@/core/stats/period';
import type { StatsPlay } from '@/core/stats/types';

function play(
  id: string,
  playedAt: number,
  options: {
    artist?: string;
    artistId?: string;
    album?: string;
    albumId?: string;
    genre?: string;
    duration?: number;
    title?: string;
    metadataMissing?: boolean;
  } = {},
): StatsPlay {
  return {
    playedAt,
    metadataMissing: options.metadataMissing,
    track: {
      id,
      title: options.title ?? `Track ${id}`,
      artist: options.artist ?? 'Artist',
      artistId: options.artistId,
      album: options.album ?? 'Album',
      albumId: options.albumId,
      genre: options.genre ?? 'Rock',
      duration: options.duration ?? 120,
    },
  };
}

const jan = (day: number, hour = 12) => new Date(2026, 0, day, hour, 0).getTime();

describe('computeStats', () => {
  it('aggregates totals and keeps unresolved plays out of the top lists', () => {
    const plays = [
      play('t1', jan(1, 20), {
        artist: 'Artist A',
        artistId: 'ar-1',
        album: 'Album A',
        albumId: 'al-1',
        genre: 'Rock',
      }),
      play('t1', jan(1, 21), {
        artist: 'Artist A',
        artistId: 'ar-1',
        album: 'Album A',
        albumId: 'al-1',
        genre: 'Rock',
      }),
      play('t1', jan(2, 20), {
        artist: 'Artist A',
        artistId: 'ar-1',
        album: 'Album A',
        albumId: 'al-1',
        genre: 'Rock',
      }),
      play('t2', jan(2, 21), {
        artist: 'Artist B',
        artistId: 'ar-2',
        album: 'Album B',
        albumId: 'al-2',
        genre: 'Jazz',
        duration: 180,
      }),
      {
        playedAt: jan(2, 22),
        metadataMissing: true,
        track: { id: 'gone', title: 'Unavailable track' },
      },
    ];

    const summary = computeStats(plays);

    expect(summary.plays).toBe(5);
    expect(summary.estimatedMs).toBe(3 * 120_000 + 180_000);
    expect(summary.uniqueTracks).toBe(3);
    expect(summary.uniqueArtists).toBe(2);
    expect(summary.uniqueAlbums).toBe(2);
    expect(summary.uniqueGenres).toBe(2);
    expect(summary.activeDays).toBe(2);
    expect(summary.unresolvedPlays).toBe(1);
    expect(summary.topTracks.map((item) => item.label)).toEqual([
      'Track t1',
      'Track t2',
    ]);
    expect(summary.topArtists.map((item) => item.label)).toEqual([
      'Artist A',
      'Artist B',
    ]);
    expect(summary.topAlbums.map((item) => item.label)).toEqual([
      'Album A',
      'Album B',
    ]);
    expect(summary.topGenres.map((item) => item.label)).toEqual(['Rock', 'Jazz']);
  });

  it('uses local hours, months and calendar streaks', () => {
    const plays = [
      play('a', jan(1, 20)),
      play('b', jan(2, 20)),
      play('c', jan(4, 21)),
    ];

    const summary = computeStats(plays);

    expect(summary.hours[20]).toBe(2);
    expect(summary.hours[21]).toBe(1);
    expect(summary.peakHour).toBe(20);
    expect(summary.months[0]).toBe(3);
    expect(summary.peakMonth).toBe(0);
    expect(summary.activeDays).toBe(3);
    expect(summary.longestStreak).toBe(2);
  });

  it('breaks equal ranks deterministically by label', () => {
    const plays = [
      play('a', jan(1), { artist: 'Beta', artistId: 'ar-b' }),
      play('b', jan(1), { artist: 'Alpha', artistId: 'ar-a' }),
      play('c', jan(1), { artist: 'Beta', artistId: 'ar-b' }),
      play('d', jan(1), { artist: 'Alpha', artistId: 'ar-a' }),
    ];

    expect(computeStats(plays).topArtists[0]?.label).toBe('Alpha');
  });

  it('names a night owl when most plays happen after dark', () => {
    const plays = Array.from({ length: 10 }, (_, index) =>
      play(`night-${index}`, jan(1, 23), { artist: `Artist ${index}` }),
    );
    expect(computeStats(plays).personality.key).toBe('night-owl');
  });

  it('names a genre explorer when the period spans many genres', () => {
    const plays = Array.from({ length: 10 }, (_, index) =>
      play(`genre-${index}`, jan(1, 12), {
        artist: `Artist ${index}`,
        album: `Album ${index}`,
        genre: `Genre ${index}`,
      }),
    );
    expect(computeStats(plays).personality.key).toBe('explorer');
  });
});

describe('stats periods', () => {
  it('resolves the current year from local January 1', () => {
    const now = new Date(2026, 5, 15, 9, 30);
    const period = resolveStatsPeriod('year', now);
    expect(period.label).toBe('2026');
    expect(period.from).toBe(new Date(2026, 0, 1).getTime());
    expect(period.to).toBe(now.getTime());
  });

  it('resolves the last 30 calendar days', () => {
    const now = new Date(2026, 5, 15, 9, 30);
    const period = resolveStatsPeriod('last30', now);
    expect(period.label).toBe('Last 30 days');
    expect(period.from).toBe(new Date(2026, 4, 17).getTime());
  });

  it('leaves all-time open at the lower bound', () => {
    const period = resolveStatsPeriod('all', new Date(2026, 5, 15));
    expect(period.from).toBeUndefined();
    expect(period.label).toBe('All time');
  });

  it('formats estimated durations without claiming exact listening time', () => {
    expect(formatEstimatedTime(0)).toBe('—');
    expect(formatEstimatedTime(90 * 60_000)).toBe('90 min');
    expect(formatEstimatedTime(2 * 60 * 60_000)).toBe('120 min');
  });
});
