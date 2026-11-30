import { describe, expect, it } from 'vitest';
import {
  abstractToPgType,
  escapePgId,
  pgToAbstractType,
  PostgresAdapter,
  translatePgError,
} from './postgres-adapter.js';

describe('postgres-adapter helpers', () => {
  it('escapes PostgreSQL identifiers safely', () => {
    expect(escapePgId('users')).toBe('"users"');
    expect(escapePgId('my"table')).toBe('"my""table"');
  });

  it('maps abstract types to and from PostgreSQL types', () => {
    expect(abstractToPgType('short_text')).toBe('VARCHAR(255)');
    expect(abstractToPgType('json')).toBe('JSONB');
    expect(pgToAbstractType('integer')).toBe('number');
    expect(pgToAbstractType('boolean')).toBe('boolean');
  });

  it('translates PostgreSQL error codes into friendly messages', () => {
    const err = translatePgError({ code: '23505', message: 'duplicate key' });
    expect(err.message).toContain('duplikat');
    expect(translatePgError({ code: '55006', message: 'in use' }).message).toContain('dipakai');
    expect(translatePgError({ code: '42P04', message: 'exists' }).message).toContain('sudah ada');
  });
});

describe('PostgresAdapter database operations', () => {
  function createMockPgAdapter(handler: (db: string, sql: string) => { rows?: unknown[] } | void) {
    const adapter = new PostgresAdapter();
    const calls: { db: string; sql: string }[] = [];
    const pools = new Map<string, unknown>();
    const makePool = (db: string) => ({
      query: async (sql: string) => {
        calls.push({ db, sql });
        return handler(db, sql) ?? { rows: [] };
      },
      end: async () => {},
    });

    (adapter as unknown as { config: unknown }).config = {
      id: 'pg1',
      name: 'pg',
      engine: 'postgres',
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: '',
    };
    pools.set('postgres', makePool('postgres'));
    pools.set('app_db', makePool('app_db'));
    (adapter as unknown as { pools: Map<string, unknown> }).pools = pools;
    return { adapter, calls, pools };
  }

  it('closes active pool and runs ALTER DATABASE RENAME TO / DROP DATABASE', async () => {
    const { adapter, calls, pools } = createMockPgAdapter(() => ({ rows: [] }));

    await adapter.renameDatabase('app_db', 'app_v2');
    expect(pools.has('app_db')).toBe(false);
    expect(calls.some((c) => c.db === 'postgres' && c.sql === 'ALTER DATABASE "app_db" RENAME TO "app_v2"')).toBe(true);

    await adapter.dropDatabase('app_v2');
    expect(calls.some((c) => c.db === 'postgres' && c.sql === 'DROP DATABASE "app_v2"')).toBe(true);
  });

  it('copies database with TEMPLATE for STRUCTURE_AND_DATA', async () => {
    const { adapter, calls } = createMockPgAdapter(() => ({ rows: [] }));
    await adapter.copyDatabase('app_db', {
      targetName: 'app_clone',
      mode: 'STRUCTURE_AND_DATA',
      createTarget: true,
    });
    expect(
      calls.some(
        (c) =>
          c.db === 'postgres' &&
          c.sql === 'CREATE DATABASE "app_clone" WITH TEMPLATE "app_db"',
      ),
    ).toBe(true);
  });

  it('protects system databases from rename or drop', async () => {
    const { adapter } = createMockPgAdapter(() => ({ rows: [] }));
    await expect(adapter.dropDatabase('postgres')).rejects.toThrow('Database sistem');
    await expect(adapter.renameDatabase('template1', 'foo')).rejects.toThrow('Database sistem');
  });
});
