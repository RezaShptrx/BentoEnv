import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createServerApp } from './app.js';
import {
  decodeRespMessage,
  encodeRespCommand,
  pingRedis,
  scanRedisKeys,
} from './redis-client.js';

function startMockRedisServer() {
  const store = new Map<string, { value: string; ttl: number }>([
    ['user:1', { value: '{"name":"Reza"}', ttl: -1 }],
    ['session:abc', { value: 'tok_123', ttl: 120 }],
  ]);
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buf = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length > 0) {
        const parsed = decodeRespMessage(buf, 0);
        if (!parsed) break;
        buf = buf.subarray(parsed.nextOffset);
        const args = Array.isArray(parsed.value) ? parsed.value.map(String) : [];
        const cmd = (args[0] || '').toUpperCase();

        if (cmd === 'PING') {
          socket.write('+PONG\r\n');
        } else if (cmd === 'SELECT') {
          socket.write('+OK\r\n');
        } else if (cmd === 'INFO') {
          const info = 'redis_version:7.4.0\r\nused_memory_human:1.2M\r\nconnected_clients:1\r\n';
          socket.write(`$${Buffer.byteLength(info)}\r\n${info}\r\n`);
        } else if (cmd === 'DBSIZE') {
          socket.write(`:${store.size}\r\n`);
        } else if (cmd === 'SCAN') {
          const keys = Array.from(store.keys());
          const body = keys.map((k) => `$${Buffer.byteLength(k)}\r\n${k}\r\n`).join('');
          socket.write(`*2\r\n$1\r\n0\r\n*${keys.length}\r\n${body}`);
        } else if (cmd === 'TYPE') {
          const exists = store.has(args[1] ?? '');
          socket.write(`+${exists ? 'string' : 'none'}\r\n`);
        } else if (cmd === 'TTL') {
          const entry = store.get(args[1] ?? '');
          socket.write(`:${entry ? entry.ttl : -2}\r\n`);
        } else if (cmd === 'GET') {
          const entry = store.get(args[1] ?? '');
          if (!entry) socket.write('$-1\r\n');
          else socket.write(`$${Buffer.byteLength(entry.value)}\r\n${entry.value}\r\n`);
        } else if (cmd === 'SET') {
          const ttlIdx = args.indexOf('EX');
          const ttl = ttlIdx > 0 ? Number(args[ttlIdx + 1] ?? -1) : -1;
          store.set(args[1], { value: args[2] ?? '', ttl });
          socket.write('+OK\r\n');
        } else if (cmd === 'EXPIRE') {
          const entry = store.get(args[1] ?? '');
          if (entry) entry.ttl = Number(args[2] ?? -1);
          socket.write(`:${entry ? 1 : 0}\r\n`);
        } else if (cmd === 'PERSIST') {
          const entry = store.get(args[1] ?? '');
          if (entry) entry.ttl = -1;
          socket.write(`:${entry ? 1 : 0}\r\n`);
        } else if (cmd === 'DEL') {
          const had = store.delete(args[1] ?? '');
          socket.write(`:${had ? 1 : 0}\r\n`);
        } else if (cmd === 'FLUSHDB') {
          store.clear();
          socket.write('+OK\r\n');
        } else {
          socket.write('-ERR unknown command\r\n');
        }
      }
    });
  });

  return new Promise<{
    port: number;
    close: () => Promise<void>;
  }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve({
        port: addr.port,
        close: async () => {
          for (const s of sockets) s.destroy();
          await new Promise<void>((r) => server.close(() => r()));
        },
      });
    });
  });
}

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Redis RESP client & routes', () => {
  let mockServer: { port: number; close: () => Promise<void> } | null = null;

  afterAll(async () => {
    if (mockServer) await mockServer.close();
  });

  it('encodes and decodes RESP2 payloads cleanly including incomplete frames', () => {
    const encoded = encodeRespCommand(['SET', 'greeting', 'halo dunia']);
    const decoded = decodeRespMessage(encoded);
    expect(decoded?.value).toEqual(['SET', 'greeting', 'halo dunia']);
    expect(decodeRespMessage(Buffer.from('$5\r\nhel'))).toBeNull();
    expect(() => decodeRespMessage(Buffer.from('-ERR bad key\r\n'))).toThrow('ERR bad key');
  });

  it('scans, reads, creates, sets TTL, deletes, and flushes via /api/redis routes', async () => {
    mockServer = await startMockRedisServer();
    const ping = await pingRedis({ host: '127.0.0.1', port: mockServer.port });
    expect(ping.ok).toBe(true);

    const scanDirect = await scanRedisKeys({ host: '127.0.0.1', port: mockServer.port });
    expect(scanDirect.keys.map((k) => k.key)).toEqual(['user:1', 'session:abc']);

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bento-redis-data-'));
    const envHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bento-redis-home-'));
    tempDirs.push(dataDir, envHomeDir);
    const app = createServerApp({ dataDir, envHomeDir });

    const createConn = await app.request('/api/connections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mock Redis',
        engine: 'redis',
        host: '127.0.0.1',
        port: mockServer.port,
        user: '',
        password: '',
        database: '0',
      }),
    });
    expect(createConn.status).toBe(201);
    const { connection } = (await createConn.json()) as { connection: { id: string } };

    const infoRes = await app.request(`/api/redis/${connection.id}/info`);
    expect(infoRes.status).toBe(200);
    const infoJson = (await infoRes.json()) as { version: string; dbSize: number };
    expect(infoJson.version).toBe('7.4.0');
    expect(infoJson.dbSize).toBe(2);

    const setRes = await app.request(`/api/redis/${connection.id}/key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'cache:item', value: 'nilai baru', ttlSeconds: 600 }),
    });
    expect(setRes.status).toBe(200);
    const detail = (await setRes.json()) as { value: string; ttl: number };
    expect(detail.value).toBe('nilai baru');
    expect(detail.ttl).toBe(600);

    const ttlRes = await app.request(`/api/redis/${connection.id}/key/ttl`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'cache:item', ttlSeconds: -1 }),
    });
    expect(((await ttlRes.json()) as { ttl: number }).ttl).toBe(-1);

    const delRes = await app.request(`/api/redis/${connection.id}/key?key=cache%3Aitem`, {
      method: 'DELETE',
    });
    expect(((await delRes.json()) as { deleted: number }).deleted).toBe(1);

    const flushRes = await app.request(`/api/redis/${connection.id}/flush`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ db: '0', confirmText: 'FLUSHDB' }),
    });
    expect(flushRes.status).toBe(200);
  });
});
