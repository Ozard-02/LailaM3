import type { Track } from '@/core/models';
import { emptyQueue, type QueueState, type RepeatMode } from '@/core/queue/reducer';
import type { SqlDatabase } from '@/core/storage/offlineRepository';
import {
  createSqlQueueRepository,
  type PersistedQueue,
  type QueueRepository,
} from '@/core/storage/queueRepository';
import { createMemoryQueueRepository } from '@/adapters/storage/queueRepository.memory';
import { logger } from '@/core/utils/logger';
import { appStore } from '@/services/appStorage';
import { withStorageFallback } from '@/services/storageFallback';
import { ensureOfflineDatabase } from './offlineRepository.native';

const LEGACY_STORE = 'laila.player';
const MIGRATED_KEY = 'json_player_migrated_at';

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

function trackList(value: unknown): Track[] | null {
  if (!Array.isArray(value)) return null;
  const list: Track[] = [];
  for (const item of value) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as Track).id !== 'string' ||
      typeof (item as Track).title !== 'string'
    ) {
      return null;
    }
    list.push(item as Track);
  }
  return list;
}

function parseQueue(value: unknown): { state: QueueState; volume: number } | null {
  if (typeof value !== 'object' || value === null) return null;
  const source = value as Record<string, unknown>;
  const state = (source.queueState ?? source) as Partial<QueueState> | null;
  if (typeof state !== 'object' || state === null) return null;
  const queue = trackList(state.queue);
  const upNext = trackList(state.upNext);
  if (!queue || !upNext) return null;
  const originalQueue =
    state.originalQueue == null ? null : trackList(state.originalQueue);
  if (state.originalQueue != null && !originalQueue) return null;
  const repeat: RepeatMode =
    state.repeat === 'all' || state.repeat === 'one' ? state.repeat : 'off';
  return {
    state: {
      queue,
      index:
        typeof state.index === 'number' && Number.isFinite(state.index)
          ? Math.trunc(state.index)
          : -1,
      upNext,
      originalQueue,
      repeat,
      shuffle: Boolean(state.shuffle),
    },
    volume:
      typeof source.volume === 'number' && Number.isFinite(source.volume)
        ? Math.max(0, Math.min(1, source.volume))
        : 1,
  };
}

async function migrateLegacyPlayer(
  db: SqlDatabase,
  repository: QueueRepository,
): Promise<void> {
  if (await getMeta(db, MIGRATED_KEY)) return;

  let raw: string | null = null;
  try {
    raw = await appStore.get(LEGACY_STORE);
  } catch (error) {
    logger.warn('Could not read legacy player JSON', { error: message(error) });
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
    const value = parseQueue(wrapped);
    if (!value) {
      logger.warn('Legacy player JSON is invalid; keeping it for recovery');
      return;
    }
    await repository.save(emptyQueue, value.state, value.volume);
    await setMeta(db, MIGRATED_KEY, String(Date.now()));
    logger.info('Migrated legacy player JSON to SQLite', {
      tracks: value.state.queue.length,
      upNext: value.state.upNext.length,
    });
  } catch (error) {
    logger.warn('Legacy player migration failed; keeping JSON', {
      error: message(error),
    });
  }
}

function legacyFallback(): QueueRepository {
  logger.warn('Queue SQLite unavailable; using the legacy JSON fallback');
  return createMemoryQueueRepository({
    load: async () => {
      const raw = await appStore.get(LEGACY_STORE).catch(() => null);
      if (!raw) return null;
      try {
        const parsed: unknown = JSON.parse(raw);
        const wrapped =
          typeof parsed === 'object' && parsed !== null && 'state' in parsed
            ? (parsed as { state: unknown }).state
            : parsed;
        return parseQueue(wrapped) as PersistedQueue | null;
      } catch {
        return null;
      }
    },
    save: async (value: PersistedQueue) => {
      await appStore.set(
        LEGACY_STORE,
        JSON.stringify({
          state: { queueState: value.state, volume: value.volume },
          version: 1,
        }),
      );
    },
  });
}

let repositoryPromise: Promise<QueueRepository> | null = null;

async function openRepository(): Promise<QueueRepository> {
  return withStorageFallback({
    open: async () => {
      const db = await ensureOfflineDatabase();
      const repository = createSqlQueueRepository(db);
      await migrateLegacyPlayer(db, repository);
      return repository;
    },
    fallback: legacyFallback,
  });
}

function ensureRepository(): Promise<QueueRepository> {
  if (!repositoryPromise) {
    repositoryPromise = openRepository().catch((error) => {
      repositoryPromise = null;
      throw error;
    });
  }
  return repositoryPromise;
}

export const queueRepository: QueueRepository = {
  load: () => ensureRepository().then((repository) => repository.load()),
  save: (previous, next, volume) =>
    ensureRepository().then((repository) => repository.save(previous, next, volume)),
};
