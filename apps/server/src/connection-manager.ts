import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MySQLAdapter } from '@simpledb/adapter-mysql';
import { PostgresAdapter } from '@simpledb/adapter-postgres';
import { SQLiteAdapter } from '@simpledb/adapter-sqlite';
import type {
  ConnectionConfig,
  DatabaseAdapter,
  EngineType,
  PublicConnection,
} from '@simpledb/core';
import { decryptSecret, encryptSecret, getOrCreateKey } from './crypto.js';
import { pingRedis } from './redis-client.js';

interface StoredConnection extends Omit<ConnectionConfig, 'password'> {
  encryptedPassword: string;
}

export function createAdapter(engine: EngineType): DatabaseAdapter {
  switch (engine) {
    case 'mysql':
      return new MySQLAdapter();
    case 'postgres':
      return new PostgresAdapter();
    case 'sqlite':
      return new SQLiteAdapter();
    case 'redis':
      throw new Error('Engine Redis menggunakan protokol key-value terpisah.');
  }
}

export class ConnectionManager {
  private readonly dataDir: string;
  private readonly filePath: string;
  private readonly key: Buffer;
  private readonly activeAdapters = new Map<string, DatabaseAdapter>();

  constructor(
    dataDir = process.env.SIMPLEDB_DATA_DIR || path.resolve(process.cwd(), '.data'),
  ) {
    this.dataDir = dataDir;
    this.filePath = path.join(this.dataDir, 'connections.json');
    this.key = getOrCreateKey(this.dataDir);
  }

  private readAll(): StoredConnection[] {
    if (!fs.existsSync(this.filePath)) return [];
    const raw = fs.readFileSync(this.filePath, 'utf8');
    return JSON.parse(raw) as StoredConnection[];
  }

  private writeAll(items: StoredConnection[]): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(items, null, 2), 'utf8');
  }

  listConnections(): PublicConnection[] {
    return this.readAll().map(({ encryptedPassword: _, ...pub }) => pub);
  }

  saveConnection(
    input: Omit<ConnectionConfig, 'id'> & { id?: string; keepExistingPassword?: boolean },
  ): PublicConnection {
    const items = this.readAll();
    const id = input.id || crypto.randomUUID();
    const idx = items.findIndex((c) => c.id === id);
    const encryptedPassword =
      idx >= 0 && input.keepExistingPassword && !input.password
        ? items[idx].encryptedPassword
        : encryptSecret(input.password ?? '', this.key);

    const record: StoredConnection = {
      id,
      name: input.name,
      engine: input.engine,
      host: input.host,
      port: Number(input.port),
      user: input.user,
      database: input.database || undefined,
      filePath: input.filePath || undefined,
      ssl: input.ssl ? true : undefined,
      sslRejectUnauthorized: input.ssl ? Boolean(input.sslRejectUnauthorized) : undefined,
      encryptedPassword,
    };

    if (idx >= 0) {
      items[idx] = record;
    } else {
      items.push(record);
    }
    this.writeAll(items);

    const { encryptedPassword: _, ...pub } = record;
    return pub;
  }

  getStoredPassword(id: string): string {
    const found = this.readAll().find((c) => c.id === id);
    if (!found) return '';
    return decryptSecret(found.encryptedPassword, this.key);
  }

  async deleteConnection(id: string): Promise<void> {
    await this.disconnect(id);
    const items = this.readAll().filter((c) => c.id !== id);
    this.writeAll(items);
  }

  private getFullConfig(id: string): ConnectionConfig {
    const found = this.readAll().find((c) => c.id === id);
    if (!found) {
      throw new Error('Profil koneksi tidak ditemukan.');
    }
    const { encryptedPassword, ...rest } = found;
    return {
      ...rest,
      password: decryptSecret(encryptedPassword, this.key),
    };
  }

  getConnectionConfig(id: string): ConnectionConfig {
    return this.getFullConfig(id);
  }

  async connect(id: string): Promise<PublicConnection> {
    const existing = this.activeAdapters.get(id);
    if (existing) {
      await existing.disconnect().catch(() => {});
    }
    const config = this.getFullConfig(id);
    if (config.engine === 'redis') {
      const dbNum = config.database ? Number.parseInt(config.database, 10) : 0;
      const ping = await pingRedis({
        host: config.host || '127.0.0.1',
        port: Number(config.port) || 6379,
        password: config.password || undefined,
        dbIndex: Number.isInteger(dbNum) && dbNum >= 0 ? dbNum : 0,
      });
      if (!ping.ok) {
        throw new Error(ping.message);
      }
      const { password: _, ...pub } = config;
      return pub;
    }
    const adapter = createAdapter(config.engine);
    await adapter.connect(config);
    this.activeAdapters.set(id, adapter);
    const { password: _, ...pub } = config;
    return pub;
  }

  async disconnect(id: string): Promise<void> {
    const adapter = this.activeAdapters.get(id);
    if (adapter) {
      await adapter.disconnect().catch(() => {});
      this.activeAdapters.delete(id);
    }
  }

  async getAdapter(id: string): Promise<DatabaseAdapter> {
    let adapter = this.activeAdapters.get(id);
    if (!adapter) {
      await this.connect(id);
      adapter = this.activeAdapters.get(id);
    }
    if (!adapter) {
      throw new Error('Gagal mengaktifkan koneksi database.');
    }
    return adapter;
  }
}
