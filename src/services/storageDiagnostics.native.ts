import type { StorageDiagnostics } from '@/core/storage/health';
import { inspectDatabase } from '@/core/storage/health';
import { ensureOfflineDatabase } from '@/adapters/native/offlineRepository.native';
import { logger } from '@/core/utils/logger';

export async function loadStorageDiagnostics(): Promise<StorageDiagnostics | null> {
  try {
    return await inspectDatabase(await ensureOfflineDatabase());
  } catch (error) {
    logger.warn('Could not inspect local storage', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
