import { createMemoryOfflineRepository } from '@/adapters/storage/offlineRepository.memory';

/**
 * TypeScript/test fallback. Metro resolves the native SQLite or web JSON
 * adapter at runtime; unit tests run against the in-memory contract.
 */
export const offlineRepository = createMemoryOfflineRepository();
