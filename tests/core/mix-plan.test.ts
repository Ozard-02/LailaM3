import { describe, expect, it } from 'vitest';
import type { Track } from '@/core/models';
import { buildMixPlan, type MixPlay } from '@/core/playlist/mixPlan';

const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
const day = 24 * 60 * 60 * 1000;

function track(id: string, artist: string, duration = 180): Track {
  return { id, title: `Track ${id}`, artist, artistId: `artist-${artist}`, duration };
}

function at(hour: number, daysAgo: number): number {
  const date = new Date(now - daysAgo * day);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

function play(
  id: string,
  artist: string,
  playedAt: number,
  duration = 180,
  extra: Partial<MixPlay> = {},
): MixPlay {
  return { playedAt, track: track(id, artist, duration), ...extra };
}

function ids(plan: { tracks: Track[] } | undefined): string[] {
  return plan?.tracks.map((item) => item.id) ?? [];
}

describe('mood mix planner', () => {
  it('splits time-of-day habits into morning and night mixes', () => {
    const plays: MixPlay[] = [];
    for (let index = 0; index < 10; index += 1) {
      plays.push(play(`m${index}`, `Morning ${index}`, at(8, index + 1)));
      plays.push(play(`n${index}`, `Night ${index}`, at(23, index + 1)));
    }

    const plans = buildMixPlan(plays, now);
    const morning = plans.find((item) => item.key === 'morning');
    const night = plans.find((item) => item.key === 'night');

    expect(morning).toBeDefined();
    expect(night).toBeDefined();
    expect(ids(morning)).toContain('m0');
    expect(ids(morning)).not.toContain('n0');
    expect(ids(night)).toContain('n0');
    expect(ids(night)).not.toContain('m0');
  });

  it('keeps on-repeat to repeated tracks and excludes recent plays from rediscover', () => {
    const plays: MixPlay[] = [];
    for (let index = 0; index < 10; index += 1) {
      for (let repeat = 0; repeat < 3; repeat += 1) {
        plays.push(play(`repeat-${index}`, `Repeat ${index}`, at(12, index + repeat)));
      }
    }
    for (let index = 0; index < 10; index += 1) {
      plays.push(play(`old-${index}`, `Old ${index}`, at(12, 90 + index)));
      plays.push(play(`recent-${index}`, `Recent ${index}`, at(12, index)));
    }

    const plans = buildMixPlan(plays, now);
    const repeat = plans.find((item) => item.key === 'on-repeat');
    const rediscover = plans.find((item) => item.key === 'rediscover');

    expect(repeat).toBeDefined();
    expect(ids(repeat)).toContain('repeat-0');
    expect(rediscover).toBeDefined();
    expect(ids(rediscover)).toContain('old-0');
    expect(ids(rediscover)).not.toContain('recent-0');
  });

  it('caps repeated artists so one album cannot take over a mix', () => {
    const plays: MixPlay[] = [];
    for (let index = 0; index < 6; index += 1) {
      plays.push(play(`a-${index}`, 'Artist A', at(8, index + 1)));
    }
    for (const artist of ['B', 'C', 'D']) {
      for (let index = 0; index < 2; index += 1) {
        plays.push(play(`${artist}-${index}`, `Artist ${artist}`, at(8, index + 1)));
      }
    }

    const morning = buildMixPlan(plays, now).find((item) => item.key === 'morning');
    expect(morning).toBeDefined();
    const aCount = morning?.tracks.filter((item) => item.artist === 'Artist A').length ?? 0;
    expect(aCount).toBeLessThanOrEqual(3);
    expect(morning?.tracks.length).toBeGreaterThanOrEqual(8);
  });

  it('ignores short tracks and does not create an empty mood', () => {
    const plays = Array.from({ length: 10 }, (_, index) =>
      play(`short-${index}`, `Artist ${index}`, at(8, index + 1), 20),
    );
    expect(buildMixPlan(plays, now).some((item) => item.key === 'morning')).toBe(false);
  });

  it('does not create mixes from too little history', () => {
    const plays = Array.from({ length: 5 }, (_, index) =>
      play(`few-${index}`, `Artist ${index}`, at(8, index + 1)),
    );
    expect(buildMixPlan(plays, now)).toEqual([]);
  });

  it('excludes skipped plays and favors full listens over previews', () => {
    const plays: MixPlay[] = [];
    for (let index = 0; index < 12; index += 1) {
      plays.push(
        play(`full-${index}`, `Full ${index}`, at(8, index + 1), 180, {
          listenedMs: 180_000,
        }),
      );
      plays.push(
        play(`full-${index}`, `Full ${index}`, at(8, index + 2), 180, {
          listenedMs: 180_000,
        }),
      );
      plays.push(
        play(`skip-${index}`, `Skip ${index}`, at(8, index + 1), 180, {
          skipped: true,
          listenedMs: 180_000,
        }),
      );
    }
    for (let index = 0; index < 6; index += 1) {
      plays.push(
        play(`preview-${index}`, `Preview ${index}`, at(8, index + 1), 180, {
          listenedMs: 36_000,
        }),
      );
      plays.push(
        play(`preview-${index}`, `Preview ${index}`, at(8, index + 2), 180, {
          listenedMs: 36_000,
        }),
      );
    }

    const morning = buildMixPlan(plays, now).find((item) => item.key === 'morning');
    expect(morning).toBeDefined();
    expect(ids(morning).some((id) => id.startsWith('skip-'))).toBe(false);
    expect(ids(morning).indexOf('full-0')).toBeLessThan(
      ids(morning).indexOf('preview-0'),
    );
  });

  it('is deterministic for the same history', () => {
    const plays: MixPlay[] = [];
    for (let index = 0; index < 12; index += 1) {
      plays.push(play(`d-${index}`, `Artist ${index % 4}`, at(12, index + 1)));
    }
    const first = buildMixPlan(plays, now);
    const second = buildMixPlan([...plays].reverse(), now);
    expect(first.map((item) => [item.key, ids(item)])).toEqual(
      second.map((item) => [item.key, ids(item)]),
    );
  });
});
