import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasSqliteStorage,
  markSqliteStorage,
  resetSqliteStorageMarker,
} from '@/services/storageBackend';
import { withStorageFallback } from '@/services/storageFallback';
import {
  isStorageRecoveryRequired,
  resetStorageRecovery,
} from '@/services/storageRecovery';

const { values } = vi.hoisted(() => ({ values: new Map<string, string>() }));

vi.mock('@/services/appStorage', () => ({
  appStore: {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => {
      values.set(key, value);
    },
    remove: async (key: string) => {
      values.delete(key);
    },
  },
}));


describe('SQLite storage marker', () => {
  beforeEach(() => {
    values.clear();
    resetSqliteStorageMarker();
    resetStorageRecovery();
  });

  it('is false until SQLite has opened, then stays authoritative', async () => {
    expect(await hasSqliteStorage()).toBe(false);

    await markSqliteStorage();
    expect(await hasSqliteStorage()).toBe(true);
    expect(values.get('laila.storage.backend')).toBe('"sqlite"');

    resetSqliteStorageMarker();
    expect(await hasSqliteStorage()).toBe(true);
  });

  it('reads an existing marker after a restart', async () => {
    values.set('laila.storage.backend', '"sqlite"');
    resetSqliteStorageMarker();

    expect(await hasSqliteStorage()).toBe(true);
  });

  it('accepts the legacy raw marker', async () => {
    values.set('laila.storage.backend', 'sqlite');
    resetSqliteStorageMarker();

    expect(await hasSqliteStorage()).toBe(true);
  });
});

  it('blocks the legacy fallback through the real marker', async () => {
    await markSqliteStorage();
    let fallback = 0;

    await expect(
      withStorageFallback({
        open: async () => {
          throw new Error('database corrupt');
        },
        fallback: () => {
          fallback += 1;
          return 'json';
        },
      }),
    ).rejects.toSatisfy(isStorageRecoveryRequired);

    expect(fallback).toBe(0);
  });
