import type { Track } from '@/core/models';
import {
  addCover,
  downloadedTracks,
  emptyOfflineIndex,
  mergeRecoveredMetadata,
  offlineAlbums,
  offlineArtists,
  offlineGenres,
  offlinePlaylists,
  offlineTracksByGenre,
  reconcileCollection,
  recoverOfflineIndex,
  removeCollection,
  removeCollectionTrack,
  removeDownloadedTracks,
  restoreManifestCollections,
  restoreManifestTracks,
  type OfflineIndex,
  type OfflinePersisted,
} from '@/core/offline';
import type {
  OfflineCollectionChange,
  OfflineCollectionSummary,
  OfflineCoverRecord,
  OfflineDownloadPage,
  OfflineLookupEntry,
  OfflineRepository,
} from '@/core/offline/repository';
import { foldSearchText } from '@/core/search/text';

export interface OfflineRepositoryPersistence {
  load(): Promise<OfflinePersisted | null>;
  save(value: OfflinePersisted): Promise<void>;
}

export interface MemoryOfflineRepository extends OfflineRepository {
  /** Wait for the pending persistence write (tests, background flush). */
  flush(): Promise<void>;
}

function clampLimit(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return 50;
  return Math.max(1, Math.min(200, Math.floor(value)));
}

function summaries(index: OfflineIndex): Record<string, OfflineCollectionSummary> {
  const result: Record<string, OfflineCollectionSummary> = {};
  for (const collection of Object.values(index.collections)) {
    let downloadedCount = 0;
    let totalBytes = 0;
    for (const trackId of collection.trackIds) {
      const entry = index.tracks[trackId];
      if (!entry) continue;
      downloadedCount += 1;
      totalBytes += entry.size;
    }
    result[collection.id] = {
      id: collection.id,
      type: collection.type,
      name: collection.name,
      coverArt: collection.coverArt,
      downloadedAt: collection.downloadedAt,
      trackCount: collection.trackIds.length,
      downloadedCount,
      totalBytes,
    };
  }
  return result;
}

function lookup(index: OfflineIndex): Record<string, OfflineLookupEntry> {
  const result: Record<string, OfflineLookupEntry> = {};
  for (const [trackId, entry] of Object.entries(index.tracks)) {
    result[trackId] = {
      trackId,
      fileUri: entry.fileUri,
      size: entry.size,
      extension: entry.extension,
      downloadedAt: entry.downloadedAt,
    };
  }
  return result;
}

function trackMembership(index: OfflineIndex): Set<string> {
  const members = new Set<string>();
  for (const collection of Object.values(index.collections)) {
    for (const trackId of collection.trackIds) members.add(trackId);
  }
  return members;
}

function removedIds(before: OfflineIndex, after: OfflineIndex): string[] {
  return Object.keys(before.tracks).filter((trackId) => !after.tracks[trackId]);
}

function removedCollections(before: OfflineIndex, after: OfflineIndex): string[] {
  return Object.keys(before.collections).filter((id) => !after.collections[id]);
}

function change(before: OfflineIndex, after: OfflineIndex): OfflineCollectionChange {
  return {
    removedTrackIds: removedIds(before, after),
    removedDownloadIds: removedIds(before, after),
    removedCollectionIds: removedCollections(before, after),
    collections: summaries(after),
  };
}

export function createMemoryOfflineRepository(
  persistence?: OfflineRepositoryPersistence,
): MemoryOfflineRepository {
  let index: OfflineIndex = emptyOfflineIndex();
  let offlineMode = false;
  let loaded = false;
  let loadPromise: Promise<void> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const ensureLoaded = async (): Promise<void> => {
    if (loaded) return;
    if (!loadPromise) {
      loadPromise = (async () => {
        const saved = await persistence?.load().catch(() => null);
        if (saved) {
          index = saved.index;
          offlineMode = saved.offlineMode;
        }
        loaded = true;
      })();
    }
    await loadPromise;
  };

  const persist = (): void => {
    if (!persistence) return;
    const snapshot: OfflinePersisted = { index, offlineMode };
    writeChain = writeChain
      .catch(() => undefined)
      .then(() => persistence.save(snapshot))
      .catch(() => undefined);
  };

  const afterMutation = (): void => {
    persist();
  };

  const collectionChange = async (ids: string[]): Promise<OfflineCollectionChange> => {
    const downloaded = new Set(ids.filter((trackId) => Boolean(index.tracks[trackId])));
    return {
      removedTrackIds: ids,
      removedDownloadIds: [...downloaded],
      removedCollectionIds: [],
      collections: summaries(index),
    };
  };

  return {
    async flush() {
      await ensureLoaded();
      await writeChain;
    },

    async getMode() {
      await ensureLoaded();
      return offlineMode;
    },

    async setMode(enabled) {
      await ensureLoaded();
      if (offlineMode === enabled) return;
      offlineMode = enabled;
      persist();
    },

    async loadSnapshot() {
      await ensureLoaded();
      const stats = {
        trackCount: Object.keys(index.tracks).length,
        totalBytes: Object.values(index.tracks).reduce((sum, entry) => sum + entry.size, 0),
        collectionCount: Object.keys(index.collections).length,
        coverCount: Object.keys(index.covers).length,
      };
      return {
        lookup: lookup(index),
        covers: Object.fromEntries(
          Object.entries(index.covers).map(([coverArt, cover]) => [coverArt, cover.fileUri]),
        ),
        collections: summaries(index),
        stats,
      };
    },

    async listDownloads(options = {}) {
      await ensureLoaded();
      const limit = clampLimit(options.limit);
      const members = options.looseOnly ? trackMembership(index) : null;
      const entries = Object.values(index.tracks)
        .filter((entry) => !members || !members.has(entry.track.id))
        .sort(
          (a, b) =>
            b.downloadedAt - a.downloadedAt ||
            b.track.id.localeCompare(a.track.id),
        );
      const after = options.after;
      const start = after
        ? entries.findIndex(
            (entry) =>
              entry.downloadedAt < after.downloadedAt ||
              (entry.downloadedAt === after.downloadedAt && entry.track.id < after.trackId),
          )
        : 0;
      const slice = start < 0 ? [] : entries.slice(start, start + limit + 1);
      const hasMore = slice.length > limit;
      const items = hasMore ? slice.slice(0, limit) : slice;
      const last = items[items.length - 1];
      return {
        items,
        hasMore,
        next: hasMore && last
          ? { downloadedAt: last.downloadedAt, trackId: last.track.id }
          : null,
      } satisfies OfflineDownloadPage;
    },

    async listCollectionTrackIds(collectionId) {
      await ensureLoaded();
      return [...(index.collections[collectionId]?.trackIds ?? [])];
    },

    async listCollectionTracks(collectionId) {
      await ensureLoaded();
      const collection = index.collections[collectionId];
      if (!collection) return [];
      return collection.trackIds
        .map((trackId) => index.tracks[trackId]?.track)
        .filter((track): track is Track => Boolean(track));
    },

    async listCollections() {
      await ensureLoaded();
      return Object.values(index.collections).map((collection) => ({
        ...collection,
        trackIds: [...collection.trackIds],
      }));
    },

    async listCollectionSummaries() {
      await ensureLoaded();
      return summaries(index);
    },

    async listUnusedCovers() {
      await ensureLoaded();
      const used = new Set<string>();
      for (const entry of Object.values(index.tracks)) {
        if (entry.track.coverArt) used.add(entry.track.coverArt);
      }
      for (const collection of Object.values(index.collections)) {
        if (collection.coverArt) used.add(collection.coverArt);
      }
      return Object.entries(index.covers)
        .filter(([coverArt]) => !used.has(coverArt))
        .map(([coverArt, cover]) => ({ coverArt, ...cover }));
    },

    async listAlbums() {
      await ensureLoaded();
      return offlineAlbums(index);
    },

    async getAlbum(id) {
      await ensureLoaded();
      return offlineAlbums(index).find((album) => album.id === id) ?? null;
    },

    async listArtists() {
      await ensureLoaded();
      return offlineArtists(index);
    },

    async getArtist(id) {
      await ensureLoaded();
      return offlineArtists(index).find((artist) => artist.id === id) ?? null;
    },

    async listPlaylists() {
      await ensureLoaded();
      return offlinePlaylists(index);
    },

    async getPlaylist(id) {
      await ensureLoaded();
      return offlinePlaylists(index).find((playlist) => playlist.id === id) ?? null;
    },

    async listGenres() {
      await ensureLoaded();
      return offlineGenres(index);
    },

    async listTracksByGenre(genre) {
      await ensureLoaded();
      return offlineTracksByGenre(index, genre);
    },

    async listTracksByArtist(artistId, artistName) {
      await ensureLoaded();
      return downloadedTracks(index).filter(
        (track) => track.artistId === artistId || track.artist === artistName,
      );
    },

    async listAllTracks() {
      await ensureLoaded();
      return downloadedTracks(index);
    },

    async listStarredTracks() {
      await ensureLoaded();
      return downloadedTracks(index).filter((track) => Boolean(track.starred));
    },

    async searchTracks(query, limit = 100) {
      await ensureLoaded();
      const folded = foldSearchText(query);
      if (!folded) return [];
      const tokens = folded.split(' ').filter(Boolean);
      const max = Math.max(1, Math.min(200, Math.floor(limit)));
      const results: Track[] = [];
      for (const entry of Object.values(index.tracks).sort((a, b) =>
        a.track.title.localeCompare(b.track.title),
      )) {
        const haystack = foldSearchText(
          [entry.track.title, entry.track.artist, entry.track.album, entry.track.genre]
            .filter(Boolean)
            .join(' '),
        );
        if (!tokens.every((token) => haystack.includes(token))) continue;
        results.push(entry.track);
        if (results.length >= max) break;
      }
      return results;
    },

    async listDownloadRecords() {
      await ensureLoaded();
      return Object.values(lookup(index));
    },

    async listCoverRecords() {
      await ensureLoaded();
      return Object.entries(index.covers).map(([coverArt, cover]) => ({
        coverArt,
        ...cover,
      })) satisfies OfflineCoverRecord[];
    },

    async restoreManifests(entries) {
      await ensureLoaded();
      const before = index;
      index = restoreManifestTracks(index, [...entries]);
      const added = Object.keys(index.tracks).length - Object.keys(before.tracks).length;
      if (added > 0) afterMutation();
      return added;
    },

    async recoverFromFiles(files) {
      await ensureLoaded();
      const before = index;
      index = recoverOfflineIndex(
        index,
        files.map((file) => ({ name: file.name, uri: file.uri, size: file.size })),
      );
      const added = Object.keys(index.tracks).length - Object.keys(before.tracks).length;
      if (added > 0) afterMutation();
      return added;
    },

    async mergeRecoveredMetadata(entries) {
      await ensureLoaded();
      const before = index;
      index = mergeRecoveredMetadata(index, [...entries]);
      if (index !== before) afterMutation();
      return entries.length;
    },

    async restoreCollections(manifests) {
      await ensureLoaded();
      const before = index;
      index = restoreManifestCollections(index, [...manifests]);
      const added =
        Object.keys(index.collections).length - Object.keys(before.collections).length;
      if (added > 0) afterMutation();
      return added;
    },

    async putDownloads(entries) {
      await ensureLoaded();
      if (entries.length === 0) return;
      const tracks = { ...index.tracks };
      for (const entry of entries) {
        tracks[entry.track.id] = {
          track: entry.track,
          fileUri: entry.fileUri,
          size: entry.size,
          extension: entry.extension,
          downloadedAt: entry.downloadedAt,
        };
      }
      index = { ...index, tracks };
      afterMutation();
    },

    async putCover(coverArt, cover) {
      await ensureLoaded();
      index = addCover(index, coverArt, cover.fileUri, cover.size);
      afterMutation();
    },

    async deleteCovers(coverArt) {
      await ensureLoaded();
      if (coverArt.length === 0) return;
      const covers = { ...index.covers };
      for (const id of coverArt) delete covers[id];
      index = { ...index, covers };
      afterMutation();
    },

    async putCollection(collection) {
      await ensureLoaded();
      index = {
        ...index,
        collections: {
          ...index.collections,
          [collection.id]: { ...collection },
        },
      };
      afterMutation();
    },

    async removeCollection(collectionId) {
      await ensureLoaded();
      const before = index;
      if (!before.collections[collectionId]) {
        return collectionChange([]);
      }
      index = removeCollection(index, collectionId);
      afterMutation();
      return change(before, index);
    },

    async removeCollectionTrack(collectionId, trackId) {
      await ensureLoaded();
      const before = index;
      index = removeCollectionTrack(index, collectionId, trackId);
      if (index === before) return collectionChange([]);
      afterMutation();
      return change(before, index);
    },

    async reconcileCollection(collection, trackIds) {
      await ensureLoaded();
      const before = index;
      const plan = reconcileCollection(
        index,
        {
          id: collection.id,
          type: collection.type,
          name: collection.name,
          coverArt: collection.coverArt,
        },
        [...trackIds],
      );
      if (!plan) return collectionChange([]);
      index = plan.index;
      afterMutation();
      const result = change(before, index);
      return {
        ...result,
        removedTrackIds: plan.removedTrackIds,
        removedDownloadIds: plan.deleteTrackIds,
      };
    },

    async deleteDownloads(trackIds) {
      await ensureLoaded();
      const before = index;
      if (trackIds.length === 0) {
        return {
          removedTrackIds: [],
          removedDownloadIds: [],
          removedCollectionIds: [],
          collections: summaries(index),
        };
      }
      index = removeDownloadedTracks(index, [...trackIds]);
      afterMutation();
      return {
        removedTrackIds: [...trackIds],
        removedDownloadIds: [...trackIds],
        removedCollectionIds: removedCollections(before, index),
        collections: summaries(index),
      };
    },

    async clearAll() {
      await ensureLoaded();
      index = emptyOfflineIndex();
      offlineMode = false;
      afterMutation();
    },
  };
}
