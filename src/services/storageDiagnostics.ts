import type { StorageDiagnostics } from '@/core/storage/health';

/** TypeScript/test fallback; Metro resolves the native or web adapter. */
export async function loadStorageDiagnostics(): Promise<StorageDiagnostics | null> {
  return null;
}
