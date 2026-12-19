import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createSqlPinsRepository,
  emptyPins,
  type PersistedPins,
} from '@/core/storage/pinsRepository';
import { prepareOfflineSchema, type SqlDatabase, type SqlValue } from '@/core/storage/offlineRepository';

function nodeDatabase(): { db: DatabaseSync; sql: SqlDatabase } {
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

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

async function repository() {
  const { db, sql } = nodeDatabase();
  close = () => db.close();
  await prepareOfflineSchema(sql);
  return createSqlPinsRepository(sql);
}

function pins(overrides: Partial<PersistedPins> = {}): PersistedPins {
  return { ...emptyPins(), ...overrides };
}

describe('SQL pins repository', () => {
  it('round-trips albums, playlists and favourites in newest-first order', async () => {
    const repo = await repository();
    const value = pins({
      albums: [
        { id: 'al-1', name: 'A Quiet Place', artist: 'Aria North' },
        { id: 'al-2', name: 'Blue Hour' },
      ],
      playlists: [{ id: 'pl-1', name: 'Evening' }],
      favourites: true,
    });

    await repo.save(emptyPins(), value);
    const loaded = await repo.load();

    expect(loaded?.albums.map((item) => item.id)).toEqual(['al-1', 'al-2']);
    expect(loaded?.playlists.map((item) => item.id)).toEqual(['pl-1']);
    expect(loaded?.favourites).toBe(true);
  });

  it('removes unpinned items and updates changed snapshots', async () => {
    const repo = await repository();
    const before = pins({
      albums: [
        { id: 'al-1', name: 'Old name' },
        { id: 'al-2', name: 'Keep' },
      ],
      playlists: [{ id: 'pl-1', name: 'Evening' }],
    });
    await repo.save(emptyPins(), before);

    const after = pins({
      albums: [{ id: 'al-1', name: 'New name' }],
      playlists: [],
      favourites: false,
    });
    await repo.save(before, after);

    const loaded = await repo.load();
    expect(loaded?.albums).toEqual([{ id: 'al-1', name: 'New name' }]);
    expect(loaded?.playlists).toEqual([]);
    expect(loaded?.favourites).toBe(false);
  });

  it('loads favourites without any pinned item', async () => {
    const repo = await repository();
    await repo.save(emptyPins(), pins({ favourites: true }));
    expect(await repo.load()).toEqual({
      albums: [],
      playlists: [],
      favourites: true,
    });
  });
});
