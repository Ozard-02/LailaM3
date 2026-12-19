import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ROUTINE_BACKUP_INTERVAL_MS,
  createRoutineBackup,
  routineBackupSlots,
  shouldRunRoutineBackup,
} from '@/core/storage/backup';
import { readStorageHealth } from '@/core/storage/health';
import {
  prepareOfflineSchema,
  type SqlDatabase,
  type SqlValue,
} from '@/core/storage/offlineRepository';

function nodeDatabase(): { db: DatabaseSync; sql: SqlDatabase } {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    sql: {
      execAsync: async (statement) => db.exec(statement),
      runAsync: async (statement, params = []) => {
        db.prepare(statement).run(...(params as SqlValue[]));
      },
      getAllAsync: async <T>(statement: string, params: readonly SqlValue[] = []) =>
        db.prepare(statement).all(...(params as SqlValue[])) as T[],
      getFirstAsync: async <T>(statement: string, params: readonly SqlValue[] = []) =>
        (db.prepare(statement).get(...(params as SqlValue[])) as T | undefined) ?? null,
      withTransactionAsync: async (run) => {
        db.exec('BEGIN');
        try {
          await run();
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
}

let directory = '';
let close: (() => void) | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'laila-sqlite-backup-'));
});

afterEach(() => {
  close?.();
  close = undefined;
  rmSync(directory, { recursive: true, force: true });
});

async function currentDatabase() {
  const { db, sql } = nodeDatabase();
  close = () => db.close();
  await prepareOfflineSchema(sql);
  return { db, sql };
}

function backupFor(path: string, remove: () => Promise<void>) {
  return { path, remove };
}

describe('SQLite pre-migration backup', () => {
  it('replaces one stale backup before an older schema is migrated', async () => {
    const { db, sql } = await currentDatabase();
    const backupPath = join(directory, 'laila.db-backup');
    writeFileSync(backupPath, 'stale');
    db.exec('PRAGMA user_version = 6');

    let removed = false;
    await prepareOfflineSchema(sql, {
      backup: backupFor(backupPath, async () => {
        removed = true;
        rmSync(backupPath, { force: true });
      }),
    });

    expect(removed).toBe(true);
    expect(existsSync(backupPath)).toBe(true);
    const backup = new DatabaseSync(backupPath);
    const version = backup.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    expect(version.user_version).toBe(6);
    backup.close();
    expect((await readStorageHealth(sql)).lastBackupAt).toBeGreaterThan(0);
  });

  it('keeps the pristine snapshot when a migration retry runs', async () => {
    const { db, sql } = await currentDatabase();
    const backupPath = join(directory, 'laila.db-backup');
    db.exec('PRAGMA user_version = 6');
    let removals = 0;
    const backup = backupFor(backupPath, async () => {
      removals += 1;
      rmSync(backupPath, { force: true });
    });

    await prepareOfflineSchema(sql, { backup });
    expect(removals).toBe(1);

    // Simulate a migration that failed after the backup but before bumping the
    // version; the retry must not replace the pristine v6 snapshot.
    db.exec('PRAGMA user_version = 6');
    await prepareOfflineSchema(sql, { backup });
    expect(removals).toBe(1);
    expect((await readStorageHealth(sql)).lastBackupVersion).toBe(6);
  });

  it('keeps migrating when the backup cannot be written', async () => {
    const { db, sql } = await currentDatabase();
    db.exec('PRAGMA user_version = 6');

    await expect(
      prepareOfflineSchema(sql, {
        backup: backupFor(join(directory, 'laila.db-backup'), async () => {
          throw new Error('disk full');
        }),
      }),
    ).resolves.toBeUndefined();

    const version = db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    expect(version.user_version).toBe(7);
    expect((await readStorageHealth(sql)).lastBackupAt).toBeNull();
  });

  it('does not back up a new or already-current database', async () => {
    let removals = 0;
    const { db, sql } = nodeDatabase();
    close = () => db.close();
    await prepareOfflineSchema(sql, {
      backup: backupFor(join(directory, 'new.db-backup'), async () => {
        removals += 1;
      }),
    });
    await prepareOfflineSchema(sql, {
      backup: backupFor(join(directory, 'current.db-backup'), async () => {
        removals += 1;
      }),
    });

    expect(removals).toBe(0);
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 7 });
  });
});

describe('routine SQLite backup', () => {
  it('runs weekly and alternates two slots without touching the other', async () => {
    const { sql } = await currentDatabase();
    const uri = pathToFileURL(join(directory, 'laila.db')).href;
    const slots = routineBackupSlots(uri);
    const files = {
      exists: (value: string) => existsSync(fileURLToPath(value)),
      remove: async (value: string) => rmSync(fileURLToPath(value), { force: true }),
    };

    expect(shouldRunRoutineBackup(null, 1_000)).toBe(true);
    expect(shouldRunRoutineBackup(1_000, 1_000 + ROUTINE_BACKUP_INTERVAL_MS - 1)).toBe(false);
    expect(shouldRunRoutineBackup(1_000, 1_000 + ROUTINE_BACKUP_INTERVAL_MS)).toBe(true);

    expect(await createRoutineBackup(sql, uri, files, 1_000)).toBe(true);
    expect(existsSync(slots[0].path)).toBe(true);
    expect(existsSync(slots[1].path)).toBe(false);
    expect((await readStorageHealth(sql)).lastBackupAt).toBe(1_000);

    expect(await createRoutineBackup(sql, uri, files, 2_000)).toBe(false);

    expect(await createRoutineBackup(sql, uri, files, 1_000 + ROUTINE_BACKUP_INTERVAL_MS)).toBe(true);
    expect(existsSync(slots[0].path)).toBe(true);
    expect(existsSync(slots[1].path)).toBe(true);

    expect(await createRoutineBackup(sql, uri, files, 1_000 + 2 * ROUTINE_BACKUP_INTERVAL_MS)).toBe(true);
    expect(existsSync(slots[0].path)).toBe(true);
    expect(existsSync(slots[1].path)).toBe(true);
  });

  it('does not mark a backup when VACUUM fails', async () => {
    const { sql } = await currentDatabase();
    const uri = pathToFileURL(join(directory, 'laila.db')).href;
    const failing: SqlDatabase = {
      ...sql,
      execAsync: async (statement) => {
        if (statement.startsWith('VACUUM INTO')) throw new Error('disk full');
        await sql.execAsync(statement);
      },
    };
    const files = {
      exists: (value: string) => existsSync(fileURLToPath(value)),
      remove: async (value: string) => rmSync(fileURLToPath(value), { force: true }),
    };

    await expect(createRoutineBackup(failing, uri, files, 1_000)).rejects.toThrow('disk full');
    expect((await readStorageHealth(sql)).lastBackupAt).toBeNull();
  });
});
