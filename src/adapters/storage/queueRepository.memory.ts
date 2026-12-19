import type { QueueState } from '@/core/queue/reducer';
import type { PersistedQueue, QueueRepository } from '@/core/storage/queueRepository';

export interface QueuePersistence {
  load(): Promise<PersistedQueue | null>;
  save(value: PersistedQueue): Promise<void>;
}

export interface MemoryQueueRepository extends QueueRepository {
  flush(): Promise<void>;
}

/**
 * Test/web queue store. The SQL repository owns Android; this keeps the same
 * contract over an in-memory state and an optional JSON persistence.
 */
export function createMemoryQueueRepository(
  persistence?: QueuePersistence,
): MemoryQueueRepository {
  let saved: PersistedQueue | null = null;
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

  const persist = (value: PersistedQueue): void => {
    if (!persistence) return;
    writeChain = writeChain
      .catch(() => undefined)
      .then(() => persistence.save(value))
      .catch(() => undefined);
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

    async save(_previous: QueueState, next: QueueState, volume: number) {
      await ensureLoaded();
      saved = { state: next, volume };
      persist(saved);
    },
  };
}
