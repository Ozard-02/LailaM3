import { createCoalescedJSONStorage } from '@/adapters/storage/coalesced';
import { createMemorySettingsRepository } from '@/adapters/storage/settingsRepository.memory';
import type { StoredSettings } from '@/core/storage/settingsRepository';
import { appStore } from '@/services/appStorage';

const storage = createCoalescedJSONStorage<StoredSettings>(
  {
    getItem: (name) => appStore.get(name),
    setItem: (name, value) => appStore.set(name, value),
    removeItem: (name) => appStore.remove(name),
  },
  { delayMs: 250 },
);

export const settingsRepository = createMemorySettingsRepository({
  load: async () => (await storage.getItem('laila.settings'))?.state ?? null,
  save: async (value) => {
    await storage.setItem('laila.settings', { state: value, version: 0 });
  },
});
