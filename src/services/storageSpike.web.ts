import type { StorageSpikeResult } from './storageSpike.types';

/**
 * The M0 storage benchmark uses expo-sqlite's native module. Web has no local
 * offline downloads, so this platform stub keeps the route harmless.
 */
export async function runStorageSpike(
  _rows: number,
  _onProgress?: (phase: string) => void,
): Promise<StorageSpikeResult> {
  throw new Error('The storage spike runs on Android only.');
}
