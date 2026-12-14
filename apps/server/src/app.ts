import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  analyzeSqlRisk,
  diffDatabaseSchemas,
  generateDummyRows,
  isPasswordColumnName,
  splitSqlStatements,
  validateTableScopedSql,
  type AlterTableInput,
  type ConnectionConfig,
  type CopyDatabaseInput,
  type CopyTableInput,
  type CreateCompositeIndexInput,
  type CreateDbUserInput,
  type CreateEventInput,
  type CreatePartitionInput,
  type CreateRoutineInput,
  type CreateTableInput,
  type CreateTriggerInput,
  type DatabaseAdapter,
  type DatabaseMaintenanceAction,
  type EngineType,
  type FilterCondition,
  type FindReplaceInput,
  type FriendlyError,
  type HashAlgorithm,
  type ImportDatabaseInput,
  type SavedSnippet,
  type SqlFieldFunction,
  type TrackingLogEntry,
  type UpdateDatabaseOptionsInput,
  type UpdateDbUserInput,
} from '@simpledb/core';
import { BentoEnvManager } from '@simpledb/env-manager';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import {
  AiConfigStore,
  executeApprovedAgentAction,
  listAvailableGeminiModels,
  runGeminiAgentChat,
  type AiChatMessage,
  type PendingAgentAction,
} from './ai-agent.js';
import { ConnectionManager, createAdapter } from './connection-manager.js';
import { applyFieldHashes, applySqlFunctions } from './crypto.js';
import { registerEnvRoutes } from './env-routes.js';
import { pingRedis } from './redis-client.js';
import { registerRedisRoutes } from './redis-routes.js';

const VALID_ENGINES = new Set<EngineType>(['mysql', 'postgres', 'sqlite', 'redis']);

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_') || 'export';
}

function safeXmlTag(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_:-]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `col_${cleaned || 'field'}`;
}

export function toCsvValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  let str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  // Netralisasi CSV Formula Injection saat dibuka di Excel / spreadsheet
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'bigint') return String(val);
  if (typeof val === 'boolean') return val ? '1' : '0';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `'${str.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function toDatabaseFriendlyError(adapter: DatabaseAdapter, err: unknown): FriendlyError {
  const translated = adapter.translateError(err);
  if (translated.code === 'UNKNOWN' && err instanceof Error && err.message) {
    return {
      code: 'VALIDATION_ERROR',
      message: err.message,
      suggestion: '',
      rawMessage: err.message,
    };
  }
  return translated;
}

function buildDbConfirmMismatchError(db: string, actionLabel: string): FriendlyError {
  return {
    code: 'SAFEGUARD_CONFIRM',
    message: 'Konfirmasi nama database tidak cocok.',
    suggestion: `Ketik "${db}" untuk mengonfirmasi ${actionLabel}.`,
    rawMessage: 'confirmDatabaseName mismatch',
  };
}

function unsupportedError(c: Context, message: string, rawMessage: string, suggestion = '') {
  return c.json(
    {
      error: {
        code: 'UNSUPPORTED',
        message,
        suggestion,
        rawMessage,
      },
    },
    400,
  );
}

function validationError(c: Context, message: string, rawMessage: string, suggestion = '') {
  return c.json(
    {
      error: {
        code: 'VALIDATION_ERROR',
        message,
        suggestion,
        rawMessage,
      },
    },
    400,
  );
}

function validateConnectionInput(body: Partial<ConnectionConfig>): string | null {
  if (!body.engine || !VALID_ENGINES.has(body.engine)) {
    return 'Engine database harus mysql, postgres, sqlite, atau redis.';
  }
  if (body.filePath?.includes('\0')) {
    return 'Path file SQLite tidak valid.';
  }
  return null;
}

export function createServerApp(opts?: {
  dataDir?: string;
  envHomeDir?: string;
  envManager?: BentoEnvManager;
  staticDir?: string;
}): Hono {
  const dataDir =
    opts?.dataDir ?? process.env.SIMPLEDB_DATA_DIR ?? path.resolve(process.cwd(), '.data');
  const app = new Hono();
  const manager = new ConnectionManager(dataDir);
  const aiConfigStore = new AiConfigStore(dataDir);
  const envManager = opts?.envManager ?? new BentoEnvManager(opts?.envHomeDir ?? process.env.BENTOENV_HOME);
  const snippetsFile = path.join(dataDir, 'snippets.json');
  const trackingFile = path.join(dataDir, 'tracking.json');

  function readSnippets(): SavedSnippet[] {
    if (!fs.existsSync(snippetsFile)) return [];
    try {
      return JSON.parse(fs.readFileSync(snippetsFile, 'utf8')) as SavedSnippet[];
    } catch {
      return [];
    }
  }

  function writeSnippets(items: SavedSnippet[]): void {
    fs.mkdirSync(path.dirname(snippetsFile), { recursive: true });
    fs.writeFileSync(snippetsFile, JSON.stringify(items, null, 2), 'utf8');
  }

  function readTracking(): TrackingLogEntry[] {
    if (!fs.existsSync(trackingFile)) return [];
    try {
      return JSON.parse(fs.readFileSync(trackingFile, 'utf8')) as TrackingLogEntry[];
    } catch {
      return [];
    }
  }

  function recordTracking(entry: Omit<TrackingLogEntry, 'id' | 'timestamp'>): void {
    try {
      const items = readTracking();
      items.unshift({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        ...entry,
      });
      fs.mkdirSync(path.dirname(trackingFile), { recursive: true });
      fs.writeFileSync(trackingFile, JSON.stringify(items.slice(0, 500), null, 2), 'utf8');
    } catch {
      // Abaikan error IO tracking agar tidak mengganggu operasi utama
    }
  }

  app.use(
    '/api/*',
    cors({
      origin: (origin) => origin || 'http://127.0.0.1:5173',
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  registerEnvRoutes(app, envManager, manager);

  app.onError((err, c) => {
    const message = err instanceof Error ? err.message : String(err);
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Terjadi kesalahan internal pada server SimpleDB.',
          suggestion: 'Periksa log server atau pastikan koneksi database masih aktif.',
          rawMessage: message,
        },
      },
      500,
    );
  });

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.post('/api/connections/test', async (c) => {
    const body = (await c.req.json()) as ConnectionConfig & { keepExistingPassword?: boolean };
    const invalidMsg = validateConnectionInput({ ...body, engine: body.engine || 'mysql' });
    if (invalidMsg) {
      return validationError(c, invalidMsg, invalidMsg);
    }
    const resolved: ConnectionConfig = {
      ...body,
      password:
        body.id && body.keepExistingPassword && !body.password
          ? manager.getStoredPassword(body.id)
          : body.password,
    };
    if (resolved.engine === 'redis') {
      const dbNum = resolved.database ? Number.parseInt(resolved.database, 10) : 0;
      const result = await pingRedis({
        host: resolved.host || '127.0.0.1',
        port: Number(resolved.port) || 6379,
        password: resolved.password || undefined,
        dbIndex: Number.isInteger(dbNum) && dbNum >= 0 ? dbNum : 0,
      });
      return c.json(result, result.ok ? 200 : 400);
    }
    const adapter = createAdapter(resolved.engine || 'mysql');
    const result = await adapter.testConnection(resolved);
    return c.json(result, result.ok ? 200 : 400);
  });

  app.get('/api/connections', (c) => {
    return c.json({ connections: manager.listConnections() });
  });

  app.post('/api/connections', async (c) => {
    const body = (await c.req.json()) as Omit<ConnectionConfig, 'id'> & {
      id?: string;
      keepExistingPassword?: boolean;
    };
    const invalidMsg = validateConnectionInput(body);
    if (invalidMsg) {
      return validationError(c, invalidMsg, invalidMsg);
    }
    const saved = manager.saveConnection(body);
    return c.json({ connection: saved }, 201);
  });

  app.delete('/api/connections/:id', async (c) => {
    await manager.deleteConnection(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.post('/api/connections/:id/connect', async (c) => {
    const id = c.req.param('id');
    try {
      const connection = await manager.connect(id);
      return c.json({ ok: true, connection });
    } catch (err) {
      const conn = manager.listConnections().find((item) => item.id === id);
      if (conn?.engine === 'redis') {
        const msg = err instanceof Error ? err.message : String(err);
        return c.json(
          {
            ok: false,
            error: {
              code: 'REDIS_CONNECT_ERROR',
              message: msg,
              suggestion: 'Pastikan service Redis sedang berjalan dan port sesuai.',
              rawMessage: msg,
            },
          },
          400,
        );
      }
      const adapter = createAdapter(conn?.engine ?? 'mysql');
      return c.json({ ok: false, error: adapter.translateError(err) }, 400);
    }
  });

  app.post('/api/connections/:id/disconnect', async (c) => {
    await manager.disconnect(c.req.param('id'));
    return c.json({ ok: true });
  });

  app.get('/api/db/:connId/databases', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const databases = await adapter.listDatabases();
    return c.json({ databases });
  });

  app.post('/api/db/:connId/databases', async (c) => {
    const connId = c.req.param('connId');
    const adapter = await manager.getAdapter(connId);
    try {
      const { name } = (await c.req.json()) as { name: string };
      await adapter.createDatabase(name);
      recordTracking({ connId, database: name, action: 'CREATE_DATABASE', summary: `Buat database ${name}` });
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/info', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const info = await adapter.getDatabaseInfo(c.req.param('db'));
      return c.json({ info });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/rename', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const adapter = await manager.getAdapter(connId);
    try {
      const { newName } = (await c.req.json()) as { newName: string };
      await adapter.renameDatabase(db, newName);
      recordTracking({
        connId,
        database: newName.trim(),
        action: 'RENAME_DATABASE',
        summary: `Ubah nama database ${db} -> ${newName.trim()}`,
      });
      return c.json({ ok: true, newName: newName.trim() });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/copy', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const adapter = await manager.getAdapter(connId);
    try {
      const body = (await c.req.json()) as CopyDatabaseInput;
      await adapter.copyDatabase(db, body);
      recordTracking({
        connId,
        database: body.targetName.trim(),
        action: 'COPY_DATABASE',
        summary: `Salin database ${db} -> ${body.targetName.trim()} (${body.mode})`,
      });
      return c.json({ ok: true, targetName: body.targetName.trim() }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db', async (c) => {
    const connId = c.req.param('connId');
    const adapter = await manager.getAdapter(connId);
    const db = c.req.param('db');
    const body = (await c.req.json().catch(() => ({}))) as { confirmDatabaseName?: string };
    if (body.confirmDatabaseName !== db) {
      return c.json({ error: buildDbConfirmMismatchError(db, 'penghapusan database') }, 400);
    }
    try {
      await adapter.dropDatabase(db);
      recordTracking({ connId, database: db, action: 'DROP_DATABASE', summary: `Drop database ${db}` });
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/empty', async (c) => {
    const connId = c.req.param('connId');
    const adapter = await manager.getAdapter(connId);
    const db = c.req.param('db');
    const body = (await c.req.json().catch(() => ({}))) as { confirmDatabaseName?: string };
    if (body.confirmDatabaseName !== db) {
      return c.json({ error: buildDbConfirmMismatchError(db, 'penghapusan seluruh tabel') }, 400);
    }
    try {
      const droppedTables = await adapter.emptyDatabase(db);
      recordTracking({
        connId,
        database: db,
        action: 'EMPTY_DATABASE',
        summary: `Kosongkan database ${db} (${droppedTables} tabel dihapus)`,
      });
      return c.json({ ok: true, droppedTables });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/truncate', async (c) => {
    const connId = c.req.param('connId');
    const adapter = await manager.getAdapter(connId);
    const db = c.req.param('db');
    const body = (await c.req.json().catch(() => ({}))) as { confirmDatabaseName?: string };
    if (body.confirmDatabaseName !== db) {
      return c.json({ error: buildDbConfirmMismatchError(db, 'pengosongan isi seluruh tabel') }, 400);
    }
    try {
      const truncatedTables = await adapter.truncateDatabase(db);
      recordTracking({
        connId,
        database: db,
        action: 'TRUNCATE_DATABASE',
        summary: `Truncate seluruh ${truncatedTables} tabel di ${db}`,
      });
      return c.json({ ok: true, truncatedTables });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.patch('/api/db/:connId/:db/options', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.updateDatabaseOptions) {
      return unsupportedError(
        c,
        'Pengubahan charset/collation database hanya didukung oleh MySQL/MariaDB.',
        'updateDatabaseOptions not implemented',
      );
    }
    try {
      const body = (await c.req.json()) as UpdateDatabaseOptionsInput;
      await adapter.updateDatabaseOptions(c.req.param('db'), body);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/maintain', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const { action } = (await c.req.json()) as { action: DatabaseMaintenanceAction };
      const result = await adapter.maintainDatabase(c.req.param('db'), action);
      return c.json({ ok: true, result });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/designer', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const designer = await adapter.getDesignerData(c.req.param('db'));
      return c.json({ designer });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/tables', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const tables = await adapter.listTables(c.req.param('db'));
    return c.json({ tables });
  });

  app.post('/api/db/:connId/:db/tables', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const adapter = await manager.getAdapter(connId);
    try {
      const body = (await c.req.json()) as CreateTableInput;
      await adapter.createTable(db, body);
      recordTracking({ connId, database: db, table: body.name, action: 'CREATE_TABLE', summary: `Buat tabel ${body.name}` });
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/tables/:table', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const db = c.req.param('db');
    const table = c.req.param('table');
    const body = (await c.req.json().catch(() => ({}))) as { confirmTableName?: string };
    if (body.confirmTableName !== table) {
      return c.json(
        {
          error: {
            code: 'SAFEGUARD_CONFIRM',
            message: 'Konfirmasi nama tabel tidak cocok.',
            suggestion: `Ketik "${table}" untuk mengonfirmasi penghapusan tabel.`,
            rawMessage: 'confirmTableName mismatch',
          },
        },
        400,
      );
    }
    try {
      await adapter.dropTable(db, table);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/tables/:table/schema', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const schema = await adapter.getTableSchema(c.req.param('db'), c.req.param('table'));
    return c.json({ schema });
  });

  app.patch('/api/db/:connId/:db/tables/:table/schema', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const table = c.req.param('table');
    const adapter = await manager.getAdapter(connId);
    try {
      const body = (await c.req.json()) as AlterTableInput;
      await adapter.alterTable(db, table, body);
      recordTracking({
        connId,
        database: db,
        table,
        action: `ALTER_TABLE:${body.action}`,
        summary: `Ubah struktur ${table} (${body.action})`,
      });
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/tables/:table/rows', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const page = Math.max(1, Number(c.req.query('page') || 1) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(c.req.query('pageSize') || 25) || 25));
    const sortBy = c.req.query('sortBy') || undefined;
    const sortDir = c.req.query('sortDir') === 'desc' ? 'desc' : 'asc';
    const filtersRaw = c.req.query('filters');
    let filters: FilterCondition[] = [];
    if (filtersRaw) {
      try {
        const parsed = JSON.parse(filtersRaw);
        if (!Array.isArray(parsed)) {
          return validationError(c, 'Parameter filter harus berupa array.', 'filters must be array');
        }
        filters = parsed as FilterCondition[];
      } catch {
        return validationError(c, 'Format JSON parameter filter tidak valid.', 'invalid filters JSON');
      }
    }

    try {
      const result = await adapter.getRows(c.req.param('db'), c.req.param('table'), {
        page,
        pageSize,
        sortBy,
        sortDir,
        filters,
      });
      return c.json(result);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/rows', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const table = c.req.param('table');
    const adapter = await manager.getAdapter(connId);
    try {
      const { data, hashFields, sqlFunctions } = (await c.req.json()) as {
        data: Record<string, unknown>;
        hashFields?: Record<string, HashAlgorithm>;
        sqlFunctions?: Record<string, SqlFieldFunction>;
      };
      const withFn = applySqlFunctions(data, sqlFunctions);
      const processed = await applyFieldHashes(withFn, hashFields);
      await adapter.insertRow(db, table, processed);
      recordTracking({ connId, database: db, table, action: 'INSERT_ROW', summary: `Tambah 1 baris ke ${table}` });
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.patch('/api/db/:connId/:db/tables/:table/rows', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const table = c.req.param('table');
    const adapter = await manager.getAdapter(connId);
    try {
      const { pk, data, hashFields, sqlFunctions } = (await c.req.json()) as {
        pk: Record<string, unknown>;
        data: Record<string, unknown>;
        hashFields?: Record<string, HashAlgorithm>;
        sqlFunctions?: Record<string, SqlFieldFunction>;
      };
      const withFn = applySqlFunctions(data, sqlFunctions);
      const processed = await applyFieldHashes(withFn, hashFields);
      await adapter.updateRow(db, table, pk, processed);
      recordTracking({ connId, database: db, table, action: 'UPDATE_ROW', summary: `Ubah 1 baris pada ${table}` });
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/rows/bulk-update', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const table = c.req.param('table');
    const adapter = await manager.getAdapter(connId);
    try {
      const { pks, data, sqlFunctions } = (await c.req.json()) as {
        pks: Record<string, unknown>[];
        data: Record<string, unknown>;
        sqlFunctions?: Record<string, SqlFieldFunction>;
      };
      const processed = applySqlFunctions(data, sqlFunctions);
      for (const pk of pks) {
        await adapter.updateRow(db, table, pk, processed);
      }
      recordTracking({
        connId,
        database: db,
        table,
        action: 'BULK_UPDATE',
        summary: `Ubah massal ${pks.length} baris di ${table}`,
      });
      return c.json({ ok: true, updated: pks.length });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/find-replace', async (c) => {
    const connId = c.req.param('connId');
    const db = c.req.param('db');
    const table = c.req.param('table');
    const adapter = await manager.getAdapter(connId);
    try {
      const body = (await c.req.json()) as FindReplaceInput;
      const result = await adapter.findAndReplace(db, table, body);
      if (!body.previewOnly && result.updated > 0) {
        recordTracking({
          connId,
          database: db,
          table,
          action: 'FIND_REPLACE',
          summary: `Ganti "${body.find}" -> "${body.replace}" pada kolom ${body.column} (${result.updated} baris)`,
        });
      }
      return c.json({ ok: true, result });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/tables/:table/rows', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const { pks } = (await c.req.json()) as { pks: Record<string, unknown>[] };
      const deleted = await adapter.deleteRows(c.req.param('db'), c.req.param('table'), pks);
      return c.json({ ok: true, deleted });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.post('/api/db/:connId/query', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const { database, sql, confirmDestructive, scope, allowedTable } = (await c.req.json()) as {
      database?: string;
      sql: string;
      confirmDestructive?: boolean;
      scope?: 'database' | 'table';
      allowedTable?: string;
    };

    if (scope === 'table') {
      if (!allowedTable) {
        return c.json(
          {
            error: {
              code: 'TABLE_SCOPE_ONLY',
              message: 'Tabel target tidak ditemukan untuk SQL Tabel.',
              suggestion: 'Pilih tabel di sidebar atau gunakan tab "SQL Database".',
              rawMessage: 'allowedTable required',
            },
          },
          400,
        );
      }
      const scopeCheck = validateTableScopedSql(sql, allowedTable);
      if (!scopeCheck.ok) {
        return c.json(
          {
            error: {
              code: 'TABLE_SCOPE_ONLY',
              message: scopeCheck.reason || 'Query di luar lingkup tabel.',
              suggestion: 'Gunakan tab "SQL Database" di navigasi atas untuk menjalankan semua jenis query atau akses tabel lain.',
              rawMessage: scopeCheck.reason || 'TABLE_SCOPE_ONLY',
            },
          },
          403,
        );
      }
    }

    const riskReport = analyzeSqlRisk(sql);
    if (riskReport.isDestructive && !confirmDestructive) {
      return c.json({ requiresConfirmation: true, riskReport }, 409);
    }

    try {
      const result = await adapter.executeRawQuery(database, sql);
      if (!/^\s*(SELECT|SHOW|DESCRIBE|DESC|EXPLAIN|PRAGMA)\b/i.test(sql)) {
        recordTracking({
          connId: c.req.param('connId'),
          database,
          action: 'RAW_SQL',
          summary: sql.replace(/\s+/g, ' ').slice(0, 120),
          sql,
        });
      }
      return c.json({ result });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/tables/:table/export', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const db = c.req.param('db');
    const table = c.req.param('table');
    const fileBase = safeFilename(table);
    const format = c.req.query('format') || 'csv';

    const { rows } = await adapter.getRows(db, table, { page: 1, pageSize: 5000 });
    const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

    if (format === 'json') {
      return new Response(JSON.stringify(rows, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="${fileBase}.json"`,
        },
      });
    }

    if (format === 'sql') {
      const lines = rows.map((row) => {
        const colSql = cols.map((col) => `\`${col.replace(/`/g, '``')}\``).join(', ');
        const valSql = cols.map((col) => toSqlLiteral(row[col])).join(', ');
        return `INSERT INTO \`${table.replace(/`/g, '``')}\` (${colSql}) VALUES (${valSql});`;
      });
      return new Response(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileBase}.sql"`,
        },
      });
    }

    if (format === 'xml') {
      const escXml = (v: unknown) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      const items = rows
        .map((row) => {
          const fields = cols
            .map((col) => {
              const tag = safeXmlTag(col);
              return `    <${tag}>${escXml(row[col])}</${tag}>`;
            })
            .join('\n');
          return `  <row>\n${fields}\n  </row>`;
        })
        .join('\n');
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<table name="${escXml(table)}">\n${items}\n</table>\n`, {
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileBase}.xml"`,
        },
      });
    }

    if (format === 'yaml') {
      const items = rows
        .map((row) =>
          cols
            .map((col, idx) => {
              const val = row[col] === null || row[col] === undefined ? 'null' : JSON.stringify(row[col]);
              return `${idx === 0 ? '- ' : '  '}${col}: ${val}`;
            })
            .join('\n'),
        )
        .join('\n');
      return new Response(`${items}\n`, {
        headers: {
          'Content-Type': 'text/yaml; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileBase}.yaml"`,
        },
      });
    }

    if (format === 'php') {
      const phpVal = (v: unknown) => {
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
      };
      const items = rows
        .map((row) => {
          const pairs = cols.map((col) => `    '${col.replace(/'/g, "\\'")}' => ${phpVal(row[col])}`).join(',\n');
          return `  array(\n${pairs}\n  )`;
        })
        .join(',\n');
      return new Response(`<?php\n$${table.replace(/[^A-Za-z0-9_]/g, '_')} = array(\n${items}\n);\n`, {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileBase}.php"`,
        },
      });
    }

    if (format === 'markdown') {
      const header = `| ${cols.join(' | ')} |`;
      const sep = `| ${cols.map(() => '---').join(' | ')} |`;
      const body = rows
        .map((r) => `| ${cols.map((c) => String(r[c] ?? 'NULL').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')).join(' | ')} |`)
        .join('\n');
      return new Response(`# ${table}\n\n${header}\n${sep}\n${body}\n`, {
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileBase}.md"`,
        },
      });
    }

    const header = cols.map(toCsvValue).join(',');
    const body = rows.map((r) => cols.map((col) => toCsvValue(r[col])).join(',')).join('\n');
    return new Response(`${header}\n${body}`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileBase}.csv"`,
      },
    });
  });

  app.post('/api/db/:connId/:db/tables/:table/import', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const db = c.req.param('db');
    const table = c.req.param('table');
    try {
      const { rows } = (await c.req.json()) as { rows: Record<string, unknown>[] };
      let inserted = 0;
      for (const row of rows) {
        await adapter.insertRow(db, table, row);
        inserted++;
      }
      return c.json({ ok: true, inserted });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/seed', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const db = c.req.param('db');
    const table = c.req.param('table');
    try {
      const { count, hashPasswords } = (await c.req.json()) as {
        count?: number;
        hashPasswords?: boolean;
      };
      const schema = await adapter.getTableSchema(db, table);
      const fkOptions: Record<string, unknown[]> = {};
      const hashFields: Record<string, HashAlgorithm> = {};

      for (const col of schema.columns) {
        if (hashPasswords !== false && isPasswordColumnName(col.name)) {
          hashFields[col.name] = 'bcrypt';
        }
        if (col.foreignKey) {
          const refRes = await adapter.getRows(db, col.foreignKey.referencedTable, {
            page: 1,
            pageSize: 50,
          });
          fkOptions[col.name] = refRes.rows
            .map((r) => r[col.foreignKey!.referencedColumn])
            .filter((v) => v !== undefined && v !== null);
        }
      }
      const dummyRows = generateDummyRows(schema, count ?? 10, fkOptions);
      for (const row of dummyRows) {
        const processed =
          Object.keys(hashFields).length > 0 ? await applyFieldHashes(row, hashFields) : row;
        await adapter.insertRow(db, table, processed);
      }
      return c.json({ ok: true, inserted: dummyRows.length }, 201);
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/backup', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const db = c.req.param('db');
    const fileBase = safeFilename(db);
    const tablesParam = c.req.query('tables');
    const includeStructure = c.req.query('structure') !== '0';
    const includeData = c.req.query('data') !== '0';
    const useGzip = c.req.query('gzip') === '1';

    const dump = await adapter.exportDatabaseSql(db, {
      tables: tablesParam ? tablesParam.split(',').filter(Boolean) : undefined,
      includeStructure,
      includeData,
    });

    if (useGzip) {
      const gz = zlib.gzipSync(Buffer.from(dump, 'utf8'));
      return new Response(gz, {
        headers: {
          'Content-Type': 'application/gzip',
          'Content-Disposition': `attachment; filename="${fileBase}-backup.sql.gz"`,
        },
      });
    }

    return new Response(dump, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileBase}-backup.sql"`,
      },
    });
  });

  app.get('/api/db/:connId/:db/tables/:table/indexes', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const indexes = await adapter.getTableIndexes(c.req.param('db'), c.req.param('table'));
      return c.json({ indexes });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/indexes', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const body = (await c.req.json()) as CreateCompositeIndexInput;
      await adapter.createCompositeIndex(c.req.param('db'), c.req.param('table'), body);
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/tables/:table/ddl', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const ddl = await adapter.getTableDdl(c.req.param('db'), c.req.param('table'));
      return c.json({ ddl });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/copy', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const body = (await c.req.json()) as CopyTableInput;
      await adapter.copyTable(c.req.param('db'), c.req.param('table'), body);
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/truncate', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      await adapter.truncateTable(c.req.param('db'), c.req.param('table'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/objects', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const objects = await adapter.listDatabaseObjects(c.req.param('db'));
      return c.json({ objects });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/views', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const { name, selectSql } = (await c.req.json()) as { name: string; selectSql: string };
      await adapter.createView(c.req.param('db'), name, selectSql);
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/views/:name', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      await adapter.dropView(c.req.param('db'), c.req.param('name'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/triggers', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.createTrigger) {
      return unsupportedError(
        c,
        'Pembuatan trigger visual belum didukung engine ini.',
        'createTrigger not supported',
        'Gunakan tab SQL Database untuk membuat trigger manual.',
      );
    }
    try {
      const body = (await c.req.json()) as CreateTriggerInput;
      await adapter.createTrigger(c.req.param('db'), body);
      recordTracking({
        connId: c.req.param('connId'),
        database: c.req.param('db'),
        table: body.table,
        action: 'CREATE_TRIGGER',
        summary: `Buat trigger ${body.name} (${body.timing} ${body.event})`,
      });
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/triggers/:name', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const table = c.req.query('table') || undefined;
      await adapter.dropTrigger(c.req.param('db'), c.req.param('name'), table);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/routines', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.createRoutine) {
      return unsupportedError(
        c,
        'Engine ini tidak mendukung Stored Procedure/Function.',
        'createRoutine not supported',
      );
    }
    try {
      const body = (await c.req.json()) as CreateRoutineInput;
      await adapter.createRoutine(c.req.param('db'), body);
      recordTracking({
        connId: c.req.param('connId'),
        database: c.req.param('db'),
        action: 'CREATE_ROUTINE',
        summary: `Buat ${body.type} ${body.name}`,
      });
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/routines/:type/:name', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.dropRoutine) {
      return unsupportedError(
        c,
        'Engine ini tidak mendukung penghapusan routine/procedure.',
        'dropRoutine not supported',
      );
    }
    try {
      const type = c.req.param('type').toUpperCase() === 'FUNCTION' ? 'FUNCTION' : 'PROCEDURE';
      await adapter.dropRoutine(c.req.param('db'), c.req.param('name'), type);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/events', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.createEvent) {
      return unsupportedError(
        c,
        'Events Scheduler hanya tersedia pada MySQL/MariaDB.',
        'createEvent not supported',
      );
    }
    try {
      const body = (await c.req.json()) as CreateEventInput;
      await adapter.createEvent(c.req.param('db'), body);
      recordTracking({
        connId: c.req.param('connId'),
        database: c.req.param('db'),
        action: 'CREATE_EVENT',
        summary: `Buat event ${body.name} (EVERY ${body.interval})`,
      });
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/events/:name', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.dropEvent) {
      return c.json({ ok: false }, 400);
    }
    try {
      await adapter.dropEvent(c.req.param('db'), c.req.param('name'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/tables/:table/partitions', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.getTablePartitions) {
      return c.json({ supported: false, partitions: [] });
    }
    try {
      const partitions = await adapter.getTablePartitions(
        c.req.param('db'),
        c.req.param('table'),
      );
      return c.json({ supported: true, partitions });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/:db/tables/:table/partitions', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.createTablePartition) {
      return unsupportedError(
        c,
        'Partisi tabel visual hanya tersedia pada MySQL/MariaDB.',
        'createTablePartition not supported',
      );
    }
    try {
      const body = (await c.req.json()) as CreatePartitionInput;
      await adapter.createTablePartition(c.req.param('db'), c.req.param('table'), body);
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/:db/tables/:table/partitions', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.removeTablePartitioning) {
      return c.json({ ok: false }, 400);
    }
    try {
      await adapter.removeTablePartitioning(c.req.param('db'), c.req.param('table'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/:db/search', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const keyword = c.req.query('q') ?? '';
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') || 10) || 10));
    try {
      const results = await adapter.searchDatabase(c.req.param('db'), keyword, limit);
      return c.json({ results });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/server-status', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.getServerStatus) {
      return c.json({
        status: { engine: adapter.engine, version: adapter.engine, processes: [] },
      });
    }
    try {
      const status = await adapter.getServerStatus();
      return c.json({ status });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/server-variables', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.getServerVariables) {
      return c.json({ variables: [] });
    }
    try {
      const variables = await adapter.getServerVariables();
      return c.json({ variables });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.post('/api/db/:connId/server-variables', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.setServerVariable) {
      return unsupportedError(
        c,
        'Engine ini tidak mendukung pengubahan variabel runtime.',
        'setServerVariable not supported',
      );
    }
    try {
      const { name, value } = (await c.req.json()) as { name: string; value: string };
      await adapter.setServerVariable(name, value);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/tracking', (c) => {
    const connId = c.req.param('connId');
    const db = c.req.query('db');
    const items = readTracking().filter(
      (entry) => entry.connId === connId && (!db || entry.database === db),
    );
    return c.json({ logs: items });
  });

  app.delete('/api/db/:connId/tracking', (c) => {
    const connId = c.req.param('connId');
    const next = readTracking().filter((entry) => entry.connId !== connId);
    fs.mkdirSync(path.dirname(trackingFile), { recursive: true });
    fs.writeFileSync(trackingFile, JSON.stringify(next, null, 2), 'utf8');
    return c.json({ ok: true });
  });

  app.post('/api/db/:connId/processes/:pid/kill', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.killProcess) {
      return unsupportedError(
        c,
        'Engine ini tidak mendukung penghentian proses query.',
        'killProcess not supported',
      );
    }
    try {
      await adapter.killProcess(c.req.param('pid'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/schema-diff', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const source = c.req.query('source') ?? '';
    const target = c.req.query('target') ?? '';
    if (!source || !target) {
      return validationError(
        c,
        'Pilih database sumber dan target untuk dibandingkan.',
        'source and target required',
      );
    }
    try {
      const [srcData, dstData] = await Promise.all([
        adapter.getDesignerData(source),
        adapter.getDesignerData(target),
      ]);
      const diff = diffDatabaseSchemas(srcData, dstData, adapter.engine);
      return c.json({ diff });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/snippets', (c) => {
    return c.json({ snippets: readSnippets() });
  });

  app.post('/api/snippets', async (c) => {
    const { name, sql, database } = (await c.req.json()) as {
      name: string;
      sql: string;
      database?: string;
    };
    if (!name?.trim() || !sql?.trim()) {
      return validationError(
        c,
        'Nama dan isi SQL snippet tidak boleh kosong.',
        'name and sql required',
      );
    }
    const items = readSnippets();
    const snippet: SavedSnippet = {
      id: crypto.randomUUID(),
      name: name.trim(),
      sql,
      database: database || undefined,
      createdAt: new Date().toISOString(),
    };
    items.unshift(snippet);
    writeSnippets(items);
    return c.json({ snippet }, 201);
  });

  app.delete('/api/snippets/:id', (c) => {
    const id = c.req.param('id');
    const next = readSnippets().filter((s) => s.id !== id);
    writeSnippets(next);
    return c.json({ ok: true });
  });

  app.post('/api/db/:connId/:db/import-sql', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    const db = c.req.param('db');
    try {
      const body = (await c.req.json()) as ImportDatabaseInput;
      if (!body.sqlText?.trim()) {
        return c.json(
          {
            error: {
              code: 'EMPTY_SQL',
              message: 'File atau teks SQL masih kosong.',
              suggestion: 'Pilih file .sql atau tempel perintah SQL terlebih dahulu.',
              rawMessage: 'Empty sqlText',
            },
          },
          400,
        );
      }

      if (body.createDatabaseIfMissing) {
        const existingDbs = await adapter.listDatabases();
        if (!existingDbs.includes(db)) {
          await adapter.createDatabase(db);
        }
      }

      const allStatements = splitSqlStatements(body.sqlText);
      const ignoreUse = body.ignoreUseStatements !== false;
      const statements = ignoreUse
        ? allStatements.filter((s) => !/^\s*USE\s+/i.test(s))
        : allStatements;
      const skipped = allStatements.length - statements.length;

      const outcome = await adapter.importSql(db, statements, {
        disableForeignKeyChecks: body.disableForeignKeyChecks ?? true,
        continueOnError: body.continueOnError ?? false,
      });

      return c.json({
        ok: true,
        database: db,
        skipped,
        ...outcome,
      });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.get('/api/db/:connId/users', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.listUsers) {
      return c.json({ supported: false, users: [] });
    }
    try {
      const users = await adapter.listUsers();
      return c.json({ supported: true, users });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.post('/api/db/:connId/users', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.createUser) {
      return unsupportedError(
        c,
        'Engine database ini tidak menggunakan manajemen user SQL.',
        'createUser not implemented',
        'Gunakan MySQL/MariaDB atau PostgreSQL untuk fitur ini.',
      );
    }
    try {
      const body = (await c.req.json()) as CreateDbUserInput;
      await adapter.createUser(body);
      return c.json({ ok: true }, 201);
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.patch('/api/db/:connId/users', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.updateUser) {
      return unsupportedError(
        c,
        'Edit user belum didukung pada engine database ini.',
        'updateUser not supported',
      );
    }
    try {
      const body = (await c.req.json()) as UpdateDbUserInput;
      await adapter.updateUser(body);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: toDatabaseFriendlyError(adapter, err) }, 400);
    }
  });

  app.delete('/api/db/:connId/users', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    if (!adapter.dropUser) {
      return c.json({ ok: false }, 400);
    }
    try {
      const { username, host } = (await c.req.json()) as { username: string; host: string };
      await adapter.dropUser(username, host);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  app.get('/api/ai/config', (c) => {
    return c.json(aiConfigStore.getPublicConfig());
  });

  app.get('/api/ai/models', async (c) => {
    const models = await listAvailableGeminiModels(aiConfigStore);
    return c.json({ models });
  });

  app.post('/api/ai/config', async (c) => {
    try {
      const { apiKey, model } = (await c.req.json()) as { apiKey?: string; model?: string };
      return c.json(aiConfigStore.saveConfig(apiKey, model));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return validationError(c, msg, msg);
    }
  });

  app.delete('/api/ai/config', (c) => {
    aiConfigStore.clearConfig();
    return c.json(aiConfigStore.getPublicConfig());
  });

  app.post('/api/db/:connId/ai/chat', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const { database, messages } = (await c.req.json()) as {
        database: string;
        messages: AiChatMessage[];
      };
      const result = await runGeminiAgentChat({
        adapter,
        database,
        messages,
        configStore: aiConfigStore,
        signal: c.req.raw.signal,
      });
      return c.json(result);
    } catch (err) {
      if (c.req.raw.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return c.json(
          {
            error: {
              code: 'ABORTED',
              message: 'Permintaan AI dibatalkan.',
              suggestion: 'Kirim ulang pesan kapan saja saat siap.',
              rawMessage: 'Aborted by client',
            },
          },
          400,
        );
      }
      const rawMessage = err instanceof Error ? err.message : String(err);
      const lower = rawMessage.toLowerCase();
      const isHighDemand =
        rawMessage.startsWith('HIGH_DEMAND:') ||
        lower.includes('high demand') ||
        lower.includes('overloaded') ||
        lower.includes('429') ||
        lower.includes('503');
      const cleanRaw = rawMessage.replace(/^HIGH_DEMAND:\s*/, '');
      const code = isHighDemand ? 'HIGH_DEMAND' : 'AI_ERROR';
      const message = isHighDemand
        ? `Server model Gemini sedang padat (High Demand). (${cleanRaw})`
        : cleanRaw;
      const suggestion = isHighDemand
        ? 'Pilih model Gemini lain di Pengaturan AI, atau tunggu beberapa detik lalu coba lagi.'
        : lower.includes('api key') || lower.includes('401') || lower.includes('403')
          ? 'API Key tidak valid atau belum diaktifkan. Periksa Gemini API Key di Pengaturan AI.'
          : 'Koneksi ke Google Gemini terputus atau timeout. Periksa internet/firewall Anda lalu coba lagi.';
      return c.json(
        {
          error: {
            code,
            message,
            suggestion,
            rawMessage: cleanRaw,
          },
        },
        isHighDemand ? 503 : 400,
      );
    }
  });

  app.post('/api/db/:connId/ai/execute-action', async (c) => {
    const adapter = await manager.getAdapter(c.req.param('connId'));
    try {
      const { action } = (await c.req.json()) as { action: PendingAgentAction };
      if (!action || !action.type) {
        return validationError(c, 'Aksi agent tidak valid.', 'action.type required');
      }
      const outcome = await executeApprovedAgentAction(adapter, action);
      return c.json(outcome);
    } catch (err) {
      return c.json({ error: adapter.translateError(err) }, 400);
    }
  });

  registerRedisRoutes(app, manager);

  const staticDir = opts?.staticDir ?? process.env.SIMPLEDB_STATIC_DIR;
  if (staticDir && fs.existsSync(staticDir)) {
    const resolvedRoot = path.resolve(staticDir);
    const mimeMap: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.ico': 'image/x-icon',
      '.json': 'application/json; charset=utf-8',
      '.woff2': 'font/woff2',
    };
    app.get('*', (c) => {
      const reqPath = c.req.path === '/' ? 'index.html' : c.req.path.replace(/^\/+/, '');
      const candidate = path.resolve(resolvedRoot, reqPath);
      if (
        (candidate === resolvedRoot || candidate.startsWith(`${resolvedRoot}${path.sep}`)) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        const ext = path.extname(candidate).toLowerCase();
        return new Response(fs.readFileSync(candidate), {
          headers: { 'Content-Type': mimeMap[ext] ?? 'application/octet-stream' },
        });
      }
      const indexHtml = path.join(resolvedRoot, 'index.html');
      if (fs.existsSync(indexHtml)) {
        return c.html(fs.readFileSync(indexHtml, 'utf8'));
      }
      return c.text('Not Found', 404);
    });
  }

  return app;
}
