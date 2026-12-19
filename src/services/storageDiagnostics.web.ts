import type { StorageDiagnostics } from '@/core/storage/health';

/** Web keeps JSON/localStorage state; the SQLite diagnostics are native-only. */
export async function loadStorageDiagnostics(): Promise<StorageDiagnostics | null> {
  return null;
}
