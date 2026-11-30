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
  EngineType,
  ExportDatabaseOptions,
  FindReplaceInput,
  FindReplaceResult,
  FriendlyError,
  GetRowsOptions,
  GlobalSearchResultItem,
  ImportDatabaseResult,
  QueryResult,
  RowsResult,
  ServerStatusInfo,
  ServerVariableInfo,
  TableIndexInfo,
  TablePartitionInfo,
  TableSchema,
  TableSummary,
  UpdateDatabaseOptionsInput,
  UpdateDbUserInput,
} from './types.js';

export interface DatabaseAdapter {
  readonly engine: EngineType;

  testConnection(
    config: ConnectionConfig,
  ): Promise<{ ok: boolean; version?: string; error?: FriendlyError }>;

  connect(config: ConnectionConfig): Promise<void>;
  disconnect(): Promise<void>;

  listDatabases(): Promise<string[]>;
  createDatabase(name: string): Promise<void>;
  getDatabaseInfo(database: string): Promise<DatabaseInfo>;
  renameDatabase(oldName: string, newName: string): Promise<void>;
  copyDatabase(sourceName: string, input: CopyDatabaseInput): Promise<void>;
  dropDatabase(database: string): Promise<void>;
  emptyDatabase(database: string): Promise<number>;
  truncateDatabase(database: string): Promise<number>;
  updateDatabaseOptions?(database: string, input: UpdateDatabaseOptionsInput): Promise<void>;
  maintainDatabase(
    database: string,
    action: DatabaseMaintenanceAction,
  ): Promise<DatabaseMaintenanceResult>;
  listTables(database: string): Promise<TableSummary[]>;
  getTableSchema(database: string, table: string): Promise<TableSchema>;
  getDesignerData(database: string): Promise<DesignerData>;

  createTable(database: string, input: CreateTableInput): Promise<void>;
  alterTable(database: string, table: string, input: AlterTableInput): Promise<void>;
  dropTable(database: string, table: string): Promise<void>;
  getTableIndexes(database: string, table: string): Promise<TableIndexInfo[]>;
  createCompositeIndex(
    database: string,
    table: string,
    input: CreateCompositeIndexInput,
  ): Promise<void>;
  getTableDdl(database: string, table: string): Promise<string>;
  copyTable(database: string, sourceTable: string, input: CopyTableInput): Promise<void>;
  truncateTable(database: string, table: string): Promise<void>;

  listDatabaseObjects(database: string): Promise<DbObjectsSummary>;
  createView(database: string, name: string, selectSql: string): Promise<void>;
  dropView(database: string, name: string): Promise<void>;
  createTrigger?(database: string, input: CreateTriggerInput): Promise<void>;
  dropTrigger(database: string, name: string, table?: string): Promise<void>;
  createRoutine?(database: string, input: CreateRoutineInput): Promise<void>;
  dropRoutine?(database: string, name: string, type: 'PROCEDURE' | 'FUNCTION'): Promise<void>;
  createEvent?(database: string, input: CreateEventInput): Promise<void>;
  dropEvent?(database: string, name: string): Promise<void>;

  getTablePartitions?(database: string, table: string): Promise<TablePartitionInfo[]>;
  createTablePartition?(
    database: string,
    table: string,
    input: CreatePartitionInput,
  ): Promise<void>;
  removeTablePartitioning?(database: string, table: string): Promise<void>;

  findAndReplace(
    database: string,
    table: string,
    input: FindReplaceInput,
  ): Promise<FindReplaceResult>;

  searchDatabase(
    database: string,
    keyword: string,
    limitPerTable?: number,
  ): Promise<GlobalSearchResultItem[]>;

  getServerStatus?(): Promise<ServerStatusInfo>;
  getServerVariables?(): Promise<ServerVariableInfo[]>;
  setServerVariable?(name: string, value: string): Promise<void>;
  killProcess?(processId: string | number): Promise<void>;

  getRows(database: string, table: string, opts: GetRowsOptions): Promise<RowsResult>;
  insertRow(database: string, table: string, data: Record<string, unknown>): Promise<void>;
  updateRow(
    database: string,
    table: string,
    pk: Record<string, unknown>,
    data: Record<string, unknown>,
  ): Promise<void>;
  deleteRows(
    database: string,
    table: string,
    pks: Record<string, unknown>[],
  ): Promise<number>;

  executeRawQuery(database: string | undefined, sql: string): Promise<QueryResult>;
  exportDatabaseSql(database: string, opts?: ExportDatabaseOptions): Promise<string>;
  importSql(
    database: string,
    statements: string[],
    opts?: { disableForeignKeyChecks?: boolean; continueOnError?: boolean },
  ): Promise<Omit<ImportDatabaseResult, 'database' | 'skipped'>>;
  listUsers?(): Promise<DbUserInfo[]>;
  createUser?(input: CreateDbUserInput): Promise<void>;
  updateUser?(input: UpdateDbUserInput): Promise<void>;
  dropUser?(username: string, host: string): Promise<void>;
  translateError(err: unknown): FriendlyError;
}
