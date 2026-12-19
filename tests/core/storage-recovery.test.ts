import { beforeEach, describe, expect, it } from 'vitest';
import { withStorageFallback } from '@/services/storageFallback';
import {
  clearStorageRecovery,
  getStorageRecoverySnapshot,
  isStorageRecoveryRequired,
  reportStorageRecovery,
  resetStorageRecovery,
  StorageRecoveryRequiredError,
  subscribeStorageRecovery,
} from '@/services/storageRecovery';

describe('storage fallback policy', () => {
  it('uses JSON while SQLite has never opened', async () => {
    let fallbackCalls = 0;
    let reportCalls = 0;

    const value = await withStorageFallback({
      open: async () => {
        throw new Error('database missing');
      },
      fallback: () => {
        fallbackCalls += 1;
        return 'json';
      },
      migrated: async () => false,
      report: () => {
        reportCalls += 1;
      },
    });

    expect(value).toBe('json');
    expect(fallbackCalls).toBe(1);
    expect(reportCalls).toBe(0);
  });

  it('surfaces recovery instead of stale JSON after SQLite became authoritative', async () => {
    let fallbackCalls = 0;
    let reportCalls = 0;

    await expect(
      withStorageFallback({
        open: async () => {
          throw new Error('database corrupt');
        },
        fallback: () => {
          fallbackCalls += 1;
          return 'json';
        },
        migrated: async () => true,
        report: () => {
          reportCalls += 1;
        },
      }),
    ).rejects.toBeInstanceOf(StorageRecoveryRequiredError);

    expect(fallbackCalls).toBe(0);
    expect(reportCalls).toBe(1);
  });

  it('does not fall back when the open succeeds', async () => {
    let fallbackCalls = 0;
    let reportCalls = 0;

    const value = await withStorageFallback({
      open: async () => 'sqlite',
      fallback: () => {
        fallbackCalls += 1;
        return 'json';
      },
      migrated: async () => true,
      report: () => {
        reportCalls += 1;
      },
    });

    expect(value).toBe('sqlite');
    expect(fallbackCalls).toBe(0);
    expect(reportCalls).toBe(0);
  });

  it('treats a marker read failure as not migrated', async () => {
    const value = await withStorageFallback({
      open: async () => {
        throw new Error('database missing');
      },
      fallback: () => 'json',
      migrated: async () => {
        throw new Error('state store unavailable');
      },
      report: () => undefined,
    });

    expect(value).toBe('json');
  });
});

describe('storage recovery state', () => {
  beforeEach(() => {
    resetStorageRecovery();
  });

  it('reports once, notifies subscribers and clears', () => {
    let notifications = 0;
    const unsubscribe = subscribeStorageRecovery(() => {
      notifications += 1;
    });

    expect(getStorageRecoverySnapshot().required).toBe(false);
    reportStorageRecovery('open');
    reportStorageRecovery('open');

    expect(getStorageRecoverySnapshot()).toEqual({ required: true, reason: 'open' });
    expect(notifications).toBe(1);

    clearStorageRecovery();
    expect(getStorageRecoverySnapshot()).toEqual({ required: false, reason: null });
    expect(notifications).toBe(2);

    unsubscribe();
    reportStorageRecovery();
    expect(notifications).toBe(2);
  });

  it('marks the dedicated error without leaking details', () => {
    const error = new StorageRecoveryRequiredError();

    expect(isStorageRecoveryRequired(error)).toBe(true);
    expect(isStorageRecoveryRequired(new Error('other'))).toBe(false);
    expect(error.name).toBe('StorageRecoveryRequiredError');
    expect(error.message).not.toMatch(/laila\.db|\/data\//);
  });
});
