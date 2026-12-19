import type { Track } from '../models';
import { foldSearchText } from '../search/text';

/**
 * A play as far as the mix planner is concerned. `HistoryPlay` from the stats
 * service is structurally compatible.
 */
export interface MixPlay {
  playedAt: number;
  track: Track;
  metadataMissing?: boolean;
  /** Exact listened time from a precise session, when available. */
  listenedMs?: number;
  /** A precise session the listener skipped; it should not shape a mix. */
  skipped?: boolean;
  /** False for a short precise session that was not a play. */
  countsAsPlay?: boolean;
}

export interface MixPlan {
  key: string;
  name: string;
  description: string;
  /** `#laila-mix:<key>` in the server playlist comment. */
  tag: string;
  tracks: Track[];
  playCount: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MIX_SIZE = 30;
const MIN_MIX_SIZE = 8;
const MAX_PER_ARTIST = 3;
const MIN_TRACK_MS = 30_000;

interface MixDefinition {
  key: string;
  name: string;
  description: string;
  /** Local start hour (inclusive) and end hour (exclusive); end < start wraps. */
  start?: number;
  end?: number;
}

const TIME_MIXES: MixDefinition[] = [
  {
    key: 'morning',
    name: 'Morning',
    description: 'Tracks you reach for before noon.',
    start: 5,
    end: 12,
  },
  {
    key: 'afternoon',
    name: 'Afternoon',
    description: 'Your afternoon rotation.',
    start: 12,
    end: 17,
  },
  {
    key: 'evening',
    name: 'Evening',
    description: 'The evening side of your library.',
    start: 17,
    end: 22,
  },
  {
    key: 'night',
    name: 'Night',
    description: 'After-hours listening.',
    start: 22,
    end: 5,
  },
];

interface Candidate {
  track: Track;
  plays: number;
  /** Sum of play fractions; a full listen is 1, a quarter listen is 0.25. */
  weightedPlays: number;
  score: number;
  lastPlayed: number;
}

function inWindow(hour: number, start: number, end: number): boolean {
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

function artistKey(track: Track): string {
  if (track.artistId) return `id:${track.artistId}`;
  return `name:${foldSearchText(track.artist) || 'unknown'}`;
}

function durationMs(track: Track): number {
  return typeof track.duration === 'number' && Number.isFinite(track.duration)
    ? track.duration * 1000
    : 0;
}

function validPlay(play: MixPlay): boolean {
  if (play.metadataMissing || !play.track.id) return false;
  if (play.countsAsPlay === false || play.skipped === true) return false;
  const duration = durationMs(play.track);
  return duration === 0 || duration >= MIN_TRACK_MS;
}

/**
 * A scrobble without precise data counts as a full play. A precise session
 * contributes the fraction of the track the listener actually heard, so a
 * quick preview does not outweigh a finished listen.
 */
function playWeight(play: MixPlay): number {
  const duration = durationMs(play.track);
  if (duration <= 0 || typeof play.listenedMs !== 'number' || !Number.isFinite(play.listenedMs)) {
    return 1;
  }
  if (play.listenedMs <= 0) return 0;
  return Math.min(1, play.listenedMs / duration);
}

function sortCandidates(a: Candidate, b: Candidate, rediscover = false): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.plays !== b.plays) return b.plays - a.plays;
  if (rediscover && a.lastPlayed !== b.lastPlayed) return a.lastPlayed - b.lastPlayed;
  return a.track.title.localeCompare(b.track.title);
}

function selectDiverse(
  candidates: Candidate[],
  limit: number,
  cap: number,
): Candidate[] {
  const selected: Candidate[] = [];
  const perArtist = new Map<string, number>();
  for (const candidate of candidates) {
    if (selected.length >= limit) break;
    const key = artistKey(candidate.track);
    const count = perArtist.get(key) ?? 0;
    if (count >= cap) continue;
    selected.push(candidate);
    perArtist.set(key, count + 1);
  }
  return selected;
}

/**
 * Keep the score order but avoid two tracks by the same artist in a row. A
 * playlist is more useful when the first few tracks are not all from one album.
 */
function spreadArtists(candidates: Candidate[]): Candidate[] {
  const remaining = [...candidates];
  const result: Candidate[] = [];
  let lastArtist = '';
  while (remaining.length > 0) {
    let index = remaining.findIndex((candidate) => artistKey(candidate.track) !== lastArtist);
    if (index < 0) index = 0;
    const [next] = remaining.splice(index, 1);
    if (!next) break;
    result.push(next);
    lastArtist = artistKey(next.track);
  }
  return result;
}

function pickDiverse(candidates: Candidate[]): Candidate[] {
  let best: Candidate[] = [];
  for (const cap of [MAX_PER_ARTIST, 4, 6, Number.POSITIVE_INFINITY]) {
    const selected = selectDiverse(candidates, MIX_SIZE, cap);
    if (selected.length > best.length) best = selected;
    if (selected.length >= MIN_MIX_SIZE) return spreadArtists(selected);
  }
  return best.length >= MIN_MIX_SIZE ? spreadArtists(best) : [];
}

function plan(
  definition: MixDefinition,
  tracks: Candidate[],
): MixPlan | null {
  if (tracks.length < MIN_MIX_SIZE) return null;
  const chosen = pickDiverse(tracks);
  if (chosen.length < MIN_MIX_SIZE) return null;
  return {
    key: definition.key,
    name: definition.name,
    description: definition.description,
    tag: `#laila-mix:${definition.key}`,
    tracks: chosen.map((candidate) => candidate.track),
    playCount: chosen.reduce((total, candidate) => total + candidate.plays, 0),
  };
}

function timeMixCandidates(
  plays: MixPlay[],
  definition: MixDefinition,
  now: number,
): Candidate[] {
  const groups = new Map<string, Candidate>();
  const since = now - 365 * DAY_MS;
  for (const play of plays) {
    if (play.playedAt < since || play.playedAt > now || !validPlay(play)) continue;
    const hour = new Date(play.playedAt).getHours();
    if (definition.start === undefined || definition.end === undefined) continue;
    if (!inWindow(hour, definition.start, definition.end)) continue;

    const existing = groups.get(play.track.id);
    const ageDays = Math.max(0, (now - play.playedAt) / DAY_MS);
    const fraction = playWeight(play);
    const weight = fraction * Math.pow(0.5, ageDays / 90);
    if (!existing) {
      groups.set(play.track.id, {
        track: play.track,
        plays: 1,
        weightedPlays: fraction,
        score: weight,
        lastPlayed: play.playedAt,
      });
    } else {
      existing.plays += 1;
      existing.weightedPlays += fraction;
      existing.score += weight;
      existing.lastPlayed = Math.max(existing.lastPlayed, play.playedAt);
    }
  }

  const all = [...groups.values()].sort((a, b) => sortCandidates(a, b));
  const frequent = all.filter((candidate) => candidate.plays >= 2);
  // Small libraries should still get a mix; one-off plays are only used when
  // there are not enough repeats to fill a reasonable playlist.
  return frequent.length >= 12 ? frequent : all;
}

function onRepeatCandidates(plays: MixPlay[], now: number): Candidate[] {
  const groups = new Map<string, Candidate>();
  const since = now - 90 * DAY_MS;
  for (const play of plays) {
    if (play.playedAt < since || play.playedAt > now || !validPlay(play)) continue;
    const existing = groups.get(play.track.id);
    const ageDays = Math.max(0, (now - play.playedAt) / DAY_MS);
    const fraction = playWeight(play);
    const weight = fraction * Math.pow(0.5, ageDays / 45);
    if (!existing) {
      groups.set(play.track.id, {
        track: play.track,
        plays: 1,
        weightedPlays: fraction,
        score: weight,
        lastPlayed: play.playedAt,
      });
    } else {
      existing.plays += 1;
      existing.weightedPlays += fraction;
      existing.score += weight;
      existing.lastPlayed = Math.max(existing.lastPlayed, play.playedAt);
    }
  }
  return [...groups.values()]
    .filter((candidate) => candidate.plays >= 2)
    .sort((a, b) => sortCandidates(a, b));
}

function rediscoverCandidates(plays: MixPlay[], now: number): Candidate[] {
  const groups = new Map<string, Candidate>();
  const since = now - 365 * DAY_MS;
  const recentCutoff = now - 60 * DAY_MS;
  for (const play of plays) {
    if (play.playedAt < since || play.playedAt > now || !validPlay(play)) continue;
    const existing = groups.get(play.track.id);
    if (!existing) {
      groups.set(play.track.id, {
        track: play.track,
        plays: 1,
        weightedPlays: playWeight(play),
        score: 1,
        lastPlayed: play.playedAt,
      });
    } else {
      existing.plays += 1;
      existing.weightedPlays += playWeight(play);
      existing.lastPlayed = Math.max(existing.lastPlayed, play.playedAt);
    }
  }
  const candidates: Candidate[] = [];
  for (const candidate of groups.values()) {
    if (candidate.lastPlayed > recentCutoff) continue;
    const daysSince = Math.min((now - candidate.lastPlayed) / DAY_MS, 365);
    candidate.score = candidate.weightedPlays * (1 + daysSince / 365);
    candidates.push(candidate);
  }
  return candidates.sort((a, b) => sortCandidates(a, b, true));
}

/**
 * Deterministic plan for the six mood mixes that the listening history can
 * actually support. No random source: the same history and `now` produce the
 * same playlists, so a refresh is idempotent.
 */
export function buildMixPlan(plays: readonly MixPlay[], now = Date.now()): MixPlan[] {
  const list = [...plays];
  const plans: MixPlan[] = [];
  for (const definition of TIME_MIXES) {
    const chosen = plan(definition, timeMixCandidates(list, definition, now));
    if (chosen) plans.push(chosen);
  }
  const repeat = plan(
    {
      key: 'on-repeat',
      name: 'On Repeat',
      description: 'What you have had on repeat lately.',
    },
    onRepeatCandidates(list, now),
  );
  if (repeat) plans.push(repeat);
  const rediscover = plan(
    {
      key: 'rediscover',
      name: 'Rediscover',
      description: 'Tracks you loved but have not played in a while.',
    },
    rediscoverCandidates(list, now),
  );
  if (rediscover) plans.push(rediscover);
  return plans;
}
