import { createMemoryExclusionsRepository } from '@/adapters/storage/exclusionsRepository.memory';

/** TypeScript/test fallback; Metro resolves the native or web adapter. */
export const exclusionsRepository = createMemoryExclusionsRepository();
