import type { Album, Artist, Genre, Playlist, Track } from '../models';
import type { OfflineCollection, OfflineCover, OfflineTrack } from './index';

/** Compact per-download record used by the player and eviction checks. */
export interface OfflineLookupEntry {
  trackId: string;
  fileUri: string;
  size: number;
  extension: string;
  downloadedAt: number;
}

export interface OfflineCoverRecord extends OfflineCover {
  coverArt: string;
}

export interface OfflineCollectionSummary {
  id: string;
  type: 'album' | 'playlist';
  name: string;
  coverArt?: string;
  downloadedAt: number;
  /** All membership rows, including tracks still queued. */
  trackCount: number;
  /** Membership rows with a completed download. */
  downloadedCount: number;
  /** Bytes of the completed downloads in this collection. */
  totalBytes: number;
}

export interface OfflineStats {
  trackCount: number;
  totalBytes: number;
  collectionCount: number;
  coverCount: number;
}

/** Everything the runtime store keeps in memory after hydration. */
export interface OfflineSnapshot {
  lookup: Record<string, OfflineLookupEntry>;
  covers: Record<string, string>;
  collections: Record<string, OfflineCollectionSummary>;
  stats: OfflineStats;
}

/**
 * Keyset cursor for the Downloads list. `downloadedAt` alone is not unique,
 * so the track id breaks ties and keeps pages stable while rows are added.
 */
export interface OfflineCursor {
  downloadedAt: number;
  trackId: string;
}

export interface OfflineDownloadPage {
  items: OfflineTrack[];
  next: OfflineCursor | null;
  hasMore: boolean;
}

export interface OfflinePageOptions {
  after?: OfflineCursor | null;
  limit?: number;
  /** Exclude tracks that belong to a downloaded album or playlist. */
  looseOnly?: boolean;
}

/** Tracks whose download rows disappeared and files may be deleted. */
export interface OfflineCollectionChange {
  /** Tracks no longer referenced by any collection, downloaded or not. */
  removedTrackIds: string[];
  /** Removed ids that still have a physical download to delete. */
  removedDownloadIds: string[];
  removedCollectionIds: string[];
  collections: Record<string, OfflineCollectionSummary>;
}

export interface OfflineRepository {
  getMode(): Promise<boolean>;
  setMode(enabled: boolean): Promise<void>;

  loadSnapshot(): Promise<OfflineSnapshot>;

  listDownloads(options?: OfflinePageOptions): Promise<OfflineDownloadPage>;
  listCollectionTrackIds(collectionId: string): Promise<string[]>;
  listCollectionTracks(collectionId: string): Promise<Track[]>;
  listCollections(): Promise<OfflineCollection[]>;
  listCollectionSummaries(): Promise<Record<string, OfflineCollectionSummary>>;
  listUnusedCovers(): Promise<OfflineCoverRecord[]>;

  listAlbums(): Promise<Album[]>;
  getAlbum(id: string): Promise<Album | null>;
  listArtists(): Promise<Artist[]>;
  getArtist(id: string): Promise<Artist | null>;
  listPlaylists(): Promise<Playlist[]>;
  getPlaylist(id: string): Promise<Playlist | null>;
  listGenres(): Promise<Genre[]>;
  listTracksByGenre(genre: string): Promise<Track[]>;
  listTracksByArtist(artistId: string, artistName: string): Promise<Track[]>;
  listAllTracks(): Promise<Track[]>;
  listStarredTracks(): Promise<Track[]>;

  /** Tokens are folded before the query; results are capped. */
  searchTracks(query: string, limit?: number): Promise<Track[]>;

  /** Hydration/recovery primitives. */
  listDownloadRecords(): Promise<OfflineLookupEntry[]>;
  listCoverRecords(): Promise<OfflineCoverRecord[]>;
  restoreManifests(entries: readonly OfflineTrack[]): Promise<number>;
  recoverFromFiles(files: readonly { name: string; uri: string; size: number }[]): Promise<number>;
  mergeRecoveredMetadata(entries: readonly OfflineTrack[]): Promise<number>;
  restoreCollections(manifests: readonly OfflineCollection[]): Promise<number>;

  putDownloads(entries: readonly OfflineTrack[]): Promise<void>;
  putCover(coverArt: string, cover: OfflineCover): Promise<void>;
  deleteCovers(coverArt: readonly string[]): Promise<void>;
  putCollection(collection: OfflineCollection): Promise<void>;

  /** Delete a collection and prune downloads no collection references. */
  removeCollection(collectionId: string): Promise<OfflineCollectionChange>;
  /** Remove one membership row; prune the download only when it is orphaned. */
  removeCollectionTrack(collectionId: string, trackId: string): Promise<OfflineCollectionChange>;
  /** Apply the server's current id list and prune orphans. */
  reconcileCollection(collection: OfflineCollection, trackIds: readonly string[]): Promise<OfflineCollectionChange>;

  deleteDownloads(trackIds: readonly string[]): Promise<OfflineCollectionChange>;
  clearAll(): Promise<void>;
}
