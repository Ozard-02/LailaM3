/**
 * SQLite queue repository — 10 000 tracks on Node's built-in SQLite.
 * `npm run profile:core` (or this file directly).
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { Track } from '@/core/models';
import { emptyQueue, type QueueState } from '@/core/queue/reducer';
import { prepareOfflineSchema, type SqlDatabase, type SqlValue } from '@/core/storage/offlineRepository';
import { createSqlQueueRepository } from '@/core/storage/queueRepository';

const TRACKS = 10_000;

function database(): { db: DatabaseSync; sql: SqlDatabase } {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    sql: {
      execAsync: async (statement) => db.exec(statement),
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

function makeTrack(index: number): Track {
  return {
    id: `tr-${index}`,
    title: `Track ${index}`,
    artist: `Artist ${index % 800}`,
    artistId: `ar-${index % 800}`,
    album: `Album ${index % 2000}`,
    albumId: `al-${index % 2000}`,
    coverArt: `cover-${index % 2000}`,
    duration: 180 + (index % 120),
    track: (index % 12) + 1,
    genre: 'Rock',
    suffix: 'flac',
    size: 30_000_000,
  };
}

async function time(fn: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  await fn();
  return performance.now() - started;
}

function report(name: string, ms: number, target?: number): void {
  console.log(
    `${target === undefined || ms <= target ? 'ok  ' : 'OVER'} ${name.padEnd(32)} ${ms.toFixed(1).padStart(8)} ms${target ? `  (target ≤ ${target} ms)` : ''}`,
  );
}

describe('queue repository 10k', () => {
  it('loads, reorders and patches without rewriting every track', async () => {
    const { db, sql } = database();
    await prepareOfflineSchema(sql);
    const repo = createSqlQueueRepository(sql);
    const queue = Array.from({ length: TRACKS }, (_, index) => makeTrack(index));
    const first: QueueState = { ...emptyQueue, queue, index: 0 };

    report('first save 10k', await time(() => repo.save(emptyQueue, first, 1)), 1500);
    report('load 10k', await time(() => repo.load()), 120);

    const reordered: QueueState = { ...first, queue: [...queue].reverse() };
    report('reorder 10k (no metadata)', await time(() => repo.save(first, reordered, 1)), 150);

    const patchedQueue = reordered.queue.map((track, index) =>
      index < 10 ? { ...track, coverArt: 'patched' } : track,
    );
    const patched: QueueState = { ...reordered, queue: patchedQueue };
    report('patch 10 tracks', await time(() => repo.save(reordered, patched, 1)), 80);

    report('volume-only save', await time(() => repo.save(patched, patched, 0.5)), 20);

    const loaded = await repo.load();
    expect(loaded?.state.queue).toHaveLength(TRACKS);
    expect(loaded?.volume).toBe(0.5);
    db.close();
  });
});
