import type { SqlDatabase } from '@/core/storage/sql';
import {
  createSqlExclusionsRepository,
  type CachedExclusions,
  type ExclusionsRepository,
} from '@/core/storage/exclusionsRepository';
import { logger } from '@/core/utils/logger';
import { appStore } from '@/services/appStorage';
import { hasSqliteStorage } from '@/services/storageBackend';
import {
  reportStorageRecovery,
  StorageRecoveryRequiredError,
} from '@/services/storageRecovery';
import { ensureOfflineDatabase } from './offlineRepository.native';

const PREFIX = 'laila.exclusions:';

function key(serverKey: string): string {
  return `${PREFIX}${serverKey}`;
}

function parse(raw: string | null): CachedExclusions | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        ids: new Set(parsed.filter((id): id is string => typeof id === 'string')),
        at: 0,
      };
    }
    if (typeof parsed === 'object' && parsed !== null) {
      const value = parsed as { ids?: unknown; at?: unknown };
      if (Array.isArray(value.ids)) {
        return {
          ids: new Set(value.ids.filter((id): id is string => typeof id === 'string')),
          at: typeof value.at === 'number' ? value.at : 0,
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function load(
  db: SqlDatabase,
  repository: ExclusionsRepository,
  serverKey: string,
): Promise<CachedExclusions | null> {
  const stored = await repository.load(serverKey);
  if (stored) return stored;

  const raw = await appStore.get(key(serverKey)).catch(() => null);
  const legacy = parse(raw);
  if (!legacy) return null;
  try {
    await repository.save(serverKey, legacy.ids, legacy.at);
  } catch (error) {
    logger.warn('Could not migrate exclusion cache', { error });
  }
  return legacy;
}

let repositoryPromise: Promise<ExclusionsRepository> | null = null;

async function openRepository(): Promise<ExclusionsRepository> {
  try {
    const db = await ensureOfflineDatabase();
    const sql = createSqlExclusionsRepository(db);
    return {
      load: (serverKey) => load(db, sql, serverKey),
      save: (serverKey, ids, at) => sql.save(serverKey, ids, at),
      clear: async (serverKey) => {
        await sql.clear(serverKey);
        await appStore.remove(key(serverKey)).catch(() => undefined);
      },
    };
  } catch (error) {
    if (await hasSqliteStorage().catch(() => false)) {
      reportStorageRecovery('exclusions');
      throw new StorageRecoveryRequiredError();
    }
    throw error;
  }
}

function ensureRepository(): Promise<ExclusionsRepository> {
  if (!repositoryPromise) {
    repositoryPromise = openRepository().catch((error) => {
      repositoryPromise = null;
      throw error;
    });
  }
  return repositoryPromise;
}

export const exclusionsRepository: ExclusionsRepository = {
  load: (serverKey) => ensureRepository().then((repo) => repo.load(serverKey)),
  save: (serverKey, ids, at) =>
    ensureRepository().then((repo) => repo.save(serverKey, ids, at)),
  clear: (serverKey) => ensureRepository().then((repo) => repo.clear(serverKey)),
};
