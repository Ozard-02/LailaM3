import { createCoalescedJSONStorage } from '@/adapters/storage/coalesced';
import { createMemoryOfflineRepository } from '@/adapters/storage/offlineRepository.memory';
import type { OfflinePersisted } from '@/core/offline';
import { appStore } from '@/services/appStorage';

/**
 * Web has no SQLite: the existing coalesced JSON index remains the source of
 * truth and the repository contract runs over it. No SQLite WASM ships.
 */
const storage = createCoalescedJSONStorage<OfflinePersisted>(
  {
    getItem: (name) => appStore.get(name),
    setItem: (name, value) => appStore.set(name, value),
    removeItem: (name) => appStore.remove(name),
  },
  {
    delayMs: 1_000,
    changed: (next, previous) => next.index !== previous.index || next.offlineMode !== previous.offlineMode,
  },
);

export const offlineRepository = createMemoryOfflineRepository({
  load: async () => (await storage.getItem('laila.offline'))?.state ?? null,
  save: async (value) => {
    await storage.setItem('laila.offline', { state: value, version: 1 });
  },
});
