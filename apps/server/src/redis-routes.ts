import type { Hono } from 'hono';
import type { ConnectionManager } from './connection-manager.js';
import {
  deleteRedisKey,
  flushRedisDb,
  getRedisKeyDetail,
  getRedisServerSummary,
  scanRedisKeys,
  setRedisKeyTtl,
  setRedisStringKey,
  type RedisConnectionOptions,
} from './redis-client.js';

function resolveRedisOpts(
  manager: ConnectionManager,
  connId: string,
  dbQuery?: string,
): RedisConnectionOptions {
  const cfg = manager.getConnectionConfig(connId);
  if (cfg.engine !== 'redis') {
    throw new Error('Koneksi ini bukan instance Redis.');
  }
  const rawDb = dbQuery ?? cfg.database ?? '0';
  const dbIndex = Number.parseInt(rawDb, 10);
  return {
    host: cfg.host || '127.0.0.1',
    port: Number(cfg.port) || 6379,
    password: cfg.password || undefined,
    dbIndex: Number.isInteger(dbIndex) && dbIndex >= 0 && dbIndex <= 15 ? dbIndex : 0,
  };
}

export function registerRedisRoutes(app: Hono, manager: ConnectionManager): void {
  app.get('/api/redis/:connId/info', async (c) => {
    try {
      const opts = resolveRedisOpts(manager, c.req.param('connId'), c.req.query('db'));
      const summary = await getRedisServerSummary(opts);
      return c.json(summary);
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.get('/api/redis/:connId/keys', async (c) => {
    try {
      const opts = resolveRedisOpts(manager, c.req.param('connId'), c.req.query('db'));
      const pattern = c.req.query('pattern') || '*';
      const cursor = c.req.query('cursor') || '0';
      const count = Number(c.req.query('count') || '100');
      const result = await scanRedisKeys(opts, pattern, cursor, count);
      return c.json(result);
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.get('/api/redis/:connId/key', async (c) => {
    try {
      const key = c.req.query('key');
      if (!key) {
        return c.json({ error: { message: 'Parameter key wajib diisi.' } }, 400);
      }
      const opts = resolveRedisOpts(manager, c.req.param('connId'), c.req.query('db'));
      const detail = await getRedisKeyDetail(opts, key);
      return c.json(detail);
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.post('/api/redis/:connId/key', async (c) => {
    try {
      const body = (await c.req.json()) as {
        key: string;
        value: string;
        ttlSeconds?: number;
        db?: string;
      };
      if (!body.key || !body.key.trim()) {
        return c.json({ error: { message: 'Nama key tidak boleh kosong.' } }, 400);
      }
      const opts = resolveRedisOpts(manager, c.req.param('connId'), body.db);
      await setRedisStringKey(opts, body.key, body.value ?? '', body.ttlSeconds);
      const detail = await getRedisKeyDetail(opts, body.key);
      return c.json(detail);
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.patch('/api/redis/:connId/key/ttl', async (c) => {
    try {
      const body = (await c.req.json()) as {
        key: string;
        ttlSeconds: number;
        db?: string;
      };
      if (!body.key) {
        return c.json({ error: { message: 'Parameter key wajib diisi.' } }, 400);
      }
      const opts = resolveRedisOpts(manager, c.req.param('connId'), body.db);
      await setRedisKeyTtl(opts, body.key, Number(body.ttlSeconds ?? -1));
      const detail = await getRedisKeyDetail(opts, body.key);
      return c.json(detail);
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.delete('/api/redis/:connId/key', async (c) => {
    try {
      const key = c.req.query('key');
      if (!key) {
        return c.json({ error: { message: 'Parameter key wajib diisi.' } }, 400);
      }
      const opts = resolveRedisOpts(manager, c.req.param('connId'), c.req.query('db'));
      const deleted = await deleteRedisKey(opts, key);
      return c.json({ ok: true, deleted });
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });

  app.post('/api/redis/:connId/flush', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as {
        db?: string;
        confirmText?: string;
      };
      if (body.confirmText !== 'FLUSHDB') {
        return c.json(
          { error: { message: 'Ketik FLUSHDB untuk mengonfirmasi pengosongan Redis DB.' } },
          400,
        );
      }
      const opts = resolveRedisOpts(manager, c.req.param('connId'), body.db);
      await flushRedisDb(opts);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: { message: err instanceof Error ? err.message : String(err) } }, 400);
    }
  });
}
