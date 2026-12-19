import { createCoalescedJSONStorage } from '@/adapters/storage/coalesced';
import { createMemoryPinsRepository } from '@/adapters/storage/pinsRepository.memory';
import type { Album, Playlist } from '@/core/models';
import type { PersistedPins } from '@/core/storage/pinsRepository';
import { appStore } from '@/services/appStorage';

const storage = createCoalescedJSONStorage<PersistedPins>(
  {
    getItem: (name) => appStore.get(name),
    setItem: (name, value) => appStore.set(name, value),
    removeItem: (name) => appStore.remove(name),
  },
  {
    changed: (next, previous) =>
      next.albums !== previous.albums ||
      next.playlists !== previous.playlists ||
      next.favourites !== previous.favourites,
  },
);

function list<T>(value: unknown): T[] | null {
  if (!Array.isArray(value)) return null;
  const result: T[] = [];
  for (const item of value) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as { id?: unknown }).id !== 'string'
    ) {
      return null;
    }
    result.push(item as T);
  }
  return result;
}

function parse(value: unknown): PersistedPins | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Partial<PersistedPins>;
  const albums = list<Album>(raw.albums);
  const playlists = list<Playlist>(raw.playlists);
  if (!albums || !playlists) return null;
  return { albums, playlists, favourites: Boolean(raw.favourites) };
}

export const pinsRepository = createMemoryPinsRepository({
  load: async () => {
    const saved = await storage.getItem('laila.pins');
    if (!saved) return null;
    const raw: unknown = saved.state;
    if (typeof raw === 'object' && raw !== null && 'albums' in raw) {
      return parse(raw);
    }
    return parse(raw);
  },
  save: async (value: PersistedPins) => {
    await storage.setItem('laila.pins', { state: value, version: 1 });
  },
});
