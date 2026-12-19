import { createMemoryPinsRepository } from '@/adapters/storage/pinsRepository.memory';

/** TypeScript/test fallback; Metro resolves the native or web adapter. */
export const pinsRepository = createMemoryPinsRepository();
