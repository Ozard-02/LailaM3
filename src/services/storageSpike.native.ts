import { File } from 'expo-file-system';
import {
  openDatabaseAsync,
  type SQLiteBindValue,
  type SQLiteDatabase,
} from 'expo-sqlite';
import { logger } from '@/core/utils/logger';
import type { StorageSpikeResult } from './storageSpike.types';


function time(): number {
  return Date.now();
}

function fileSize(path: string): number {
  try {
    const file = new File(path);
    return file.exists ? file.size ?? 0 : 0;
  } catch {
    return 0;
  }
}

async function removeDatabaseFiles(databasePath: string): Promise<void> {
  for (const suffix of ['', '-wal', '-shm', '-backup']) {
    try {
      const file = new File(`${databasePath}${suffix}`);
      if (file.exists) file.delete();
    } catch {
      // Best effort: the next run starts from a new file anyway.
    }
  }
}

function placeholders(columns: number, rows: number): string {
  const row = `(${Array.from({ length: columns }, () => '?').join(', ')})`;
  return Array.from({ length: rows }, () => row).join(', ');
}

async function executeBatch(
  db: SQLiteDatabase,
  sql: string,
  values: readonly (readonly SQLiteBindValue[])[],
): Promise<void> {
  if (values.length === 0) return;
  const statement = await db.prepareAsync(sql);
  try {
    await statement.executeAsync(values.flat());
  } finally {
    await statement.finalizeAsync();
  }
}

async function insertTracks(
  db: SQLiteDatabase,
  from: number,
  to: number,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (let start = from; start < to; start += 100) {
      const end = Math.min(to, start + 100);
      const values = Array.from({ length: end - start }, (_, offset) => {
        const index = start + offset;
        const id = `track-${index}`;
        const payload = JSON.stringify({
          id,
          title: `Track ${index}`,
          artist: `Artist ${index % 500}`,
          album: `Album ${index % 1000}`,
          albumId: `album-${index % 1000}`,
          duration: 180 + (index % 120),
          coverArt: `cover-${index % 1000}`,
          suffix: 'flac',
          size: 20_000_000 + index,
        });
        return [
          id,
          `Track ${index}`,
          `Artist ${index % 500}`,
          `Album ${index % 1000}`,
          `album-${index % 1000}`,
          180 + (index % 120),
          `cover-${index % 1000}`,
          payload,
          Date.now(),
        ];
      });
      await executeBatch(
        db,
        `INSERT INTO spike_tracks
          (track_id, title, artist, album, album_id, duration, cover_art,
           payload_json, updated_at)
         VALUES ${placeholders(9, values.length)}`,
        values,
      );
    }
  });
}

async function insertDownloads(
  db: SQLiteDatabase,
  from: number,
  to: number,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (let start = from; start < to; start += 100) {
      const end = Math.min(to, start + 100);
      const values = Array.from({ length: end - start }, (_, offset) => {
        const index = start + offset;
        return [
          `track-${index}`,
          `file:///downloads/track-${index}.flac`,
          20_000_000 + index,
          'flac',
          1_700_000_000_000 + index,
        ];
      });
      await executeBatch(
        db,
        `INSERT INTO spike_downloads
          (track_id, file_uri, size, extension, downloaded_at)
         VALUES ${placeholders(5, values.length)}`,
        values,
      );
    }
  });
}

/**
 * M0 spike: prove expo-sqlite, WAL/FULL, prepared statements, FTS5, backups and
 * the 20k/100k workloads on a device. It uses a throwaway database and never
 * touches production state. Results are logged and returned to the dev screen.
 */
export async function runStorageSpike(
  rows: number,
  onProgress?: (phase: string) => void,
): Promise<StorageSpikeResult> {
  const started = time();
  const result: StorageSpikeResult = {
    rows,
    totalMs: 0,
    openMs: 0,
    insertTracksMs: 0,
    insertDownloadsMs: 0,
    lookupLoadMs: 0,
    pageMs: 0,
    reconcileMs: 0,
    queueLoadMs: 0,
    queueWriteMs: 0,
    exclusionsMs: 0,
    ftsAvailable: false,
    ftsInsertMs: 0,
    ftsQueryMs: 0,
    vacuumMs: 0,
    quickCheckMs: 0,
    dbBytes: 0,
    walBytes: 0,
    backupBytes: 0,
  };

  const dbName = `laila-storage-spike-${rows}-${Date.now()}.db`;
  const db = await openDatabaseAsync(dbName);
  const databasePath = db.databasePath.startsWith('file://')
    ? decodeURIComponent(db.databasePath.slice('file://'.length))
    : db.databasePath;
  const databaseUri = db.databasePath.startsWith('file://')
    ? db.databasePath
    : `file://${db.databasePath}`;
  logger.info('Storage spike path', { databaseUri, databasePath });
  try {
    onProgress?.('cleanup');
    await db.execAsync(`
      PRAGMA application_id = 0x4C41494C;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA secure_delete = ON;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -8000;
      PRAGMA wal_autocheckpoint = 1000;
    `);
    const openStarted = time();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS spike_tracks (
        track_id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        artist TEXT,
        album TEXT,
        album_id TEXT,
        duration REAL,
        cover_art TEXT,
        payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS spike_tracks_album ON spike_tracks(album_id);

      CREATE TABLE IF NOT EXISTS spike_downloads (
        track_id TEXT PRIMARY KEY REFERENCES spike_tracks(track_id) ON DELETE CASCADE,
        file_uri TEXT NOT NULL UNIQUE,
        size INTEGER NOT NULL,
        extension TEXT NOT NULL,
        downloaded_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS spike_downloads_recent
        ON spike_downloads(downloaded_at DESC);

      CREATE TABLE IF NOT EXISTS spike_collections (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        downloaded_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS spike_collection_tracks (
        collection_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        track_id TEXT NOT NULL,
        PRIMARY KEY (collection_id, position)
      ) WITHOUT ROWID;

      CREATE TABLE IF NOT EXISTS spike_queue (
        section TEXT NOT NULL,
        position INTEGER NOT NULL,
        track_id TEXT NOT NULL,
        PRIMARY KEY (section, position)
      ) WITHOUT ROWID;

      CREATE TABLE IF NOT EXISTS spike_exclusions (
        server_id INTEGER NOT NULL,
        song_id TEXT NOT NULL,
        PRIMARY KEY (server_id, song_id)
      ) WITHOUT ROWID;
    `);
    result.openMs = time() - openStarted;

    onProgress?.('tracks');
    const tracksStarted = time();
    const chunk = 1_000;
    for (let from = 0; from < rows; from += chunk) {
      await insertTracks(db, from, Math.min(rows, from + chunk));
    }
    result.insertTracksMs = time() - tracksStarted;

    onProgress?.('downloads');
    const downloadsStarted = time();
    for (let from = 0; from < rows; from += chunk) {
      await insertDownloads(db, from, Math.min(rows, from + chunk));
    }
    result.insertDownloadsMs = time() - downloadsStarted;

    onProgress?.('lookup');
    const lookupStarted = time();
    const lookup = await db.getAllAsync<{
      track_id: string;
      file_uri: string;
      size: number;
      extension: string;
    }>('SELECT track_id, file_uri, size, extension FROM spike_downloads');
    result.lookupLoadMs = time() - lookupStarted;
    if (lookup.length !== rows) {
      throw new Error(`Lookup returned ${lookup.length} rows, expected ${rows}.`);
    }

    onProgress?.('page');
    const pageStarted = time();
    const page = await db.getAllAsync(
      `SELECT track_id, file_uri, size, extension, downloaded_at
       FROM spike_downloads
       WHERE downloaded_at < ?
       ORDER BY downloaded_at DESC
       LIMIT 50`,
      1_800_000_000_000,
    );
    result.pageMs = time() - pageStarted;
    if (page.length !== 50) throw new Error(`Page returned ${page.length} rows.`);

    onProgress?.('reconcile');
    const reconcileStarted = time();
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR REPLACE INTO spike_collections
          (id, type, name, downloaded_at) VALUES (?, ?, ?, ?)`,
        'playlist-spike',
        'playlist',
        'Spike playlist',
        Date.now(),
      );
      await db.runAsync(
        'DELETE FROM spike_collection_tracks WHERE collection_id = ?',
        'playlist-spike',
      );
      const values = Array.from({ length: 100 }, (_, index) => [
        'playlist-spike',
        index,
        `track-${index}`,
      ]);
      await executeBatch(
        db,
        `INSERT INTO spike_collection_tracks (collection_id, position, track_id)
         VALUES ${placeholders(3, values.length)}`,
        values,
      );
    });
    result.reconcileMs = time() - reconcileStarted;

    onProgress?.('queue');
    const queueTotal = Math.min(10_000, rows);
    await db.withTransactionAsync(async () => {
      for (let start = 0; start < queueTotal; start += 200) {
        const end = Math.min(queueTotal, start + 200);
        const values = Array.from({ length: end - start }, (_, offset) => [
          'queue',
          start + offset,
          `track-${start + offset}`,
        ]);
        await executeBatch(
          db,
          `INSERT INTO spike_queue (section, position, track_id)
           VALUES ${placeholders(3, values.length)}`,
          values,
        );
      }
    });
    const queueLoadStarted = time();
    const queue = await db.getAllAsync(
      `SELECT q.position, t.track_id, t.title
       FROM spike_queue q JOIN spike_tracks t ON t.track_id = q.track_id
       WHERE q.section = 'queue'
       ORDER BY q.position`,
    );
    result.queueLoadMs = time() - queueLoadStarted;
    if (queue.length !== Math.min(10_000, rows)) {
      throw new Error(`Queue returned ${queue.length} rows.`);
    }

    const queueWriteStarted = time();
    await db.withTransactionAsync(async () => {
      await db.runAsync("DELETE FROM spike_queue WHERE section = 'queue'");
      for (let start = 0; start < queueTotal; start += 200) {
        const end = Math.min(queueTotal, start + 200);
        const values = Array.from({ length: end - start }, (_, offset) => [
          'queue',
          start + offset,
          `track-${queueTotal - 1 - (start + offset)}`,
        ]);
        await executeBatch(
          db,
          `INSERT INTO spike_queue (section, position, track_id)
           VALUES ${placeholders(3, values.length)}`,
          values,
        );
      }
    });
    result.queueWriteMs = time() - queueWriteStarted;

    onProgress?.('exclusions');
    const exclusionsStarted = time();
    const exclusionTotal = Math.min(5_000, rows);
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM spike_exclusions WHERE server_id = 1');
      for (let start = 0; start < exclusionTotal; start += 400) {
        const end = Math.min(exclusionTotal, start + 400);
        const values = Array.from({ length: end - start }, (_, offset) => [
          1,
          `track-${start + offset}`,
        ]);
        await executeBatch(
          db,
          `INSERT INTO spike_exclusions (server_id, song_id)
           VALUES ${placeholders(2, values.length)}`,
          values,
        );
      }
    });
    result.exclusionsMs = time() - exclusionsStarted;

    onProgress?.('fts');
    try {
      const ftsInsertStarted = time();
      await db.execAsync(`
        CREATE VIRTUAL TABLE IF NOT EXISTS spike_fts USING fts5(
          track_id UNINDEXED,
          title,
          artist,
          album,
          tokenize = 'unicode61 remove_diacritics 2'
        );
      `);
      await db.withTransactionAsync(async () => {
        for (let start = 0; start < rows; start += 200) {
          const end = Math.min(rows, start + 200);
          const values = Array.from({ length: end - start }, (_, offset) => {
            const index = start + offset;
            return [
              `track-${index}`,
              `Track ${index}`,
              `Artist ${index % 500}`,
              `Album ${index % 1000}`,
            ];
          });
          await executeBatch(
            db,
            `INSERT INTO spike_fts (track_id, title, artist, album)
             VALUES ${placeholders(4, values.length)}`,
            values,
          );
        }
      });
      result.ftsInsertMs = time() - ftsInsertStarted;
      const ftsQueryStarted = time();
      const hits = await db.getAllAsync(
        'SELECT track_id FROM spike_fts WHERE spike_fts MATCH ? LIMIT 20',
        'Track',
      );
      result.ftsQueryMs = time() - ftsQueryStarted;
      result.ftsAvailable = hits.length > 0;
    } catch (error) {
      result.ftsAvailable = false;
      logger.warn('Storage spike FTS5 unavailable', {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    onProgress?.('integrity');
    const quickStarted = time();
    const quick = await db.getFirstAsync<{ quick_check: string }>(
      'PRAGMA quick_check',
    );
    result.quickCheckMs = time() - quickStarted;
    if (quick?.quick_check !== 'ok') {
      throw new Error(`quick_check failed: ${quick?.quick_check ?? 'no result'}`);
    }

    onProgress?.('size');
    const pageCount = await db.getFirstAsync<{ page_count: number }>(
      'PRAGMA page_count',
    );
    const pageSize = await db.getFirstAsync<{ page_size: number }>(
      'PRAGMA page_size',
    );
    result.dbBytes = (pageCount?.page_count ?? 0) * (pageSize?.page_size ?? 0);
    result.walBytes = fileSize(`${databaseUri}-wal`);
    logger.info('Storage spike files', {
      databaseUri,
      databasePath,
      dbExists: new File(databaseUri).exists,
      dbFileBytes: fileSize(databaseUri),
      walBytes: result.walBytes,
    });

    onProgress?.('backup');
    const backupPath = `${databasePath}-backup`;
    const backupUri = `${databaseUri}-backup`;
    try {
      const backupFile = new File(backupUri);
      if (backupFile.exists) backupFile.delete();
    } catch {
      // VACUUM INTO will fail if the old backup is still there.
    }
    const vacuumStarted = time();
    await db.execAsync(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
    result.vacuumMs = time() - vacuumStarted;
    result.backupBytes = fileSize(backupUri);
    logger.info('Storage spike backup', {
      backupUri,
      backupPath,
      exists: new File(backupUri).exists,
      bytes: result.backupBytes,
    });

    result.totalMs = time() - started;
    logger.info('Storage spike result', result);
    return result;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    result.totalMs = time() - started;
    logger.error('Storage spike failed', { ...result });
    throw error;
  } finally {
    try {
      await db.closeAsync();
    } catch {
      // Still try to remove the throwaway files below.
    }
    await removeDatabaseFiles(databaseUri);
  }
}
