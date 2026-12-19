import type { PersistedPins, PinsRepository } from '@/core/storage/pinsRepository';

export interface PinsPersistence {
  load(): Promise<PersistedPins | null>;
  save(value: PersistedPins): Promise<void>;
}

export interface MemoryPinsRepository extends PinsRepository {
  flush(): Promise<void>;
}

export function createMemoryPinsRepository(
  persistence?: PinsPersistence,
): MemoryPinsRepository {
  let saved: PersistedPins | null = null;
  let loaded = false;
  let loadPromise: Promise<void> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const ensureLoaded = async (): Promise<void> => {
    if (loaded) return;
    if (!loadPromise) {
      loadPromise = (async () => {
        const value = await persistence?.load().catch(() => null);
        if (value) saved = value;
        loaded = true;
      })();
    }
    await loadPromise;
  };

  return {
    async flush() {
      await ensureLoaded();
      await writeChain;
    },

    async load() {
      await ensureLoaded();
      return saved;
    },

    async save(_previous, next) {
      await ensureLoaded();
      if (!persistence) {
        saved = next;
        return;
      }
      saved = next;
      writeChain = writeChain
        .catch(() => undefined)
        .then(() => persistence.save(next))
        .catch(() => undefined);
    },
  };
}
