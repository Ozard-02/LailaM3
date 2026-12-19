import type {
  CachedExclusions,
  ExclusionsRepository,
} from '@/core/storage/exclusionsRepository';

export function createMemoryExclusionsRepository(): ExclusionsRepository {
  const entries = new Map<string, CachedExclusions>();
  return {
    async load(serverKey) {
      const entry = entries.get(serverKey);
      return entry ? { ids: new Set(entry.ids), at: entry.at } : null;
    },
    async save(serverKey, ids, at) {
      entries.set(serverKey, { ids: new Set(ids), at });
    },
    async clear(serverKey) {
      entries.delete(serverKey);
    },
  };
}
