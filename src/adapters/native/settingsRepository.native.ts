import type { SqlDatabase } from '@/core/storage/sql';
import {
  createSqlSettingsRepository,
  type SettingsRepository,
  type StoredSettings,
} from '@/core/storage/settingsRepository';
import { createMemorySettingsRepository } from '@/adapters/storage/settingsRepository.memory';
import { logger } from '@/core/utils/logger';
import { appStore } from '@/services/appStorage';
import { withStorageFallback } from '@/services/storageFallback';
import { ensureOfflineDatabase } from './offlineRepository.native';

const LEGACY_STORE = 'laila.settings';
const MIGRATED_KEY = 'json_settings_migrated_at';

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

function parseSettings(value: unknown): StoredSettings | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as StoredSettings)
    : null;
}

async function migrateLegacySettings(
  db: SqlDatabase,
  repository: SettingsRepository,
): Promise<void> {
  if (await getMeta(db, MIGRATED_KEY)) return;
  let raw: string | null = null;
  try {
    raw = await appStore.get(LEGACY_STORE);
  } catch (error) {
    logger.warn('Could not read legacy settings JSON', { error: message(error) });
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
    const value = parseSettings(wrapped);
    if (!value) {
      logger.warn('Legacy settings JSON is invalid; keeping it for recovery');
      return;
    }
    await repository.save(value);
    await setMeta(db, MIGRATED_KEY, String(Date.now()));
    logger.info('Migrated legacy settings JSON to SQLite');
  } catch (error) {
    logger.warn('Legacy settings migration failed; keeping JSON', {
      error: message(error),
    });
  }
}

function legacyFallback(): SettingsRepository {
  logger.warn('Settings SQLite unavailable; using the legacy JSON fallback');
  return createMemorySettingsRepository({
    load: async () => {
      const raw = await appStore.get(LEGACY_STORE).catch(() => null);
      if (!raw) return null;
      try {
        const parsed: unknown = JSON.parse(raw);
        const wrapped =
          typeof parsed === 'object' && parsed !== null && 'state' in parsed
            ? (parsed as { state: unknown }).state
            : parsed;
        return parseSettings(wrapped);
      } catch {
        return null;
      }
    },
    save: async (value) => {
      await appStore.set(LEGACY_STORE, JSON.stringify({ state: value, version: 0 }));
    },
  });
}

let repositoryPromise: Promise<SettingsRepository> | null = null;

async function openRepository(): Promise<SettingsRepository> {
  return withStorageFallback({
    open: async () => {
      const db = await ensureOfflineDatabase();
      const repository = createSqlSettingsRepository(db);
      await migrateLegacySettings(db, repository);
      return repository;
    },
    fallback: legacyFallback,
  });
}

function ensureRepository(): Promise<SettingsRepository> {
  if (!repositoryPromise) {
    repositoryPromise = openRepository().catch((error) => {
      repositoryPromise = null;
      throw error;
    });
  }
  return repositoryPromise;
}

export const settingsRepository: SettingsRepository = {
  load: () => ensureRepository().then((repository) => repository.load()),
  save: (value) => ensureRepository().then((repository) => repository.save(value)),
};
