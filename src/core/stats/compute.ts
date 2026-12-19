import { foldSearchText } from '../search/text';
import type {
  ListeningPersonality,
  RankedItem,
  StatsPlay,
  StatsSummary,
} from './types';

const TOP_LIMIT = 5;

interface Group {
  key: string;
  label: string;
  sublabel?: string;
  coverArt?: string;
  plays: number;
  estimatedMs: number;
  lastAt: number;
}

function durationMs(play: StatsPlay): number {
  const duration = play.track.duration;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
    return 0;
  }
  return duration * 1000;
}

function artistKey(play: StatsPlay): string {
  const { artistId, artist } = play.track;
  if (artistId) return `id:${artistId}`;
  return `name:${foldSearchText(artist) || 'unknown'}`;
}

function albumKey(play: StatsPlay): string | null {
  const { albumId, album, artist } = play.track;
  if (albumId) return `id:${albumId}`;
  if (!album) return null;
  return `name:${foldSearchText(artist)}|${foldSearchText(album)}`;
}

function addGroup(
  groups: Map<string, Group>,
  key: string,
  play: StatsPlay,
  label: string,
  sublabel?: string,
  coverArt?: string,
): void {
  let group = groups.get(key);
  if (!group) {
    group = { key, label, sublabel, coverArt, plays: 0, estimatedMs: 0, lastAt: 0 };
    groups.set(key, group);
  }
  group.plays += 1;
  group.estimatedMs += play.listenedMs ?? durationMs(play);
  if (play.playedAt >= group.lastAt) {
    group.lastAt = play.playedAt;
    group.label = label;
    group.sublabel = sublabel;
    group.coverArt = coverArt;
  }
}

function deviceKey(play: StatsPlay): string | null {
  if (play.deviceId) return `id:${play.deviceId}`;
  if (play.deviceName) return `name:${foldSearchText(play.deviceName)}`;
  return null;
}

function addDevice(groups: Map<string, Group>, play: StatsPlay): void {
  const key = deviceKey(play);
  if (!key) return;
  const label = play.deviceName?.trim() || 'Unknown device';
  let group = groups.get(key);
  if (!group) {
    group = { key, label, plays: 0, estimatedMs: 0, lastAt: 0 };
    groups.set(key, group);
  }
  if (play.countsAsPlay !== false) group.plays += 1;
  group.estimatedMs += play.listenedMs ?? durationMs(play);
  if (play.playedAt >= group.lastAt) {
    group.lastAt = play.playedAt;
    group.label = label;
  }
}

function ranked(groups: Iterable<Group>): RankedItem[] {
  return [...groups]
    .sort((a, b) => {
      if (b.plays !== a.plays) return b.plays - a.plays;
      if (b.estimatedMs !== a.estimatedMs) return b.estimatedMs - a.estimatedMs;
      return a.label.localeCompare(b.label);
    })
    .slice(0, TOP_LIMIT)
    .map(({ key, label, sublabel, coverArt, plays, estimatedMs }) => ({
      key,
      label,
      sublabel,
      coverArt,
      plays,
      estimatedMs,
    }));
}

function localDateKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/** UTC day number from a local YYYY-MM-DD key; DST cannot create gaps. */
function dayNumber(key: string): number {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function longestStreak(days: Set<string>): number {
  if (days.size === 0) return 0;
  const sorted = [...days].sort();
  let best = 1;
  let current = 1;
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = dayNumber(sorted[index - 1] as string);
    const next = dayNumber(sorted[index] as string);
    current = next - previous === 1 ? current + 1 : 1;
    if (current > best) best = current;
  }
  return best;
}

function peakIndex(values: readonly number[]): number | null {
  let best = 0;
  let index = -1;
  for (let current = 0; current < values.length; current += 1) {
    if ((values[current] ?? 0) > best) {
      best = values[current] ?? 0;
      index = current;
    }
  }
  return index >= 0 ? index : null;
}

function share(part: number, total: number): number {
  return total > 0 ? part / total : 0;
}

function personality(summary: {
  plays: number;
  hours: number[];
  weekdays: number[];
  uniqueGenres: number;
  topArtists: RankedItem[];
  topAlbums: RankedItem[];
  topTracks: RankedItem[];
}): ListeningPersonality {
  const { plays, hours, weekdays, uniqueGenres, topArtists, topAlbums, topTracks } =
    summary;
  const night =
    (hours[22] ?? 0) +
    (hours[23] ?? 0) +
    (hours[0] ?? 0) +
    (hours[1] ?? 0) +
    (hours[2] ?? 0) +
    (hours[3] ?? 0) +
    (hours[4] ?? 0) +
    (hours[5] ?? 0);
  const weekend = (weekdays[0] ?? 0) + (weekdays[6] ?? 0);
  const artistShare = share(topArtists[0]?.plays ?? 0, plays);
  const albumShare = share(topAlbums[0]?.plays ?? 0, plays);
  const trackShare = share(topTracks[0]?.plays ?? 0, plays);

  if (plays === 0) {
    return {
      key: 'quiet',
      title: 'A quiet page',
      copy: 'Not enough plays in this period to draw a picture.',
    };
  }
  if (night >= 5 && share(night, plays) >= 0.35) {
    return {
      key: 'night-owl',
      title: 'Night owl',
      copy: 'Most of your listening happened after dark.',
    };
  }
  if (artistShare >= 0.25) {
    return {
      key: 'loyalist',
      title: 'Loyal listener',
      copy: 'One artist took a big share of this period.',
    };
  }
  if (albumShare >= 0.2) {
    return {
      key: 'albumist',
      title: 'Album dweller',
      copy: 'You stayed with albums instead of scattered tracks.',
    };
  }
  if (uniqueGenres >= 8) {
    return {
      key: 'explorer',
      title: 'Genre explorer',
      copy: 'You moved across a wide range of genres.',
    };
  }
  if (trackShare >= 0.05) {
    return {
      key: 'repeater',
      title: 'On repeat',
      copy: 'One track kept finding its way back to the queue.',
    };
  }
  if (plays >= 10 && share(weekend, plays) >= 0.4) {
    return {
      key: 'weekend',
      title: 'Weekend listener',
      copy: 'Your listening peaks when the week slows down.',
    };
  }
  return {
    key: 'eclectic',
    title: 'Eclectic listener',
    copy: 'A little of everything, without one dominant habit.',
  };
}

/**
 * Pure aggregation over one period. `plays` may include unresolved media ids;
 * those still count in totals and the clock, but are left out of the top lists
 * so a deleted track cannot take over an artist or album slot.
 */
export function computeStats(plays: readonly StatsPlay[]): StatsSummary {
  const trackGroups = new Map<string, Group>();
  const artistGroups = new Map<string, Group>();
  const albumGroups = new Map<string, Group>();
  const genreGroups = new Map<string, Group>();
  const deviceGroups = new Map<string, Group>();
  const trackIds = new Set<string>();
  const artistIds = new Set<string>();
  const albumIds = new Set<string>();
  const genreIds = new Set<string>();
  const days = new Set<string>();
  const hours = Array.from({ length: 24 }, () => 0);
  const weekdays = Array.from({ length: 7 }, () => 0);
  const months = Array.from({ length: 12 }, () => 0);
  let estimatedMs = 0;
  let unresolvedPlays = 0;
  let playsCount = 0;
  let precisePlays = 0;
  let partialPlays = 0;
  let skippedPlays = 0;

  for (const play of plays) {
    const date = new Date(play.playedAt);
    const resolved = !play.metadataMissing;
    const track = play.track;
    const counted = play.countsAsPlay !== false;

    estimatedMs += play.listenedMs ?? durationMs(play);
    days.add(localDateKey(play.playedAt));
    hours[date.getHours()] = (hours[date.getHours()] ?? 0) + 1;
    weekdays[date.getDay()] = (weekdays[date.getDay()] ?? 0) + 1;
    months[date.getMonth()] = (months[date.getMonth()] ?? 0) + 1;

    if (play.skipped) skippedPlays += 1;
    if (play.precise) addDevice(deviceGroups, play);

    if (!counted) {
      partialPlays += 1;
      continue;
    }

    playsCount += 1;
    if (play.precise) precisePlays += 1;
    trackIds.add(track.id);

    if (!resolved) {
      unresolvedPlays += 1;
      continue;
    }

    const artist = track.artist?.trim();
    const album = track.album?.trim();
    const genre = track.genre?.trim();
    const artistK = artistKey(play);
    const albumK = albumKey(play);
    const genreK = genre ? foldSearchText(genre) : null;
    const cover = track.coverArt ?? track.albumId ?? track.id;

    addGroup(trackGroups, `id:${track.id}`, play, track.title, artist, cover);
    if (artist) {
      artistIds.add(artistK);
      addGroup(artistGroups, artistK, play, artist, undefined, cover);
    }
    if (album && albumK) {
      albumIds.add(albumK);
      addGroup(albumGroups, albumK, play, album, artist, cover);
    }
    if (genre && genreK) {
      genreIds.add(genreK);
      addGroup(genreGroups, genreK, play, genre);
    }
  }

  const topArtists = ranked(artistGroups.values());
  const topTracks = ranked(trackGroups.values());
  const topAlbums = ranked(albumGroups.values());
  const topGenres = ranked(genreGroups.values());
  const devices = ranked(deviceGroups.values());

  return {
    plays: playsCount,
    estimatedMs,
    uniqueTracks: trackIds.size,
    uniqueArtists: artistIds.size,
    uniqueAlbums: albumIds.size,
    uniqueGenres: genreIds.size,
    activeDays: days.size,
    longestStreak: longestStreak(days),
    precisePlays,
    partialPlays,
    skippedPlays,
    devices,
    topArtists,
    topTracks,
    topAlbums,
    topGenres,
    hours,
    weekdays,
    months,
    peakHour: peakIndex(hours),
    peakWeekday: peakIndex(weekdays),
    peakMonth: peakIndex(months),
    unresolvedPlays,
    personality: personality({
      plays: playsCount,
      hours,
      weekdays,
      uniqueGenres: genreIds.size,
      topArtists,
      topAlbums,
      topTracks,
    }),
  };
}
