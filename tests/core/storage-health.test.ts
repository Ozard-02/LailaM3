import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { OfflineTrack } from '@/core/offline';
import { emptyQueue } from '@/core/queue/reducer';
import {
  markDatabaseClean,
  markDatabaseDirty,
  optimizeDatabase,
  readStorageHealth,
  inspectDatabase,
} from '@/core/storage/health';
import {
  createSqlOfflineRepository,
  prepareOfflineSchema,
  type SqlDatabase,
  type SqlValue,
} from '@/core/storage/offlineRepository';
import { OFFLINE_SCHEMA_VERSION } from '@/core/storage/offlineSchema';
import { createSqlQueueRepository } from '@/core/storage/queueRepository';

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

interface Spies {
  quickChecks: number;
  optimizeCalls: number;
}

function spyDatabase(
  sql: SqlDatabase,
  quickCheckResult = 'ok',
): { sql: SqlDatabase; spies: Spies } {
  const spies: Spies = { quickChecks: 0, optimizeCalls: 0 };
  return {
    spies,
    sql: {
      ...sql,
      execAsync: async (statement) => {
        if (statement.trim() === 'PRAGMA optimize') spies.optimizeCalls += 1;
        await sql.execAsync(statement);
      },
      getFirstAsync: async <T>(statement: string, params: readonly SqlValue[] = []) => {
        if (statement.includes('PRAGMA quick_check')) {
          spies.quickChecks += 1;
          return { quick_check: quickCheckResult } as T;
        }
        return sql.getFirstAsync<T>(statement, params);
      },
    },
  };
}

function track(id: string): OfflineTrack['track'] {
  return { id, title: `Track ${id}` };
}

function entry(id: string): OfflineTrack {
  return {
    track: track(id),
    fileUri: `file:///${id}.flac`,
    size: 100,
    extension: 'flac',
    downloadedAt: 1,
  };
}

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
});

async function database() {
  const { db, sql } = nodeDatabase();
  close = () => db.close();
  await prepareOfflineSchema(sql);
  return { db, sql };
}

describe('SQLite storage health', () => {
  it('marks a fresh database dirty without running an integrity check', async () => {
    const { db, sql } = nodeDatabase();
    const { sql: spied, spies } = spyDatabase(sql);
    close = () => db.close();
    await prepareOfflineSchema(spied);

    expect(await readStorageHealth(spied)).toEqual({
      cleanShutdown: false,
      integrity: null,
      checkedAt: null,
      lastBackupAt: null,
      lastBackupVersion: null,
    });
    expect(spies.quickChecks).toBe(0);
    expect((await inspectDatabase(spied)).userVersion).toBe(OFFLINE_SCHEMA_VERSION);
  });

  it('skips quick_check after a clean shutdown and checks after a dirty one', async () => {
    const { db, sql } = await database();
    const { sql: spied, spies } = spyDatabase(sql);
    close = () => db.close();

    await markDatabaseClean(spied);
    await prepareOfflineSchema(spied);
    expect(spies.quickChecks).toBe(0);
    expect((await readStorageHealth(spied)).cleanShutdown).toBe(false);

    await markDatabaseDirty(spied);
    await prepareOfflineSchema(spied);
    expect(spies.quickChecks).toBe(1);
    expect(await readStorageHealth(spied)).toMatchObject({
      cleanShutdown: false,
      integrity: 'ok',
    });
    expect((await readStorageHealth(spied)).checkedAt).toBeGreaterThan(0);
  });

  it('records a failed quick_check without throwing', async () => {
    const { db, sql } = await database();
    const { sql: spied, spies } = spyDatabase(
      sql,
      'database disk image is malformed',
    );
    close = () => db.close();

    await markDatabaseDirty(spied);
    await expect(prepareOfflineSchema(spied)).resolves.toBeUndefined();
    expect(spies.quickChecks).toBe(1);
    expect(await readStorageHealth(spied)).toMatchObject({
      cleanShutdown: false,
      integrity: 'failed',
    });
  });

  it('optimizes on demand', async () => {
    const { db, sql } = await database();
    const { sql: spied, spies } = spyDatabase(sql);
    close = () => db.close();

    await optimizeDatabase(spied);
    expect(spies.optimizeCalls).toBe(1);
  });

  it('reports counts, page size and health for the settings diagnostics', async () => {
    const { sql } = await database();
    const repository = createSqlOfflineRepository(sql);
    await repository.putDownloads([entry('t1')]);
    await repository.putCollection({
      id: 'al-1',
      type: 'album',
      name: 'A Quiet Place',
      trackIds: ['t1'],
      downloadedAt: 1,
    });
    await repository.putCover('co-1', {
      fileUri: 'file:///co-1.jpg',
      size: 2048,
      downloadedAt: 1,
    });
    await createSqlQueueRepository(sql).save(
      emptyQueue,
      { ...emptyQueue, queue: [track('t1')], index: 0 },
      0.8,
    );
    await markDatabaseClean(sql);

    const diagnostics = await inspectDatabase(sql);
    expect(diagnostics).toMatchObject({
      userVersion: OFFLINE_SCHEMA_VERSION,
      tracks: 1,
      downloads: 1,
      collections: 1,
      covers: 1,
      queueItems: 1,
      cleanShutdown: true,
      integrity: null,
    });
    expect(diagnostics.pageSize).toBeGreaterThan(0);
    expect(diagnostics.pageCount).toBeGreaterThan(0);
    expect(diagnostics.databaseBytes).toBeGreaterThan(0);
  });
});
