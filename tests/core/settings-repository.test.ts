import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { prepareOfflineSchema, type SqlDatabase, type SqlValue } from '@/core/storage/offlineRepository';
import { createSqlSettingsRepository } from '@/core/storage/settingsRepository';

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
  return createSqlSettingsRepository(sql);
}

describe('SQL settings repository', () => {
  it('round-trips preferences and updates the same row', async () => {
    const repo = await repository();
    expect(await repo.load()).toBeNull();

    const value = {
      themePreference: 'light',
      parallelDownloads: 3,
      trashPlaylistIds: { 'https://music.test|aria': 'trash' },
    };
    await repo.save(value);
    expect(await repo.load()).toEqual(value);

    await repo.save({ ...value, parallelDownloads: 4 });
    expect(await repo.load()).toEqual({ ...value, parallelDownloads: 4 });
  });

  it('stores per-server trash ids outside the settings blob', async () => {
    const { db, sql } = nodeDatabase();
    close = () => db.close();
    await prepareOfflineSchema(sql);
    const repo = createSqlSettingsRepository(sql);
    await repo.save({
      themePreference: 'dark',
      trashPlaylistIds: {
        'https://one.test|aria': 'trash-one',
        'https://two.test|aria': 'trash-two',
      },
    });

    const row = db.prepare("SELECT value FROM preferences WHERE key = 'settings'")
      .get() as { value: string };
    expect(JSON.parse(row.value)).not.toHaveProperty('trashPlaylistIds');
    const serverRows = db.prepare('SELECT server_key, value FROM server_preferences ORDER BY server_key')
      .all() as { server_key: string; value: string }[];
    expect(serverRows).toEqual([
      { server_key: 'https://one.test|aria', value: 'trash-one' },
      { server_key: 'https://two.test|aria', value: 'trash-two' },
    ]);

    await repo.save({
      themePreference: 'dark',
      trashPlaylistIds: { 'https://two.test|aria': 'trash-two-new' },
    });
    expect(await repo.load()).toEqual({
      themePreference: 'dark',
      trashPlaylistIds: { 'https://two.test|aria': 'trash-two-new' },
    });
  });
});
