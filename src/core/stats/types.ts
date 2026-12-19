export type StatsPeriodKind = 'year' | 'last30' | 'all';

export interface StatsPeriod {
  kind: StatsPeriodKind;
  /** Inclusive lower bound in ms; omitted for the server's first scrobble. */
  from?: number;
  /** Inclusive upper bound in ms. */
  to: number;
  label: string;
}

/** Minimal shape the stats engine needs; HistoryPlay satisfies it. */
export interface StatsPlay {
  playedAt: number;
  track: {
    id: string;
    title: string;
    artist?: string;
    artistId?: string;
    album?: string;
    albumId?: string;
    coverArt?: string;
    genre?: string;
    duration?: number;
  };
  metadataMissing?: boolean;
  /** Actual listened time when a precise session supplied it. */
  listenedMs?: number;
  /** The play came from a playback report, not only a scrobble. */
  precise?: boolean;
  /** The precise session ended below the scrobble threshold. */
  skipped?: boolean;
  /** False for a precise partial session that should not count as a play. */
  countsAsPlay?: boolean;
  deviceId?: string;
  deviceName?: string;
}

export interface RankedItem {
  key: string;
  label: string;
  sublabel?: string;
  coverArt?: string;
  plays: number;
  estimatedMs: number;
}

export interface ListeningPersonality {
  key: string;
  title: string;
  copy: string;
}

export interface StatsSummary {
  plays: number;
  /** Actual listening time when precise sessions exist, otherwise track length. */
  estimatedMs: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  uniqueGenres: number;
  activeDays: number;
  longestStreak: number;
  /** Plays backed by a precise playback report. */
  precisePlays: number;
  /** Precise sessions too short to count as a play, still in the time total. */
  partialPlays: number;
  skippedPlays: number;
  devices: RankedItem[];
  topArtists: RankedItem[];
  topTracks: RankedItem[];
  topAlbums: RankedItem[];
  topGenres: RankedItem[];
  /** Plays by local hour, 0–23. */
  hours: number[];
  /** Plays by local weekday, 0 = Sunday. */
  weekdays: number[];
  /** Plays by local month, 0 = January. */
  months: number[];
  peakHour: number | null;
  peakWeekday: number | null;
  peakMonth: number | null;
  /** Plays whose media id could not be resolved anymore. */
  unresolvedPlays: number;
  personality: ListeningPersonality;
}
