import { appStore } from './appStorage';

const BACKEND_KEY = 'laila.storage.backend';
/** FileKVStore validates JSON, so the marker must be a JSON string. */
const BACKEND_VALUE = JSON.stringify('sqlite');

let cached: boolean | null = null;

/**
 * True once SQLite has opened successfully at least once. From that point on
 * an open failure is data loss, not a reason to read the legacy JSON again.
 */
export async function hasSqliteStorage(): Promise<boolean> {
  if (cached !== null) return cached;
  const value = await appStore.get(BACKEND_KEY).catch(() => null);
  if (value === null) {
    cached = false;
    return cached;
  }
  try {
    cached = JSON.parse(value) === 'sqlite';
  } catch {
    // Older builds wrote the raw string; accept it where the store returns it.
    cached = value === 'sqlite';
  }
  return cached;
}

/** Mark SQLite authoritative. Best effort: the caller keeps working on failure. */
export async function markSqliteStorage(): Promise<void> {
  cached = true;
  await appStore.set(BACKEND_KEY, BACKEND_VALUE).catch(() => undefined);
}

/** Test and rollback helper. */
export function resetSqliteStorageMarker(): void {
  cached = null;
}
