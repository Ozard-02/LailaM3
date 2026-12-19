import { hasSqliteStorage } from './storageBackend';
import {
  reportStorageRecovery,
  StorageRecoveryRequiredError,
} from './storageRecovery';

export interface StorageFallbackOptions<T> {
  open: () => Promise<T>;
  fallback: () => T;
  /** Injected by tests; production reads the SQLite marker. */
  migrated?: () => Promise<boolean>;
  /** Injected by tests; production reports to the recovery gate. */
  report?: (error: unknown) => void;
}

/**
 * Open a repository, using the legacy JSON fallback only while SQLite has
 * never become authoritative. After the first successful SQLite open, a
 * failure is surfaced as recovery instead of silently reading stale JSON.
 */
export async function withStorageFallback<T>({
  open,
  fallback,
  migrated = hasSqliteStorage,
  report = () => reportStorageRecovery('database'),
}: StorageFallbackOptions<T>): Promise<T> {
  try {
    return await open();
  } catch (error) {
    let useRecovery = false;
    try {
      useRecovery = await migrated();
    } catch {
      useRecovery = false;
    }
    if (useRecovery) {
      report(error);
      throw new StorageRecoveryRequiredError();
    }
    return fallback();
  }
}
