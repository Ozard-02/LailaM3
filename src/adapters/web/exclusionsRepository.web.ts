import type {
  CachedExclusions,
  ExclusionsRepository,
} from '@/core/storage/exclusionsRepository';
import { appStore } from '@/services/appStorage';

const PREFIX = 'laila.exclusions:';

function key(serverKey: string): string {
  return `${PREFIX}${serverKey}`;
}

function parse(raw: string | null): CachedExclusions | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        ids: new Set(parsed.filter((id): id is string => typeof id === 'string')),
        at: 0,
      };
    }
    if (typeof parsed === 'object' && parsed !== null) {
      const value = parsed as { ids?: unknown; at?: unknown };
      if (Array.isArray(value.ids)) {
        return {
          ids: new Set(value.ids.filter((id): id is string => typeof id === 'string')),
          at: typeof value.at === 'number' ? value.at : 0,
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const exclusionsRepository: ExclusionsRepository = {
  load: async (serverKey) => parse(await appStore.get(key(serverKey))),
  save: async (serverKey, ids, at) => {
    await appStore.set(key(serverKey), JSON.stringify({ ids: [...ids], at }));
  },
  clear: async (serverKey) => {
    await appStore.remove(key(serverKey));
  },
};
