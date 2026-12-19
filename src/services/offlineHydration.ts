import type { OfflineFiles } from '@/ports/offline';
import type { OfflineRepository, OfflineSnapshot } from '@/core/offline/repository';
import type { OfflineTrack } from '@/core/offline';
import { logger } from '@/core/utils/logger';

export interface OfflineHydrationAudit {
  tracks: number;
  collections: number;
  covers: number;
  recoveredFiles: number;
  removedTracks: number;
  removedCovers: number;
  restoredCollections: number;
}

export interface OfflineHydrationResult {
  snapshot: OfflineSnapshot;
  audit: OfflineHydrationAudit;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reconcile the database with the filesystem after a restart. Sidecars still
 * restore metadata and grouping when a coalesced write was lost; the database
 * is authoritative for everything it does contain.
 */
export async function hydrateOfflineRepository(
  repository: OfflineRepository,
  files: OfflineFiles,
): Promise<OfflineHydrationResult> {
  const records = await repository.listDownloadRecords();
  const coverRecords = await repository.listCoverRecords();

  // One listing per directory: the size comes with it, so hydration does not
  // run two or three native stat calls per download. A persisted URI that is
  // absent from the listing is verified directly before it is treated as gone.
  const audioFiles = await files.listAudio();
  const audioByUri = new Map(audioFiles.map((file) => [file.uri, file.size]));
  const audioByName = new Map(audioFiles.map((file) => [file.name, file.size]));
  const verifyFileSize = async (uri: string): Promise<number | undefined> => {
    const listed = audioByUri.get(uri);
    if (listed !== undefined) return listed;
    const name = decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));
    const byName = audioByName.get(name);
    if (byName !== undefined) return byName;
    if (!(await files.existsAt(uri))) return undefined;
    return files.sizeAt(uri);
  };

  const manifests = await files.listManifests();
  const validManifests: OfflineTrack[] = [];
  for (const manifest of manifests) {
    const size = await verifyFileSize(manifest.fileUri);
    // `undefined` means the file is gone. Only a confirmed size mismatch
    // deletes it; a zero-length stat can mean "unreadable".
    if (size !== undefined && (manifest.size <= 0 || size === manifest.size)) {
      validManifests.push(manifest);
    } else if (size !== undefined) {
      logger.warn('Removing truncated download manifest', {
        trackId: manifest.track.id,
        expected: manifest.size,
        actual: size,
      });
      await files.remove(manifest.track.id, manifest.extension, manifest.fileUri);
      await files.removeManifest(manifest.track.id);
    } else {
      await files.removeManifest(manifest.track.id);
    }
  }

  await repository.restoreManifests(validManifests);
  await repository.mergeRecoveredMetadata(validManifests);

  // Recover legacy audio without a manifest (or all audio when the database
  // and manifests are both empty). Files already represented by a row or a
  // manifest are skipped, so original ids are not replaced by file stems.
  const knownUris = new Set([
    ...validManifests.map((manifest) => manifest.fileUri),
    ...records.map((record) => record.fileUri),
  ]);
  const unrecovered = audioFiles.filter((file) => !knownUris.has(file.uri));
  const recoveredFiles = await repository.recoverFromFiles(unrecovered);

  const coverFiles = await files.listCovers();
  if (coverRecords.length === 0) {
    for (const file of coverFiles) {
      const dot = file.name.lastIndexOf('.');
      if (dot <= 0) continue;
      const coverArt = file.name.slice(0, dot);
      if (!coverArt) continue;
      await repository.putCover(coverArt, {
        fileUri: file.uri,
        size: file.size,
        downloadedAt: Date.now(),
      });
    }
  }
  const coverUris = new Set(coverFiles.map((file) => file.uri));
  const missingCovers: string[] = [];
  for (const cover of coverRecords) {
    if (coverUris.has(cover.fileUri)) continue;
    if (await files.existsAt(cover.fileUri)) continue;
    missingCovers.push(cover.coverArt);
  }
  if (missingCovers.length > 0) await repository.deleteCovers(missingCovers);

  const collectionManifests = await files.listCollectionManifests();
  const restoredCollections = await repository.restoreCollections(collectionManifests);

  // Drop rows whose file disappeared (cache clear, OS cleanup). Files restored
  // from manifests were verified above, so only the original records need a
  // second pass.
  const missing: string[] = [];
  for (const record of records) {
    const size = await verifyFileSize(record.fileUri);
    if (size === undefined || (record.size > 0 && size !== record.size)) {
      if (size !== undefined) {
        logger.warn('Removing truncated download', {
          trackId: record.trackId,
          expected: record.size,
          actual: size,
        });
        await files.remove(record.trackId, record.extension, record.fileUri);
      }
      missing.push(record.trackId);
    }
  }
  if (missing.length > 0) await repository.deleteDownloads(missing);

  const snapshot = await repository.loadSnapshot();
  return {
    snapshot,
    audit: {
      tracks: snapshot.stats.trackCount,
      collections: snapshot.stats.collectionCount,
      covers: snapshot.stats.coverCount,
      recoveredFiles,
      removedTracks: missing.length,
      removedCovers: missingCovers.length,
      restoredCollections,
    },
  };
}

export function logHydrationFailure(error: unknown): void {
  logger.error('Could not hydrate offline storage', { error: message(error) });
}

export function logHydrationAudit(audit: OfflineHydrationAudit): void {
  logger.warn('Offline hydrate audit', { ...audit });
}
