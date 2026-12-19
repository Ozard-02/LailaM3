import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { Track } from '@/core/models';
import { emptyQueue, type QueueState } from '@/core/queue/reducer';
import { createSqlOfflineRepository, prepareOfflineSchema, type SqlDatabase, type SqlValue } from '@/core/storage/offlineRepository';
import { createSqlQueueRepository } from '@/core/storage/queueRepository';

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

function track(id: string, extra: Partial<Track> = {}): Track {
  return { id, title: `Track ${id}`, ...extra };
}

function state(overrides: Partial<QueueState> = {}): QueueState {
  return { ...emptyQueue, ...overrides };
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
  return { db, repo: createSqlQueueRepository(sql) };
}

describe('SQL queue repository', () => {
  it('round-trips queue, up next, original order and volume', async () => {
    const { repo } = await repository();
    const queue = [track('a'), track('b'), track('c')];
    const upNext = [track('d')];
    const original = [track('a'), track('b'), track('c'), track('d')];
    const next = state({
      queue,
      index: 1,
      upNext,
      originalQueue: original,
      repeat: 'all',
      shuffle: true,
    });

    await repo.save(emptyQueue, next, 0.7);
    const loaded = await repo.load();

    expect(loaded?.volume).toBe(0.7);
    expect(loaded?.state.queue.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(loaded?.state.upNext.map((item) => item.id)).toEqual(['d']);
    expect(loaded?.state.originalQueue?.map((item) => item.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(loaded?.state.index).toBe(1);
    expect(loaded?.state.repeat).toBe('all');
    expect(loaded?.state.shuffle).toBe(true);
  });

  it('updates metadata without rewriting an unchanged order', async () => {
    const { db, repo } = await repository();
    const before = state({ queue: [track('a'), track('b')], index: 0, upNext: [] });
    await repo.save(emptyQueue, before, 1);

    const after = state({
      queue: [track('a', { coverArt: 'cover-1' }), track('b')],
      index: 0,
      upNext: [],
    });
    await repo.save(before, after, 1);

    const loaded = await repo.load();
    expect(loaded?.state.queue[0]?.coverArt).toBe('cover-1');
    const rows = await db.prepare(
      "SELECT position, track_id FROM queue_items WHERE section = 'queue' ORDER BY position",
    ).all() as { position: number; track_id: string }[];
    expect(rows).toEqual([
      { position: 0, track_id: 'a' },
      { position: 1, track_id: 'b' },
    ]);
  });

  it('does not rewrite track metadata when only the order changes', async () => {
    const { db, repo } = await repository();
    const a = track('a');
    const b = track('b');
    const before = state({ queue: [a, b], index: 0 });
    await repo.save(emptyQueue, before, 1);
    db.prepare('UPDATE tracks SET updated_at = 1').run();

    const after = state({ queue: [b, a], index: 0 });
    await repo.save(before, after, 1);

    const rows = db
      .prepare('SELECT track_id, updated_at FROM tracks ORDER BY track_id')
      .all() as { track_id: string; updated_at: number }[];
    expect(rows).toEqual([
      { track_id: 'a', updated_at: 1 },
      { track_id: 'b', updated_at: 1 },
    ]);
    expect((await repo.load())?.state.queue.map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('rewrites reordered sections and clears empty ones', async () => {
    const { repo } = await repository();
    const before = state({
      queue: [track('a'), track('b'), track('c')],
      index: 0,
      upNext: [track('d')],
      originalQueue: [track('a'), track('b'), track('c'), track('d')],
    });
    await repo.save(emptyQueue, before, 1);

    const after = state({
      queue: [track('c'), track('a'), track('b')],
      index: 0,
      upNext: [],
      originalQueue: null,
    });
    await repo.save(before, after, 0.4);

    const loaded = await repo.load();
    expect(loaded?.state.queue.map((item) => item.id)).toEqual(['c', 'a', 'b']);
    expect(loaded?.state.upNext).toEqual([]);
    expect(loaded?.state.originalQueue).toBeNull();
    expect(loaded?.volume).toBe(0.4);
  });

  it('keeps queue tracks when an offline download is removed', async () => {
    const { db, sql } = nodeDatabase();
    close = () => db.close();
    await prepareOfflineSchema(sql);
    const queue = createSqlQueueRepository(sql);
    const offline = createSqlOfflineRepository(sql);
    const cached = track('a', { size: 100, suffix: 'flac' });

    await queue.save(emptyQueue, state({ queue: [cached], index: 0 }), 1);
    await offline.putDownloads([
      {
        track: cached,
        fileUri: 'file:///a.flac',
        size: 100,
        extension: 'flac',
        downloadedAt: 1,
      },
    ]);
    await offline.deleteDownloads(['a']);

    expect((await offline.loadSnapshot()).stats.trackCount).toBe(0);
    expect((await queue.load())?.state.queue[0]?.id).toBe('a');
  });
});
