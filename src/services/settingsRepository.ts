import { createMemorySettingsRepository } from '@/adapters/storage/settingsRepository.memory';

/** TypeScript/test fallback; Metro resolves the native or web adapter. */
export const settingsRepository = createMemorySettingsRepository();
