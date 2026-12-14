export type EngineType = 'mysql' | 'postgres' | 'sqlite' | 'redis';

export type HashAlgorithm = 'bcrypt' | 'sha256' | 'md5';

export type AbstractColumnType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'json';

export interface ConnectionConfig {
  id: string;
  name: string;
  engine: EngineType;
  host: string;
  port: number;
  user: string;
  password: string;
  database?: string;
  filePath?: string;
  ssl?: boolean;
  sslRejectUnauthorized?: boolean;
}

export type DbUserRole = 'READ_ONLY' | 'EDITOR' | 'ADMIN';

export interface DbUserInfo {
  username: string;
  host: string;
  privileges: string[];
  accountLocked?: boolean;
}

export interface CreateDbUserInput {
  username: string;
  host: string;
  password: string;
  role: DbUserRole;
  database?: string;
  table?: string;
  customPrivileges?: string[];
}

export interface UpdateDbUserInput {
  username: string;
  host: string;
  newPassword?: string;
  lockAccount?: boolean;
  privileges?: string[];
  database?: string;
  table?: string;
}

export type PublicConnection = Omit<ConnectionConfig, 'password'>;

export interface TableSummary {
  name: string;
  rowCountEstimate: number;
}

export interface ForeignKeyDef {
  column: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface TableColumn {
  name: string;
  rawType: string;
  abstractType: AbstractColumnType;
  nullable: boolean;
  isPrimaryKey: boolean;
  isAutoIncrement: boolean;
  isUnique: boolean;
  defaultValue: string | null;
  collation?: string | null;
  comment?: string;
  extra?: string;
  attribute?: ColumnAttributeType;
  indexType?: ColumnIndexType;
  foreignKey?: ForeignKeyDef;
}

export interface TableSchema {
  database: string;
  table: string;
  engine?: string;
  collation?: string;
  comment?: string;
  columns: TableColumn[];
  primaryKeys: string[];
}

export type ColumnDefaultType = 'NONE' | 'USER_DEFINED' | 'NULL' | 'CURRENT_TIMESTAMP';

export type ColumnIndexType = 'NONE' | 'PRIMARY' | 'UNIQUE' | 'INDEX' | 'FULLTEXT' | 'SPATIAL';

export type ColumnAttributeType =
  | 'NONE'
  | 'BINARY'
  | 'UNSIGNED'
  | 'UNSIGNED ZEROFILL'
  | 'ON UPDATE CURRENT_TIMESTAMP';

export type ForeignKeyAction = 'RESTRICT' | 'CASCADE' | 'SET NULL' | 'NO ACTION';

export interface CreateColumnInput {
  name: string;
  abstractType: AbstractColumnType;
  rawTypeOverride?: string;
  lengthOrValues?: string;
  defaultType?: ColumnDefaultType;
  defaultValue?: string;
  collation?: string;
  attribute?: ColumnAttributeType;
  nullable?: boolean;
  indexType?: ColumnIndexType;
  isPrimaryKey?: boolean;
  isAutoIncrement?: boolean;
  isUnique?: boolean;
  comment?: string;
  foreignKey?: {
    referencedTable: string;
    referencedColumn: string;
    onDelete?: ForeignKeyAction;
    onUpdate?: ForeignKeyAction;
  };
}

export interface CreateTableInput {
  name: string;
  columns: CreateColumnInput[];
  engine?: string;
  collation?: string;
  comment?: string;
}

export type AlterTableInput =
  | {
      action: 'ADD_COLUMN';
      column: CreateColumnInput;
      position?: 'FIRST' | 'LAST' | 'AFTER';
      afterColumn?: string;
    }
  | {
      action: 'MODIFY_COLUMN';
      originalName: string;
      column: CreateColumnInput;
      position?: 'KEEP' | 'FIRST' | 'AFTER';
      afterColumn?: string;
    }
  | {
      action: 'DROP_COLUMN';
      columnName: string;
    }
  | {
      action: 'ADD_INDEX';
      column: string;
      indexType: Exclude<ColumnIndexType, 'NONE'>;
    }
  | {
      action: 'DROP_INDEX';
      indexName: string;
    }
  | {
      action: 'RENAME_TABLE';
      newName: string;
    }
  | {
      action: 'CHANGE_OPTIONS';
      engine?: string;
      collation?: string;
      comment?: string;
    }
  | {
      action: 'ADD_FOREIGN_KEY';
      column: string;
      referencedTable: string;
      referencedColumn: string;
      onDelete?: ForeignKeyAction;
      onUpdate?: ForeignKeyAction;
    }
  | {
      action: 'DROP_FOREIGN_KEY';
      constraintName: string;
    };

export interface DatabaseRelation {
  constraintName: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  onDelete: ForeignKeyAction;
  onUpdate: ForeignKeyAction;
}

export interface DesignerData {
  database: string;
  schemas: TableSchema[];
  relations: DatabaseRelation[];
}

export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'is_null'
  | 'is_not_null'
  | 'in'
  | 'between';

export interface FilterCondition {
  column: string;
  operator: FilterOperator;
  value: string;
}

export interface GetRowsOptions {
  page: number;
  pageSize: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  filters?: FilterCondition[];
}

export interface RowsResult {
  rows: Record<string, unknown>[];
  total: number;
  page: number;
  pageSize: number;
}

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  affectedRows?: number;
  durationMs: number;
}

export interface FriendlyError {
  code: string;
  message: string;
  suggestion: string;
  rawMessage: string;
}

export interface SqlRiskReport {
  isDestructive: boolean;
  reasons: string[];
}

export interface DatabaseInfo {
  name: string;
  tableCount: number;
  totalRowsEstimate: number;
  sizeBytes: number | null;
  charset?: string;
  collation?: string;
}

export type CopyDatabaseMode = 'STRUCTURE_AND_DATA' | 'STRUCTURE_ONLY';

export interface CopyDatabaseInput {
  targetName: string;
  mode: CopyDatabaseMode;
  createTarget?: boolean;
}

export interface UpdateDatabaseOptionsInput {
  charset?: string;
  collation?: string;
}

export type DatabaseMaintenanceAction = 'ANALYZE' | 'OPTIMIZE' | 'CHECK' | 'VACUUM';

export interface DatabaseMaintenanceResult {
  action: DatabaseMaintenanceAction;
  details: string[];
}

export interface ImportDatabaseInput {
  sqlText: string;
  createDatabaseIfMissing?: boolean;
  disableForeignKeyChecks?: boolean;
  continueOnError?: boolean;
  ignoreUseStatements?: boolean;
}

export interface ImportDatabaseErrorItem {
  statementIndex: number;
  statementPreview: string;
  message: string;
}

export interface ImportDatabaseResult {
  database: string;
  totalStatements: number;
  executed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  errors: ImportDatabaseErrorItem[];
}

export interface DbViewInfo {
  name: string;
  definition?: string;
}

export interface DbTriggerInfo {
  name: string;
  table: string;
  timing: string;
  event: string;
  statement?: string;
}

export interface DbRoutineInfo {
  name: string;
  type: 'PROCEDURE' | 'FUNCTION';
  dataType?: string;
  definition?: string;
}

export interface DbEventInfo {
  name: string;
  schedule: string;
  status: string;
  definition?: string;
}

export interface DbObjectsSummary {
  views: DbViewInfo[];
  triggers: DbTriggerInfo[];
  routines: DbRoutineInfo[];
  events: DbEventInfo[];
}

export interface CreateTriggerInput {
  name: string;
  table: string;
  timing: 'BEFORE' | 'AFTER';
  event: 'INSERT' | 'UPDATE' | 'DELETE';
  body: string;
}

export interface CreateRoutineInput {
  name: string;
  type: 'PROCEDURE' | 'FUNCTION';
  params: string;
  returns?: string;
  body: string;
}

export interface CreateEventInput {
  name: string;
  interval: string;
  body: string;
  status?: 'ENABLE' | 'DISABLE';
}

export interface TablePartitionInfo {
  name: string;
  method: string;
  expression: string;
  description: string;
  tableRows: number;
}

export interface CreatePartitionInput {
  method: 'HASH' | 'KEY' | 'RANGE';
  column: string;
  partitionsCount?: number;
  rangeDefinitions?: { name: string; lessThan: string }[];
}

export interface TableIndexInfo {
  name: string;
  columns: string[];
  unique: boolean;
  primary: boolean;
  type?: string;
}

export interface CreateCompositeIndexInput {
  indexName: string;
  columns: string[];
  indexType: 'INDEX' | 'UNIQUE' | 'PRIMARY' | 'FULLTEXT';
}

export interface CopyTableInput {
  targetName: string;
  mode: CopyDatabaseMode;
}

export interface ExportDatabaseOptions {
  tables?: string[];
  includeStructure?: boolean;
  includeData?: boolean;
}

export interface GlobalSearchResultItem {
  table: string;
  rows: Record<string, unknown>[];
  matchedColumns: string[];
}

export interface ServerProcessInfo {
  id: string | number;
  user: string;
  host: string;
  database: string | null;
  command: string;
  timeSeconds: number;
  state: string;
  query: string | null;
}

export interface ServerStatusInfo {
  engine: EngineType;
  version: string;
  uptimeSeconds?: number;
  activeConnections?: number;
  processes: ServerProcessInfo[];
  metrics?: { label: string; value: string }[];
  engines?: { name: string; support: string; comment?: string }[];
  charsets?: { name: string; defaultCollation: string }[];
}

export interface ServerVariableInfo {
  name: string;
  value: string;
}

export interface FindReplaceInput {
  column: string;
  find: string;
  replace: string;
  previewOnly?: boolean;
}

export interface FindReplaceResult {
  matched: number;
  updated: number;
  previews: Record<string, unknown>[];
}

export interface TrackingLogEntry {
  id: string;
  timestamp: string;
  connId: string;
  database?: string;
  table?: string;
  action: string;
  summary: string;
  sql?: string;
}

export type SqlFieldFunction =
  | 'NONE'
  | 'NOW'
  | 'CURRENT_DATE'
  | 'UUID'
  | 'UPPER'
  | 'LOWER'
  | 'TRIM'
  | 'MD5'
  | 'SHA256';

export type SchemaDiffKind =
  | 'ADD_TABLE'
  | 'DROP_TABLE'
  | 'ADD_COLUMN'
  | 'DROP_COLUMN'
  | 'MODIFY_COLUMN';

export interface SchemaDiffItem {
  kind: SchemaDiffKind;
  table: string;
  column?: string;
  detail: string;
  sql: string;
}

export interface SchemaDiffResult {
  sourceDatabase: string;
  targetDatabase: string;
  items: SchemaDiffItem[];
  migrationSql: string;
}

export interface SavedSnippet {
  id: string;
  name: string;
  sql: string;
  database?: string;
  createdAt: string;
}
