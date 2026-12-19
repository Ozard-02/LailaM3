import { createMemoryQueueRepository } from '@/adapters/storage/queueRepository.memory';

/** TypeScript/test fallback; Metro resolves the native or web adapter. */
export const queueRepository = createMemoryQueueRepository();
