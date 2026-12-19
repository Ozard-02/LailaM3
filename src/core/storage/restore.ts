export type StorageBackupKind = 'pre-migration' | 'routine-1' | 'routine-2';

export interface StorageBackupSlot {
  kind: StorageBackupKind;
  uri: string;
}

export interface RestoreFileInfo {
  exists: boolean;
  size: number;
  lastModified: number | null;
}

export interface RestoreFiles {
  info(uri: string): RestoreFileInfo;
  /** Copy and overwrite the destination. */
  copy(from: string, to: string): Promise<void>;
  remove(uri: string): void | Promise<void>;
}

export interface RestoreResult {
  backup: StorageBackupSlot;
  /** The current database copied aside before replacement, when it existed. */
  safetyUri: string | null;
  removedWal: boolean;
  removedShm: boolean;
}

export class NoStorageBackupError extends Error {
  constructor() {
    super('No local database backup is available.');
    this.name = 'NoStorageBackupError';
  }
}

export function storageBackupSlots(databaseUri: string): StorageBackupSlot[] {
  return [
    { kind: 'pre-migration', uri: `${databaseUri}-backup` },
    { kind: 'routine-1', uri: `${databaseUri}-backup-1` },
    { kind: 'routine-2', uri: `${databaseUri}-backup-2` },
  ];
}

/**
 * Pick the newest readable backup. A zero-byte or missing slot is ignored; the
 * pre-migration snapshot stays a candidate even if no routine backup exists.
 */
export function latestStorageBackup(
  databaseUri: string,
  files: Pick<RestoreFiles, 'info'>,
): StorageBackupSlot | null {
  let best: StorageBackupSlot | null = null;
  let bestTime = -1;

  for (const slot of storageBackupSlots(databaseUri)) {
    const info = files.info(slot.uri);
    if (!info.exists || info.size <= 0) continue;
    const modified = info.lastModified ?? 0;
    // `>=` lets a routine slot win a tie with the older pre-migration file.
    if (modified >= bestTime) {
      best = slot;
      bestTime = modified;
    }
  }

  return best;
}

/**
 * Replace the current database with the newest backup. The caller must close
 * the SQLite connection first; this helper only touches files.
 *
 * Order matters: stale WAL/SHM files belong to the old database and must be
 * removed before the backup is copied over it. The old database is copied to
 * `-before-restore` first, so a failed restore still leaves a copy.
 */
export async function restoreLatestBackup(
  databaseUri: string,
  files: RestoreFiles,
): Promise<RestoreResult> {
  const backup = latestStorageBackup(databaseUri, files);
  if (!backup) throw new NoStorageBackupError();

  const database = files.info(databaseUri);
  const safetyUri = `${databaseUri}-before-restore`;
  if (database.exists && database.size > 0) {
    await files.copy(databaseUri, safetyUri);
  }

  const walUri = `${databaseUri}-wal`;
  const shmUri = `${databaseUri}-shm`;
  const removedWal = files.info(walUri).exists;
  const removedShm = files.info(shmUri).exists;

  if (removedWal) await files.remove(walUri);
  if (removedShm) await files.remove(shmUri);

  await files.copy(backup.uri, databaseUri);

  return {
    backup,
    safetyUri: database.exists && database.size > 0 ? safetyUri : null,
    removedWal,
    removedShm,
  };
}

export interface ResetResult {
  removedDatabase: boolean;
  removedWal: boolean;
  removedShm: boolean;
}

/**
 * Delete the failed database so the next open can build a fresh schema and
 * recover downloads from manifests/files. Backups and audio files are left
 * untouched; queue, pins and settings necessarily start empty.
 */
export async function resetLocalDatabase(
  databaseUri: string,
  files: Pick<RestoreFiles, 'info' | 'remove'>,
): Promise<ResetResult> {
  const walUri = `${databaseUri}-wal`;
  const shmUri = `${databaseUri}-shm`;
  const removedDatabase = files.info(databaseUri).exists;
  const removedWal = files.info(walUri).exists;
  const removedShm = files.info(shmUri).exists;

  if (removedDatabase) await files.remove(databaseUri);
  if (removedWal) await files.remove(walUri);
  if (removedShm) await files.remove(shmUri);

  return { removedDatabase, removedWal, removedShm };
}
