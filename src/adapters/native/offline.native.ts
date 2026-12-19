import { Directory, DownloadTask, File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { md5 } from 'js-md5';
import type { OfflineCollection, OfflineTrack } from '@/core/offline';
import type {
  DownloadedFile,
  LocalOfflineFile,
  OfflineDownloadTask,
  OfflineFiles,
} from '@/ports/offline';

function safeName(trackId: string, extension: string): string {
  const base = trackId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = extension.replace(/[^a-zA-Z0-9]/g, '') || 'bin';
  return `${base}.${ext}`;
}

/** Re-encode covers above this size; smaller files are already cheap. */
const COVER_RECOMPRESS_BYTES = 120_000;
/** Visually lossless for artwork; do not lower without a visual check. */
const COVER_JPEG_QUALITY = 0.9;
/** Sidecars parsed in parallel; more exhausts file descriptors at 20k tracks. */
const MANIFEST_BATCH = 32;

const downloads = new Directory(Paths.document, 'laila-downloads');
const covers = new Directory(Paths.document, 'laila-covers');
const manifests = new Directory(downloads, 'manifests');
const collectionManifests = new Directory(manifests, 'collections');

function ensureDirectory() {
  if (!downloads.exists) downloads.create({ intermediates: true, idempotent: true });
}

function ensureCoverDirectory() {
  if (!covers.exists) covers.create({ intermediates: true, idempotent: true });
}

function ensureManifestDirectory() {
  if (!manifests.exists) manifests.create({ intermediates: true });
}

function ensureCollectionManifestDirectory() {
  ensureManifestDirectory();
  if (!collectionManifests.exists) {
    collectionManifests.create({ intermediates: true, idempotent: true });
  }
}

function manifestFile(trackId: string): File {
  ensureDirectory();
  ensureManifestDirectory();
  return new File(manifests, `${md5(trackId)}.json`);
}

function collectionManifestFile(collectionId: string): File {
  ensureCollectionManifestDirectory();
  return new File(collectionManifests, `${md5(collectionId)}.json`);
}

function coverFile(coverArtId: string): File {
  ensureCoverDirectory();
  const base = coverArtId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return new File(covers, `${base}.jpg`);
}

function fileFor(trackId: string, extension: string): File {
  ensureDirectory();
  return new File(downloads, safeName(trackId, extension));
}

export class NativeOfflineFiles implements OfflineFiles {
  createDownload(options: {
    url: string;
    trackId: string;
    extension: string;
    headers?: Record<string, string>;
    onProgress?: (progress: number, bytesWritten?: number, totalBytes?: number) => void;
  }): OfflineDownloadTask {
    const destination = fileFor(options.trackId, options.extension);
    const task = new DownloadTask(options.url, destination, {
      headers: options.headers,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (totalBytes > 0) {
          options.onProgress?.(Math.min(1, bytesWritten / totalBytes), bytesWritten, totalBytes);
        }
      },
    });

    return {
      async start() {
        const result = await task.downloadAsync();
        if (!result) return null;
        return { uri: result.uri, size: result.size };
      },
      async pause() {
        await task.pauseAsync();
      },
      async resume() {
        const result = await task.resumeAsync();
        if (!result) return null;
        return { uri: result.uri, size: result.size };
      },
      cancel() {
        task.cancel();
      },
    };
  }

  async remove(trackId: string, extension: string, uri?: string): Promise<void> {
    try {
      const file = uri ? new File(uri) : fileFor(trackId, extension);
      if (file.exists) file.delete();
    } catch {
      // A manifest URI can be stale after a storage migration; the manifest
      // removal below still runs.
    }
    await this.removeManifest(trackId);
  }

  async exists(trackId: string, extension: string): Promise<boolean> {
    return fileFor(trackId, extension).exists;
  }

  async existsAt(uri: string): Promise<boolean> {
    try {
      return new File(uri).exists;
    } catch {
      return false;
    }
  }

  async sizeAt(uri: string): Promise<number> {
    try {
      const file = new File(uri);
      return file.exists ? file.size : 0;
    } catch {
      return 0;
    }
  }

  async freeSpace(): Promise<number | null> {
    try {
      const free = Paths.availableDiskSpace;
      return Number.isFinite(free) && free > 0 ? free : null;
    } catch {
      return null;
    }
  }

  uriFor(trackId: string, extension: string): string {
    return fileFor(trackId, extension).uri;
  }

  async sizeFor(trackId: string, extension: string): Promise<number> {
    const file = fileFor(trackId, extension);
    return file.exists ? file.size : 0;
  }

  async downloadCover(
    coverArtId: string,
    url: string,
    headers?: Record<string, string>,
  ): Promise<DownloadedFile | null> {
    const destination = coverFile(coverArtId);
    if (destination.exists) return { uri: destination.uri, size: destination.size };
    const file = await File.downloadFileAsync(url, destination, { headers });
    if (!file) return null;

    // The server already caps the requested size; large files are usually PNG
    // covers. Re-encode those once to JPEG q0.90: visually lossless for art,
    // and it normalises the format so the stored file is a real JPEG.
    if (file.size <= COVER_RECOMPRESS_BYTES) {
      return { uri: file.uri, size: file.size };
    }
    try {
      const result = await manipulateAsync(file.uri, [], {
        compress: COVER_JPEG_QUALITY,
        format: SaveFormat.JPEG,
      });
      const temp = new File(result.uri);
      if (destination.exists) destination.delete();
      await temp.move(destination);
      const saved = new File(destination.uri);
      return { uri: saved.uri, size: saved.size };
    } catch {
      // Keep the original download if the re-encode fails.
      return { uri: file.uri, size: file.size };
    }
  }

  async coverExists(coverArtId: string): Promise<boolean> {
    return coverFile(coverArtId).exists;
  }

  async removeCover(coverArtId: string): Promise<void> {
    const file = coverFile(coverArtId);
    if (file.exists) file.delete();
  }

  async listAudio(): Promise<LocalOfflineFile[]> {
    ensureDirectory();
    return downloads
      .list()
      .filter((entry): entry is File => entry instanceof File)
      .map((file) => ({ name: file.name, uri: file.uri, size: file.size }));
  }

  async listCovers(): Promise<LocalOfflineFile[]> {
    ensureCoverDirectory();
    return covers
      .list()
      .filter((entry): entry is File => entry instanceof File)
      .map((file) => ({ name: file.name, uri: file.uri, size: file.size }));
  }

  async saveManifest(entry: OfflineTrack): Promise<void> {
    const file = manifestFile(entry.track.id);
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    await file.write(JSON.stringify(entry));
  }

  async listManifests(): Promise<OfflineTrack[]> {
    ensureDirectory();
    ensureManifestDirectory();
    const files = manifests
      .list()
      .filter((entry): entry is File => entry instanceof File && entry.name.endsWith('.json'));
    // Opening thousands of sidecars with one Promise.all exhausted file
    // descriptors on large libraries; keep a small window in flight.
    const parsed: OfflineTrack[] = [];
    for (let i = 0; i < files.length; i += MANIFEST_BATCH) {
      const slice = files.slice(i, i + MANIFEST_BATCH);
      const entries = await Promise.all(
        slice.map(async (file) => {
          try {
            const entry = JSON.parse(await file.text()) as OfflineTrack;
            if (!entry?.track?.id || !entry.extension || !entry.fileUri) return null;
            return entry;
          } catch {
            return null;
          }
        }),
      );
      for (const entry of entries) {
        if (entry) parsed.push(entry);
      }
    }
    return parsed;
  }

  async removeManifest(trackId: string): Promise<void> {
    const file = manifestFile(trackId);
    if (file.exists) file.delete();
  }

  async clearManifests(): Promise<void> {
    ensureDirectory();
    ensureManifestDirectory();
    for (const entry of manifests.list()) {
      if (entry instanceof File) entry.delete();
    }
  }

  async saveCollectionManifest(collection: OfflineCollection): Promise<void> {
    const file = collectionManifestFile(collection.id);
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    await file.write(JSON.stringify(collection));
  }

  async listCollectionManifests(): Promise<OfflineCollection[]> {
    ensureCollectionManifestDirectory();
    const files = collectionManifests
      .list()
      .filter((entry): entry is File => entry instanceof File && entry.name.endsWith('.json'));
    const manifests: OfflineCollection[] = [];
    for (const file of files) {
      try {
        const raw = JSON.parse(await file.text()) as Partial<OfflineCollection>;
        if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.trackIds)) continue;
        manifests.push({
          id: raw.id,
          type: raw.type === 'album' ? 'album' : 'playlist',
          name: typeof raw.name === 'string' && raw.name ? raw.name : 'Downloaded',
          coverArt: typeof raw.coverArt === 'string' ? raw.coverArt : undefined,
          trackIds: raw.trackIds.filter((id): id is string => typeof id === 'string'),
          downloadedAt:
            typeof raw.downloadedAt === 'number' ? raw.downloadedAt : Date.now(),
        });
      } catch {
        // A truncated collection sidecar must not block hydration.
      }
    }
    return manifests;
  }

  async removeCollectionManifest(collectionId: string): Promise<void> {
    const file = collectionManifestFile(collectionId);
    if (file.exists) file.delete();
  }

  async clearCollectionManifests(): Promise<void> {
    ensureCollectionManifestDirectory();
    for (const entry of collectionManifests.list()) {
      if (entry instanceof File) entry.delete();
    }
  }
}
