import type {
  AlterTableInput,
  ConnectionConfig,
  CopyDatabaseInput,
  CopyTableInput,
  CreateCompositeIndexInput,
  CreateDbUserInput,
  CreateEventInput,
  CreatePartitionInput,
  CreateRoutineInput,
  CreateTableInput,
  CreateTriggerInput,
  DatabaseInfo,
  DatabaseMaintenanceAction,
  DatabaseMaintenanceResult,
  DbObjectsSummary,
  DbUserInfo,
  DesignerData,
  FilterCondition,
  FindReplaceInput,
  FindReplaceResult,
  FriendlyError,
  GlobalSearchResultItem,
  HashAlgorithm,
  ImportDatabaseInput,
  ImportDatabaseResult,
  PublicConnection,
  QueryResult,
  RowsResult,
  SavedSnippet,
  SchemaDiffResult,
  ServerStatusInfo,
  ServerVariableInfo,
  SqlFieldFunction,
  SqlRiskReport,
  TableIndexInfo,
  TablePartitionInfo,
  TableSchema,
  TableSummary,
  TrackingLogEntry,
  UpdateDatabaseOptionsInput,
  UpdateDbUserInput,
} from '@simpledb/core';

export interface PendingAgentAction {
  id: string;
  type: 'CREATE_TABLE' | 'ALTER_TABLE' | 'SEED_TABLE' | 'SQL_ACTION';
  summary: string;
  database?: string;
  table?: string;
  count?: number;
  input?: CreateTableInput | AlterTableInput;
  sql?: string;
  isDestructive?: boolean;
  riskReasons?: string[];
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiChatResponse {
  reply: string;
  executedSqls: string[];
  queryResults: QueryResult[];
  pendingActions: PendingAgentAction[];
  tokenUsage?: { promptTokens: number; outputTokens: number; totalTokens: number };
}

export class ApiError extends Error {
  friendly?: FriendlyError;
  requiresConfirmation?: boolean;
  riskReport?: SqlRiskReport;

  constructor(
    message: string,
    opts?: {
      friendly?: FriendlyError;
      requiresConfirmation?: boolean;
      riskReport?: SqlRiskReport;
    },
  ) {
    super(message);
    this.friendly = opts?.friendly;
    this.requiresConfirmation = opts?.requiresConfirmation;
    this.riskReport = opts?.riskReport;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 409 && data.requiresConfirmation) {
      throw new ApiError('Konfirmasi perintah berisiko diperlukan.', {
        requiresConfirmation: true,
        riskReport: data.riskReport as SqlRiskReport,
      });
    }
    const friendly = data.error as FriendlyError | undefined;
    if (!friendly && res.status >= 500) {
      throw new ApiError('Server backend SimpleDB (port 3001) tidak merespons.', {
        friendly: {
          code: 'SERVER_OFFLINE',
          message: 'Server backend SimpleDB (port 3001) belum berjalan atau sedang mati.',
          suggestion:
            'Hentikan proses lama lalu jalankan "pnpm dev" dari root folder database-client agar server API (3001) dan web (5173) menyala bersamaan.',
          rawMessage: `HTTP ${res.status} from ${url}`,
        },
      });
    }
    throw new ApiError(friendly?.message || 'Permintaan gagal diproses.', { friendly });
  }
  return data as T;
}

export const api = {
  testConnection: (
    config: Omit<ConnectionConfig, 'id'> & { id?: string; keepExistingPassword?: boolean },
  ) =>
    request<{ ok: boolean; version?: string; error?: FriendlyError }>('/api/connections/test', {
      method: 'POST',
      body: JSON.stringify(config),
    }),

  listConnections: () => request<{ connections: PublicConnection[] }>('/api/connections'),

  saveConnection: (
    config: Omit<ConnectionConfig, 'id'> & { id?: string; keepExistingPassword?: boolean },
  ) =>
    request<{ connection: PublicConnection }>('/api/connections', {
      method: 'POST',
      body: JSON.stringify(config),
    }),

  deleteConnection: (id: string) =>
    request<{ ok: boolean }>(`/api/connections/${id}`, { method: 'DELETE' }),

  connect: (id: string) =>
    request<{ ok: boolean; connection: PublicConnection }>(`/api/connections/${id}/connect`, {
      method: 'POST',
    }),

  disconnect: (id: string) =>
    request<{ ok: boolean }>(`/api/connections/${id}/disconnect`, { method: 'POST' }),

  listDatabases: (connId: string) =>
    request<{ databases: string[] }>(`/api/db/${connId}/databases`),

  createDatabase: (connId: string, name: string) =>
    request<{ ok: boolean }>(`/api/db/${connId}/databases`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  getDatabaseInfo: (connId: string, db: string) =>
    request<{ info: DatabaseInfo }>(`/api/db/${connId}/${encodeURIComponent(db)}/info`),

  renameDatabase: (connId: string, db: string, newName: string) =>
    request<{ ok: boolean; newName: string }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/rename`,
      { method: 'POST', body: JSON.stringify({ newName }) },
    ),

  copyDatabase: (connId: string, db: string, input: CopyDatabaseInput) =>
    request<{ ok: boolean; targetName: string }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/copy`,
      { method: 'POST', body: JSON.stringify(input) },
    ),

  dropDatabase: (connId: string, db: string, confirmDatabaseName: string) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmDatabaseName }),
    }),

  emptyDatabase: (connId: string, db: string, confirmDatabaseName: string) =>
    request<{ ok: boolean; droppedTables: number }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/empty`,
      { method: 'POST', body: JSON.stringify({ confirmDatabaseName }) },
    ),

  truncateDatabase: (connId: string, db: string, confirmDatabaseName: string) =>
    request<{ ok: boolean; truncatedTables: number }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/truncate`,
      { method: 'POST', body: JSON.stringify({ confirmDatabaseName }) },
    ),

  updateDatabaseOptions: (connId: string, db: string, input: UpdateDatabaseOptionsInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}/options`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  maintainDatabase: (connId: string, db: string, action: DatabaseMaintenanceAction) =>
    request<{ ok: boolean; result: DatabaseMaintenanceResult }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/maintain`,
      { method: 'POST', body: JSON.stringify({ action }) },
    ),

  listTables: (connId: string, db: string) =>
    request<{ tables: TableSummary[] }>(`/api/db/${connId}/${encodeURIComponent(db)}/tables`),

  getDesigner: (connId: string, db: string) =>
    request<{ designer: DesignerData }>(`/api/db/${connId}/${encodeURIComponent(db)}/designer`),

  createTable: (connId: string, db: string, input: CreateTableInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}/tables`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  dropTable: (connId: string, db: string, table: string, confirmTableName: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirmTableName }),
      },
    ),

  getSchema: (connId: string, db: string, table: string) =>
    request<{ schema: TableSchema }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/schema`,
    ),

  alterTable: (connId: string, db: string, table: string, input: AlterTableInput) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/schema`,
      { method: 'PATCH', body: JSON.stringify(input) },
    ),

  getTableIndexes: (connId: string, db: string, table: string) =>
    request<{ indexes: TableIndexInfo[] }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/indexes`,
    ),

  createCompositeIndex: (
    connId: string,
    db: string,
    table: string,
    input: CreateCompositeIndexInput,
  ) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/indexes`,
      { method: 'POST', body: JSON.stringify(input) },
    ),

  getTableDdl: (connId: string, db: string, table: string) =>
    request<{ ddl: string }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/ddl`,
    ),

  copyTable: (connId: string, db: string, table: string, input: CopyTableInput) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/copy`,
      { method: 'POST', body: JSON.stringify(input) },
    ),

  truncateTable: (connId: string, db: string, table: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/truncate`,
      { method: 'POST' },
    ),

  listDatabaseObjects: (connId: string, db: string) =>
    request<{ objects: DbObjectsSummary }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/objects`,
    ),

  createView: (connId: string, db: string, name: string, selectSql: string) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}/views`, {
      method: 'POST',
      body: JSON.stringify({ name, selectSql }),
    }),

  dropView: (connId: string, db: string, name: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/views/${encodeURIComponent(name)}`,
      { method: 'DELETE' },
    ),

  createTrigger: (connId: string, db: string, input: CreateTriggerInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}/triggers`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  dropTrigger: (connId: string, db: string, name: string, table?: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/triggers/${encodeURIComponent(name)}${
        table ? `?table=${encodeURIComponent(table)}` : ''
      }`,
      { method: 'DELETE' },
    ),

  createRoutine: (connId: string, db: string, input: CreateRoutineInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}/routines`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  dropRoutine: (connId: string, db: string, type: 'PROCEDURE' | 'FUNCTION', name: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/routines/${type}/${encodeURIComponent(name)}`,
      { method: 'DELETE' },
    ),

  createEvent: (connId: string, db: string, input: CreateEventInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/${encodeURIComponent(db)}/events`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  dropEvent: (connId: string, db: string, name: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/events/${encodeURIComponent(name)}`,
      { method: 'DELETE' },
    ),

  getTablePartitions: (connId: string, db: string, table: string) =>
    request<{ supported: boolean; partitions: TablePartitionInfo[] }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/partitions`,
    ),

  createTablePartition: (connId: string, db: string, table: string, input: CreatePartitionInput) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/partitions`,
      { method: 'POST', body: JSON.stringify(input) },
    ),

  removeTablePartitioning: (connId: string, db: string, table: string) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/partitions`,
      { method: 'DELETE' },
    ),

  getServerVariables: (connId: string) =>
    request<{ variables: ServerVariableInfo[] }>(`/api/db/${connId}/server-variables`),

  setServerVariable: (connId: string, name: string, value: string) =>
    request<{ ok: boolean }>(`/api/db/${connId}/server-variables`, {
      method: 'POST',
      body: JSON.stringify({ name, value }),
    }),

  getTrackingLogs: (connId: string, db?: string) =>
    request<{ logs: TrackingLogEntry[] }>(
      `/api/db/${connId}/tracking${db ? `?db=${encodeURIComponent(db)}` : ''}`,
    ),

  clearTrackingLogs: (connId: string) =>
    request<{ ok: boolean }>(`/api/db/${connId}/tracking`, { method: 'DELETE' }),

  searchDatabase: (connId: string, db: string, q: string) =>
    request<{ results: GlobalSearchResultItem[] }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/search?q=${encodeURIComponent(q)}`,
    ),

  getServerStatus: (connId: string) =>
    request<{ status: ServerStatusInfo }>(`/api/db/${connId}/server-status`),

  killProcess: (connId: string, pid: string | number) =>
    request<{ ok: boolean }>(`/api/db/${connId}/processes/${pid}/kill`, { method: 'POST' }),

  getSchemaDiff: (connId: string, source: string, target: string) =>
    request<{ diff: SchemaDiffResult }>(
      `/api/db/${connId}/schema-diff?source=${encodeURIComponent(source)}&target=${encodeURIComponent(target)}`,
    ),

  listSnippets: () => request<{ snippets: SavedSnippet[] }>('/api/snippets'),

  saveSnippet: (name: string, sql: string, database?: string) =>
    request<{ snippet: SavedSnippet }>('/api/snippets', {
      method: 'POST',
      body: JSON.stringify({ name, sql, database }),
    }),

  deleteSnippet: (id: string) =>
    request<{ ok: boolean }>(`/api/snippets/${id}`, { method: 'DELETE' }),

  getRows: (
    connId: string,
    db: string,
    table: string,
    opts: { page: number; pageSize: number; sortBy?: string; sortDir?: 'asc' | 'desc'; filters?: FilterCondition[] },
  ) => {
    const params = new URLSearchParams({
      page: String(opts.page),
      pageSize: String(opts.pageSize),
    });
    if (opts.sortBy) params.set('sortBy', opts.sortBy);
    if (opts.sortDir) params.set('sortDir', opts.sortDir);
    if (opts.filters && opts.filters.length > 0) params.set('filters', JSON.stringify(opts.filters));
    return request<RowsResult>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/rows?${params.toString()}`,
    );
  },

  insertRow: (
    connId: string,
    db: string,
    table: string,
    data: Record<string, unknown>,
    hashFields?: Record<string, HashAlgorithm>,
    sqlFunctions?: Record<string, SqlFieldFunction>,
  ) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/rows`,
      { method: 'POST', body: JSON.stringify({ data, hashFields, sqlFunctions }) },
    ),

  updateRow: (
    connId: string,
    db: string,
    table: string,
    pk: Record<string, unknown>,
    data: Record<string, unknown>,
    hashFields?: Record<string, HashAlgorithm>,
    sqlFunctions?: Record<string, SqlFieldFunction>,
  ) =>
    request<{ ok: boolean }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/rows`,
      { method: 'PATCH', body: JSON.stringify({ pk, data, hashFields, sqlFunctions }) },
    ),

  bulkUpdateRows: (
    connId: string,
    db: string,
    table: string,
    pks: Record<string, unknown>[],
    data: Record<string, unknown>,
    sqlFunctions?: Record<string, SqlFieldFunction>,
  ) =>
    request<{ ok: boolean; updated: number }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/rows/bulk-update`,
      { method: 'POST', body: JSON.stringify({ pks, data, sqlFunctions }) },
    ),

  findAndReplace: (connId: string, db: string, table: string, input: FindReplaceInput) =>
    request<{ ok: boolean; result: FindReplaceResult }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/find-replace`,
      { method: 'POST', body: JSON.stringify(input) },
    ),

  deleteRows: (connId: string, db: string, table: string, pks: Record<string, unknown>[]) =>
    request<{ ok: boolean; deleted: number }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/rows`,
      { method: 'DELETE', body: JSON.stringify({ pks }) },
    ),

  executeQuery: (
    connId: string,
    database: string | undefined,
    sql: string,
    confirmDestructive = false,
    opts?: { scope?: 'database' | 'table'; allowedTable?: string },
  ) =>
    request<{ result: QueryResult }>(`/api/db/${connId}/query`, {
      method: 'POST',
      body: JSON.stringify({
        database,
        sql,
        confirmDestructive,
        scope: opts?.scope ?? 'database',
        allowedTable: opts?.allowedTable,
      }),
    }),

  importRows: (connId: string, db: string, table: string, rows: Record<string, unknown>[]) =>
    request<{ ok: boolean; inserted: number }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/import`,
      { method: 'POST', body: JSON.stringify({ rows }) },
    ),

  seedTable: (connId: string, db: string, table: string, count: number, hashPasswords = true) =>
    request<{ ok: boolean; inserted: number }>(
      `/api/db/${connId}/${encodeURIComponent(db)}/tables/${encodeURIComponent(table)}/seed`,
      { method: 'POST', body: JSON.stringify({ count, hashPasswords }) },
    ),

  importSql: (
    connId: string,
    db: string,
    sqlText: string,
    opts?: Omit<ImportDatabaseInput, 'sqlText'>,
  ) =>
    request<{ ok: boolean } & ImportDatabaseResult>(
      `/api/db/${connId}/${encodeURIComponent(db)}/import-sql`,
      { method: 'POST', body: JSON.stringify({ sqlText, ...opts }) },
    ),

  listUsers: (connId: string) =>
    request<{ supported: boolean; users: DbUserInfo[] }>(`/api/db/${connId}/users`),

  createUser: (connId: string, input: CreateDbUserInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/users`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateUser: (connId: string, input: UpdateDbUserInput) =>
    request<{ ok: boolean }>(`/api/db/${connId}/users`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  dropUser: (connId: string, username: string, host: string) =>
    request<{ ok: boolean }>(`/api/db/${connId}/users`, {
      method: 'DELETE',
      body: JSON.stringify({ username, host }),
    }),

  getAiConfig: () => request<{ configured: boolean; model: string }>('/api/ai/config'),

  getAiModels: () => request<{ models: string[] }>('/api/ai/models'),

  saveAiConfig: (apiKey: string | undefined, model: string) =>
    request<{ configured: boolean; model: string }>('/api/ai/config', {
      method: 'POST',
      body: JSON.stringify({ apiKey, model }),
    }),

  clearAiConfig: () =>
    request<{ configured: boolean; model: string }>('/api/ai/config', { method: 'DELETE' }),

  aiChat: (connId: string, database: string, messages: AiChatMessage[], signal?: AbortSignal) =>
    request<AiChatResponse>(`/api/db/${connId}/ai/chat`, {
      method: 'POST',
      body: JSON.stringify({ database, messages }),
      signal,
    }),

  aiExecuteAction: (connId: string, action: PendingAgentAction) =>
    request<{ ok: boolean; message: string; result?: QueryResult }>(
      `/api/db/${connId}/ai/execute-action`,
      { method: 'POST', body: JSON.stringify({ action }) },
    ),

  // ---------- BentoEnv Local Stack & Service Manager ----------
  getEnvStatus: () => request<EnvStatusResponse>('/api/env/status'),

  getEnvCatalog: (refresh = false) =>
    request<EnvCatalogResponse>(`/api/env/catalog${refresh ? '?refresh=1' : ''}`),

  updateEnvSettings: (patch: Partial<EnvSettings>) =>
    request<{ settings: EnvSettings }>('/api/env/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  registerEnvModule: (moduleId: EnvStackModuleId, version: string, installDir: string) =>
    request<{ installed: EnvInstalledVersionRecord }>(
      `/api/env/modules/${encodeURIComponent(moduleId)}/register`,
      { method: 'POST', body: JSON.stringify({ version, installDir }) },
    ),

  installEnvModule: (moduleId: EnvStackModuleId, version: string) =>
    request<{ job: EnvDownloadJobState }>(
      `/api/env/modules/${encodeURIComponent(moduleId)}/install`,
      { method: 'POST', body: JSON.stringify({ version }) },
    ),

  activateEnvModule: (moduleId: EnvStackModuleId, version: string) =>
    request<{ ok: boolean }>(`/api/env/modules/${encodeURIComponent(moduleId)}/activate`, {
      method: 'POST',
      body: JSON.stringify({ version }),
    }),

  uninstallEnvModule: (moduleId: EnvStackModuleId, version: string) =>
    request<{ ok: boolean }>(
      `/api/env/modules/${encodeURIComponent(moduleId)}/versions/${encodeURIComponent(version)}`,
      { method: 'DELETE' },
    ),

  startEnvService: async (
    moduleId: EnvStackModuleId,
    opts?: { version?: string; port?: number; resolution?: 'takeover' | 'shift' },
  ): Promise<EnvStartServiceResult> => {
    const res = await fetch(`/api/env/services/${encodeURIComponent(moduleId)}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts ?? {}),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 409 && data.requiresResolution) {
      return {
        ok: false,
        requiresResolution: true,
        conflict: data.conflict as EnvPortConflictInfo,
      };
    }
    if (!res.ok) {
      const friendly = data.error as FriendlyError | undefined;
      throw new ApiError(friendly?.message || 'Gagal menjalankan service.', { friendly });
    }
    return data as unknown as EnvStartServiceResult;
  },

  stopEnvService: (moduleId: EnvStackModuleId) =>
    request<{ ok: boolean }>(`/api/env/services/${encodeURIComponent(moduleId)}/stop`, {
      method: 'POST',
    }),

  stopAllEnvServices: () =>
    request<{ ok: boolean }>('/api/env/services/stop-all', { method: 'POST' }),

  reloadEnvService: (moduleId: EnvStackModuleId) =>
    request<EnvReloadServiceOutcome>(
      `/api/env/services/${encodeURIComponent(moduleId)}/reload`,
      { method: 'POST' },
    ),

  listEnvBackups: () =>
    request<{ backups: EnvBackupEntry[]; backupsDir: string }>('/api/env/backups'),

  runEnvBackup: (engines?: Array<'mysql' | 'mariadb' | 'postgres'>) =>
    request<EnvBackupRunResult>('/api/env/backups/run', {
      method: 'POST',
      body: JSON.stringify(engines ? { engines } : {}),
    }),

  deleteEnvBackup: (fileName: string) =>
    request<{ ok: boolean }>(`/api/env/backups/${encodeURIComponent(fileName)}`, {
      method: 'DELETE',
    }),

  getEnvBackupDownloadUrl: (fileName: string) =>
    `/api/env/backups/${encodeURIComponent(fileName)}/download`,

  getRedisInfo: (connId: string, db = '0') =>
    request<RedisServerSummary>(
      `/api/redis/${encodeURIComponent(connId)}/info?db=${encodeURIComponent(db)}`,
    ),

  scanRedisKeys: (connId: string, params?: { pattern?: string; cursor?: string; count?: number; db?: string }) => {
    const qs = new URLSearchParams();
    if (params?.pattern) qs.set('pattern', params.pattern);
    if (params?.cursor) qs.set('cursor', params.cursor);
    if (params?.count) qs.set('count', String(params.count));
    if (params?.db) qs.set('db', params.db);
    return request<{ nextCursor: string; keys: RedisKeySummary[] }>(
      `/api/redis/${encodeURIComponent(connId)}/keys?${qs.toString()}`,
    );
  },

  getRedisKey: (connId: string, key: string, db = '0') =>
    request<RedisKeyDetail>(
      `/api/redis/${encodeURIComponent(connId)}/key?key=${encodeURIComponent(key)}&db=${encodeURIComponent(db)}`,
    ),

  setRedisKey: (connId: string, payload: { key: string; value: string; ttlSeconds?: number; db?: string }) =>
    request<RedisKeyDetail>(`/api/redis/${encodeURIComponent(connId)}/key`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setRedisKeyTtl: (connId: string, payload: { key: string; ttlSeconds: number; db?: string }) =>
    request<RedisKeyDetail>(`/api/redis/${encodeURIComponent(connId)}/key/ttl`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRedisKey: (connId: string, key: string, db = '0') =>
    request<{ ok: boolean; deleted: number }>(
      `/api/redis/${encodeURIComponent(connId)}/key?key=${encodeURIComponent(key)}&db=${encodeURIComponent(db)}`,
      { method: 'DELETE' },
    ),

  flushRedisDb: (connId: string, db = '0') =>
    request<{ ok: boolean }>(`/api/redis/${encodeURIComponent(connId)}/flush`, {
      method: 'POST',
      body: JSON.stringify({ db, confirmText: 'FLUSHDB' }),
    }),

  getEnvServiceLogs: (moduleId: EnvStackModuleId) =>
    request<{ logs: string }>(`/api/env/services/${encodeURIComponent(moduleId)}/logs`),

  saveEnvSite: (input: Omit<EnvVHostSiteConfig, 'id' | 'createdAt'> & { id?: string }) =>
    request<{ site: EnvVHostSiteConfig }>('/api/env/sites', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  deleteEnvSite: (id: string) =>
    request<{ ok: boolean }>(`/api/env/sites/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  toggleEnvSiteSsl: (id: string, enabled: boolean) =>
    request<{ site: EnvVHostSiteConfig; sslStatus: EnvSslCaStatus }>(
      `/api/env/sites/${encodeURIComponent(id)}/ssl`,
      { method: 'POST', body: JSON.stringify({ enabled }) },
    ),

  getEnvSslStatus: () => request<{ sslStatus: EnvSslCaStatus }>('/api/env/ssl/status'),

  trustEnvRootCa: () =>
    request<{ sslStatus: EnvSslCaStatus }>('/api/env/ssl/trust-ca', { method: 'POST' }),

  getEnvModuleConfig: (moduleId: EnvStackModuleId) =>
    request<{ config: EnvModuleConfigPayload }>(
      `/api/env/modules/${encodeURIComponent(moduleId)}/config`,
    ),

  saveEnvModuleConfig: (moduleId: EnvStackModuleId, content: string) =>
    request<{ config: EnvModuleConfigPayload }>(
      `/api/env/modules/${encodeURIComponent(moduleId)}/config`,
      { method: 'PUT', body: JSON.stringify({ content }) },
    ),

  getEnvPhpExtensions: () =>
    request<{ extensions: EnvPhpExtensionInfo[] }>('/api/env/php/extensions'),

  toggleEnvPhpExtension: (name: string, enabled: boolean) =>
    request<{ extensions: EnvPhpExtensionInfo[] }>('/api/env/php/extensions', {
      method: 'POST',
      body: JSON.stringify({ name, enabled }),
    }),

  startEnvStack: (modules: EnvStackModuleId[], resolution?: 'takeover' | 'shift') =>
    request<EnvStackStartOutcome>('/api/env/stack/start', {
      method: 'POST',
      body: JSON.stringify({ modules, resolution }),
    }),

  listEnvDbDatabases: (engine: 'mysql' | 'mariadb' | 'postgres', version: string) =>
    request<{ databases: string[] }>('/api/env/db/databases', {
      method: 'POST',
      body: JSON.stringify({ engine, version }),
    }),

  migrateEnvDatabases: (payload: {
    engine: 'mysql' | 'mariadb' | 'postgres';
    sourceVersion: string;
    targetVersion: string;
    databases?: string[];
  }) =>
    request<EnvDbMigrationResult>('/api/env/db/migrate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  openPhpMyAdmin: (payload?: { engine?: 'mysql' | 'mariadb'; dbPort?: number }) =>
    request<EnvPhpMyAdminOpenResult>('/api/env/db/phpmyadmin/open', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
};

export type EnvStackModuleId =
  | 'mysql'
  | 'mariadb'
  | 'postgres'
  | 'redis'
  | 'mailpit'
  | 'nodejs'
  | 'php'
  | 'composer'
  | 'nginx'
  | 'apache';

export type EnvPortPriorityPolicy = 'confirm_takeover' | 'auto_takeover' | 'auto_shift';

export interface EnvInstalledVersionRecord {
  moduleId: EnvStackModuleId;
  version: string;
  majorMinor: string;
  installDir: string;
  executablePath: string;
  installedAt: string;
  isExternalDetected?: boolean;
}

export interface EnvPortConflictInfo {
  port: number;
  pid: number;
  processName: string;
  windowsServiceName?: string;
  requiresElevation: boolean;
}

export interface EnvServiceStatusInfo {
  moduleId: EnvStackModuleId;
  name: string;
  category: 'database' | 'cache' | 'runtime' | 'webserver' | 'devtools';
  isServiceDaemon: boolean;
  defaultPort: number | null;
  activeVersion: string | null;
  installedVersions: EnvInstalledVersionRecord[];
  running: boolean;
  pid: number | null;
  port: number | null;
  portMode: 'primary' | 'shifted' | 'idle';
  executablePath: string | null;
  dataDir: string | null;
  lastError: string | null;
  cpuPercent?: number | null;
  memoryMb?: number | null;
}

export interface EnvDownloadJobState {
  id: string;
  moduleId: EnvStackModuleId;
  version: string;
  status: 'downloading' | 'verifying' | 'extracting' | 'completed' | 'failed';
  receivedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string;
  error?: string;
}

export interface EnvSettings {
  manifestUrl: string;
  portPolicy: EnvPortPriorityPolicy;
  pathPriorityEnabled: boolean;
  minimizeToTray: boolean;
  customPorts: Partial<Record<EnvStackModuleId, number>>;
  autoStartOnLaunch: boolean;
  autoStartModules: EnvStackModuleId[];
  autoBackupEnabled?: boolean;
  autoBackupIntervalHours?: number;
  autoBackupRetention?: number;
}

export interface EnvVHostSiteConfig {
  id: string;
  domain: string;
  documentRoot: string;
  serverType: 'nginx' | 'apache';
  targetType: 'php' | 'static' | 'node_proxy';
  phpVersion?: string;
  proxyPort?: number;
  httpPort: number;
  useHostsFile: boolean;
  sslEnabled: boolean;
  createdAt: string;
}

export interface EnvSslCaStatus {
  exists: boolean;
  trustedInWindows: boolean;
  caCertPath: string;
  subject: string;
  expiresAt?: string;
}

export interface EnvModuleConfigPayload {
  moduleId: EnvStackModuleId;
  filePath: string;
  fileName: string;
  content: string;
  editable: boolean;
  note?: string;
}

export interface EnvPhpExtensionInfo {
  name: string;
  dllName: string;
  enabled: boolean;
  isZend: boolean;
}

export interface EnvStackPreset {
  id: string;
  name: string;
  description: string;
  modules: EnvStackModuleId[];
}

export interface EnvStackStartOutcome {
  started: EnvStackModuleId[];
  skipped: Array<{ moduleId: EnvStackModuleId; reason: string }>;
  conflicts: Array<{ moduleId: EnvStackModuleId; conflict: EnvPortConflictInfo }>;
  failed: Array<{ moduleId: EnvStackModuleId; error: string }>;
}

export interface EnvDbMigrationResult {
  ok: boolean;
  engine: 'mysql' | 'mariadb' | 'postgres';
  sourceVersion: string;
  targetVersion: string;
  migratedDatabases: string[];
  skippedDatabases: string[];
  message: string;
}

export interface EnvPhpMyAdminOpenResult {
  ok: boolean;
  url: string;
  serverType: 'nginx' | 'apache';
  port: number;
  pmaDir: string;
  downloaded: boolean;
}

export interface EnvManifestModule {
  id: EnvStackModuleId;
  name: string;
  category: 'database' | 'cache' | 'runtime' | 'webserver' | 'devtools';
  description: string;
  defaultPort: number | null;
  isServiceDaemon: boolean;
  cliBinaries: string[];
  versions: {
    version: string;
    majorMinor: string;
    platform: 'win-x64' | 'darwin-arm64' | 'linux-x64';
    downloadUrl: string;
    sha256?: string;
    md5?: string;
    sizeBytes?: number;
    archiveType: 'zip' | 'tar.gz' | '7z' | 'phar';
    isLts?: boolean;
    releasedAt?: string;
  }[];
}

export interface EnvStatusResponse {
  homeDir: string;
  activeBinDir: string;
  settings: EnvSettings;
  services: EnvServiceStatusInfo[];
  downloads: EnvDownloadJobState[];
  sites: EnvVHostSiteConfig[];
  sslStatus?: EnvSslCaStatus;
  stackPresets?: EnvStackPreset[];
}

export interface EnvCatalogResponse {
  manifest: {
    schemaVersion: 1;
    updatedAt: string;
    sourceNote?: string;
    modules: EnvManifestModule[];
  };
  installed: EnvInstalledVersionRecord[];
  activeVersions: Partial<Record<EnvStackModuleId, string>>;
}

export interface EnvStartServiceResult {
  ok: boolean;
  requiresResolution?: boolean;
  conflict?: EnvPortConflictInfo;
  status?: EnvServiceStatusInfo;
  syncedConnectionId?: string;
}

export interface EnvReloadServiceOutcome {
  ok: boolean;
  mode: 'graceful_reload' | 'restarted' | 'not_running';
  status?: EnvServiceStatusInfo;
  message: string;
}

export interface EnvBackupEntry {
  fileName: string;
  engine: 'mysql' | 'mariadb' | 'postgres';
  version: string;
  databases: string[];
  sizeBytes: number;
  createdAt: string;
}

export interface EnvBackupRunResult {
  created: EnvBackupEntry[];
  prunedFiles: string[];
  skippedReason?: string;
}

export interface RedisServerSummary {
  version: string;
  usedMemoryHuman: string;
  connectedClients: string;
  dbSize: number;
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
