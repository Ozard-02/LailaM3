import type { SettingsRepository, StoredSettings } from '@/core/storage/settingsRepository';

export interface SettingsPersistence {
  load(): Promise<StoredSettings | null>;
  save(value: StoredSettings): Promise<void>;
}

export interface MemorySettingsRepository extends SettingsRepository {
  flush(): Promise<void>;
}

export function createMemorySettingsRepository(
  persistence?: SettingsPersistence,
): MemorySettingsRepository {
  let saved: StoredSettings | null = null;
  let loaded = false;
  let loadPromise: Promise<void> | null = null;
  let writeChain: Promise<void> = Promise.resolve();

  const ensureLoaded = async (): Promise<void> => {
    if (loaded) return;
    if (!loadPromise) {
      loadPromise = (async () => {
        saved = await persistence?.load().catch(() => null) ?? null;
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
    async save(value) {
      await ensureLoaded();
      saved = value;
      if (!persistence) return;
      writeChain = writeChain
        .catch(() => undefined)
        .then(() => persistence.save(value))
        .catch(() => undefined);
    },
  };
}
