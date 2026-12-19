import type { SqlDatabase } from './sql';

export const CLEAN_SHUTDOWN_KEY = 'last_clean_shutdown';
export const INTEGRITY_STATUS_KEY = 'last_integrity_status';
export const INTEGRITY_CHECKED_AT_KEY = 'last_integrity_check_at';
export const BACKUP_AT_KEY = 'last_backup_at';
export const BACKUP_VERSION_KEY = 'last_backup_version';

export type IntegrityStatus = 'ok' | 'failed';

export interface StorageHealth {
  /** null means the marker is absent (fresh database or pre-M4 install). */
  cleanShutdown: boolean | null;
  integrity: IntegrityStatus | null;
  checkedAt: number | null;
  lastBackupAt: number | null;
  lastBackupVersion: number | null;
}

export interface StorageDiagnostics extends StorageHealth {
  userVersion: number;
  tracks: number;
  downloads: number;
  collections: number;
  covers: number;
  queueItems: number;
  pageSize: number;
  pageCount: number;
  databaseBytes: number;
}

async function getMeta(db: SqlDatabase, key: string): Promise<string | null> {
  try {
    const row = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM meta WHERE key = ?',
      [key],
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

async function setMeta(db: SqlDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function readStorageHealth(db: SqlDatabase): Promise<StorageHealth> {
  const [clean, status, checkedAt, backupAt, backupVersion] = await Promise.all([
    getMeta(db, CLEAN_SHUTDOWN_KEY),
    getMeta(db, INTEGRITY_STATUS_KEY),
    getMeta(db, INTEGRITY_CHECKED_AT_KEY),
    getMeta(db, BACKUP_AT_KEY),
    getMeta(db, BACKUP_VERSION_KEY),
  ]);
  const integrity = status === 'ok' || status === 'failed' ? status : null;
  const timestamp = checkedAt === null ? null : Number(checkedAt);
  const backup = backupAt === null ? null : Number(backupAt);
  const version = backupVersion === null ? null : Number(backupVersion);
  return {
    cleanShutdown: clean === null ? null : clean === '1',
    integrity,
    checkedAt:
      timestamp !== null && Number.isFinite(timestamp) ? timestamp : null,
    lastBackupAt: backup !== null && Number.isFinite(backup) ? backup : null,
    lastBackupVersion:
      version !== null && Number.isFinite(version) ? version : null,
  };
}

/** A dirty marker means the next open must validate the database. */
export async function markDatabaseDirty(db: SqlDatabase): Promise<void> {
  await setMeta(db, CLEAN_SHUTDOWN_KEY, '0');
}

/** Called after a background checkpoint, so a force-stop can skip quick_check. */
export async function markDatabaseClean(db: SqlDatabase): Promise<void> {
  await setMeta(db, CLEAN_SHUTDOWN_KEY, '1');
}

export async function optimizeDatabase(db: SqlDatabase): Promise<void> {
  await db.execAsync('PRAGMA optimize');
}

export async function markDatabaseBackup(
  db: SqlDatabase,
  version: number,
  now = Date.now(),
): Promise<void> {
  await setMeta(db, BACKUP_AT_KEY, String(now));
  await setMeta(db, BACKUP_VERSION_KEY, String(version));
}

/**
 * `quick_check(1)` returns the first error instead of every row; it is the
 * cheap gate used after a process died without a clean-shutdown marker.
 */
export async function runIntegrityCheck(
  db: SqlDatabase,
  now = Date.now(),
): Promise<IntegrityStatus> {
  const row = await db.getFirstAsync<{ quick_check: string }>(
    'PRAGMA quick_check(1)',
  );
  const integrity: IntegrityStatus = row?.quick_check === 'ok' ? 'ok' : 'failed';
  await setMeta(db, INTEGRITY_STATUS_KEY, integrity);
  await setMeta(db, INTEGRITY_CHECKED_AT_KEY, String(now));
  return integrity;
}

function versionRow(value: { user_version?: number } | null): number {
  return value?.user_version ?? 0;
}

function countRow(value: { count?: number } | null): number {
  return value?.count ?? 0;
}

export async function inspectDatabase(db: SqlDatabase): Promise<StorageDiagnostics> {
  const [health, version, pageCount, pageSize] = await Promise.all([
    readStorageHealth(db),
    db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'),
    db.getFirstAsync<{ page_count: number }>('PRAGMA page_count'),
    db.getFirstAsync<{ page_size: number }>('PRAGMA page_size'),
  ]);
  const counts = await db.getAllAsync<{ table_name: string; count: number }>(`
    SELECT 'tracks' AS table_name, COUNT(*) AS count FROM tracks
    UNION ALL SELECT 'downloads', COUNT(*) FROM downloads
    UNION ALL SELECT 'collections', COUNT(*) FROM download_collections
    UNION ALL SELECT 'covers', COUNT(*) FROM download_covers
    UNION ALL SELECT 'queue_items', COUNT(*) FROM queue_items
  `);
  const byTable = new Map(counts.map((row) => [row.table_name, countRow(row)]));
  const pages = pageCount?.page_count ?? 0;
  const size = pageSize?.page_size ?? 0;
  return {
    ...health,
    userVersion: versionRow(version),
    tracks: byTable.get('tracks') ?? 0,
    downloads: byTable.get('downloads') ?? 0,
    collections: byTable.get('collections') ?? 0,
    covers: byTable.get('covers') ?? 0,
    queueItems: byTable.get('queue_items') ?? 0,
    pageSize: size,
    pageCount: pages,
    databaseBytes: pages * size,
  };
}
