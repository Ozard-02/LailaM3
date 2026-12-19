/**
 * SQLite offline repository — 100 000 downloads on Node's built-in SQLite.
 *
 * `npm run profile:core`. This measures the SQL contract that runs on the
 * tablet through expo-sqlite; device numbers are recorded separately in
 * `docs/performance.md` because the JS bridge adds its own overhead.
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { OfflineTrack } from '@/core/offline';
import {
  createSqlOfflineRepository,
  prepareOfflineSchema,
  type SqlDatabase,
  type SqlValue,
} from '@/core/storage/offlineRepository';

const TRACKS = 100_000;

function nodeDatabase(): { db: DatabaseSync; sql: SqlDatabase } {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    sql: {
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
    },
  };
}

function makeEntry(index: number): OfflineTrack {
  return {
    track: {
      id: `tr-${index}`,
      title: `Track number ${index}`,
      artist: `Artist ${index % 3000}`,
      artistId: `ar-${index % 3000}`,
      album: `Album ${index % 8000}`,
      albumId: `al-${index % 8000}`,
      coverArt: `cover-${index % 8000}`,
      duration: 180 + (index % 120),
      track: (index % 12) + 1,
      discNumber: 1,
      year: 1990 + (index % 30),
      genre: ['Rock', 'Jazz', 'Pop', 'Classical'][index % 4],
      bitRate: 900,
      suffix: 'flac',
      contentType: 'audio/flac',
      size: 30_000_000,
    },
    fileUri: `file:///downloads/tr-${index}.flac`,
    size: 30_000_000 + index,
    extension: 'flac',
    downloadedAt: 1_700_000_000_000 + index,
  };
}

async function time<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const started = performance.now();
  const value = await fn();
  return { ms: performance.now() - started, value };
}

function report(name: string, ms: number, target?: number): void {
  const ok = target === undefined || ms <= target;
  console.log(
    `${ok ? 'ok  ' : 'OVER'} ${name.padEnd(34)} ${ms.toFixed(1).padStart(8)} ms${
      target === undefined ? '' : `  (target ≤ ${target} ms)`
    }`,
  );
}

describe('offline repository 100k', () => {
  it('meets the paged-read and search contract', async () => {
    const { db, sql } = nodeDatabase();
    await prepareOfflineSchema(sql);
    const repository = createSqlOfflineRepository(sql);

    const entries = Array.from({ length: TRACKS }, (_, index) => makeEntry(index));
    const inserted = await time(() => repository.putDownloads(entries));
    report('insert 100k downloads', inserted.ms, 12_000);

    await repository.putCollection({
      id: 'pl-1',
      type: 'playlist',
      name: 'Everything',
      downloadedAt: 1,
      trackIds: entries.slice(0, 20_000).map((entry) => entry.track.id),
    });

    const snapshot = await time(() => repository.loadSnapshot());
    report('load compact snapshot', snapshot.ms, 450);
    expect(snapshot.value.stats.trackCount).toBe(TRACKS);

    const first = await time(() => repository.listDownloads({ limit: 50 }));
    report('downloads page (first)', first.ms, 25);
    expect(first.value.items).toHaveLength(50);

    const middleCursor = {
      downloadedAt: entries[50_000]!.downloadedAt,
      trackId: entries[50_000]!.track.id,
    };
    const middle = await time(() =>
      repository.listDownloads({ after: middleCursor, limit: 50 }),
    );
    report('downloads page (deep keyset)', middle.ms, 25);
    expect(middle.value.items).toHaveLength(50);

    const search = await time(() => repository.searchTracks('track 99999'));
    report('offline search', search.ms, 100);
    expect(search.value[0]?.id).toBe('tr-99999');

    const albums = await time(() => repository.listAlbums());
    report('album aggregate', albums.ms, 300);
    expect(albums.value).toHaveLength(8000);

    const artists = await time(() => repository.listArtists());
    report('artist aggregate', artists.ms, 200);
    expect(artists.value).toHaveLength(3000);

    const collection = await time(() => repository.listCollectionTrackIds('pl-1'));
    report('collection ids (20k)', collection.ms, 100);
    expect(collection.value).toHaveLength(20_000);

    const removed = await time(() => repository.deleteDownloads(['tr-0', 'tr-1']));
    report('delete 2 downloads', removed.ms, 80);
    expect(removed.value.removedDownloadIds).toHaveLength(2);

    const pages = await db.prepare('PRAGMA page_count').get() as { page_count: number };
    const pageSize = await db.prepare('PRAGMA page_size').get() as { page_size: number };
    console.log(
      `     DB payload size (no WAL)           ${(
        (pages.page_count * pageSize.page_size) /
        1_000_000
      ).toFixed(1)} MB`,
    );
    db.close();
  });
});
