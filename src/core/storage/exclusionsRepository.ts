import { chunks, placeholders, type SqlDatabase } from './sql';

export interface CachedExclusions {
  ids: Set<string>;
  at: number;
}

export interface ExclusionsRepository {
  load(serverKey: string): Promise<CachedExclusions | null>;
  save(serverKey: string, ids: ReadonlySet<string>, at: number): Promise<void>;
  clear(serverKey: string): Promise<void>;
}

const BATCH = 400;

export function createSqlExclusionsRepository(db: SqlDatabase): ExclusionsRepository {
  return {
    async load(serverKey) {
      const meta = await db.getFirstAsync<{ fetched_at: number }>(
        'SELECT fetched_at FROM exclusion_meta WHERE server_key = ?',
        [serverKey],
      );
      if (!meta) return null;
      const rows = await db.getAllAsync<{ song_id: string }>(
        'SELECT song_id FROM exclusions WHERE server_key = ?',
        [serverKey],
      );
      return {
        ids: new Set(rows.map((row) => row.song_id)),
        at: meta.fetched_at,
      };
    },

    async save(serverKey, ids, at) {
      const values = [...ids];
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM exclusions WHERE server_key = ?', [serverKey]);
        for (const batch of chunks(values, BATCH)) {
          await db.runAsync(
            `INSERT INTO exclusions (server_key, song_id)
             VALUES ${placeholders(2, batch.length)}`,
            batch.flatMap((songId) => [serverKey, songId]),
          );
        }
        await db.runAsync(
          `INSERT INTO exclusion_meta (server_key, fetched_at) VALUES (?, ?)
           ON CONFLICT(server_key) DO UPDATE SET fetched_at = excluded.fetched_at`,
          [serverKey, at],
        );
      });
    },

    async clear(serverKey) {
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM exclusions WHERE server_key = ?', [serverKey]);
        await db.runAsync('DELETE FROM exclusion_meta WHERE server_key = ?', [serverKey]);
      });
    },
  };
}
