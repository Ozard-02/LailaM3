import type { SqlDatabase } from './sql';

export type StoredSettings = Record<string, unknown>;

export interface SettingsRepository {
  load(): Promise<StoredSettings | null>;
  save(value: StoredSettings): Promise<void>;
}

const KEY = 'settings';
const TRASH_KEY = 'trashPlaylistId';
const MAX_BYTES = 8 * 1024;

async function loadServerPreferences(db: SqlDatabase): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ server_key: string; value: string | null }>(
    'SELECT server_key, value FROM server_preferences WHERE key = ?',
    [TRASH_KEY],
  );
  const result: Record<string, string> = {};
  for (const row of rows) {
    if (row.value) result[row.server_key] = row.value;
  }
  return result;
}

export function createSqlSettingsRepository(db: SqlDatabase): SettingsRepository {
  return {
    async load() {
      const row = await db.getFirstAsync<{ value: string | null }>(
        'SELECT value FROM preferences WHERE key = ?',
        [KEY],
      );
      let parsed: StoredSettings | null = null;
      if (row?.value) {
        try {
          const value: unknown = JSON.parse(row.value);
          if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            parsed = value as StoredSettings;
          }
        } catch {
          parsed = null;
        }
      }

      const server = await loadServerPreferences(db);
      // Older builds stored the trash map inside the settings blob; keep it
      // readable until the next save splits it out.
      const legacyTrash =
        parsed && typeof parsed.trashPlaylistIds === 'object' && parsed.trashPlaylistIds
          ? (parsed.trashPlaylistIds as Record<string, string>)
          : {};
      const trash = Object.keys(server).length > 0 ? server : legacyTrash;
      if (!parsed && Object.keys(trash).length === 0) return null;
      return { ...(parsed ?? {}), trashPlaylistIds: trash };
    },

    async save(value) {
      const { trashPlaylistIds, ...globals } = value;
      const trash =
        trashPlaylistIds && typeof trashPlaylistIds === 'object'
          ? (trashPlaylistIds as Record<string, string>)
          : {};
      const json = JSON.stringify(globals);
      if (json.length > MAX_BYTES) {
        throw new Error('Settings payload is larger than the preference budget.');
      }

      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `INSERT INTO preferences (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             updated_at = excluded.updated_at`,
          [KEY, json, Date.now()],
        );

        const current = await loadServerPreferences(db);
        for (const serverKey of Object.keys(current)) {
          if (!(serverKey in trash)) {
            await db.runAsync(
              'DELETE FROM server_preferences WHERE server_key = ? AND key = ?',
              [serverKey, TRASH_KEY],
            );
          }
        }
        for (const [serverKey, playlistId] of Object.entries(trash)) {
          if (current[serverKey] === playlistId) continue;
          await db.runAsync(
            `INSERT INTO server_preferences (server_key, key, value) VALUES (?, ?, ?)
             ON CONFLICT(server_key, key) DO UPDATE SET value = excluded.value`,
            [serverKey, TRASH_KEY, playlistId],
          );
        }
      });
    },
  };
}
