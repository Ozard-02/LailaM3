import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { OfflineTrack } from '@/core/offline';
import {
  createSqlOfflineRepository,
  prepareOfflineSchema,
  type SqlDatabase,
  type SqlValue,
} from '@/core/storage/offlineRepository';
import { OFFLINE_SCHEMA_VERSION } from '@/core/storage/offlineSchema';

function nodeDatabase(): { db: DatabaseSync; sql: SqlDatabase } {
  const db = new DatabaseSync(':memory:');
  const sql: SqlDatabase = {
    execAsync: async (statement) => {
      db.exec(statement);
    },
    runAsync: async (statement, params = []) => {
      db.prepare(statement).run(...(params as SqlValue[]));
    },
    getAllAsync: async <T>(statement: string, params: readonly SqlValue[] = []) =>
      db.prepare(statement).all(...(params as SqlValue[])) as T[],
    getFirstAsync: async <T>(statement: string, params: readonly SqlValue[] = []) =>
      (db.prepare(statement).get(...(params as SqlValue[])) as T | undefined) ?? null,
    withTransactionAsync: async (run) => {
      db.exec('BEGIN');
      try {
        await run();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db, sql };
}

function track(id: string, extra: Partial<OfflineTrack['track']> = {}): OfflineTrack['track'] {
  return { id, title: `Track ${id}`, ...extra };
}

function entry(
  id: string,
  extra: Partial<OfflineTrack> = {},
  trackExtra: Partial<OfflineTrack['track']> = {},
): OfflineTrack {
  return {
    track: track(id, trackExtra),
    fileUri: `file:///${id}.flac`,
    size: 100,
    extension: 'flac',
    downloadedAt: 1,
    ...extra,
  };
}

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
});

async function repository() {
  const { db, sql } = nodeDatabase();
  close = () => db.close();
  await prepareOfflineSchema(sql);
  return createSqlOfflineRepository(sql);
}

describe('SQL offline repository', () => {
  it('creates schema v2 and backfills folded search text on a v1 database', async () => {
    const { db, sql } = nodeDatabase();
    close = () => db.close();
    db.exec(`
      CREATE TABLE tracks (
        track_id TEXT PRIMARY KEY, title TEXT NOT NULL, artist TEXT, artist_id TEXT,
        album TEXT, album_id TEXT, cover_art TEXT, duration REAL, track_number INTEGER,
        disc_number INTEGER, year INTEGER, genre TEXT, bit_rate INTEGER, suffix TEXT,
        content_type TEXT, size INTEGER, starred TEXT, payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE downloads (
        track_id TEXT PRIMARY KEY, file_uri TEXT NOT NULL UNIQUE, size INTEGER NOT NULL,
        extension TEXT NOT NULL, downloaded_at INTEGER NOT NULL, verified_at INTEGER
      );
      CREATE TABLE download_collections (
        id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, cover_art TEXT,
        downloaded_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE download_collection_tracks (
        collection_id TEXT NOT NULL, position INTEGER NOT NULL, track_id TEXT NOT NULL,
        PRIMARY KEY (collection_id, position)
      ) WITHOUT ROWID;
      CREATE TABLE download_covers (
        cover_art TEXT PRIMARY KEY, file_uri TEXT NOT NULL, size INTEGER NOT NULL,
        downloaded_at INTEGER NOT NULL
      );
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
    db.prepare('INSERT INTO tracks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      't1', 'Café del Mar', 'Aria', null, 'A Quiet Place', 'al-1', null,
      180, 1, 1, 2020, 'Ambient', 900, 'flac', 'audio/flac', 100, null,
      JSON.stringify({ id: 't1', title: 'Café del Mar', artist: 'Aria' }), 1,
    );
    db.prepare('INSERT INTO downloads VALUES (?, ?, ?, ?, ?, ?)').run(
      't1', 'file:///t1.flac', 100, 'flac', 1, null,
    );

    await prepareOfflineSchema(sql);
    const repositoryInstance = createSqlOfflineRepository(sql);
    expect(db.prepare('PRAGMA user_version').get()).toMatchObject({
      user_version: OFFLINE_SCHEMA_VERSION,
    });
    expect(await repositoryInstance.searchTracks('cafe')).toHaveLength(1);
  });

  it('pages downloads by keyset without duplicates', async () => {
    const repo = await repository();
    const entries = Array.from({ length: 130 }, (_, index) =>
      entry(`t${index}`, { downloadedAt: 1000 + Math.floor(index / 10) }),
    );
    await repo.putDownloads(entries);

    const first = await repo.listDownloads({ limit: 50 });
    expect(first.items).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    expect(await repo.listDownloads({ after: first.next, limit: 50 })).toMatchObject({
      hasMore: true,
    });
    const second = await repo.listDownloads({ after: first.next, limit: 50 });
    const third = await repo.listDownloads({ after: second.next, limit: 50 });
    const ids = [...first.items, ...second.items, ...third.items].map((item) => item.track.id);
    expect(new Set(ids).size).toBe(130);
    expect(third.hasMore).toBe(false);
    expect(third.next).toBeNull();
  });

  it('aggregates albums, artists, playlists, genres and stats', async () => {
    const repo = await repository();
    await repo.putDownloads([
      entry('a', { downloadedAt: 2 }, {
        album: 'A Quiet Place',
        albumId: 'al-1',
        artist: 'Aria',
        artistId: 'ar-1',
        genre: 'Ambient',
        track: 2,
        duration: 200,
        starred: '2020-01-01',
        coverArt: 'cover-1',
      }),
      entry('b', { downloadedAt: 3 }, {
        album: 'A Quiet Place',
        albumId: 'al-1',
        artist: 'Aria',
        artistId: 'ar-1',
        genre: 'Ambient',
        track: 1,
        duration: 100,
        coverArt: 'cover-1',
      }),
      entry('c', { downloadedAt: 4 }, { album: 'Other', albumId: 'al-2', artist: 'Brio', genre: 'Jazz' }),
    ]);
    await repo.putCover('cover-1', { fileUri: 'file:///cover-1.jpg', size: 10, downloadedAt: 1 });
    await repo.putCollection({
      id: 'pl-1',
      type: 'playlist',
      name: 'Evening',
      coverArt: 'cover-1',
      downloadedAt: 5,
      trackIds: ['a', 'b', 'missing'],
    });

    const snapshot = await repo.loadSnapshot();
    expect(snapshot.stats).toEqual({
      trackCount: 3,
      totalBytes: 300,
      collectionCount: 1,
      coverCount: 1,
    });
    expect(snapshot.lookup.a).toMatchObject({ fileUri: 'file:///a.flac', size: 100 });
    expect(snapshot.covers['cover-1']).toBe('file:///cover-1.jpg');
    expect(snapshot.collections['pl-1']).toMatchObject({
      trackCount: 3,
      downloadedCount: 2,
      totalBytes: 200,
    });

    const albums = await repo.listAlbums();
    expect(albums.map((album) => album.name)).toEqual(['A Quiet Place', 'Other']);
    expect(albums[0]).toMatchObject({ songCount: 2, duration: 300 });
    const album = await repo.getAlbum('al-1');
    expect(album?.songs?.map((item) => item.id)).toEqual(['b', 'a']);

    expect((await repo.listArtists()).map((artist) => artist.name)).toEqual(['Aria', 'Brio']);
    expect((await repo.getArtist('ar-1'))?.albumCount).toBe(1);
    expect((await repo.listGenres()).map((genre) => genre.name)).toEqual(['Ambient', 'Jazz']);
    expect((await repo.listTracksByGenre('ambient')).map((item) => item.id)).toEqual(['a', 'b']);
    expect((await repo.listStarredTracks()).map((item) => item.id)).toEqual(['a']);

    expect((await repo.listPlaylists()).map((playlist) => playlist.id)).toEqual(['pl-1']);
    expect((await repo.getPlaylist('pl-1'))?.songs?.map((item) => item.id)).toEqual(['a', 'b']);
    expect((await repo.listDownloads({ looseOnly: true })).items.map((item) => item.track.id)).toEqual([
      'c',
    ]);
    expect(await repo.searchTracks('quiet aria')).toHaveLength(2);
  });

  it('keeps collection positions unique across batch boundaries', async () => {
    const repo = await repository();
    const entries = Array.from({ length: 350 }, (_, index) =>
      entry(`t${index}`, { downloadedAt: index }),
    );
    await repo.putDownloads(entries);
    await repo.putCollection({
      id: 'pl-1',
      type: 'playlist',
      name: 'Long',
      downloadedAt: 1,
      trackIds: entries.map((item) => item.track.id),
    });
    const ids = await repo.listCollectionTrackIds('pl-1');
    expect(ids).toHaveLength(350);
    expect(ids[0]).toBe('t0');
    expect(ids[299]).toBe('t299');
    expect(ids[349]).toBe('t349');
    expect(new Set(ids).size).toBe(350);
  });

  it('removes shared downloads only after the last collection releases them', async () => {
    const repo = await repository();
    await repo.putDownloads([entry('a', { downloadedAt: 2 }), entry('b', { downloadedAt: 3 })]);
    await repo.putCollection({
      id: 'pl-1',
      type: 'playlist',
      name: 'One',
      downloadedAt: 1,
      trackIds: ['a', 'b'],
    });
    await repo.putCollection({
      id: 'pl-2',
      type: 'playlist',
      name: 'Two',
      downloadedAt: 1,
      trackIds: ['b'],
    });

    const removed = await repo.removeCollection('pl-1');
    expect(removed.removedTrackIds).toEqual(['a']);
    expect(removed.removedDownloadIds).toEqual(['a']);
    expect(removed.collections['pl-2']).toBeDefined();
    expect(await repo.listCollectionTrackIds('pl-2')).toEqual(['b']);
    expect((await repo.loadSnapshot()).lookup.b).toBeDefined();

    const emptied = await repo.removeCollection('pl-2');
    expect(emptied.removedTrackIds).toEqual(['b']);
    expect((await repo.loadSnapshot()).lookup.b).toBeUndefined();
  });

  it('reconciles a playlist and drops tracks removed upstream', async () => {
    const repo = await repository();
    await repo.putDownloads([entry('a', { downloadedAt: 2 }), entry('b', { downloadedAt: 3 })]);
    await repo.putCollection({
      id: 'pl-1',
      type: 'playlist',
      name: 'One',
      downloadedAt: 1,
      trackIds: ['a', 'b'],
    });

    const result = await repo.reconcileCollection(
      {
        id: 'pl-1',
        type: 'playlist',
        name: 'One renamed',
        downloadedAt: 1,
        trackIds: ['b', 'c'],
      },
      ['b', 'c', 'b'],
    );
    expect(result.removedTrackIds).toEqual(['a']);
    expect(result.removedDownloadIds).toEqual(['a']);
    expect(await repo.listCollectionTrackIds('pl-1')).toEqual(['b', 'c']);
    expect((await repo.loadSnapshot()).collections['pl-1']).toMatchObject({
      name: 'One renamed',
      trackCount: 2,
      downloadedCount: 1,
    });
  });

  it('restores only missing manifests and recovers orphan files', async () => {
    const repo = await repository();
    await repo.putDownloads([entry('a', { downloadedAt: 2 }, { title: 'Keep me' })]);
    expect(await repo.restoreManifests([entry('a', {}, { title: 'Old' }), entry('b')])).toBe(1);
    expect((await repo.listAllTracks()).find((item) => item.id === 'a')?.title).toBe('Keep me');
    expect((await repo.loadSnapshot()).stats.trackCount).toBe(2);

    expect(
      await repo.recoverFromFiles([
        { name: 'b.flac', uri: 'file:///b.flac', size: 100 },
        { name: 'c.flac', uri: 'file:///c.flac', size: 50 },
      ]),
    ).toBe(1);
    expect((await repo.loadSnapshot()).stats.trackCount).toBe(3);
    expect((await repo.loadSnapshot()).lookup.c).toMatchObject({ size: 50, extension: 'flac' });
  });

  it('clears content but keeps the migration marker', async () => {
    const repo = await repository();
    await repo.putDownloads([entry('a')]);
    await repo.putCover('cover-1', { fileUri: 'file:///c.jpg', size: 1, downloadedAt: 1 });
    await repo.clearAll();
    const snapshot = await repo.loadSnapshot();
    expect(snapshot.stats).toEqual({
      trackCount: 0,
      totalBytes: 0,
      collectionCount: 0,
      coverCount: 0,
    });
    expect(await repo.getMode()).toBe(false);
  });
});
