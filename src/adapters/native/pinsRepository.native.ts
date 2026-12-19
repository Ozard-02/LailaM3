import type { Album, Playlist } from '@/core/models';
import type { SqlDatabase } from '@/core/storage/sql';
import {
  createSqlPinsRepository,
  emptyPins,
  type PersistedPins,
  type PinsRepository,
} from '@/core/storage/pinsRepository';
import { createMemoryPinsRepository } from '@/adapters/storage/pinsRepository.memory';
import { logger } from '@/core/utils/logger';
import { appStore } from '@/services/appStorage';
import { withStorageFallback } from '@/services/storageFallback';
import { ensureOfflineDatabase } from './offlineRepository.native';

const LEGACY_STORE = 'laila.pins';
const MIGRATED_KEY = 'json_pins_migrated_at';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function getMeta(db: SqlDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM meta WHERE key = ?',
    [key],
  );
  return row?.value ?? null;
}

async function setMeta(db: SqlDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

function parsePins(value: unknown): PersistedPins | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Partial<PersistedPins>;
  if (!Array.isArray(raw.albums) || !Array.isArray(raw.playlists)) return null;
  const albums = raw.albums.filter(
    (item): item is Album =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Album).id === 'string',
  );
  const playlists = raw.playlists.filter(
    (item): item is Playlist =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Playlist).id === 'string',
  );
  return { albums, playlists, favourites: Boolean(raw.favourites) };
}

async function migrateLegacyPins(
  db: SqlDatabase,
  repository: PinsRepository,
): Promise<void> {
  if (await getMeta(db, MIGRATED_KEY)) return;

  let raw: string | null = null;
  try {
    raw = await appStore.get(LEGACY_STORE);
  } catch (error) {
    logger.warn('Could not read legacy pins JSON', { error: message(error) });
    return;
  }
  if (!raw) {
    await setMeta(db, MIGRATED_KEY, String(Date.now()));
    return;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    const wrapped =
      typeof parsed === 'object' && parsed !== null && 'state' in parsed
        ? (parsed as { state: unknown }).state
        : parsed;
    const value = parsePins(wrapped);
    if (!value) {
      logger.warn('Legacy pins JSON is invalid; keeping it for recovery');
      return;
    }
    await repository.save(emptyPins(), value);
    await setMeta(db, MIGRATED_KEY, String(Date.now()));
    logger.info('Migrated legacy pins JSON to SQLite', {
      albums: value.albums.length,
      playlists: value.playlists.length,
    });
  } catch (error) {
    logger.warn('Legacy pins migration failed; keeping JSON', {
      error: message(error),
    });
  }
}

function legacyFallback(): PinsRepository {
  logger.warn('Pins SQLite unavailable; using the legacy JSON fallback');
  return createMemoryPinsRepository({
    load: async () => {
      const raw = await appStore.get(LEGACY_STORE).catch(() => null);
      if (!raw) return null;
      try {
        const parsed: unknown = JSON.parse(raw);
        const wrapped =
          typeof parsed === 'object' && parsed !== null && 'state' in parsed
            ? (parsed as { state: unknown }).state
            : parsed;
        return parsePins(wrapped);
      } catch {
        return null;
      }
    },
    save: async (value: PersistedPins) => {
      await appStore.set(LEGACY_STORE, JSON.stringify({ state: value, version: 1 }));
    },
  });
}

let repositoryPromise: Promise<PinsRepository> | null = null;

async function openRepository(): Promise<PinsRepository> {
  return withStorageFallback({
    open: async () => {
      const db = await ensureOfflineDatabase();
      const repository = createSqlPinsRepository(db);
      await migrateLegacyPins(db, repository);
      return repository;
    },
    fallback: legacyFallback,
  });
}

function ensureRepository(): Promise<PinsRepository> {
  if (!repositoryPromise) {
    repositoryPromise = openRepository().catch((error) => {
      repositoryPromise = null;
      throw error;
    });
  }
  return repositoryPromise;
}

export const pinsRepository: PinsRepository = {
  load: () => ensureRepository().then((repository) => repository.load()),
  save: (previous, next) =>
    ensureRepository().then((repository) => repository.save(previous, next)),
};
