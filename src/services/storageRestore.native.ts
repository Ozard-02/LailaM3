import { File } from 'expo-file-system';
import { closeOfflineDatabase, offlineDatabaseUri } from '@/adapters/native/offlineRepository.native';
import { logger } from '@/core/utils/logger';
import {
  latestStorageBackup,
  NoStorageBackupError,
  resetLocalDatabase,
  restoreLatestBackup,
  type ResetResult,
  type RestoreResult,
} from '@/core/storage/restore';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const files = {
  info: (uri: string) => {
    try {
      const file = new File(uri);
      // Reading size/lastModified on a missing file can throw; callers only
      // need the existence flag for absent slots.
      if (!file.exists) {
        return { exists: false, size: 0, lastModified: null };
      }
      return {
        exists: true,
        size: file.size,
        lastModified: file.lastModified,
      };
    } catch {
      return { exists: false, size: 0, lastModified: null };
    }
  },
  copy: async (from: string, to: string) => {
    await new File(from).copy(new File(to), { overwrite: true });
  },
  remove: (uri: string) => {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
};

/**
 * Replace the failed database with the newest backup. The caller reloads the
 * app afterwards. The current database is copied to `-before-restore` first.
 */
export async function restoreLatestStorageBackup(): Promise<RestoreResult> {
  try {
    const databaseUri = offlineDatabaseUri();
    if (!latestStorageBackup(databaseUri, files)) {
      throw new NoStorageBackupError();
    }

    await closeOfflineDatabase();
    return await restoreLatestBackup(databaseUri, files);
  } catch (error) {
    logger.warn('Storage restore failed', { error: message(error) });
    throw error;
  }
}

/**
 * Delete the failed database and let the next launch rebuild its schema and
 * recover downloads from manifests/files. Backups and audio stay on disk.
 */
export async function resetLocalStorageDatabase(): Promise<ResetResult> {
  const databaseUri = offlineDatabaseUri();
  await closeOfflineDatabase();
  return resetLocalDatabase(databaseUri, files);
}
