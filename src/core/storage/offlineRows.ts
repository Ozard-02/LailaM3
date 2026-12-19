import type { Track } from '../models';
import type { OfflineCollection, OfflineCover, OfflineTrack } from '../offline';
import { foldSearchText } from '../search/text';

export interface StoredTrackRow {
  track_id: string;
  title: string;
  artist: string | null;
  artist_id: string | null;
  album: string | null;
  album_id: string | null;
  cover_art: string | null;
  duration: number | null;
  track_number: number | null;
  disc_number: number | null;
  year: number | null;
  genre: string | null;
  bit_rate: number | null;
  suffix: string | null;
  content_type: string | null;
  size: number | null;
  starred: string | null;
  payload_json: string;
  search_text: string | null;
  updated_at: number;
}

export interface StoredDownloadRow {
  track_id: string;
  file_uri: string;
  size: number;
  extension: string;
  downloaded_at: number;
  verified_at: number | null;
}

export interface StoredCollectionRow {
  id: string;
  type: 'album' | 'playlist';
  name: string;
  cover_art: string | null;
  downloaded_at: number;
  updated_at: number;
}

export interface StoredCoverRow {
  cover_art: string;
  file_uri: string;
  size: number;
  downloaded_at: number;
}

/** Folded metadata for offline search; accents are removed at write time. */
export function searchTextFor(track: Track): string {
  return foldSearchText(
    [track.title, track.artist, track.album, track.genre]
      .filter(Boolean)
      .join(' '),
  );
}

export function trackRowFromTrack(
  track: Track,
  updatedAt = Date.now(),
): StoredTrackRow {
  return {
    track_id: track.id,
    title: track.title,
    artist: track.artist ?? null,
    artist_id: track.artistId ?? null,
    album: track.album ?? null,
    album_id: track.albumId ?? null,
    cover_art: track.coverArt ?? null,
    duration: track.duration ?? null,
    track_number: track.track ?? null,
    disc_number: track.discNumber ?? null,
    year: track.year ?? null,
    genre: track.genre ?? null,
    bit_rate: track.bitRate ?? null,
    suffix: track.suffix ?? null,
    content_type: track.contentType ?? null,
    size: track.size ?? null,
    starred: track.starred ?? null,
    payload_json: JSON.stringify(track),
    search_text: searchTextFor(track),
    updated_at: updatedAt,
  };
}

export function trackRow(entry: OfflineTrack): StoredTrackRow {
  return trackRowFromTrack(entry.track, entry.downloadedAt);
}

export function downloadRow(entry: OfflineTrack): StoredDownloadRow {
  return {
    track_id: entry.track.id,
    file_uri: entry.fileUri,
    size: entry.size,
    extension: entry.extension,
    downloaded_at: entry.downloadedAt,
    verified_at: null,
  };
}

export function trackFromRow(row: StoredTrackRow): Track {
  try {
    const parsed = JSON.parse(row.payload_json) as Track;
    if (parsed && typeof parsed.id === 'string') return parsed;
  } catch {
    // Fall back to the modelled columns; a broken payload must not lose audio.
  }
  return trackFromColumns(row);
}

function trackFromColumns(row: StoredTrackRow): Track {
  return {
    id: row.track_id,
    title: row.title,
    artist: row.artist ?? undefined,
    artistId: row.artist_id ?? undefined,
    album: row.album ?? undefined,
    albumId: row.album_id ?? undefined,
    coverArt: row.cover_art ?? undefined,
    duration: row.duration ?? undefined,
    track: row.track_number ?? undefined,
    discNumber: row.disc_number ?? undefined,
    year: row.year ?? undefined,
    genre: row.genre ?? undefined,
    bitRate: row.bit_rate ?? undefined,
    suffix: row.suffix ?? undefined,
    contentType: row.content_type ?? undefined,
    size: row.size ?? undefined,
    starred: row.starred ?? undefined,
  };
}

export function offlineTrackFromRows(
  track: StoredTrackRow,
  download: StoredDownloadRow,
): OfflineTrack {
  return {
    track: trackFromRow(track),
    fileUri: download.file_uri,
    size: download.size,
    extension: download.extension,
    downloadedAt: download.downloaded_at,
  };
}

export function collectionFromRow(
  row: StoredCollectionRow,
  trackIds: string[],
): OfflineCollection {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    trackIds,
    coverArt: row.cover_art ?? undefined,
    downloadedAt: row.downloaded_at,
  };
}

export function coverFromRow(row: StoredCoverRow): OfflineCover {
  return {
    fileUri: row.file_uri,
    size: row.size,
    downloadedAt: row.downloaded_at,
  };
}
