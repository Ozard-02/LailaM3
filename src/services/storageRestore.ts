import type { ResetResult, RestoreResult } from '@/core/storage/restore';

export class StorageRestoreUnavailableError extends Error {
  constructor() {
    super('Backup restore is available on Android only.');
    this.name = 'StorageRestoreUnavailableError';
  }
}

export async function restoreLatestStorageBackup(): Promise<RestoreResult> {
  throw new StorageRestoreUnavailableError();
}

export async function resetLocalStorageDatabase(): Promise<ResetResult> {
  throw new StorageRestoreUnavailableError();
}
