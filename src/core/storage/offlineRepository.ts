import type { Album, Track } from '../models';
import type { OfflineCollection, OfflineTrack } from '../offline';
import type {
  OfflineCollectionChange,
  OfflineCollectionSummary,
  OfflineDownloadPage,
  OfflineLookupEntry,
  OfflineRepository,
  OfflineStats,
} from '../offline/repository';
import { foldSearchText } from '../search/text';
import { logger } from '../utils/logger';
import {
  markDatabaseBackup,
  markDatabaseDirty,
  readStorageHealth,
  runIntegrityCheck,
} from './health';
import { chunks, placeholders, type SqlDatabase, type SqlValue } from './sql';
import { writeTrackRows } from './trackWrites';
import {
  OFFLINE_PRAGMAS,
  OFFLINE_SCHEMA_SQL,
  OFFLINE_SCHEMA_VERSION,
} from './offlineSchema';
import {
  coverFromRow,
  downloadRow,
  offlineTrackFromRows,
  searchTextFor,
  trackFromRow,
  trackRow,
  type StoredCollectionRow,
  type StoredCoverRow,
  type StoredTrackRow,
} from './offlineRows';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const SEARCH_LIMIT = 100;
const SIMPLE_BATCH = 100;
const MEMBERSHIP_BATCH = 300;
const IN_BATCH = 400;

interface DownloadPageRow extends StoredTrackRow {
  file_uri: string;
  download_size: number;
  extension: string;
  downloaded_at: number;
  verified_at: number | null;
}

interface CollectionAggregateRow extends StoredCollectionRow {
  track_count: number;
  downloaded_count: number;
  total_bytes: number;
}

const ALBUM_KEY = `COALESCE(t.album_id, 'album:' || COALESCE(t.album, 'unknown'))`;
const ARTIST_KEY = `COALESCE(t.artist_id, 'artist:' || COALESCE(t.artist, 'Unknown artist'))`;

function inClause(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function clampLimit(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return DEFAULT_PAGE_SIZE;
  return Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(value)));
}

function collectionSummary(row: CollectionAggregateRow): OfflineCollectionSummary {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    coverArt: row.cover_art ?? undefined,
    downloadedAt: row.downloaded_at,
    trackCount: row.track_count,
    downloadedCount: row.downloaded_count,
    totalBytes: row.total_bytes,
  };
}

function albumFromRow(row: {
  id: string;
  name: string;
  artist: string | null;
  artist_id: string | null;
  cover_art: string | null;
  year: number | null;
  genre: string | null;
  song_count: number;
  duration: number | null;
}): Album {
  return {
    id: row.id,
    name: row.name,
    artist: row.artist ?? undefined,
    artistId: row.artist_id ?? undefined,
    coverArt: row.cover_art ?? undefined,
    year: row.year ?? undefined,
    genre: row.genre ?? undefined,
    songCount: row.song_count,
    duration: row.duration ?? undefined,
  };
}

type AlbumAggregateRow = Parameters<typeof albumFromRow>[0];

export async function readSchemaVersion(db: SqlDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

export interface OfflineSchemaBackup {
  /** Filesystem path, not a `file://` URI; VACUUM INTO takes a plain path. */
  path: string;
  /** Must remove a previous backup; VACUUM INTO refuses an existing file. */
  remove: () => Promise<void>;
}

export interface OfflineSchemaOptions {
  backup?: OfflineSchemaBackup;
}

export async function prepareOfflineSchema(
  db: SqlDatabase,
  options?: OfflineSchemaOptions,
): Promise<void> {
  await db.execAsync(OFFLINE_PRAGMAS);
  const version = await readSchemaVersion(db);
  if (version > OFFLINE_SCHEMA_VERSION) {
    throw new Error(
      `Offline database schema ${version} is newer than ${OFFLINE_SCHEMA_VERSION}.`,
    );
  }

  const health = version > 0 ? await readStorageHealth(db) : null;

  // Mark the migration window dirty before writing anything: a process killed
  // halfway through the next start must still validate the database.
  if (version > 0) await markDatabaseDirty(db);

  // An existing database whose last process did not mark a clean shutdown is
  // validated before any migration writes. A failed result is logged and kept
  // in meta; the recovery path is separate from the legacy JSON fallback.
  if (health && health.cleanShutdown !== true) {
    try {
      const integrity = await runIntegrityCheck(db);
      if (integrity === 'failed') {
        logger.error('Offline SQLite integrity check failed', {
          version,
        });
      }
    } catch (error) {
      logger.warn('Offline SQLite integrity check skipped', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Schema upgrades create or alter tables, so keep one pre-migration snapshot.
  // A backup failure must not block the app; the migration still runs and the
  // health diagnostics continue to report the last successful backup.
  if (
    version > 0 &&
    version < OFFLINE_SCHEMA_VERSION &&
    options?.backup &&
    health?.lastBackupVersion !== version
  ) {
    try {
      await options.backup.remove();
      const path = options.backup.path.replace(/'/g, "''");
      await db.execAsync(`VACUUM INTO '${path}'`);
      await markDatabaseBackup(db, version);
      logger.info('Offline SQLite backup created before migration', {
        fromVersion: version,
        toVersion: OFFLINE_SCHEMA_VERSION,
      });
    } catch (error) {
      logger.warn('Offline SQLite backup skipped', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  } else if (
    version > 0 &&
    version < OFFLINE_SCHEMA_VERSION &&
    options?.backup
  ) {
    // A failed migration retry must keep the pristine pre-migration snapshot.
    logger.info('Reusing pre-migration SQLite backup', { fromVersion: version });
  }

  await db.execAsync(OFFLINE_SCHEMA_SQL);
  if (version < OFFLINE_SCHEMA_VERSION) {
    const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(tracks)');
    if (!columns.some((column) => column.name === 'search_text')) {
      await db.execAsync('ALTER TABLE tracks ADD COLUMN search_text TEXT');
    }
    await backfillSearchText(db);
    await db.execAsync(`PRAGMA user_version = ${OFFLINE_SCHEMA_VERSION}`);
  }
  if (version === 0) await markDatabaseDirty(db);
}

async function backfillSearchText(db: SqlDatabase): Promise<void> {
  for (;;) {
    const rows = await db.getAllAsync<{
      track_id: string;
      title: string;
      artist: string | null;
      album: string | null;
      genre: string | null;
    }>(
      `SELECT track_id, title, artist, album, genre FROM tracks
       WHERE search_text IS NULL
       LIMIT 500`,
    );
    if (rows.length === 0) return;
    await db.withTransactionAsync(async () => {
      for (const row of rows) {
        await db.runAsync('UPDATE tracks SET search_text = ? WHERE track_id = ?', [
          searchTextFor({
            id: row.track_id,
            title: row.title,
            artist: row.artist ?? undefined,
            album: row.album ?? undefined,
            genre: row.genre ?? undefined,
          }),
          row.track_id,
        ]);
      }
    });
  }
}

export function createSqlOfflineRepository(db: SqlDatabase): OfflineRepository {
  const collectionSummaries = async (): Promise<Record<string, OfflineCollectionSummary>> => {
    const rows = await db.getAllAsync<CollectionAggregateRow>(
      `SELECT c.id, c.type, c.name, c.cover_art, c.downloaded_at, c.updated_at,
              (SELECT COUNT(*) FROM download_collection_tracks m
                WHERE m.collection_id = c.id) AS track_count,
              (SELECT COUNT(*) FROM download_collection_tracks m
                 JOIN downloads d ON d.track_id = m.track_id
                WHERE m.collection_id = c.id) AS downloaded_count,
              (SELECT COALESCE(SUM(d.size), 0) FROM download_collection_tracks m
                 JOIN downloads d ON d.track_id = m.track_id
                WHERE m.collection_id = c.id) AS total_bytes
         FROM download_collections c
        ORDER BY c.name COLLATE NOCASE`,
    );
    const summaries: Record<string, OfflineCollectionSummary> = {};
    for (const row of rows) summaries[row.id] = collectionSummary(row);
    return summaries;
  };

  const readCollectionTracks = async (collectionId: string): Promise<Track[]> => {
    const rows = await db.getAllAsync<StoredTrackRow>(
      `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
              t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
              t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
              t.payload_json, t.search_text, t.updated_at
         FROM download_collection_tracks m
         JOIN tracks t ON t.track_id = m.track_id
        WHERE m.collection_id = ?
        ORDER BY m.position`,
      [collectionId],
    );
    return rows.map(trackFromRow);
  };

  const stats = async (): Promise<OfflineStats> => {
    const downloads = await db.getFirstAsync<{ track_count: number; total_bytes: number }>(
      `SELECT COUNT(*) AS track_count, COALESCE(SUM(size), 0) AS total_bytes
         FROM downloads`,
    );
    const collections = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM download_collections',
    );
    const covers = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM download_covers',
    );
    return {
      trackCount: downloads?.track_count ?? 0,
      totalBytes: downloads?.total_bytes ?? 0,
      collectionCount: collections?.count ?? 0,
      coverCount: covers?.count ?? 0,
    };
  };

  const downloadedIdsAmong = async (ids: readonly string[]): Promise<Set<string>> => {
    const found = new Set<string>();
    for (const batch of chunks(ids, IN_BATCH)) {
      if (batch.length === 0) continue;
      const rows = await db.getAllAsync<{ track_id: string }>(
        `SELECT track_id FROM downloads WHERE track_id IN (${inClause(batch.length)})`,
        batch,
      );
      for (const row of rows) found.add(row.track_id);
    }
    return found;
  };

  const referencedIdsAmong = async (ids: readonly string[]): Promise<Set<string>> => {
    const found = new Set<string>();
    for (const batch of chunks(ids, IN_BATCH)) {
      if (batch.length === 0) continue;
      const rows = await db.getAllAsync<{ track_id: string }>(
        `SELECT DISTINCT track_id FROM download_collection_tracks
          WHERE track_id IN (${inClause(batch.length)})`,
        batch,
      );
      for (const row of rows) found.add(row.track_id);
    }
    return found;
  };

  const deleteRows = async (trackIds: readonly string[]): Promise<void> => {
    for (const batch of chunks(trackIds, IN_BATCH)) {
      if (batch.length === 0) continue;
      const marks = inClause(batch.length);
      await db.runAsync(`DELETE FROM downloads WHERE track_id IN (${marks})`, batch);
      await db.runAsync(
        `DELETE FROM download_collection_tracks WHERE track_id IN (${marks})`,
        batch,
      );
    }
  };

  const deleteTracks = async (trackIds: readonly string[]): Promise<void> => {
    for (const batch of chunks(trackIds, IN_BATCH)) {
      if (batch.length === 0) continue;
      await db.runAsync(
        `DELETE FROM tracks
          WHERE track_id IN (${inClause(batch.length)})
            AND NOT EXISTS (
              SELECT 1 FROM downloads WHERE downloads.track_id = tracks.track_id
            )
            AND NOT EXISTS (
              SELECT 1 FROM download_collection_tracks
               WHERE download_collection_tracks.track_id = tracks.track_id
            )
            AND NOT EXISTS (
              SELECT 1 FROM queue_items WHERE queue_items.track_id = tracks.track_id
            )`,
        batch,
      );
    }
  };

  const dropEmptyCollections = async (): Promise<string[]> => {
    const rows = await db.getAllAsync<{ id: string }>(
      `SELECT c.id FROM download_collections c
        WHERE NOT EXISTS (
          SELECT 1 FROM download_collection_tracks m WHERE m.collection_id = c.id
        )`,
    );
    if (rows.length === 0) return [];
    await db.runAsync(
      `DELETE FROM download_collections
        WHERE NOT EXISTS (
          SELECT 1 FROM download_collection_tracks m
           WHERE m.collection_id = download_collections.id
        )`,
    );
    return rows.map((row) => row.id);
  };

  const changeFor = async (
    removedTrackIds: readonly string[],
    removedDownloadIds: readonly string[],
    removedCollectionIds: readonly string[],
  ): Promise<OfflineCollectionChange> => ({
    removedTrackIds: [...removedTrackIds],
    removedDownloadIds: [...removedDownloadIds],
    removedCollectionIds: [...removedCollectionIds],
    collections: await collectionSummaries(),
  });

  return {
    async getMode() {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM meta WHERE key = ?',
        ['offline_mode'],
      );
      return row?.value === '1';
    },

    async setMode(enabled) {
      await db.runAsync(
        `INSERT INTO meta (key, value) VALUES ('offline_mode', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [enabled ? '1' : '0'],
      );
    },

    async loadSnapshot() {
      const downloadRows = await db.getAllAsync<{
        track_id: string;
        file_uri: string;
        size: number;
        extension: string;
        downloaded_at: number;
      }>(
        `SELECT track_id, file_uri, size, extension, downloaded_at
           FROM downloads`,
      );
      const lookup: Record<string, OfflineLookupEntry> = {};
      for (const row of downloadRows) {
        lookup[row.track_id] = {
          trackId: row.track_id,
          fileUri: row.file_uri,
          size: row.size,
          extension: row.extension,
          downloadedAt: row.downloaded_at,
        };
      }
      const coverRows = await db.getAllAsync<{ cover_art: string; file_uri: string }>(
        'SELECT cover_art, file_uri FROM download_covers',
      );
      const covers: Record<string, string> = {};
      for (const row of coverRows) covers[row.cover_art] = row.file_uri;
      const collections = await collectionSummaries();
      return {
        lookup,
        covers,
        collections,
        stats: await stats(),
      };
    },

    async listDownloads(options = {}) {
      const limit = clampLimit(options.limit);
      const params: SqlValue[] = [];
      let cursor = '';
      if (options.after) {
        cursor = `AND (d.downloaded_at < ? OR (d.downloaded_at = ? AND d.track_id < ?))`;
        params.push(options.after.downloadedAt, options.after.downloadedAt, options.after.trackId);
      }
      const loose = options.looseOnly
        ? `AND NOT EXISTS (
             SELECT 1 FROM download_collection_tracks m WHERE m.track_id = d.track_id
           )`
        : '';
      const rows = await db.getAllAsync<DownloadPageRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at,
                d.file_uri, d.size AS download_size, d.extension, d.downloaded_at,
                d.verified_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE 1 = 1 ${loose} ${cursor}
          ORDER BY d.downloaded_at DESC, d.track_id DESC
          LIMIT ?`,
        [...params, limit + 1],
      );
      const hasMore = rows.length > limit;
      const pageRows = hasMore ? rows.slice(0, limit) : rows;
      const items = pageRows.map((row) =>
        offlineTrackFromRows(row, {
          track_id: row.track_id,
          file_uri: row.file_uri,
          size: row.download_size,
          extension: row.extension,
          downloaded_at: row.downloaded_at,
          verified_at: row.verified_at,
        }),
      );
      const last = pageRows[pageRows.length - 1];
      return {
        items,
        hasMore,
        next: hasMore && last
          ? { downloadedAt: last.downloaded_at, trackId: last.track_id }
          : null,
      } satisfies OfflineDownloadPage;
    },

    async listCollectionTrackIds(collectionId) {
      const rows = await db.getAllAsync<{ track_id: string }>(
        `SELECT track_id FROM download_collection_tracks
          WHERE collection_id = ?
          ORDER BY position`,
        [collectionId],
      );
      return rows.map((row) => row.track_id);
    },

    async listCollectionTracks(collectionId) {
      return readCollectionTracks(collectionId);
    },

    async listCollectionSummaries() {
      return collectionSummaries();
    },

    async listCollections() {
      const rows = await db.getAllAsync<StoredCollectionRow>(
        `SELECT id, type, name, cover_art, downloaded_at, updated_at
           FROM download_collections
          ORDER BY name COLLATE NOCASE`,
      );
      const membership = await db.getAllAsync<{
        collection_id: string;
        track_id: string;
      }>(
        `SELECT collection_id, track_id FROM download_collection_tracks
          ORDER BY collection_id, position`,
      );
      const trackIds = new Map<string, string[]>();
      for (const row of membership) {
        const list = trackIds.get(row.collection_id) ?? [];
        list.push(row.track_id);
        trackIds.set(row.collection_id, list);
      }
      return rows.map((row) => ({
        id: row.id,
        type: row.type,
        name: row.name,
        coverArt: row.cover_art ?? undefined,
        downloadedAt: row.downloaded_at,
        trackIds: trackIds.get(row.id) ?? [],
      }));
    },

    async listAlbums() {
      const rows = await db.getAllAsync<AlbumAggregateRow>(
        `SELECT ${ALBUM_KEY} AS id,
                COALESCE(t.album, 'Unknown album') AS name,
                MIN(t.artist) AS artist,
                MIN(t.artist_id) AS artist_id,
                MIN(t.cover_art) AS cover_art,
                MIN(t.year) AS year,
                MIN(t.genre) AS genre,
                COUNT(*) AS song_count,
                COALESCE(SUM(t.duration), 0) AS duration
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          GROUP BY id
          ORDER BY name COLLATE NOCASE`,
      );
      return rows.map(albumFromRow);
    },

    async getAlbum(id) {
      const row = await db.getFirstAsync<AlbumAggregateRow>(
        `SELECT ${ALBUM_KEY} AS id,
                COALESCE(t.album, 'Unknown album') AS name,
                MIN(t.artist) AS artist,
                MIN(t.artist_id) AS artist_id,
                MIN(t.cover_art) AS cover_art,
                MIN(t.year) AS year,
                MIN(t.genre) AS genre,
                COUNT(*) AS song_count,
                COALESCE(SUM(t.duration), 0) AS duration
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE ${ALBUM_KEY} = ?
          GROUP BY id`,
        [id],
      );
      if (!row) return null;
      const tracks = await db.getAllAsync<StoredTrackRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE ${ALBUM_KEY} = ?
          ORDER BY t.disc_number, t.track_number, t.title COLLATE NOCASE`,
        [id],
      );
      return { ...albumFromRow(row), songs: tracks.map(trackFromRow) };
    },

    async listArtists() {
      const rows = await db.getAllAsync<{
        id: string;
        name: string;
        cover_art: string | null;
        album_count: number;
      }>(
        `SELECT ${ARTIST_KEY} AS id,
                COALESCE(t.artist, 'Unknown artist') AS name,
                MIN(t.cover_art) AS cover_art,
                COUNT(DISTINCT ${ALBUM_KEY}) AS album_count
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          GROUP BY id
          ORDER BY name COLLATE NOCASE`,
      );
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        coverArt: row.cover_art ?? undefined,
        albumCount: row.album_count,
      }));
    },

    async getArtist(id) {
      const head = await db.getFirstAsync<{ name: string; cover_art: string | null }>(
        `SELECT COALESCE(t.artist, 'Unknown artist') AS name,
                MIN(t.cover_art) AS cover_art
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE ${ARTIST_KEY} = ?`,
        [id],
      );
      if (!head) return null;
      const rows = await db.getAllAsync<AlbumAggregateRow>(
        `SELECT ${ALBUM_KEY} AS id,
                COALESCE(t.album, 'Unknown album') AS name,
                MIN(t.artist) AS artist,
                MIN(t.artist_id) AS artist_id,
                MIN(t.cover_art) AS cover_art,
                MIN(t.year) AS year,
                MIN(t.genre) AS genre,
                COUNT(*) AS song_count,
                COALESCE(SUM(t.duration), 0) AS duration
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE ${ARTIST_KEY} = ?
          GROUP BY id
          ORDER BY name COLLATE NOCASE`,
        [id],
      );
      return {
        id,
        name: head.name,
        coverArt: head.cover_art ?? undefined,
        albumCount: rows.length,
        albums: rows.map(albumFromRow),
      };
    },

    async listPlaylists() {
      const rows = await db.getAllAsync<{
        id: string;
        name: string;
        cover_art: string | null;
        song_count: number;
        downloaded_count: number;
        duration: number | null;
      }>(
        `SELECT c.id, c.name, c.cover_art,
                (SELECT COUNT(*) FROM download_collection_tracks m
                  WHERE m.collection_id = c.id) AS song_count,
                (SELECT COUNT(*) FROM download_collection_tracks m
                   JOIN downloads d ON d.track_id = m.track_id
                  WHERE m.collection_id = c.id) AS downloaded_count,
                (SELECT COALESCE(SUM(t.duration), 0)
                   FROM download_collection_tracks m
                   JOIN tracks t ON t.track_id = m.track_id
                  WHERE m.collection_id = c.id) AS duration
           FROM download_collections c
          WHERE c.type = 'playlist'
          ORDER BY c.name COLLATE NOCASE`,
      );
      return rows
        .filter((row) => row.downloaded_count > 0)
        .map((row) => ({
          id: row.id,
          name: row.name,
          coverArt: row.cover_art ?? undefined,
          songCount: row.downloaded_count,
          duration: row.duration ?? undefined,
          songs: [],
        }));
    },

    async getPlaylist(id) {
      const row = await db.getFirstAsync<{ id: string; name: string; cover_art: string | null }>(
        `SELECT id, name, cover_art FROM download_collections
          WHERE id = ? AND type = 'playlist'`,
        [id],
      );
      if (!row) return null;
      const songs = await readCollectionTracks(id);
      if (songs.length === 0) return null;
      return {
        id: row.id,
        name: row.name,
        coverArt: row.cover_art ?? songs[0]?.coverArt,
        songCount: songs.length,
        duration: songs.reduce((sum, track) => sum + (track.duration ?? 0), 0),
        songs,
      };
    },

    async listGenres() {
      const rows = await db.getAllAsync<{
        name: string;
        song_count: number;
        album_count: number;
      }>(
        `SELECT t.genre AS name, COUNT(*) AS song_count,
                COUNT(DISTINCT ${ALBUM_KEY}) AS album_count
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE t.genre IS NOT NULL AND t.genre <> ''
          GROUP BY t.genre
          ORDER BY t.genre COLLATE NOCASE`,
      );
      return rows.map((row) => ({
        name: row.name,
        songCount: row.song_count,
        albumCount: row.album_count,
      }));
    },

    async listTracksByGenre(genre) {
      const rows = await db.getAllAsync<StoredTrackRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE t.genre = ? COLLATE NOCASE
          ORDER BY t.title COLLATE NOCASE`,
        [genre],
      );
      return rows.map(trackFromRow);
    },

    async listTracksByArtist(artistId, artistName) {
      const rows = await db.getAllAsync<StoredTrackRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE t.artist_id = ? OR t.artist = ?
          ORDER BY t.title COLLATE NOCASE, t.track_id`,
        [artistId, artistName],
      );
      return rows.map(trackFromRow);
    },

    async listAllTracks() {
      const rows = await db.getAllAsync<StoredTrackRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          ORDER BY t.title COLLATE NOCASE, t.track_id`,
      );
      return rows.map(trackFromRow);
    },

    async listStarredTracks() {
      const rows = await db.getAllAsync<StoredTrackRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE t.starred IS NOT NULL AND t.starred <> ''
          ORDER BY t.title COLLATE NOCASE, t.track_id`,
      );
      return rows.map(trackFromRow);
    },

    async searchTracks(query, limit = SEARCH_LIMIT) {
      const tokens = foldSearchText(query).split(' ').filter(Boolean).slice(0, 8);
      if (tokens.length === 0) return [];
      const max = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(limit)));
      const where = tokens
        .map(() => `COALESCE(t.search_text, '') LIKE ? ESCAPE '\\'`)
        .join(' AND ');
      const params: SqlValue[] = tokens.map((token) => `%${escapeLike(token)}%`);
      const rows = await db.getAllAsync<StoredTrackRow>(
        `SELECT t.track_id, t.title, t.artist, t.artist_id, t.album, t.album_id,
                t.cover_art, t.duration, t.track_number, t.disc_number, t.year,
                t.genre, t.bit_rate, t.suffix, t.content_type, t.size, t.starred,
                t.payload_json, t.search_text, t.updated_at
           FROM downloads d
           JOIN tracks t ON t.track_id = d.track_id
          WHERE ${where}
          ORDER BY t.title COLLATE NOCASE, t.track_id
          LIMIT ?`,
        [...params, max],
      );
      return rows.map(trackFromRow);
    },

    async listDownloadRecords() {
      const rows = await db.getAllAsync<{
        track_id: string;
        file_uri: string;
        size: number;
        extension: string;
        downloaded_at: number;
      }>(
        `SELECT track_id, file_uri, size, extension, downloaded_at
           FROM downloads`,
      );
      return rows.map((row) => ({
        trackId: row.track_id,
        fileUri: row.file_uri,
        size: row.size,
        extension: row.extension,
        downloadedAt: row.downloaded_at,
      }));
    },

    async listCoverRecords() {
      const rows = await db.getAllAsync<StoredCoverRow>(
        'SELECT cover_art, file_uri, size, downloaded_at FROM download_covers',
      );
      return rows.map((row) => ({ coverArt: row.cover_art, ...coverFromRow(row) }));
    },

    async listUnusedCovers() {
      const rows = await db.getAllAsync<StoredCoverRow>(
        `SELECT c.cover_art, c.file_uri, c.size, c.downloaded_at
           FROM download_covers c
          WHERE NOT EXISTS (
            SELECT 1 FROM tracks t
              JOIN downloads d ON d.track_id = t.track_id
             WHERE t.cover_art = c.cover_art
          )
            AND NOT EXISTS (
              SELECT 1 FROM download_collections x WHERE x.cover_art = c.cover_art
            )`,
      );
      return rows.map((row) => ({ coverArt: row.cover_art, ...coverFromRow(row) }));
    },

    async restoreManifests(entries) {
      const downloaded = await downloadedIdsAmong(entries.map((entry) => entry.track.id));
      const missing = entries.filter((entry) => !downloaded.has(entry.track.id));
      if (missing.length === 0) return 0;
      await db.withTransactionAsync(async () => {
        await writeTrackRows(db, missing.map(trackRow), 'ignore');
        for (const batch of chunks(missing, SIMPLE_BATCH)) {
          const values = batch.flatMap((entry) => {
            const row = downloadRow(entry);
            return [
              row.track_id,
              row.file_uri,
              row.size,
              row.extension,
              row.downloaded_at,
              row.verified_at,
            ];
          });
          await db.runAsync(
            `INSERT OR IGNORE INTO downloads
              (track_id, file_uri, size, extension, downloaded_at, verified_at)
             VALUES ${placeholders(6, batch.length)}`,
            values,
          );
        }
      });
      return missing.length;
    },

    async recoverFromFiles(files) {
      const entries: OfflineTrack[] = [];
      for (const file of files) {
        const dot = file.name.lastIndexOf('.');
        if (dot <= 0) continue;
        const id = file.name.slice(0, dot);
        const extension = file.name.slice(dot + 1).toLowerCase();
        if (!id || !extension) continue;
        entries.push({
          track: { id, title: id },
          fileUri: file.uri,
          size: file.size,
          extension,
          downloadedAt: Date.now(),
        });
      }
      if (entries.length === 0) return 0;
      const downloaded = await downloadedIdsAmong(entries.map((entry) => entry.track.id));
      const missing = entries.filter((entry) => !downloaded.has(entry.track.id));
      if (missing.length === 0) return 0;
      await db.withTransactionAsync(async () => {
        await writeTrackRows(db, missing.map(trackRow), 'ignore');
        for (const batch of chunks(missing, SIMPLE_BATCH)) {
          const values = batch.flatMap((entry) => {
            const row = downloadRow(entry);
            return [
              row.track_id,
              row.file_uri,
              row.size,
              row.extension,
              row.downloaded_at,
              row.verified_at,
            ];
          });
          await db.runAsync(
            `INSERT OR IGNORE INTO downloads
              (track_id, file_uri, size, extension, downloaded_at, verified_at)
             VALUES ${placeholders(6, batch.length)}`,
            values,
          );
        }
      });
      return missing.length;
    },

    async mergeRecoveredMetadata(entries) {
      let updated = 0;
      await db.withTransactionAsync(async () => {
        for (const entry of entries) {
          const row = trackRow(entry);
          await db.runAsync(
            `UPDATE tracks SET
               title = ?, artist = ?, artist_id = ?, album = ?, album_id = ?,
               cover_art = ?, duration = ?, track_number = ?, disc_number = ?,
               year = ?, genre = ?, bit_rate = ?, suffix = ?, content_type = ?,
               size = ?, starred = ?, payload_json = ?, search_text = ?,
               updated_at = ?
             WHERE track_id = ?
               AND title = track_id
               AND artist IS NULL
               AND album IS NULL
               AND cover_art IS NULL`,
            [
              row.title,
              row.artist,
              row.artist_id,
              row.album,
              row.album_id,
              row.cover_art,
              row.duration,
              row.track_number,
              row.disc_number,
              row.year,
              row.genre,
              row.bit_rate,
              row.suffix,
              row.content_type,
              row.size,
              row.starred,
              row.payload_json,
              row.search_text,
              row.updated_at,
              row.track_id,
            ],
          );
          updated += 1;
        }
      });
      return updated;
    },

    async restoreCollections(manifests) {
      if (manifests.length === 0) return 0;
      const known = new Set<string>();
      for (const batch of chunks(manifests.map((manifest) => manifest.id), IN_BATCH)) {
        const existing = await db.getAllAsync<{ id: string }>(
          `SELECT id FROM download_collections WHERE id IN (${inClause(batch.length)})`,
          batch,
        );
        for (const row of existing) known.add(row.id);
      }
      const candidates: OfflineCollection[] = [];
      for (const manifest of manifests) {
        if (known.has(manifest.id)) continue;
        known.add(manifest.id);
        candidates.push(manifest);
      }
      if (candidates.length === 0) return 0;

      let restored = 0;
      await db.withTransactionAsync(async () => {
        for (const manifest of candidates) {
          const unique: string[] = [];
          const seen = new Set<string>();
          for (const trackId of manifest.trackIds) {
            if (seen.has(trackId)) continue;
            seen.add(trackId);
            unique.push(trackId);
          }
          if (unique.length === 0) continue;
          const downloaded = await downloadedIdsAmong(unique);
          const trackIds = unique.filter((trackId) => downloaded.has(trackId));
          if (trackIds.length === 0) continue;
          await db.runAsync(
            `INSERT INTO download_collections
              (id, type, name, cover_art, downloaded_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              manifest.id,
              manifest.type === 'album' ? 'album' : 'playlist',
              manifest.name || 'Downloaded',
              manifest.coverArt ?? null,
              manifest.downloadedAt,
              Date.now(),
            ],
          );
          for (let start = 0; start < trackIds.length; start += MEMBERSHIP_BATCH) {
            const batch = trackIds.slice(start, start + MEMBERSHIP_BATCH);
            const values = batch.flatMap((trackId, index) => [
              manifest.id,
              start + index,
              trackId,
            ]);
            await db.runAsync(
              `INSERT INTO download_collection_tracks
                (collection_id, position, track_id)
               VALUES ${placeholders(3, batch.length)}`,
              values,
            );
          }
          restored += 1;
        }
      });
      return restored;
    },

    async putDownloads(entries) {
      if (entries.length === 0) return;
      const trackRows = entries.map(trackRow);
      const downloadRows = entries.map(downloadRow);
      await db.withTransactionAsync(async () => {
        await writeTrackRows(db, trackRows, 'upsert');
        for (const batch of chunks(downloadRows, SIMPLE_BATCH)) {
          const values = batch.flatMap((row) => [
            row.track_id,
            row.file_uri,
            row.size,
            row.extension,
            row.downloaded_at,
            row.verified_at,
          ]);
          await db.runAsync(
            `INSERT INTO downloads
              (track_id, file_uri, size, extension, downloaded_at, verified_at)
             VALUES ${placeholders(6, batch.length)}
             ON CONFLICT(track_id) DO UPDATE SET
               file_uri = excluded.file_uri,
               size = excluded.size,
               extension = excluded.extension,
               downloaded_at = excluded.downloaded_at,
               verified_at = excluded.verified_at`,
            values,
          );
        }
      });
    },

    async putCover(coverArt, cover) {
      await db.runAsync(
        `INSERT INTO download_covers (cover_art, file_uri, size, downloaded_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cover_art) DO UPDATE SET
           file_uri = excluded.file_uri,
           size = excluded.size,
           downloaded_at = excluded.downloaded_at`,
        [coverArt, cover.fileUri, cover.size, cover.downloadedAt],
      );
    },

    async deleteCovers(coverArt) {
      for (const batch of chunks(coverArt, IN_BATCH)) {
        if (batch.length === 0) continue;
        await db.runAsync(
          `DELETE FROM download_covers WHERE cover_art IN (${inClause(batch.length)})`,
          batch,
        );
      }
    },

    async putCollection(collection) {
      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `INSERT INTO download_collections
            (id, type, name, cover_art, downloaded_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type = excluded.type,
             name = excluded.name,
             cover_art = excluded.cover_art,
             downloaded_at = excluded.downloaded_at,
             updated_at = excluded.updated_at`,
          [
            collection.id,
            collection.type,
            collection.name,
            collection.coverArt ?? null,
            collection.downloadedAt,
            Date.now(),
          ],
        );
        await db.runAsync(
          'DELETE FROM download_collection_tracks WHERE collection_id = ?',
          [collection.id],
        );
        for (let start = 0; start < collection.trackIds.length; start += MEMBERSHIP_BATCH) {
          const batch = collection.trackIds.slice(start, start + MEMBERSHIP_BATCH);
          const values = batch.flatMap((trackId, index) => [
            collection.id,
            start + index,
            trackId,
          ]);
          await db.runAsync(
            `INSERT INTO download_collection_tracks
              (collection_id, position, track_id)
             VALUES ${placeholders(3, batch.length)}`,
            values,
          );
        }
      });
    },

    async removeCollection(collectionId) {
      let result: OfflineCollectionChange | null = null;
      await db.withTransactionAsync(async () => {
        const members = await db.getAllAsync<{ track_id: string }>(
          'SELECT track_id FROM download_collection_tracks WHERE collection_id = ?',
          [collectionId],
        );
        const ids = members.map((row) => row.track_id);
        const downloaded = await downloadedIdsAmong(ids);
        await db.runAsync('DELETE FROM download_collections WHERE id = ?', [collectionId]);
        const referenced = await referencedIdsAmong(ids);
        const orphaned = ids.filter((id) => !referenced.has(id));
        const removedDownloads = orphaned.filter((id) => downloaded.has(id));
        if (orphaned.length > 0) {
          await deleteRows(orphaned);
          await deleteTracks(orphaned);
        }
        const dropped = await dropEmptyCollections();
        result = await changeFor(orphaned, removedDownloads, [
          ...new Set([collectionId, ...dropped]),
        ]);
      });
      return result ?? (await changeFor([], [], []));
    },

    async removeCollectionTrack(collectionId, trackId) {
      let result: OfflineCollectionChange | null = null;
      await db.withTransactionAsync(async () => {
        const downloaded = await downloadedIdsAmong([trackId]);
        await db.runAsync(
          `DELETE FROM download_collection_tracks
            WHERE collection_id = ? AND track_id = ?`,
          [collectionId, trackId],
        );
        const remaining = await db.getFirstAsync<{ count: number }>(
          `SELECT COUNT(*) AS count FROM download_collection_tracks
            WHERE collection_id = ?`,
          [collectionId],
        );
        const dropped: string[] = [];
        if ((remaining?.count ?? 0) === 0) {
          await db.runAsync('DELETE FROM download_collections WHERE id = ?', [collectionId]);
          dropped.push(collectionId);
        }
        const referenced = await referencedIdsAmong([trackId]);
        const orphaned = referenced.has(trackId) ? [] : [trackId];
        const removedDownloads = orphaned.filter((id) => downloaded.has(id));
        if (orphaned.length > 0) {
          await deleteRows(orphaned);
          await deleteTracks(orphaned);
        }
        result = await changeFor(orphaned, removedDownloads, dropped);
      });
      return result ?? (await changeFor([], [], []));
    },

    async reconcileCollection(collection, trackIds) {
      let result: OfflineCollectionChange | null = null;
      await db.withTransactionAsync(async () => {
        const existing = await db.getAllAsync<{ track_id: string }>(
          `SELECT track_id FROM download_collection_tracks
            WHERE collection_id = ? ORDER BY position`,
          [collection.id],
        );
        const before = existing.map((row) => row.track_id);
        const next = Array.from(new Set(trackIds));
        const nextSet = new Set(next);
        const removed = before.filter((trackId) => !nextSet.has(trackId));
        const downloaded = await downloadedIdsAmong(removed);

        await db.runAsync(
          `INSERT INTO download_collections
            (id, type, name, cover_art, downloaded_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type = excluded.type,
             name = excluded.name,
             cover_art = excluded.cover_art,
             downloaded_at = excluded.downloaded_at,
             updated_at = excluded.updated_at`,
          [
            collection.id,
            collection.type,
            collection.name,
            collection.coverArt ?? null,
            collection.downloadedAt,
            Date.now(),
          ],
        );
        await db.runAsync(
          'DELETE FROM download_collection_tracks WHERE collection_id = ?',
          [collection.id],
        );
        for (let start = 0; start < next.length; start += MEMBERSHIP_BATCH) {
          const batch = next.slice(start, start + MEMBERSHIP_BATCH);
          const values = batch.flatMap((trackId, index) => [
            collection.id,
            start + index,
            trackId,
          ]);
          await db.runAsync(
            `INSERT INTO download_collection_tracks
              (collection_id, position, track_id)
             VALUES ${placeholders(3, batch.length)}`,
            values,
          );
        }

        const referenced = await referencedIdsAmong(removed);
        const orphaned = removed.filter((trackId) => !referenced.has(trackId));
        const removedDownloads = orphaned.filter((trackId) => downloaded.has(trackId));
        if (orphaned.length > 0) {
          await deleteRows(orphaned);
          await deleteTracks(orphaned);
        }
        const dropped = await dropEmptyCollections();
        result = await changeFor(orphaned, removedDownloads, dropped);
      });
      return result ?? (await changeFor([], [], []));
    },

    async deleteDownloads(trackIds) {
      let result: OfflineCollectionChange | null = null;
      await db.withTransactionAsync(async () => {
        const ids = [...new Set(trackIds)];
        if (ids.length === 0) {
          result = await changeFor([], [], []);
          return;
        }
        const downloaded = await downloadedIdsAmong(ids);
        await deleteRows(ids);
        await deleteTracks(ids);
        const dropped = await dropEmptyCollections();
        result = await changeFor(ids, [...downloaded], dropped);
      });
      return result ?? (await changeFor([], [], []));
    },

    async clearAll() {
      await db.withTransactionAsync(async () => {
        await db.execAsync(`
          DELETE FROM download_collection_tracks;
          DELETE FROM download_collections;
          DELETE FROM downloads;
          DELETE FROM tracks
           WHERE NOT EXISTS (
             SELECT 1 FROM queue_items WHERE queue_items.track_id = tracks.track_id
           );
          DELETE FROM download_covers;
        `);
        await db.runAsync(
          `INSERT INTO meta (key, value) VALUES ('offline_mode', '0')
           ON CONFLICT(key) DO UPDATE SET value = '0'`,
        );
      });
    },
  };
}

export type { SqlDatabase, SqlValue } from './sql';
