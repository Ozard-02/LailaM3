import { File } from 'expo-file-system';
import {
  defaultDatabaseDirectory,
  openDatabaseAsync,
  type SQLiteBindValue,
  type SQLiteDatabase,
} from 'expo-sqlite';
import { AppState, type AppStateStatus } from 'react-native';
import { parseOfflinePersisted } from '@/core/offline/schema';
import type { OfflinePersisted } from '@/core/offline';
import { createMemoryOfflineRepository } from '@/adapters/storage/offlineRepository.memory';
import type { OfflineRepository } from '@/core/offline/repository';
import { createRoutineBackup } from '@/core/storage/backup';
import {
  createSqlOfflineRepository,
  prepareOfflineSchema,
  readSchemaVersion,
  type SqlDatabase,
} from '@/core/storage/offlineRepository';
import { OFFLINE_SCHEMA_VERSION } from '@/core/storage/offlineSchema';
import { logger } from '@/core/utils/logger';
import {
  markDatabaseClean,
  markDatabaseDirty,
  optimizeDatabase,
} from '@/core/storage/health';
import { appStore } from '@/services/appStorage';
import { hasSqliteStorage, markSqliteStorage } from '@/services/storageBackend';
import { withStorageFallback } from '@/services/storageFallback';
import {
  reportStorageRecovery,
  StorageRecoveryRequiredError,
} from '@/services/storageRecovery';

const DB_NAME = 'laila.db';

let lastDatabaseUri: string | null = null;
let databaseHandle: SQLiteDatabase | null = null;
let closingDatabase: Promise<void> | null = null;
const LEGACY_STORE = 'laila.offline';
const MIGRATED_KEY = 'json_offline_migrated_at';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wrap(db: SQLiteDatabase): SqlDatabase {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: (sql, params) =>
      db.runAsync(sql, ...((params ?? []) as SQLiteBindValue[])).then(() => undefined),
    getAllAsync: <T>(sql: string, params?: readonly SQLiteBindValue[]) =>
      db.getAllAsync<T>(sql, ...((params ?? []) as SQLiteBindValue[])),
    getFirstAsync: <T>(sql: string, params?: readonly SQLiteBindValue[]) =>
      db.getFirstAsync<T>(sql, ...((params ?? []) as SQLiteBindValue[])),
    withTransactionAsync: (fn) => db.withTransactionAsync(fn),
  };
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

/**
 * M1 data lives in the same DB already. This only runs for an install that
 * upgraded from the JSON-only build; the legacy file is kept for rollback.
 */
async function migrateLegacyJson(
  db: SqlDatabase,
  repository: OfflineRepository,
): Promise<void> {
  if (await getMeta(db, MIGRATED_KEY)) return;

  let raw: string | null = null;
  try {
    raw = await appStore.get(LEGACY_STORE);
  } catch (error) {
    logger.warn('Could not read legacy offline JSON', { error: message(error) });
    return;
  }
  if (!raw) {
    await setMeta(db, MIGRATED_KEY, String(Date.now()));
    return;
  }

  try {
    const parsed = parseOfflinePersisted(JSON.parse(raw));
    if (!parsed) {
      logger.warn('Legacy offline JSON is invalid; keeping it for recovery');
      return;
    }
    const tracks = Object.values(parsed.index.tracks);
    const collections = Object.values(parsed.index.collections);
    const covers = Object.entries(parsed.index.covers);

    await repository.putDownloads(tracks);
    for (const collection of collections) {
      await repository.putCollection(collection);
    }
    for (const [coverArt, cover] of covers) {
      await repository.putCover(coverArt, cover);
    }
    await repository.setMode(parsed.offlineMode);
    await setMeta(db, MIGRATED_KEY, String(Date.now()));
    logger.info('Migrated legacy offline JSON to SQLite', {
      tracks: tracks.length,
      collections: collections.length,
      covers: covers.length,
    });
  } catch (error) {
    logger.warn('Legacy offline migration failed; keeping JSON', {
      error: message(error),
    });
  }
}

function legacyFallback(): OfflineRepository {
  logger.warn('Offline SQLite unavailable; using the legacy JSON fallback');
  return createMemoryOfflineRepository({
    load: async () => {
      const raw = await appStore.get(LEGACY_STORE).catch(() => null);
      if (!raw) return null;
      try {
        return parseOfflinePersisted(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    save: async (value: OfflinePersisted) => {
      await appStore.set(
        LEGACY_STORE,
        JSON.stringify({ state: value, version: 1 }),
      );
    },
  });
}

let databasePromise: Promise<SqlDatabase> | null = null;
let repositoryPromise: Promise<OfflineRepository> | null = null;
let healthLifecycleBound = false;
let healthChain: Promise<void> = Promise.resolve();

function queueHealth(work: () => Promise<void>): void {
  healthChain = healthChain
    .catch(() => undefined)
    .then(work)
    .catch((error) => {
      logger.warn('SQLite health checkpoint failed', { error: message(error) });
    });
}

function backupFiles() {
  return {
    exists: (uri: string) => new File(uri).exists,
    remove: (uri: string) => {
      const file = new File(uri);
      if (file.exists) file.delete();
    },
  };
}

async function runRoutineBackup(sql: SqlDatabase, databaseUri: string): Promise<void> {
  try {
    const created = await createRoutineBackup(sql, databaseUri, backupFiles());
    if (created) logger.info('Routine SQLite backup created');
  } catch (error) {
    logger.warn('Routine SQLite backup skipped', { error: message(error) });
  }
}

let routineBackupTimer: ReturnType<typeof setTimeout> | null = null;

/** Let the first screen paint before a large VACUUM INTO on a new launch. */
function scheduleRoutineBackup(sql: SqlDatabase, databaseUri: string): void {
  if (routineBackupTimer) return;
  routineBackupTimer = setTimeout(() => {
    routineBackupTimer = null;
    queueHealth(() => runRoutineBackup(sql, databaseUri));
  }, 15_000);
}

/**
 * A clean marker lets the next launch skip quick_check only when the process
 * reached the background. Returning to the foreground marks the session dirty
 * again, so an active-session kill is still validated on the next start.
 */
function bindHealthLifecycle(sql: SqlDatabase, databaseUri: string): void {
  if (healthLifecycleBound) return;
  healthLifecycleBound = true;
  AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state === 'active') {
      queueHealth(() => markDatabaseDirty(sql));
      return;
    }
    queueHealth(async () => {
      // A background moment is the safest time for a weekly snapshot: no
      // screen is waiting on the database and the app is already yielding.
      await runRoutineBackup(sql, databaseUri);
      await optimizeDatabase(sql);
      await markDatabaseClean(sql);
    });
  });
}

function databasePath(uri: string): string {
  return uri.startsWith('file://')
    ? decodeURIComponent(uri.slice('file://'.length))
    : uri;
}

async function openDatabase(): Promise<SqlDatabase> {
  const db = await openDatabaseAsync(DB_NAME);
  lastDatabaseUri = db.databasePath;
  databaseHandle = db;
  try {
    const sql = wrap(db);
    const version = await readSchemaVersion(sql);
    const backupUri = `${db.databasePath}-backup`;
    await prepareOfflineSchema(sql, {
      backup:
        version > 0 && version < OFFLINE_SCHEMA_VERSION
          ? {
              path: `${databasePath(db.databasePath)}-backup`,
              remove: async () => {
                const file = new File(backupUri);
                if (file.exists) file.delete();
              },
            }
          : undefined,
    });
    const databaseUri = fileUri(db.databasePath);
    bindHealthLifecycle(sql, databaseUri);
    scheduleRoutineBackup(sql, databaseUri);
    await markSqliteStorage();
    return sql;
  } catch (error) {
    databaseHandle = null;
    await db.closeAsync().catch(() => undefined);
    throw error;
  }
}

/** `expo-sqlite` returns a plain path; `expo-file-system` needs a file URI. */
function fileUri(path: string): string {
  if (path.startsWith('file://')) return path;
  return `file://${path.startsWith('/') ? '' : '/'}${path}`;
}

/** The database file URI, even when opening it failed and the connection is gone. */
export function offlineDatabaseUri(): string {
  if (lastDatabaseUri) return fileUri(lastDatabaseUri);
  const directory =
    typeof defaultDatabaseDirectory === 'string' ? defaultDatabaseDirectory : '';
  if (!directory) throw new Error('Local database path is unavailable.');
  return fileUri(`${directory.replace(/\/+$/, '')}/${DB_NAME}`);
}

/** Shared `laila.db` connection used by the offline and queue repositories. */
export function ensureOfflineDatabase(): Promise<SqlDatabase> {
  if (closingDatabase) {
    return Promise.reject(new StorageRecoveryRequiredError());
  }
  if (!databasePromise) {
    databasePromise = openDatabase().catch(async (error) => {
      databasePromise = null;
      logger.error('Offline SQLite open failed', { error: message(error) });
      if (await hasSqliteStorage().catch(() => false)) {
        reportStorageRecovery('open');
        throw new StorageRecoveryRequiredError();
      }
      throw error;
    });
  }
  return databasePromise;
}

async function openRepository(): Promise<OfflineRepository> {
  return withStorageFallback({
    open: async () => {
      const db = await ensureOfflineDatabase();
      const repository = createSqlOfflineRepository(db);
      await migrateLegacyJson(db, repository);
      return repository;
    },
    fallback: legacyFallback,
  });
}

function ensureRepository(): Promise<OfflineRepository> {
  if (!repositoryPromise) {
    repositoryPromise = openRepository().catch((error) => {
      repositoryPromise = null;
      throw error;
    });
  }
  return repositoryPromise;
}

/**
 * Close the shared connection before replacing the database file. Other
 * repository modules keep a reference to it, but a restore always reloads the
 * app immediately afterwards.
 */
export async function closeOfflineDatabase(): Promise<void> {
  if (closingDatabase) return closingDatabase;

  const closing = (async () => {
    const pending = databasePromise;
    databasePromise = null;
    repositoryPromise = null;
    if (!pending) return;

    try {
      await pending;
    } catch {
      // A database that failed to open has no usable connection to close.
      return;
    }

    const db = databaseHandle;
    databaseHandle = null;
    if (db) await db.closeAsync().catch(() => undefined);
  })();

  closingDatabase = closing;
  try {
    await closing;
  } finally {
    if (closingDatabase === closing) closingDatabase = null;
  }
}

/**
 * Every call awaits the same idempotent open promise, so an early hydrating
 * store cannot race an unopened database.
 */
export const offlineRepository: OfflineRepository = new Proxy({} as OfflineRepository, {
  get(_target, property: string | symbol) {
    return (...args: unknown[]) => {
      return ensureRepository().then((repository) => {
        const method = repository[property as keyof OfflineRepository];
        if (typeof method !== 'function') {
          throw new Error(`Unknown offline repository method: ${String(property)}`);
        }
        return (method as (...values: unknown[]) => unknown)(...args);
      });
    };
  },
});
