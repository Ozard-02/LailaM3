import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { prepareOfflineSchema, type SqlDatabase, type SqlValue } from '@/core/storage/offlineRepository';
import { createSqlExclusionsRepository } from '@/core/storage/exclusionsRepository';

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

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

async function repository() {
  const { db, sql } = nodeDatabase();
  close = () => db.close();
  await prepareOfflineSchema(sql);
  return createSqlExclusionsRepository(sql);
}

describe('SQL exclusions repository', () => {
  it('replaces a server cache and reads it back', async () => {
    const repo = await repository();
    await repo.save('https://music.test|aria', new Set(['a', 'b']), 100);
    expect(await repo.load('https://music.test|aria')).toEqual({
      ids: new Set(['a', 'b']),
      at: 100,
    });

    await repo.save('https://music.test|aria', new Set(['b', 'c']), 200);
    expect(await repo.load('https://music.test|aria')).toEqual({
      ids: new Set(['b', 'c']),
      at: 200,
    });
  });

  it('isolates servers and clears one without touching the other', async () => {
    const repo = await repository();
    await repo.save('one', new Set(['a']), 1);
    await repo.save('two', new Set(['b']), 2);
    await repo.clear('one');
    expect(await repo.load('one')).toBeNull();
    expect((await repo.load('two'))?.ids).toEqual(new Set(['b']));
  });
});
