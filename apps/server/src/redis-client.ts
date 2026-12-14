import net from 'node:net';

export type RespValue = string | number | null | RespValue[];

export interface RedisConnectionOptions {
  host: string;
  port: number;
  password?: string;
  dbIndex?: number;
  timeoutMs?: number;
}

export interface RedisKeySummary {
  key: string;
  type: string;
  ttl: number;
}

export interface RedisKeyDetail {
  key: string;
  type: string;
  ttl: number;
  value: unknown;
}

export interface RedisServerSummary {
  version: string;
  usedMemoryHuman: string;
  connectedClients: string;
  dbSize: number;
}

export function encodeRespCommand(args: Array<string | number>): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`, 'utf8')];
  for (const arg of args) {
    const str = String(arg);
    const bytes = Buffer.from(str, 'utf8');
    parts.push(Buffer.from(`$${bytes.length}\r\n`, 'utf8'), bytes, Buffer.from('\r\n', 'utf8'));
  }
  return Buffer.concat(parts);
}

/** Decode one complete RESP2 message from buf starting at offset, or return null if incomplete. */
export function decodeRespMessage(
  buf: Buffer,
  offset = 0,
): { value: RespValue; nextOffset: number } | null {
  if (offset >= buf.length) return null;
  const crlf = buf.indexOf('\r\n', offset);
  if (crlf === -1) return null;

  const prefix = String.fromCharCode(buf[offset]);
  const header = buf.toString('utf8', offset + 1, crlf);
  const afterHeader = crlf + 2;

  if (prefix === '+') {
    return { value: header, nextOffset: afterHeader };
  }
  if (prefix === '-') {
    throw new Error(header || 'Redis error');
  }
  if (prefix === ':') {
    const num = Number(header);
    return { value: Number.isFinite(num) ? num : 0, nextOffset: afterHeader };
  }
  if (prefix === '$') {
    const len = Number.parseInt(header, 10);
    if (len === -1) {
      return { value: null, nextOffset: afterHeader };
    }
    const end = afterHeader + len;
    if (buf.length < end + 2) return null;
    return {
      value: buf.toString('utf8', afterHeader, end),
      nextOffset: end + 2,
    };
  }
  if (prefix === '*') {
    const count = Number.parseInt(header, 10);
    if (count === -1) {
      return { value: null, nextOffset: afterHeader };
    }
    const items: RespValue[] = [];
    let cursor = afterHeader;
    for (let i = 0; i < count; i += 1) {
      const parsed = decodeRespMessage(buf, cursor);
      if (!parsed) return null;
      items.push(parsed.value);
      cursor = parsed.nextOffset;
    }
    return { value: items, nextOffset: cursor };
  }

  throw new Error(`Protokol RESP tidak dikenal (${prefix}).`);
}

export async function runRedisPipeline(
  opts: RedisConnectionOptions,
  commands: Array<Array<string | number>>,
): Promise<RespValue[]> {
  if (commands.length === 0) return [];
  const timeoutMs = Math.max(500, opts.timeoutMs ?? 5000);
  const allCommands: Array<Array<string | number>> = [];
  let prefaceCount = 0;
  if (opts.password && opts.password.length > 0) {
    allCommands.push(['AUTH', opts.password]);
    prefaceCount += 1;
  }
  if (opts.dbIndex !== undefined && Number.isInteger(opts.dbIndex) && opts.dbIndex > 0) {
    allCommands.push(['SELECT', opts.dbIndex]);
    prefaceCount += 1;
  }
  allCommands.push(...commands);

  const payload = Buffer.concat(allCommands.map((cmd) => encodeRespCommand(cmd)));

  return await new Promise<RespValue[]>((resolve, reject) => {
    const socket = net.createConnection({
      host: opts.host || '127.0.0.1',
      port: Number(opts.port) || 6379,
    });
    const chunks: Buffer[] = [];
    let settled = false;

    const finish = (err?: Error, results?: RespValue[]) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve((results ?? []).slice(prefaceCount));
    };

    socket.setTimeout(timeoutMs);
    socket.once('timeout', () => {
      finish(new Error('Koneksi Redis timeout.'));
    });
    socket.once('error', (err) => {
      finish(err);
    });
    socket.once('connect', () => {
      socket.write(payload);
    });
    socket.on('data', (chunk) => {
      chunks.push(chunk);
      const joined = Buffer.concat(chunks);
      const parsed: RespValue[] = [];
      let cursor = 0;
      try {
        while (parsed.length < allCommands.length) {
          const item = decodeRespMessage(joined, cursor);
          if (!item) break;
          parsed.push(item.value);
          cursor = item.nextOffset;
        }
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      if (parsed.length === allCommands.length) {
        finish(undefined, parsed);
      }
    });
    socket.once('end', () => {
      if (!settled) {
        finish(new Error('Koneksi Redis terputus sebelum respons lengkap.'));
      }
    });
  });
}

export async function pingRedis(opts: RedisConnectionOptions): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  try {
    const [pong] = await runRedisPipeline(opts, [['PING']]);
    return {
      ok: true,
      latencyMs: Math.max(1, Date.now() - start),
      message: `Koneksi Redis berhasil (${String(pong)}).`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function scanRedisKeys(
  opts: RedisConnectionOptions,
  pattern = '*',
  cursor = '0',
  count = 100,
): Promise<{ nextCursor: string; keys: RedisKeySummary[] }> {
  const safePattern = pattern.trim() || '*';
  const safeCount = Math.max(10, Math.min(200, Math.floor(count)));
  const [scanRes] = await runRedisPipeline(opts, [
    ['SCAN', cursor, 'MATCH', safePattern, 'COUNT', safeCount],
  ]);

  if (!Array.isArray(scanRes) || scanRes.length < 2) {
    return { nextCursor: '0', keys: [] };
  }
  const nextCursor = String(scanRes[0] ?? '0');
  const rawKeys = Array.isArray(scanRes[1]) ? scanRes[1].map((k) => String(k)) : [];
  if (rawKeys.length === 0) {
    return { nextCursor, keys: [] };
  }

  const metaCommands: Array<Array<string | number>> = [];
  for (const key of rawKeys) {
    metaCommands.push(['TYPE', key], ['TTL', key]);
  }
  const metaResults = await runRedisPipeline(opts, metaCommands);
  const keys: RedisKeySummary[] = rawKeys.map((key, idx) => ({
    key,
    type: String(metaResults[idx * 2] ?? 'string'),
    ttl: Number(metaResults[idx * 2 + 1] ?? -1),
  }));

  return { nextCursor, keys };
}

export async function getRedisKeyDetail(
  opts: RedisConnectionOptions,
  key: string,
): Promise<RedisKeyDetail> {
  const [rawType, rawTtl] = await runRedisPipeline(opts, [
    ['TYPE', key],
    ['TTL', key],
  ]);
  const type = String(rawType ?? 'none');
  const ttl = Number(rawTtl ?? -1);

  if (type === 'none') {
    throw new Error(`Key "${key}" tidak ditemukan atau sudah kedaluwarsa.`);
  }

  let value: unknown = null;
  if (type === 'string') {
    const [res] = await runRedisPipeline(opts, [['GET', key]]);
    value = res;
  } else if (type === 'list') {
    const [res] = await runRedisPipeline(opts, [['LRANGE', key, 0, 199]]);
    value = res;
  } else if (type === 'set') {
    const [res] = await runRedisPipeline(opts, [['SMEMBERS', key]]);
    value = res;
  } else if (type === 'zset') {
    const [res] = await runRedisPipeline(opts, [['ZRANGE', key, 0, 199, 'WITHSCORES']]);
    if (Array.isArray(res)) {
      const pairs: Array<{ member: string; score: string }> = [];
      for (let i = 0; i < res.length; i += 2) {
        pairs.push({ member: String(res[i]), score: String(res[i + 1] ?? '0') });
      }
      value = pairs;
    }
  } else if (type === 'hash') {
    const [res] = await runRedisPipeline(opts, [['HGETALL', key]]);
    if (Array.isArray(res)) {
      const obj: Record<string, string> = {};
      for (let i = 0; i < res.length; i += 2) {
        obj[String(res[i])] = String(res[i + 1] ?? '');
      }
      value = obj;
    }
  }

  return { key, type, ttl, value };
}

export async function setRedisStringKey(
  opts: RedisConnectionOptions,
  key: string,
  value: string,
  ttlSeconds?: number,
): Promise<void> {
  if (ttlSeconds !== undefined && ttlSeconds > 0) {
    await runRedisPipeline(opts, [['SET', key, value, 'EX', Math.floor(ttlSeconds)]]);
    return;
  }
  await runRedisPipeline(opts, [['SET', key, value]]);
}

export async function setRedisKeyTtl(
  opts: RedisConnectionOptions,
  key: string,
  ttlSeconds: number,
): Promise<void> {
  if (ttlSeconds <= 0) {
    await runRedisPipeline(opts, [['PERSIST', key]]);
    return;
  }
  await runRedisPipeline(opts, [['EXPIRE', key, Math.floor(ttlSeconds)]]);
}

export async function deleteRedisKey(opts: RedisConnectionOptions, key: string): Promise<number> {
  const [deleted] = await runRedisPipeline(opts, [['DEL', key]]);
  return Number(deleted ?? 0);
}

export async function flushRedisDb(opts: RedisConnectionOptions): Promise<void> {
  await runRedisPipeline(opts, [['FLUSHDB']]);
}

export async function getRedisServerSummary(
  opts: RedisConnectionOptions,
): Promise<RedisServerSummary> {
  const [infoRaw, dbSizeRaw] = await runRedisPipeline(opts, [['INFO'], ['DBSIZE']]);
  const text = String(infoRaw ?? '');
  const pick = (name: string) => {
    const match = new RegExp(`^${name}:(.+)$`, 'm').exec(text);
    return match ? match[1].trim() : '-';
  };
  return {
    version: pick('redis_version'),
    usedMemoryHuman: pick('used_memory_human'),
    connectedClients: pick('connected_clients'),
    dbSize: Number(dbSizeRaw ?? 0),
  };
}
