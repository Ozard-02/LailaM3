import { describe, expect, it } from 'vitest';
import {
  latestStorageBackup,
  NoStorageBackupError,
  resetLocalDatabase,
  restoreLatestBackup,
  storageBackupSlots,
  type RestoreFileInfo,
} from '@/core/storage/restore';

interface FakeFile extends RestoreFileInfo {
  data: string;
}

function fakeFiles(initial: Record<string, FakeFile>) {
  const files = new Map(Object.entries(initial));
  const copies: [string, string][] = [];
  const removals: string[] = [];

  return {
    copies,
    removals,
    files,
    api: {
      info: (uri: string): RestoreFileInfo => {
        const file = files.get(uri);
        return file ?? { exists: false, size: 0, lastModified: null };
      },
      copy: async (from: string, to: string) => {
        const source = files.get(from);
        if (!source) throw new Error('missing source');
        copies.push([from, to]);
        files.set(to, { ...source, exists: true });
      },
      remove: async (uri: string) => {
        removals.push(uri);
        files.delete(uri);
      },
    },
  };
}

const db = 'file:///data/laila.db';
const slots = storageBackupSlots(db);

function file(data: string, lastModified: number): FakeFile {
  return { exists: true, size: data.length, lastModified, data };
}

describe('SQLite backup restore', () => {
  it('chooses the newest non-empty backup', () => {
    const fake = fakeFiles({
      [slots[0]!.uri]: file('pre', 100),
      [slots[1]!.uri]: file('routine-1', 300),
      [slots[2]!.uri]: file('routine-2', 200),
    });

    expect(latestStorageBackup(db, fake.api)).toEqual(slots[1]);
  });

  it('ignores missing and zero-byte backups', () => {
    const fake = fakeFiles({
      [slots[0]!.uri]: file('pre', 300),
      [slots[1]!.uri]: { exists: true, size: 0, lastModified: 400, data: '' },
      [slots[2]!.uri]: { exists: false, size: 0, lastModified: 500, data: '' },
    });

    expect(latestStorageBackup(db, fake.api)).toEqual(slots[0]);
  });

  it('copies the current database aside, removes WAL/SHM, then restores', async () => {
    const fake = fakeFiles({
      [db]: file('current', 100),
      [`${db}-wal`]: file('wal', 100),
      [`${db}-shm`]: file('shm', 100),
      [slots[2]!.uri]: file('backup', 200),
    });

    const result = await restoreLatestBackup(db, fake.api);

    expect(result.backup).toEqual(slots[2]);
    expect(result.safetyUri).toBe(`${db}-before-restore`);
    expect(result.removedWal).toBe(true);
    expect(result.removedShm).toBe(true);
    expect(fake.removals).toEqual([`${db}-wal`, `${db}-shm`]);
    expect(fake.copies).toEqual([
      [db, `${db}-before-restore`],
      [slots[2]!.uri, db],
    ]);
    expect(fake.files.get(db)?.data).toBe('backup');
    expect(fake.files.get(`${db}-before-restore`)?.data).toBe('current');
  });

  it('does not create a safety copy when there is no current database', async () => {
    const fake = fakeFiles({
      [slots[0]!.uri]: file('backup', 200),
    });

    const result = await restoreLatestBackup(db, fake.api);

    expect(result.safetyUri).toBeNull();
    expect(fake.copies).toEqual([[slots[0]!.uri, db]]);
  });

  it('fails when no usable backup exists', async () => {
    const fake = fakeFiles({
      [slots[0]!.uri]: { exists: false, size: 0, lastModified: 100, data: '' },
    });

    await expect(restoreLatestBackup(db, fake.api)).rejects.toBeInstanceOf(
      NoStorageBackupError,
    );
  });

  it('does not touch the database when the safety copy fails', async () => {
    const fake = fakeFiles({
      [db]: file('current', 100),
      [`${db}-wal`]: file('wal', 100),
      [slots[0]!.uri]: file('backup', 200),
    });
    const failing = {
      ...fake.api,
      copy: async (from: string, to: string) => {
        if (to === `${db}-before-restore`) throw new Error('disk full');
        await fake.api.copy(from, to);
      },
    };

    await expect(restoreLatestBackup(db, failing)).rejects.toThrow('disk full');
    expect(fake.removals).toEqual([]);
    expect(fake.files.get(db)?.data).toBe('current');
  });
});

describe('local database rebuild', () => {
  it('deletes the database and WAL/SHM but keeps backups', async () => {
    const fake = fakeFiles({
      [db]: file('current', 100),
      [`${db}-wal`]: file('wal', 100),
      [`${db}-shm`]: file('shm', 100),
      [slots[0]!.uri]: file('backup', 200),
    });

    const result = await resetLocalDatabase(db, fake.api);

    expect(result).toEqual({ removedDatabase: true, removedWal: true, removedShm: true });
    expect(fake.files.has(db)).toBe(false);
    expect(fake.files.has(`${db}-wal`)).toBe(false);
    expect(fake.files.has(`${db}-shm`)).toBe(false);
    expect(fake.files.get(slots[0]!.uri)?.data).toBe('backup');
  });

  it('is a no-op when the files are already absent', async () => {
    const fake = fakeFiles({});

    await expect(resetLocalDatabase(db, fake.api)).resolves.toEqual({
      removedDatabase: false,
      removedWal: false,
      removedShm: false,
    });
    expect(fake.removals).toEqual([]);
  });
});
