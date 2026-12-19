import { create } from 'zustand';
import type { Album, Playlist, Track } from '@/core/models';
import {
  downloadSizeError,
  type DownloadEntry,
  type DownloadQuality,
  type DownloadStatus,
  type OfflineCollection,
  type OfflineCover,
  type OfflineTrack,
} from '@/core/offline';
import type {
  OfflineCollectionSummary,
  OfflineLookupEntry,
  OfflineStats,
} from '@/core/offline/repository';
import { buildCoverUrl, buildDownloadUrl } from '@/core/subsonic/params';
import { logger } from '@/core/utils/logger';
import type { OfflineDownloadTask } from '@/ports/offline';
import { offlineFiles } from '@/services/offline';
import {
  hydrateOfflineRepository,
  logHydrationAudit,
  logHydrationFailure,
} from '@/services/offlineHydration';
import { offlineRepository } from '@/services/offlineRepository';
import { registerFlusher } from '@/services/persistFlush';
import { useAuthStore } from './auth';
import { useDownloadProgressStore } from './downloadProgress';
import { useSettingsStore } from './settings';

interface OfflineState {
  /** Compact per-download lookup; the full OfflineIndex is gone. */
  lookup: Record<string, OfflineLookupEntry>;
  covers: Record<string, string>;
  collections: Record<string, OfflineCollectionSummary>;
  stats: OfflineStats;
  /** Bumped after every persisted change so repository-backed hooks refetch. */
  revision: number;
  hydrated: boolean;
  hydrating: boolean;
  hydrateError: string | null;
  downloads: Record<string, DownloadEntry>;
  active: number;
  offlineMode: boolean;
  /** True when the OS reports no network; not persisted. */
  networkOffline: boolean;
  hydrate: () => Promise<void>;
  downloadAlbum: (album: Album) => void;
  downloadPlaylist: (playlist: Playlist) => void;
  reconcilePlaylist: (playlist: Playlist) => Promise<void>;
  downloadTracks: (
    tracks: Track[],
    collection?: { id: string; type: 'album' | 'playlist'; name: string; coverArt?: string },
    options?: { append?: boolean },
  ) => void;
  pause: (trackId: string) => void;
  resume: (trackId: string) => void;
  cancel: (trackId: string) => void;
  removeTrack: (trackId: string) => Promise<void>;
  removeCollection: (collectionId: string) => Promise<void>;
  removeCollectionTrack: (collectionId: string, trackId: string) => Promise<void>;
  /** Drop the oldest downloads until the local index fits the budget. */
  freeUpSpace: (keepTrackIds?: ReadonlySet<string>) => Promise<number>;
  clearAll: () => Promise<void>;
  setOfflineMode: (enabled: boolean) => void;
  setNetworkOffline: (offline: boolean) => void;
  localUri: (trackId: string) => string | undefined;
  isDownloaded: (trackId: string) => boolean;
  coverUri: (coverArt: string | undefined) => string | undefined;
  hasCollection: (collectionId: string) => boolean;
  /** Flush the completion buffer and pending writes (app background). */
  flushWrites: () => Promise<void>;
}

const tasks = new Map<string, OfflineDownloadTask>();
const speedSamples = new Map<string, { bytes: number; at: number; speed: number }>();
const coverPending = new Set<string>();
/** Coalesce completed downloads before writing the batch. */
const DOWNLOAD_FLUSH_MS = 250;

/**
 * In-flight downloads that were cancelled or removed. `start()` cannot always
 * be interrupted immediately, so its completion handler checks this set (and
 * the generation below) before it may touch the store.
 */
const cancelledIds = new Set<string>();
/** Bumped by `clearAll()`; any older completion is discarded. */
let downloadGeneration = 0;

function extensionFor(track: Track, quality: DownloadQuality): string {
  if (quality === 'opus') return 'opus';
  if (quality === 'mp3') return 'mp3';
  return track.suffix?.toLowerCase() || 'bin';
}

function downloadOptions(quality: DownloadQuality): {
  format?: 'opus' | 'mp3';
  maxBitRate?: number;
} {
  if (quality === 'opus') return { format: 'opus', maxBitRate: 128 };
  if (quality === 'mp3') return { format: 'mp3', maxBitRate: 192 };
  return {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function setStatus(
  set: (fn: (state: OfflineState) => Partial<OfflineState>) => void,
  trackId: string,
  status: DownloadStatus,
  progress?: number,
  error?: string,
  speed = 0,
  bytesWritten?: number,
  totalBytes?: number,
) {
  set((state) => {
    const existing = state.downloads[trackId];
    if (!existing) return state;
    return {
      downloads: {
        ...state.downloads,
        [trackId]: {
          ...existing,
          status,
          progress: progress ?? existing.progress,
          error,
          downloadSpeed: speed,
          bytesWritten: bytesWritten ?? existing.bytesWritten,
          totalBytes: totalBytes ?? existing.totalBytes,
        },
      },
    };
  });
  if (status === 'queued' || status === 'error') {
    useDownloadProgressStore.getState().clear(trackId);
  }
}

function setProgress(trackId: string, progress: number, bytesWritten: number, totalBytes: number) {
  const now = Date.now();
  const previous = speedSamples.get(trackId);
  let speed = previous?.speed ?? 0;
  if (previous && bytesWritten >= previous.bytes && now > previous.at) {
    const instant = ((bytesWritten - previous.bytes) * 1000) / (now - previous.at);
    speed = previous.speed > 0 ? previous.speed * 0.65 + instant * 0.35 : instant;
  }
  speedSamples.set(trackId, { bytes: bytesWritten, at: now, speed });
  useDownloadProgressStore.getState().set(trackId, {
    progress,
    bytesWritten,
    totalBytes,
    speed,
  });
}

function emptyStats(): OfflineStats {
  return { trackCount: 0, totalBytes: 0, collectionCount: 0, coverCount: 0 };
}

export const useOfflineStore = create<OfflineState>()((set, get) => {
  // Completion buffer: adding each track separately copies the lookup map.
  let pendingTracks: OfflineTrack[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const enqueueWrite = (task: () => Promise<void>): Promise<void> => {
    writeChain = writeChain.catch(() => undefined).then(task).catch((error) => {
      logger.warn('Offline SQLite write failed', { error: errorMessage(error) });
    });
    return writeChain;
  };

  const syncCollectionState = (
    collections: Record<string, OfflineCollectionSummary>,
  ): void => {
    set((state) => ({
      collections,
      stats: {
        ...state.stats,
        collectionCount: Object.keys(collections).length,
      },
      revision: state.revision + 1,
    }));
  };

  const applyRemoval = (
    removedTrackIds: readonly string[],
    removedDownloadIds: readonly string[],
    collections: Record<string, OfflineCollectionSummary>,
  ): void => {
    const removed = new Set([...removedTrackIds, ...removedDownloadIds]);
    set((state) => {
      let totalBytes = state.stats.totalBytes;
      const lookup = { ...state.lookup };
      for (const trackId of removedDownloadIds) {
        const entry = lookup[trackId];
        if (!entry) continue;
        totalBytes -= entry.size;
        delete lookup[trackId];
      }
      // A track removed from a collection is no longer downloaded; clear any
      // queued entry as well so the player cannot pick a dead id.
      for (const trackId of removed) delete lookup[trackId];
      return {
        lookup,
        collections,
        stats: {
          ...state.stats,
          trackCount: Object.keys(lookup).length,
          totalBytes: Math.max(0, totalBytes),
          collectionCount: Object.keys(collections).length,
        },
        revision: state.revision + 1,
      };
    });
  };

  const pruneUnusedCovers = async (): Promise<void> => {
    const unused = await offlineRepository.listUnusedCovers();
    if (unused.length === 0) return;
    for (const cover of unused) {
      await offlineFiles.removeCover(cover.coverArt).catch(() => undefined);
    }
    await offlineRepository.deleteCovers(unused.map((cover) => cover.coverArt));
    set((state) => {
      const covers = { ...state.covers };
      for (const cover of unused) delete covers[cover.coverArt];
      return {
        covers,
        stats: { ...state.stats, coverCount: Object.keys(covers).length },
        revision: state.revision + 1,
      };
    });
  };

  const syncCollectionManifests = async (): Promise<void> => {
    const collections = await offlineRepository.listCollections();
    const current = new Set(collections.map((collection) => collection.id));
    const stored = await offlineFiles.listCollectionManifests();
    for (const manifest of stored) {
      if (!current.has(manifest.id)) {
        await offlineFiles.removeCollectionManifest(manifest.id).catch(() => undefined);
      }
    }
    for (const collection of collections) {
      await offlineFiles.saveCollectionManifest(collection).catch(() => undefined);
    }
  };

  const removeFilesFor = async (trackIds: readonly string[]): Promise<void> => {
    for (const trackId of trackIds) {
      const entry = get().lookup[trackId];
      if (!entry) continue;
      await offlineFiles
        .remove(trackId, entry.extension, entry.fileUri)
        .catch((error) => {
          logger.warn('Could not remove downloaded file', {
            trackId,
            error: errorMessage(error),
          });
        });
    }
  };

  const flushDownloadedTracks = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingTracks.length === 0) return;
    const entries = pendingTracks;
    pendingTracks = [];
    const completed = new Set(entries.map((entry) => entry.track.id));
    set((state) => {
      let downloads = state.downloads;
      let pruned = false;
      for (const trackId of completed) {
        if (downloads[trackId]?.status !== 'done') continue;
        if (!pruned) {
          downloads = { ...downloads };
          pruned = true;
        }
        delete downloads[trackId];
      }
      let totalBytes = state.stats.totalBytes;
      let added = 0;
      const lookup = { ...state.lookup };
      for (const entry of entries) {
        const trackId = entry.track.id;
        const existing = lookup[trackId];
        if (existing) totalBytes -= existing.size;
        else added += 1;
        totalBytes += entry.size;
        lookup[trackId] = {
          trackId,
          fileUri: entry.fileUri,
          size: entry.size,
          extension: entry.extension,
          downloadedAt: entry.downloadedAt,
        };
      }
      return {
        lookup,
        ...(pruned ? { downloads } : {}),
        stats: {
          ...state.stats,
          trackCount: state.stats.trackCount + added,
          totalBytes,
        },
        revision: state.revision + 1,
      };
    });
    void enqueueWrite(async () => {
      await offlineRepository.putDownloads(entries);
      const collections = await offlineRepository.listCollectionSummaries();
      syncCollectionState(collections);
    });
  };

  const queueDownloadedTrack = (entry: OfflineTrack) => {
    pendingTracks.push(entry);
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushDownloadedTracks();
    }, DOWNLOAD_FLUSH_MS);
  };

  const dropPendingTracks = (trackIds: ReadonlySet<string>) => {
    if (pendingTracks.length === 0) return;
    pendingTracks = pendingTracks.filter((entry) => !trackIds.has(entry.track.id));
  };

  const rememberManifest = async (trackId: string, entry?: OfflineTrack) => {
    if (!entry) return;
    try {
      await offlineFiles.saveManifest(entry);
    } catch (error) {
      logger.debug('Could not write download manifest', { trackId, error });
    }
  };

  const ensureCover = async (coverArt: string | undefined) => {
    if (!coverArt || coverPending.has(coverArt) || get().covers[coverArt]) return;
    const server = useAuthStore.getState().server;
    if (!server) return;
    coverPending.add(coverArt);
    try {
      const url = buildCoverUrl(server, coverArt, 600);
      const file = await offlineFiles.downloadCover(coverArt, url, server.headers);
      if (file) {
        const cover: OfflineCover = {
          fileUri: file.uri,
          size: file.size,
          downloadedAt: Date.now(),
        };
        await offlineRepository.putCover(coverArt, cover);
        set((state) => ({
          covers: { ...state.covers, [coverArt]: file.uri },
          stats: { ...state.stats, coverCount: state.stats.coverCount + 1 },
          revision: state.revision + 1,
        }));
      }
    } catch (error) {
      logger.debug('Cover download failed', { coverArt, error });
    } finally {
      coverPending.delete(coverArt);
    }
  };

  const isDownloadLive = (
    trackId: string,
    task: OfflineDownloadTask,
    generation: number,
  ): boolean =>
    generation === downloadGeneration &&
    !cancelledIds.has(trackId) &&
    tasks.get(trackId) === task;

  /**
   * Remove every trace of a download whose task settled after it was
   * cancelled, removed or cleared. A replacement task may already own the
   * destination path, so the file is only deleted when no newer task exists.
   */
  const discardDownload = async (
    trackId: string,
    extension: string,
    task: OfflineDownloadTask,
    generation: number,
    uri?: string,
  ) => {
    const replaced = tasks.has(trackId) && tasks.get(trackId) !== task;
    cancelledIds.delete(trackId);
    if (replaced) return;
    if (
      generation !== downloadGeneration &&
      (get().lookup[trackId] || get().downloads[trackId])
    ) {
      // `clearAll()` reset the store and a newer download owns the track.
      return;
    }
    dropPendingTracks(new Set([trackId]));
    await offlineFiles.remove(trackId, extension, uri).catch(() => undefined);
    speedSamples.delete(trackId);
    useDownloadProgressStore.getState().clear(trackId);
    set((state) => {
      let downloads = state.downloads;
      let pruned = false;
      if (downloads[trackId]?.status === 'done') {
        downloads = { ...downloads };
        delete downloads[trackId];
        pruned = true;
      }
      const lookup = { ...state.lookup };
      const removed = lookup[trackId];
      delete lookup[trackId];
      if (!removed && !pruned) return state;
      return {
        ...(pruned ? { downloads } : {}),
        lookup,
        stats: removed
          ? {
              ...state.stats,
              trackCount: Math.max(0, state.stats.trackCount - 1),
              totalBytes: Math.max(0, state.stats.totalBytes - removed.size),
            }
          : state.stats,
        revision: state.revision + 1,
      };
    });
    await enqueueWrite(async () => {
      await offlineRepository.deleteDownloads([trackId]);
      const collections = await offlineRepository.listCollectionSummaries();
      syncCollectionState(collections);
    });
  };

  const startOne = (next: DownloadEntry): boolean => {
    const server = useAuthStore.getState().server;
    if (!server) {
      setStatus(set, next.track.id, 'error', 0, 'Not signed in');
      return false;
    }

    const track = next.track;
    const quality = next.quality ?? useSettingsStore.getState().downloadQuality;
    const extension = extensionFor(track, quality);
    const generation = downloadGeneration;
    const task = offlineFiles.createDownload({
      url: buildDownloadUrl(server, track.id, downloadOptions(quality)),
      trackId: track.id,
      extension,
      headers: server.headers,
      onProgress: (progress, bytesWritten, totalBytes) =>
        setProgress(track.id, progress, bytesWritten ?? 0, totalBytes ?? 0),
    });
    tasks.set(track.id, task);
    set((state) => ({ active: state.active + 1 }));
    setStatus(set, track.id, 'downloading', 0);

    void task
      .start()
      .then(async (file) => {
        if (!file) {
          if (!isDownloadLive(track.id, task, generation)) {
            await discardDownload(track.id, extension, task, generation);
            return;
          }
          setStatus(set, track.id, 'paused');
          return;
        }
        if (!isDownloadLive(track.id, task, generation)) {
          await discardDownload(track.id, extension, task, generation, file.uri);
          return;
        }
        const integrity = downloadSizeError(track.size, file.size, quality === 'original');
        if (integrity) {
          await offlineFiles.remove(track.id, extension, file.uri);
          throw new Error(integrity);
        }
        speedSamples.delete(track.id);
        useDownloadProgressStore.getState().clear(track.id);
        const stored: OfflineTrack = {
          track,
          fileUri: file.uri,
          size: file.size,
          extension,
          downloadedAt: Date.now(),
        };
        set((state) => ({
          downloads: {
            ...state.downloads,
            [track.id]: {
              ...state.downloads[track.id]!,
              progress: 1,
              status: 'done',
              downloadSpeed: 0,
              bytesWritten: file.size,
            },
          },
        }));
        queueDownloadedTrack(stored);
        await rememberManifest(track.id, stored);
        if (!isDownloadLive(track.id, task, generation)) {
          await discardDownload(track.id, extension, task, generation, file.uri);
          return;
        }
        void ensureCover(track.coverArt);
      })
      .catch(async (error) => {
        if (!isDownloadLive(track.id, task, generation)) {
          await discardDownload(track.id, extension, task, generation);
          return;
        }
        const message = error instanceof Error ? error.message : 'Download failed';
        logger.warn('Download failed', { trackId: track.id, message });
        setStatus(set, track.id, 'error', 0, message);
      })
      .finally(() => {
        if (tasks.get(track.id) === task) tasks.delete(track.id);
        set((state) => ({ active: Math.max(0, state.active - 1) }));
        pump();
      });
    return true;
  };

  const pump = () => {
    const limit = useSettingsStore.getState().parallelDownloads;
    while (get().active < limit) {
      const next = Object.values(get().downloads).find(
        (entry) => entry.status === 'queued',
      );
      if (!next) return;
      if (!startOne(next)) return;
    }
  };

  const queueTracks = (tracks: Track[]) => {
    const quality = useSettingsStore.getState().downloadQuality;
    set((state) => {
      const downloads = { ...state.downloads };
      for (const track of tracks) {
        cancelledIds.delete(track.id);
        if (state.lookup[track.id]) continue;
        const existing = downloads[track.id];
        if (existing && existing.status !== 'error') continue;
        downloads[track.id] = { track, status: 'queued', progress: 0, quality };
      }
      return { downloads };
    });
    pump();
  };

  const saveCollection = async (
    collection: { id: string; type: 'album' | 'playlist'; name: string; coverArt?: string },
    trackIds: readonly string[],
    append: boolean,
  ): Promise<void> => {
    const existing = get().collections[collection.id];
    const previousIds = append
      ? await offlineRepository.listCollectionTrackIds(collection.id)
      : [];
    const unique = Array.from(new Set([...previousIds, ...trackIds]));
    const downloadedAt = existing?.downloadedAt ?? Date.now();
    const value: OfflineCollection = {
      id: collection.id,
      type: collection.type,
      name: collection.name,
      coverArt: collection.coverArt ?? existing?.coverArt,
      downloadedAt,
      trackIds: unique,
    };
    await enqueueWrite(() => offlineRepository.putCollection(value));
    let totalBytes = 0;
    let downloadedCount = 0;
    for (const trackId of unique) {
      const entry = get().lookup[trackId];
      if (!entry) continue;
      downloadedCount += 1;
      totalBytes += entry.size;
    }
    set((state) => {
      const collections = {
        ...state.collections,
        [collection.id]: {
          id: collection.id,
          type: collection.type,
          name: collection.name,
          coverArt: value.coverArt,
          downloadedAt,
          trackCount: unique.length,
          downloadedCount,
          totalBytes,
        },
      };
      return {
        collections,
        stats: { ...state.stats, collectionCount: Object.keys(collections).length },
        revision: state.revision + 1,
      };
    });
    await syncCollectionManifests();
  };

  const enqueue = (
    tracks: Track[],
    collection?: { id: string; type: 'album' | 'playlist'; name: string; coverArt?: string },
    append = false,
  ) => {
    if (collection) {
      void saveCollection(collection, tracks.map((track) => track.id), append).catch(
        (error) => logger.warn('Could not save offline collection', { error }),
      );
      void ensureCover(collection.coverArt);
    }
    queueTracks(tracks);
  };

  const hydrate = async (): Promise<void> => {
    if (get().hydrating || (get().hydrated && !get().hydrateError)) return;
    set({ hydrating: true });
    try {
      const { snapshot, audit } = await hydrateOfflineRepository(
        offlineRepository,
        offlineFiles,
      );
      const offlineMode = await offlineRepository.getMode();
      set({
        ...snapshot,
        offlineMode,
        hydrating: false,
        hydrated: true,
        hydrateError: null,
        revision: get().revision + 1,
      });
      logHydrationAudit(audit);
    } catch (error) {
      logHydrationFailure(error);
      set({
        hydrating: false,
        hydrated: true,
        hydrateError: errorMessage(error),
      });
    }
  };

  return {
    lookup: {},
    covers: {},
    collections: {},
    stats: emptyStats(),
    revision: 0,
    hydrated: false,
    hydrating: false,
    hydrateError: null,
    downloads: {},
    active: 0,
    offlineMode: false,
    networkOffline: false,

    hydrate,

    downloadAlbum: (album) => {
      enqueue(album.songs ?? [], {
        id: album.id,
        type: 'album',
        name: album.name,
        coverArt: album.coverArt,
      });
    },

    downloadPlaylist: (playlist) => {
      if (!playlist.songs?.length) return;
      if (get().collections[playlist.id]) {
        void get().reconcilePlaylist(playlist);
        return;
      }
      enqueue(playlist.songs, {
        id: playlist.id,
        type: 'playlist',
        name: playlist.name,
        coverArt: playlist.coverArt ?? playlist.songs?.[0]?.coverArt,
      });
    },

    reconcilePlaylist: async (playlist) => {
      await writeChain;
      const existing = get().collections[playlist.id];
      if (!existing || existing.type !== 'playlist') return;
      // A non-empty playlist with no entries is a broken/partial response,
      // not a reason to wipe the downloaded copy.
      if (!Array.isArray(playlist.songs)) return;
      if ((playlist.songCount ?? 0) > 0 && playlist.songs.length === 0) return;
      const songs = playlist.songs;
      const collection: OfflineCollection = {
        id: playlist.id,
        type: 'playlist',
        name: playlist.name,
        coverArt: playlist.coverArt ?? songs[0]?.coverArt ?? existing.coverArt,
        downloadedAt: existing.downloadedAt,
        trackIds: songs.map((track) => track.id),
      };

      const previousIds = await offlineRepository.listCollectionTrackIds(collection.id);
      const nextIds = new Set(songs.map((track) => track.id));
      const otherCollections = await offlineRepository.listCollections();
      const shared = new Set(
        otherCollections
          .filter((item) => item.id !== collection.id)
          .flatMap((item) => item.trackIds),
      );
      const candidates = previousIds.filter(
        (trackId) => !nextIds.has(trackId) && !shared.has(trackId),
      );
      for (const trackId of candidates) {
        const task = tasks.get(trackId);
        if (task) {
          cancelledIds.add(trackId);
          task.cancel();
          tasks.delete(trackId);
        }
        speedSamples.delete(trackId);
        useDownloadProgressStore.getState().clear(trackId);
      }
      dropPendingTracks(new Set(candidates));

      const change = await offlineRepository.reconcileCollection(
        collection,
        songs.map((track) => track.id),
      );
      set((state) => {
        const downloads = { ...state.downloads };
        for (const trackId of change.removedTrackIds) delete downloads[trackId];
        return { downloads };
      });
      await removeFilesFor(change.removedDownloadIds);
      applyRemoval(change.removedTrackIds, change.removedDownloadIds, change.collections);
      await syncCollectionManifests();
      await pruneUnusedCovers();
      void ensureCover(collection.coverArt);
      queueTracks(songs);
    },

    downloadTracks: (tracks, collection, options) =>
      enqueue(tracks, collection, options?.append),

    pause: (trackId) => {
      const task = tasks.get(trackId);
      if (!task) return;
      void task.pause().then(() => setStatus(set, trackId, 'paused'));
    },

    resume: (trackId) => {
      const task = tasks.get(trackId);
      if (!task) {
        cancelledIds.delete(trackId);
        setStatus(set, trackId, 'queued', 0);
        pump();
        return;
      }
      const generation = downloadGeneration;
      const pendingEntry = get().downloads[trackId];
      const extension = pendingEntry
        ? extensionFor(
            pendingEntry.track,
            pendingEntry.quality ?? useSettingsStore.getState().downloadQuality,
          )
        : 'bin';
      setStatus(set, trackId, 'downloading');
      void task
        .resume()
        .then(async (file) => {
          const entry = get().downloads[trackId];
          if (!file) {
            if (!entry || !isDownloadLive(trackId, task, generation)) {
              await discardDownload(trackId, extension, task, generation);
              return;
            }
            setStatus(set, trackId, 'paused');
            return;
          }
          if (!isDownloadLive(trackId, task, generation)) {
            await discardDownload(trackId, extension, task, generation, file.uri);
            return;
          }
          const quality = entry?.quality ?? useSettingsStore.getState().downloadQuality;
          const integrity = downloadSizeError(
            entry?.track.size,
            file.size,
            quality === 'original',
          );
          if (integrity) {
            await offlineFiles.remove(trackId, extension, file.uri);
            throw new Error(integrity);
          }
          speedSamples.delete(trackId);
          useDownloadProgressStore.getState().clear(trackId);
          const stored: OfflineTrack = {
            track: entry!.track,
            fileUri: file.uri,
            size: file.size,
            extension,
            downloadedAt: Date.now(),
          };
          set((state) => ({
            downloads: {
              ...state.downloads,
              [trackId]: {
                ...entry!,
                status: 'done',
                progress: 1,
                downloadSpeed: 0,
                bytesWritten: file.size,
              },
            },
          }));
          queueDownloadedTrack(stored);
          await rememberManifest(trackId, stored);
          if (!isDownloadLive(trackId, task, generation)) {
            await discardDownload(trackId, extension, task, generation, file.uri);
            return;
          }
          void ensureCover(entry!.track.coverArt);
        })
        .catch(async (error) => {
          if (!isDownloadLive(trackId, task, generation)) {
            await discardDownload(trackId, extension, task, generation);
            return;
          }
          setStatus(
            set,
            trackId,
            'error',
            0,
            error instanceof Error ? error.message : 'Download failed',
          );
        });
    },

    cancel: (trackId) => {
      const task = tasks.get(trackId);
      if (task) {
        cancelledIds.add(trackId);
        task.cancel();
        tasks.delete(trackId);
      }
      dropPendingTracks(new Set([trackId]));
      speedSamples.delete(trackId);
      useDownloadProgressStore.getState().clear(trackId);
      const entry = get().downloads[trackId];
      if (entry) {
        const quality = entry.quality ?? useSettingsStore.getState().downloadQuality;
        void offlineFiles
          .remove(trackId, extensionFor(entry.track, quality))
          .catch(() => undefined);
      }
      set((state) => {
        const downloads = { ...state.downloads };
        delete downloads[trackId];
        return { downloads };
      });
    },

    removeTrack: async (trackId) => {
      await writeChain;
      const task = tasks.get(trackId);
      if (task) {
        cancelledIds.add(trackId);
        task.cancel();
        tasks.delete(trackId);
      }
      dropPendingTracks(new Set([trackId]));
      const entry = get().lookup[trackId];
      const queued = entry ? undefined : get().downloads[trackId];
      if (entry) {
        await offlineFiles
          .remove(trackId, entry.extension, entry.fileUri)
          .catch((error) => logger.warn('Could not remove downloaded file', { error }));
      } else if (queued) {
        const quality = queued.quality ?? useSettingsStore.getState().downloadQuality;
        await offlineFiles
          .remove(trackId, extensionFor(queued.track, quality))
          .catch(() => undefined);
      }
      useDownloadProgressStore.getState().clear(trackId);
      const change = await offlineRepository.deleteDownloads([trackId]);
      set((state) => {
        const downloads = { ...state.downloads };
        delete downloads[trackId];
        return { downloads };
      });
      applyRemoval(change.removedTrackIds, change.removedDownloadIds, change.collections);
      await syncCollectionManifests();
      await pruneUnusedCovers();
    },

    removeCollection: async (collectionId) => {
      await writeChain;
      const current = get().collections[collectionId];
      if (!current) return;
      // Cancel in-flight tasks for tracks that only this collection owns.
      const trackIds = await offlineRepository.listCollectionTrackIds(collectionId);
      const collections = await offlineRepository.listCollections();
      const shared = new Set(
        collections
          .filter((item) => item.id !== collectionId)
          .flatMap((item) => item.trackIds),
      );
      const candidates = trackIds.filter((trackId) => !shared.has(trackId));
      for (const trackId of candidates) {
        const task = tasks.get(trackId);
        if (task && !get().lookup[trackId]) {
          cancelledIds.add(trackId);
          task.cancel();
          tasks.delete(trackId);
        }
      }
      dropPendingTracks(new Set(candidates));
      const change = await offlineRepository.removeCollection(collectionId);
      await removeFilesFor(change.removedDownloadIds);
      set((state) => {
        const downloads = { ...state.downloads };
        for (const trackId of change.removedTrackIds) delete downloads[trackId];
        return { downloads };
      });
      applyRemoval(change.removedTrackIds, change.removedDownloadIds, change.collections);
      await syncCollectionManifests();
      await pruneUnusedCovers();
    },

    removeCollectionTrack: async (collectionId, trackId) => {
      await writeChain;
      const collections = await offlineRepository.listCollections();
      const shared = collections.some(
        (collection) => collection.id !== collectionId && collection.trackIds.includes(trackId),
      );
      const entry = get().lookup[trackId];
      const queued = entry ? undefined : get().downloads[trackId];
      if (!shared) {
        dropPendingTracks(new Set([trackId]));
        const task = tasks.get(trackId);
        if (task && !entry) {
          cancelledIds.add(trackId);
          task.cancel();
          tasks.delete(trackId);
        }
      }
      const change = await offlineRepository.removeCollectionTrack(collectionId, trackId);
      if (change.removedDownloadIds.includes(trackId)) {
        if (entry) {
          await offlineFiles
            .remove(trackId, entry.extension, entry.fileUri)
            .catch((error) => logger.warn('Could not remove downloaded file', { error }));
        } else if (queued) {
          const quality = queued.quality ?? useSettingsStore.getState().downloadQuality;
          await offlineFiles
            .remove(trackId, extensionFor(queued.track, quality))
            .catch(() => undefined);
        }
        useDownloadProgressStore.getState().clear(trackId);
      }
      set((state) => {
        const downloads = { ...state.downloads };
        if (change.removedDownloadIds.includes(trackId)) delete downloads[trackId];
        return { downloads };
      });
      applyRemoval(change.removedTrackIds, change.removedDownloadIds, change.collections);
      await syncCollectionManifests();
      await pruneUnusedCovers();
    },

    freeUpSpace: async (keepTrackIds = new Set()) => {
      await writeChain;
      const limit = useSettingsStore.getState().offlineLimitBytes;
      if (!limit) return 0;
      if (!get().hydrated) await get().hydrate();
      const records = await offlineRepository.listDownloadRecords();
      const total = records.reduce((sum, entry) => sum + entry.size, 0);
      if (total <= limit) return 0;
      const candidates = records
        .filter((entry) => !keepTrackIds.has(entry.trackId))
        .sort((a, b) => a.downloadedAt - b.downloadedAt);
      const evicted: string[] = [];
      let freed = 0;
      for (const entry of candidates) {
        if (total - freed <= limit) break;
        evicted.push(entry.trackId);
        freed += entry.size;
      }
      if (evicted.length === 0) return 0;
      await removeFilesFor(evicted);
      for (const trackId of evicted) {
        useDownloadProgressStore.getState().clear(trackId);
      }
      const change = await offlineRepository.deleteDownloads(evicted);
      set((state) => {
        const downloads = { ...state.downloads };
        for (const trackId of evicted) delete downloads[trackId];
        return { downloads };
      });
      applyRemoval(change.removedTrackIds, change.removedDownloadIds, change.collections);
      await syncCollectionManifests();
      await pruneUnusedCovers();
      return freed;
    },

    clearAll: async () => {
      await writeChain;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      pendingTracks = [];
      downloadGeneration += 1;
      cancelledIds.clear();
      tasks.forEach((task) => task.cancel());
      tasks.clear();
      speedSamples.clear();

      const records = await offlineRepository.listDownloadRecords();
      for (const entry of records) {
        await offlineFiles
          .remove(entry.trackId, entry.extension, entry.fileUri)
          .catch(() => undefined);
      }
      const covers = await offlineRepository.listCoverRecords();
      for (const cover of covers) {
        await offlineFiles.removeCover(cover.coverArt).catch(() => undefined);
      }
      for (const [trackId, entry] of Object.entries(get().downloads)) {
        if (get().lookup[trackId]) continue;
        const quality = entry.quality ?? useSettingsStore.getState().downloadQuality;
        await offlineFiles
          .remove(trackId, extensionFor(entry.track, quality))
          .catch(() => undefined);
      }
      await offlineFiles.clearManifests();
      await offlineFiles.clearCollectionManifests();
      useDownloadProgressStore.getState().clearAll();
      await enqueueWrite(() => offlineRepository.clearAll());
      set({
        lookup: {},
        covers: {},
        collections: {},
        stats: emptyStats(),
        downloads: {},
        active: 0,
        offlineMode: false,
        revision: get().revision + 1,
      });
    },

    setOfflineMode: (offlineMode) => {
      if (get().offlineMode === offlineMode) return;
      set({ offlineMode });
      void enqueueWrite(() => offlineRepository.setMode(offlineMode));
    },

    setNetworkOffline: (networkOffline) => set({ networkOffline }),

    localUri: (trackId) => get().lookup[trackId]?.fileUri,

    isDownloaded: (trackId) => Boolean(get().lookup[trackId]),

    coverUri: (coverArt) => (coverArt ? get().covers[coverArt] : undefined),

    hasCollection: (collectionId) => Boolean(get().collections[collectionId]),

    flushWrites: async () => {
      flushDownloadedTracks();
      await writeChain;
    },
  };
});

registerFlusher({
  flush: () => useOfflineStore.getState().flushWrites(),
});

const isTest = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
if (!isTest) {
  void useOfflineStore.getState().hydrate();
}

/** Manual offline mode or no OS network: both mean "downloads only". */
export function useEffectiveOffline(): boolean {
  return useOfflineStore((state) => state.offlineMode || state.networkOffline);
}

export function isOfflineNow(): boolean {
  const state = useOfflineStore.getState();
  return state.offlineMode || state.networkOffline;
}

export function useOfflineRevision(): number {
  return useOfflineStore((state) => state.revision);
}

export function useOfflineHydrated(): boolean {
  return useOfflineStore((state) => state.hydrated);
}
