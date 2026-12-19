import type { Album, Playlist } from '../models';
import { placeholders, type SqlDatabase } from './sql';

export interface PersistedPins {
  albums: Album[];
  playlists: Playlist[];
  favourites: boolean;
}

export interface PinsRepository {
  load(): Promise<PersistedPins | null>;
  save(previous: PersistedPins, next: PersistedPins): Promise<void>;
}

type PinKind = 'album' | 'playlist';

const FAVOURITES_KEY = 'favourites';
const BATCH = 100;

function snapshot(value: object): string {
  return JSON.stringify({ ...value, songs: undefined });
}

function parseSnapshot(value: string, kind: PinKind): Album | Playlist | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as { id?: unknown }).id !== 'string' ||
      typeof (parsed as { name?: unknown }).name !== 'string'
    ) {
      return null;
    }
    return parsed as Album | Playlist;
  } catch {
    return null;
  }
}

function changes<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
): { removed: string[]; upserts: T[] } {
  const previous = new Map(before.map((item) => [item.id, item]));
  const next = new Map(after.map((item) => [item.id, item]));
  const removed = before
    .filter((item) => !next.has(item.id))
    .map((item) => item.id);
  const upserts = after.filter((item) => {
    const old = previous.get(item.id);
    return !old || snapshot(old) !== snapshot(item);
  });
  return { removed, upserts };
}

export function createSqlPinsRepository(db: SqlDatabase): PinsRepository {
  return {
    async load() {
      const rows = await db.getAllAsync<{
        kind: PinKind;
        item_id: string;
        snapshot_json: string;
      }>(
        `SELECT kind, item_id, snapshot_json FROM pins
          ORDER BY created_at DESC, item_id`,
      );
      const albums: Album[] = [];
      const playlists: Playlist[] = [];
      for (const row of rows) {
        const item = parseSnapshot(row.snapshot_json, row.kind);
        if (!item) continue;
        if (row.kind === 'album') albums.push(item as Album);
        else playlists.push(item as Playlist);
      }

      const favourite = await db.getFirstAsync<{ value: string | null }>(
        'SELECT value FROM preferences WHERE key = ?',
        [FAVOURITES_KEY],
      );
      if (rows.length === 0 && !favourite) return null;
      return {
        albums,
        playlists,
        favourites: favourite?.value === '1',
      };
    },

    async save(previous, next) {
      const albumChanges = changes(previous.albums, next.albums);
      const playlistChanges = changes(previous.playlists, next.playlists);

      await db.withTransactionAsync(async () => {
        for (const [kind, change] of [
          ['album', albumChanges],
          ['playlist', playlistChanges],
        ] as const) {
          for (const itemId of change.removed) {
            await db.runAsync(
              'DELETE FROM pins WHERE kind = ? AND item_id = ?',
              [kind, itemId],
            );
          }
          for (let start = 0; start < change.upserts.length; start += BATCH) {
            const batch = change.upserts.slice(start, start + BATCH);
            const values = batch.flatMap((item) => [
              kind,
              item.id,
              null,
              snapshot(item),
              Date.now(),
            ]);
            await db.runAsync(
              `INSERT INTO pins
                (kind, item_id, server_key, snapshot_json, created_at)
               VALUES ${placeholders(5, batch.length)}
               ON CONFLICT(kind, item_id) DO UPDATE SET
                 snapshot_json = excluded.snapshot_json`,
              values,
            );
          }
        }

        if (previous.favourites !== next.favourites) {
          await db.runAsync(
            `INSERT INTO preferences (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at`,
            [FAVOURITES_KEY, next.favourites ? '1' : '0', Date.now()],
          );
        }
      });
    },
  };
}

export function emptyPins(): PersistedPins {
  return { albums: [], playlists: [], favourites: false };
}

export function samePinSet(previous: PersistedPins, next: PersistedPins): boolean {
  return (
    previous.albums === next.albums &&
    previous.playlists === next.playlists &&
    previous.favourites === next.favourites
  );
}
