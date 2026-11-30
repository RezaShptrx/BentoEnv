import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import {
  assertSafeMaintenanceAction,
  assertValidDatabaseName,
  buildParameterizedWhere,
  isSystemDatabase,
  runImportStatements,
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
  type DatabaseInfo,
  type DatabaseMaintenanceAction,
  type DatabaseMaintenanceResult,
  type DatabaseRelation,
  type DbObjectsSummary,
  type DbUserInfo,
  type DesignerData,
  type ExportDatabaseOptions,
  type FindReplaceInput,
  type FindReplaceResult,
  type ForeignKeyAction,
  type ForeignKeyDef,
  type FriendlyError,
  type GetRowsOptions,
  type GlobalSearchResultItem,
  type ImportDatabaseResult,
  type QueryResult,
  type RowsResult,
  type ServerProcessInfo,
  type ServerStatusInfo,
  type ServerVariableInfo,
  type TableColumn,
  type TableIndexInfo,
  type TablePartitionInfo,
  type TableSchema,
  type TableSummary,
  type UpdateDatabaseOptionsInput,
  type UpdateDbUserInput,
} from '@simpledb/core';
import { buildAlterTableSql, buildCreateTableSql } from './ddl-builder.js';
import { translateMysqlError } from './error-translator.js';
import { mysqlToAbstractType } from './type-mapping.js';

const SAFE_OPTION_RE = /^[A-Za-z0-9_]+$/;
const ALLOWED_PRIVS = new Set([
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'ALTER',
  'INDEX',
  'DROP',
  'TRIGGER',
  'ALL PRIVILEGES',
]);

function sanitizePrivilegeList(privileges: string[]): string {
  const valid = privileges
    .map((p) => p.trim().toUpperCase())
    .filter((p) => ALLOWED_PRIVS.has(p));
  if (valid.length === 0) throw new Error('Pilih minimal 1 hak akses yang valid.');
  return valid.includes('ALL PRIVILEGES') ? 'ALL PRIVILEGES' : valid.join(', ');
}

export class MySQLAdapter implements DatabaseAdapter {
  readonly engine = 'mysql' as const;
  private pool: Pool | null = null;

  private getPool(): Pool {
    if (!this.pool) {
      throw new Error('Koneksi MySQL belum aktif.');
    }
    return this.pool;
  }

  async testConnection(
    config: ConnectionConfig,
  ): Promise<{ ok: boolean; version?: string; error?: FriendlyError }> {
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.database || undefined,
        ssl: config.ssl ? { rejectUnauthorized: config.sslRejectUnauthorized ?? false } : undefined,
        connectTimeout: 5000,
      });
      const [rows] = await conn.query<RowDataPacket[]>('SELECT VERSION() AS version');
      const version = String(rows[0]?.version ?? 'MySQL');
      return { ok: true, version };
    } catch (err) {
      return { ok: false, error: this.translateError(err) };
    } finally {
      if (conn) {
        await conn.end().catch(() => {});
      }
    }
  }

  async connect(config: ConnectionConfig): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => {});
    }
    this.pool = mysql.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database || undefined,
      ssl: config.ssl ? { rejectUnauthorized: config.sslRejectUnauthorized ?? false } : undefined,
      waitForConnections: true,
      connectionLimit: 5,
      multipleStatements: false,
      connectTimeout: 5000,
    });
    await this.pool.query('SELECT 1');
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  async listDatabases(): Promise<string[]> {
    const pool = this.getPool();
    const [rows] = await pool.query<RowDataPacket[]>('SHOW DATABASES');
    return rows.map((r) => String(Object.values(r)[0]));
  }

  async createDatabase(name: string): Promise<void> {
    const cleanName = assertValidDatabaseName(name);
    const pool = this.getPool();
    await pool.query(
      `CREATE DATABASE ${mysql.escapeId(cleanName)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  }

  private assertWritableDb(name: string, actionLabel: string): string {
    const clean = assertValidDatabaseName(name);
    if (isSystemDatabase(this.engine, clean)) {
      throw new Error(`Database sistem "${clean}" tidak boleh ${actionLabel}.`);
    }
    return clean;
  }

  private async getCharsetAndCollation(
    database: string,
  ): Promise<{ charset: string; collation: string }> {
    const pool = this.getPool();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT DEFAULT_CHARACTER_SET_NAME AS charset, DEFAULT_COLLATION_NAME AS collation
       FROM information_schema.SCHEMATA
       WHERE SCHEMA_NAME = ?`,
      [database],
    );
    const charset = rows[0]?.charset ? String(rows[0].charset) : 'utf8mb4';
    const collation = rows[0]?.collation ? String(rows[0].collation) : 'utf8mb4_unicode_ci';
    return {
      charset: SAFE_OPTION_RE.test(charset) ? charset : 'utf8mb4',
      collation: SAFE_OPTION_RE.test(collation) ? collation : 'utf8mb4_unicode_ci',
    };
  }

  private async listTableEntries(
    database: string,
  ): Promise<{ name: string; isView: boolean }[]> {
    const pool = this.getPool();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS name, TABLE_TYPE AS tableType
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME ASC`,
      [database],
    );
    return rows.map((r) => ({
      name: String(r.name),
      isView: String(r.tableType).toUpperCase() === 'VIEW',
    }));
  }

  private async withForeignKeysDisabled<T>(
    fn: (conn: PoolConnection) => Promise<T>,
  ): Promise<T> {
    const conn = await this.getPool().getConnection();
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS=0');
      return await fn(conn);
    } finally {
      await conn.query('SET FOREIGN_KEY_CHECKS=1').catch(() => {});
      conn.release();
    }
  }

  async getDatabaseInfo(database: string): Promise<DatabaseInfo> {
    const pool = this.getPool();
    const { charset, collation } = await this.getCharsetAndCollation(database);
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS tableCount,
         COALESCE(SUM(TABLE_ROWS), 0) AS totalRowsEstimate,
         COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS sizeBytes
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?`,
      [database],
    );
    const row = rows[0] ?? {};
    return {
      name: database,
      tableCount: Number(row.tableCount ?? 0),
      totalRowsEstimate: Number(row.totalRowsEstimate ?? 0),
      sizeBytes: Number(row.sizeBytes ?? 0),
      charset,
      collation,
    };
  }

  async renameDatabase(oldName: string, newName: string): Promise<void> {
    const cleanOld = this.assertWritableDb(oldName, 'diubah namanya');
    const cleanNew = this.assertWritableDb(newName, 'digunakan sebagai tujuan');
    if (cleanOld === cleanNew) {
      throw new Error('Nama database baru harus berbeda dari nama saat ini.');
    }

    const existing = await this.listDatabases();
    if (!existing.includes(cleanOld)) {
      throw new Error(`Database "${cleanOld}" tidak ditemukan.`);
    }
    if (existing.includes(cleanNew)) {
      throw new Error(`Database tujuan "${cleanNew}" sudah ada.`);
    }

    const { charset, collation } = await this.getCharsetAndCollation(cleanOld);
    const entries = await this.listTableEntries(cleanOld);
    const baseTables = entries.filter((e) => !e.isView);
    if (entries.some((e) => e.isView)) {
      throw new Error(
        'Database memiliki VIEW yang tidak dapat dipindahkan otomatis dengan rename. Gunakan Copy/Backup SQL.',
      );
    }

    await this.withForeignKeysDisabled(async (conn) => {
      await conn.query(
        `CREATE DATABASE ${mysql.escapeId(cleanNew)} CHARACTER SET ${charset} COLLATE ${collation}`,
      );
      if (baseTables.length > 0) {
        const renames = baseTables
          .map(
            (t) =>
              `${mysql.escapeId(cleanOld)}.${mysql.escapeId(t.name)} TO ${mysql.escapeId(cleanNew)}.${mysql.escapeId(t.name)}`,
          )
          .join(', ');
        await conn.query(`RENAME TABLE ${renames}`);
      }
      await conn.query(`DROP DATABASE ${mysql.escapeId(cleanOld)}`);
    });
  }

  async copyDatabase(sourceName: string, input: CopyDatabaseInput): Promise<void> {
    const cleanSource = assertValidDatabaseName(sourceName);
    const cleanTarget = this.assertWritableDb(input.targetName, 'digunakan sebagai tujuan salinan');
    if (cleanSource === cleanTarget) {
      throw new Error('Nama database tujuan salinan harus berbeda dari database sumber.');
    }

    const existing = await this.listDatabases();
    if (!existing.includes(cleanSource)) {
      throw new Error(`Database sumber "${cleanSource}" tidak ditemukan.`);
    }
    if (input.createTarget === false && !existing.includes(cleanTarget)) {
      throw new Error(`Database tujuan "${cleanTarget}" belum ada.`);
    }

    const { charset, collation } = await this.getCharsetAndCollation(cleanSource);
    const entries = await this.listTableEntries(cleanSource);
    const baseTables = entries.filter((e) => !e.isView);

    await this.withForeignKeysDisabled(async (conn) => {
      if (input.createTarget !== false) {
        await conn.query(
          `CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(cleanTarget)} CHARACTER SET ${charset} COLLATE ${collation}`,
        );
      }
      await conn.query(`USE ${mysql.escapeId(cleanTarget)}`);
      for (const tbl of baseTables) {
        const [ddlRows] = await conn.query<RowDataPacket[]>(
          `SHOW CREATE TABLE ${mysql.escapeId(cleanSource)}.${mysql.escapeId(tbl.name)}`,
        );
        const createSql = String(ddlRows[0]?.['Create Table'] ?? '');
        if (!createSql) continue;
        await conn.query(createSql);
        if (input.mode === 'STRUCTURE_AND_DATA') {
          await conn.query(
            `INSERT INTO ${mysql.escapeId(cleanTarget)}.${mysql.escapeId(tbl.name)} SELECT * FROM ${mysql.escapeId(cleanSource)}.${mysql.escapeId(tbl.name)}`,
          );
        }
      }
    });
  }

  async dropDatabase(database: string): Promise<void> {
    const clean = this.assertWritableDb(database, 'dihapus');
    await this.getPool().query(`DROP DATABASE ${mysql.escapeId(clean)}`);
  }

  async emptyDatabase(database: string): Promise<number> {
    const clean = this.assertWritableDb(database, 'dikosongkan');
    const entries = await this.listTableEntries(clean);
    if (entries.length === 0) return 0;

    await this.withForeignKeysDisabled(async (conn) => {
      for (const entry of entries) {
        const ref = `${mysql.escapeId(clean)}.${mysql.escapeId(entry.name)}`;
        if (entry.isView) {
          await conn.query(`DROP VIEW IF EXISTS ${ref}`);
        } else {
          await conn.query(`DROP TABLE IF EXISTS ${ref}`);
        }
      }
    });
    return entries.length;
  }

  async truncateDatabase(database: string): Promise<number> {
    const clean = this.assertWritableDb(database, 'dikosongkan datanya');
    const entries = await this.listTableEntries(clean);
    const baseTables = entries.filter((e) => !e.isView);
    if (baseTables.length === 0) return 0;

    await this.withForeignKeysDisabled(async (conn) => {
      for (const tbl of baseTables) {
        await conn.query(`TRUNCATE TABLE ${mysql.escapeId(clean)}.${mysql.escapeId(tbl.name)}`);
      }
    });
    return baseTables.length;
  }

  async updateDatabaseOptions(
    database: string,
    input: UpdateDatabaseOptionsInput,
  ): Promise<void> {
    const clean = this.assertWritableDb(database, 'diubah opsinya');
    const collation = input.collation?.trim();
    const charset = input.charset?.trim() || (collation ? collation.split('_')[0] : undefined);

    if (!charset && !collation) {
      throw new Error('Pilih charset atau collation untuk diperbarui.');
    }
    const parts: string[] = [];
    if (charset) {
      if (!SAFE_OPTION_RE.test(charset)) throw new Error(`Charset "${charset}" tidak valid.`);
      parts.push(`CHARACTER SET ${charset}`);
    }
    if (collation) {
      if (!SAFE_OPTION_RE.test(collation)) throw new Error(`Collation "${collation}" tidak valid.`);
      parts.push(`COLLATE ${collation}`);
    }
    await this.getPool().query(`ALTER DATABASE ${mysql.escapeId(clean)} ${parts.join(' ')}`);
  }

  async maintainDatabase(
    database: string,
    action: DatabaseMaintenanceAction,
  ): Promise<DatabaseMaintenanceResult> {
    const safeAction = assertSafeMaintenanceAction(
      action,
      ['ANALYZE', 'OPTIMIZE', 'CHECK'],
      'VACUUM hanya berlaku untuk PostgreSQL/SQLite. Gunakan ANALYZE, OPTIMIZE, atau CHECK di MySQL.',
    );
    const clean = assertValidDatabaseName(database);
    const baseTables = (await this.listTableEntries(clean)).filter((e) => !e.isView);
    if (baseTables.length === 0) {
      return { action: safeAction, details: ['Tidak ada tabel untuk diproses.'] };
    }
    const targets = baseTables
      .map((t) => `${mysql.escapeId(clean)}.${mysql.escapeId(t.name)}`)
      .join(', ');
    const sqlVerb = safeAction === 'ANALYZE' ? 'ANALYZE TABLE' : safeAction === 'OPTIMIZE' ? 'OPTIMIZE TABLE' : 'CHECK TABLE';
    const [rows] = await this.getPool().query<RowDataPacket[]>(`${sqlVerb} ${targets}`);
    const details = rows.map((r) => `${r.Table ?? ''}: ${r.Msg_type ?? 'status'} - ${r.Msg_text ?? 'OK'}`);
    return { action: safeAction, details };
  }

  async listTables(database: string): Promise<TableSummary[]> {
    const pool = this.getPool();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS name, COALESCE(TABLE_ROWS, 0) AS rowCountEstimate
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME ASC`,
      [database],
    );
    return rows.map((r) => ({
      name: String(r.name),
      rowCountEstimate: Number(r.rowCountEstimate ?? 0),
    }));
  }

  async getTableSchema(database: string, table: string): Promise<TableSchema> {
    const pool = this.getPool();
    const [tblRows] = await pool.query<RowDataPacket[]>(
      `SELECT ENGINE, TABLE_COLLATION, TABLE_COMMENT
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
      [database, table],
    );

    const [colRows] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, EXTRA, COLUMN_DEFAULT, COLLATION_NAME, COLUMN_COMMENT
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
       ORDER BY ORDINAL_POSITION ASC`,
      [database, table],
    );

    const [fkRows] = await pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL`,
      [database, table],
    );

    const fkMap = new Map<string, ForeignKeyDef>();
    for (const fk of fkRows) {
      fkMap.set(String(fk.COLUMN_NAME), {
        column: String(fk.COLUMN_NAME),
        referencedTable: String(fk.REFERENCED_TABLE_NAME),
        referencedColumn: String(fk.REFERENCED_COLUMN_NAME),
      });
    }

    const columns: TableColumn[] = colRows.map((c) => {
      const name = String(c.COLUMN_NAME);
      const rawType = String(c.COLUMN_TYPE);
      const lowerType = rawType.toLowerCase();
      const key = String(c.COLUMN_KEY ?? '');
      const extra = String(c.EXTRA ?? '');
      const lowerExtra = extra.toLowerCase();

      const attribute = lowerType.includes('unsigned zerofill')
        ? ('UNSIGNED ZEROFILL' as const)
        : lowerType.includes('unsigned')
          ? ('UNSIGNED' as const)
          : lowerExtra.includes('on update current_timestamp')
            ? ('ON UPDATE CURRENT_TIMESTAMP' as const)
            : ('NONE' as const);

      const indexType =
        key === 'PRI'
          ? ('PRIMARY' as const)
          : key === 'UNI'
            ? ('UNIQUE' as const)
            : key === 'MUL'
              ? ('INDEX' as const)
              : ('NONE' as const);

      return {
        name,
        rawType,
        abstractType: mysqlToAbstractType(rawType),
        nullable: String(c.IS_NULLABLE) === 'YES',
        isPrimaryKey: key === 'PRI',
        isAutoIncrement: lowerExtra.includes('auto_increment'),
        isUnique: key === 'UNI' || key === 'PRI',
        defaultValue: c.COLUMN_DEFAULT !== null ? String(c.COLUMN_DEFAULT) : null,
        collation: c.COLLATION_NAME ? String(c.COLLATION_NAME) : null,
        comment: c.COLUMN_COMMENT ? String(c.COLUMN_COMMENT) : '',
        extra,
        attribute,
        indexType,
        foreignKey: fkMap.get(name),
      };
    });

    const tableMeta = tblRows[0];
    return {
      database,
      table,
      engine: tableMeta?.ENGINE ? String(tableMeta.ENGINE) : undefined,
      collation: tableMeta?.TABLE_COLLATION ? String(tableMeta.TABLE_COLLATION) : undefined,
      comment: tableMeta?.TABLE_COMMENT ? String(tableMeta.TABLE_COMMENT) : undefined,
      columns,
      primaryKeys: columns.filter((c) => c.isPrimaryKey).map((c) => c.name),
    };
  }

  async getDesignerData(database: string): Promise<DesignerData> {
    const pool = this.getPool();
    const tables = await this.listTables(database);
    const schemas = await Promise.all(tables.map((t) => this.getTableSchema(database, t.name)));

    const [relRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         kcu.CONSTRAINT_NAME AS constraintName,
         kcu.TABLE_NAME AS fromTable,
         kcu.COLUMN_NAME AS fromColumn,
         kcu.REFERENCED_TABLE_NAME AS toTable,
         kcu.REFERENCED_COLUMN_NAME AS toColumn,
         COALESCE(rc.DELETE_RULE, 'RESTRICT') AS onDelete,
         COALESCE(rc.UPDATE_RULE, 'RESTRICT') AS onUpdate
       FROM information_schema.KEY_COLUMN_USAGE kcu
       LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
         ON rc.CONSTRAINT_SCHEMA = kcu.TABLE_SCHEMA
         AND rc.TABLE_NAME = kcu.TABLE_NAME
         AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
       WHERE kcu.TABLE_SCHEMA = ?
         AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
       ORDER BY kcu.TABLE_NAME, kcu.COLUMN_NAME`,
      [database],
    );

    const relations: DatabaseRelation[] = relRows.map((r) => ({
      constraintName: String(r.constraintName),
      fromTable: String(r.fromTable),
      fromColumn: String(r.fromColumn),
      toTable: String(r.toTable),
      toColumn: String(r.toColumn),
      onDelete: String(r.onDelete) as ForeignKeyAction,
      onUpdate: String(r.onUpdate) as ForeignKeyAction,
    }));

    return { database, schemas, relations };
  }

  async createTable(database: string, input: CreateTableInput): Promise<void> {
    const pool = this.getPool();
    const ddl = buildCreateTableSql(database, input);
    await pool.query(ddl);
  }

  async alterTable(database: string, table: string, input: AlterTableInput): Promise<void> {
    const pool = this.getPool();
    const ddl = buildAlterTableSql(database, table, input);
    await pool.query(ddl);
  }

  async dropTable(database: string, table: string): Promise<void> {
    const pool = this.getPool();
    await pool.query(`DROP TABLE ${mysql.escapeId(database)}.${mysql.escapeId(table)}`);
  }

  async getTableIndexes(database: string, table: string): Promise<TableIndexInfo[]> {
    const [rows] = await this.getPool().query<RowDataPacket[]>(
      `SHOW INDEX FROM ${mysql.escapeId(database)}.${mysql.escapeId(table)}`,
    );
    const map = new Map<string, TableIndexInfo>();
    for (const r of rows) {
      const name = String(r.Key_name);
      const col = String(r.Column_name);
      const existing = map.get(name);
      if (existing) {
        existing.columns.push(col);
      } else {
        map.set(name, {
          name,
          columns: [col],
          unique: Number(r.Non_unique) === 0,
          primary: name === 'PRIMARY',
          type: r.Index_type ? String(r.Index_type) : undefined,
        });
      }
    }
    return Array.from(map.values());
  }

  async createCompositeIndex(
    database: string,
    table: string,
    input: CreateCompositeIndexInput,
  ): Promise<void> {
    if (!input.columns.length) {
      throw new Error('Pilih minimal 1 kolom untuk membuat index.');
    }
    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    const colsSql = input.columns.map((c) => mysql.escapeId(c)).join(', ');
    if (input.indexType === 'PRIMARY') {
      await this.getPool().query(`ALTER TABLE ${tableRef} ADD PRIMARY KEY (${colsSql})`);
      return;
    }
    const idxName = mysql.escapeId(
      input.indexName.trim() || `idx_${table}_${input.columns.join('_')}`,
    );
    const kind =
      input.indexType === 'UNIQUE'
        ? 'UNIQUE INDEX'
        : input.indexType === 'FULLTEXT'
          ? 'FULLTEXT INDEX'
          : 'INDEX';
    await this.getPool().query(`ALTER TABLE ${tableRef} ADD ${kind} ${idxName} (${colsSql})`);
  }

  async getTableDdl(database: string, table: string): Promise<string> {
    const [rows] = await this.getPool().query<RowDataPacket[]>(
      `SHOW CREATE TABLE ${mysql.escapeId(database)}.${mysql.escapeId(table)}`,
    );
    return String(rows[0]?.['Create Table'] ?? rows[0]?.['Create View'] ?? '');
  }

  async copyTable(database: string, sourceTable: string, input: CopyTableInput): Promise<void> {
    const targetName = input.targetName.trim();
    if (!targetName || targetName === sourceTable) {
      throw new Error('Nama tabel tujuan harus diisi dan berbeda dari tabel sumber.');
    }
    const srcRef = `${mysql.escapeId(database)}.${mysql.escapeId(sourceTable)}`;
    const dstRef = `${mysql.escapeId(database)}.${mysql.escapeId(targetName)}`;
    await this.getPool().query(`CREATE TABLE ${dstRef} LIKE ${srcRef}`);
    if (input.mode === 'STRUCTURE_AND_DATA') {
      await this.getPool().query(`INSERT INTO ${dstRef} SELECT * FROM ${srcRef}`);
    }
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.withForeignKeysDisabled(async (conn) => {
      await conn.query(`TRUNCATE TABLE ${mysql.escapeId(database)}.${mysql.escapeId(table)}`);
    });
  }

  async listDatabaseObjects(database: string): Promise<DbObjectsSummary> {
    const pool = this.getPool();
    const [viewRows] = await pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS name, VIEW_DEFINITION AS definition
       FROM information_schema.VIEWS
       WHERE TABLE_SCHEMA = ?
       ORDER BY TABLE_NAME ASC`,
      [database],
    );
    const [triggerRows] = await pool.query<RowDataPacket[]>(
      `SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tableName,
              ACTION_TIMING AS timing, EVENT_MANIPULATION AS event, ACTION_STATEMENT AS statement
       FROM information_schema.TRIGGERS
       WHERE TRIGGER_SCHEMA = ?
       ORDER BY TRIGGER_NAME ASC`,
      [database],
    );
    const [routineRows] = await pool.query<RowDataPacket[]>(
      `SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS type, DATA_TYPE AS dataType, ROUTINE_DEFINITION AS definition
       FROM information_schema.ROUTINES
       WHERE ROUTINE_SCHEMA = ?
       ORDER BY ROUTINE_NAME ASC`,
      [database],
    );
    const [eventRows] = await pool
      .query<RowDataPacket[]>(
        `SELECT EVENT_NAME AS name,
                COALESCE(CONCAT('EVERY ', INTERVAL_VALUE, ' ', INTERVAL_FIELD), EXECUTE_AT, 'ONE TIME') AS schedule,
                STATUS AS status,
                EVENT_DEFINITION AS definition
         FROM information_schema.EVENTS
         WHERE EVENT_SCHEMA = ?
         ORDER BY EVENT_NAME ASC`,
        [database],
      )
      .catch(() => [[] as RowDataPacket[]]);
    return {
      views: viewRows.map((r) => ({
        name: String(r.name),
        definition: r.definition ? String(r.definition) : undefined,
      })),
      triggers: triggerRows.map((r) => ({
        name: String(r.name),
        table: String(r.tableName),
        timing: String(r.timing),
        event: String(r.event),
        statement: r.statement ? String(r.statement) : undefined,
      })),
      routines: routineRows.map((r) => ({
        name: String(r.name),
        type: String(r.type).toUpperCase() === 'FUNCTION' ? 'FUNCTION' : 'PROCEDURE',
        dataType: r.dataType ? String(r.dataType) : undefined,
        definition: r.definition ? String(r.definition) : undefined,
      })),
      events: eventRows.map((r) => ({
        name: String(r.name),
        schedule: String(r.schedule ?? ''),
        status: String(r.status ?? 'ENABLED'),
        definition: r.definition ? String(r.definition) : undefined,
      })),
    };
  }

  async createView(database: string, name: string, selectSql: string): Promise<void> {
    const cleanName = assertValidDatabaseName(name);
    const body = selectSql.trim().replace(/;+\s*$/, '');
    if (!body) throw new Error('Query SELECT untuk view tidak boleh kosong.');
    await this.getPool().query(
      `CREATE OR REPLACE VIEW ${mysql.escapeId(database)}.${mysql.escapeId(cleanName)} AS ${body}`,
    );
  }

  async dropView(database: string, name: string): Promise<void> {
    await this.getPool().query(`DROP VIEW IF EXISTS ${mysql.escapeId(database)}.${mysql.escapeId(name)}`);
  }

  async createTrigger(database: string, input: CreateTriggerInput): Promise<void> {
    const cleanName = assertValidDatabaseName(input.name);
    const body = input.body.trim();
    if (!body) throw new Error('Isi trigger tidak boleh kosong.');
    const timing = input.timing === 'BEFORE' ? 'BEFORE' : 'AFTER';
    const event =
      input.event === 'INSERT' || input.event === 'UPDATE' ? input.event : 'DELETE';
    const conn = await this.getPool().getConnection();
    try {
      await conn.changeUser({ database });
      await conn.query(
        `CREATE TRIGGER ${mysql.escapeId(cleanName)} ${timing} ${event} ON ${mysql.escapeId(input.table)} FOR EACH ROW ${body}`,
      );
    } finally {
      conn.release();
    }
  }

  async dropTrigger(database: string, name: string): Promise<void> {
    await this.getPool().query(
      `DROP TRIGGER IF EXISTS ${mysql.escapeId(database)}.${mysql.escapeId(name)}`,
    );
  }

  async createRoutine(database: string, input: CreateRoutineInput): Promise<void> {
    const cleanName = assertValidDatabaseName(input.name);
    const body = input.body.trim();
    if (!body) throw new Error('Isi routine tidak boleh kosong.');
    const conn = await this.getPool().getConnection();
    try {
      await conn.changeUser({ database });
      if (input.type === 'FUNCTION') {
        const ret = input.returns?.trim() || 'VARCHAR(255)';
        await conn.query(
          `CREATE FUNCTION ${mysql.escapeId(cleanName)} (${input.params}) RETURNS ${ret} DETERMINISTIC ${body}`,
        );
      } else {
        await conn.query(
          `CREATE PROCEDURE ${mysql.escapeId(cleanName)} (${input.params}) ${body}`,
        );
      }
    } finally {
      conn.release();
    }
  }

  async dropRoutine(
    database: string,
    name: string,
    type: 'PROCEDURE' | 'FUNCTION',
  ): Promise<void> {
    const verb = type === 'FUNCTION' ? 'DROP FUNCTION IF EXISTS' : 'DROP PROCEDURE IF EXISTS';
    await this.getPool().query(`${verb} ${mysql.escapeId(database)}.${mysql.escapeId(name)}`);
  }

  async createEvent(database: string, input: CreateEventInput): Promise<void> {
    const cleanName = assertValidDatabaseName(input.name);
    const interval = input.interval.trim();
    const body = input.body.trim();
    if (!interval || !body) throw new Error('Jadwal interval dan isi event harus diisi.');
    const statusSql = input.status === 'DISABLE' ? 'DISABLE' : 'ENABLE';
    await this.getPool().query(
      `CREATE EVENT ${mysql.escapeId(database)}.${mysql.escapeId(cleanName)} ON SCHEDULE EVERY ${interval} ${statusSql} DO ${body}`,
    );
  }

  async dropEvent(database: string, name: string): Promise<void> {
    await this.getPool().query(
      `DROP EVENT IF EXISTS ${mysql.escapeId(database)}.${mysql.escapeId(name)}`,
    );
  }

  async getTablePartitions(database: string, table: string): Promise<TablePartitionInfo[]> {
    const [rows] = await this.getPool().query<RowDataPacket[]>(
      `SELECT PARTITION_NAME AS name, PARTITION_METHOD AS method,
              PARTITION_EXPRESSION AS expression, PARTITION_DESCRIPTION AS description,
              COALESCE(TABLE_ROWS, 0) AS tableRows
       FROM information_schema.PARTITIONS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND PARTITION_NAME IS NOT NULL
       ORDER BY PARTITION_ORDINAL_POSITION ASC`,
      [database, table],
    );
    return rows.map((r) => ({
      name: String(r.name),
      method: String(r.method ?? ''),
      expression: String(r.expression ?? ''),
      description: String(r.description ?? ''),
      tableRows: Number(r.tableRows ?? 0),
    }));
  }

  async createTablePartition(
    database: string,
    table: string,
    input: CreatePartitionInput,
  ): Promise<void> {
    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    const colRef = mysql.escapeId(input.column);
    if (input.method === 'RANGE') {
      const defs = (input.rangeDefinitions ?? []).filter((d) => d.name.trim() && d.lessThan.trim());
      if (defs.length === 0) throw new Error('Tambahkan minimal 1 definisi partisi RANGE.');
      const clauses = defs
        .map((d) => {
          const bound = d.lessThan.trim();
          if (!/^-?\d+$|^MAXVALUE$/i.test(bound)) {
            throw new Error(`Batas partisi "${bound}" harus berupa angka atau MAXVALUE.`);
          }
          const normalizedBound = bound.toUpperCase() === 'MAXVALUE' ? 'MAXVALUE' : bound;
          return `PARTITION ${mysql.escapeId(d.name.trim())} VALUES LESS THAN (${normalizedBound})`;
        })
        .join(', ');
      await this.getPool().query(`ALTER TABLE ${tableRef} PARTITION BY RANGE (${colRef}) (${clauses})`);
      return;
    }
    const count = Math.max(2, Math.min(64, Number(input.partitionsCount || 4)));
    const methodSql = input.method === 'KEY' ? `KEY (${colRef})` : `HASH (${colRef})`;
    await this.getPool().query(`ALTER TABLE ${tableRef} PARTITION BY ${methodSql} PARTITIONS ${count}`);
  }

  async removeTablePartitioning(database: string, table: string): Promise<void> {
    await this.getPool().query(
      `ALTER TABLE ${mysql.escapeId(database)}.${mysql.escapeId(table)} REMOVE PARTITIONING`,
    );
  }

  async findAndReplace(
    database: string,
    table: string,
    input: FindReplaceInput,
  ): Promise<FindReplaceResult> {
    if (!input.column || input.find === '') {
      throw new Error('Pilih kolom dan ketik teks yang ingin dicari.');
    }
    const pool = this.getPool();
    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    const colRef = mysql.escapeId(input.column);
    const likePattern = `%${input.find}%`;

    const [previewRows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM ${tableRef} WHERE CAST(${colRef} AS CHAR) LIKE ? LIMIT 15`,
      [likePattern],
    );
    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM ${tableRef} WHERE CAST(${colRef} AS CHAR) LIKE ?`,
      [likePattern],
    );
    const matched = Number(countRows[0]?.cnt ?? 0);

    if (input.previewOnly) {
      return { matched, updated: 0, previews: previewRows };
    }

    const [res] = await pool.query<mysql.ResultSetHeader>(
      `UPDATE ${tableRef} SET ${colRef} = REPLACE(${colRef}, ?, ?) WHERE CAST(${colRef} AS CHAR) LIKE ?`,
      [input.find, input.replace, likePattern],
    );
    return { matched, updated: res.affectedRows, previews: previewRows };
  }

  async searchDatabase(
    database: string,
    keyword: string,
    limitPerTable = 10,
  ): Promise<GlobalSearchResultItem[]> {
    const q = keyword.trim();
    if (!q) return [];
    const pool = this.getPool();
    const entries = (await this.listTableEntries(database)).filter((e) => !e.isView);
    const results: GlobalSearchResultItem[] = [];
    const likeParam = `%${q}%`;

    for (const t of entries) {
      const schema = await this.getTableSchema(database, t.name);
      if (schema.columns.length === 0) continue;
      const whereParts = schema.columns.map(
        (c) => `CAST(${mysql.escapeId(c.name)} AS CHAR) LIKE ?`,
      );
      const params = schema.columns.map(() => likeParam);
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT * FROM ${mysql.escapeId(database)}.${mysql.escapeId(t.name)} WHERE ${whereParts.join(' OR ')} LIMIT ?`,
        [...params, limitPerTable],
      );
      if (rows.length > 0) {
        const lowerQ = q.toLowerCase();
        const matchedColumns = schema.columns
          .filter((c) =>
            rows.some((r) => String(r[c.name] ?? '').toLowerCase().includes(lowerQ)),
          )
          .map((c) => c.name);
        results.push({ table: t.name, rows, matchedColumns });
      }
    }
    return results;
  }

  async getServerStatus(): Promise<ServerStatusInfo> {
    const pool = this.getPool();
    const [verRows] = await pool.query<RowDataPacket[]>('SELECT VERSION() AS version');
    const [statusRows] = await pool.query<RowDataPacket[]>(
      "SHOW GLOBAL STATUS WHERE Variable_name IN ('Uptime', 'Threads_connected', 'Questions', 'Slow_queries', 'Bytes_received', 'Bytes_sent', 'Innodb_buffer_pool_read_requests', 'Innodb_buffer_pool_reads')",
    );
    const [procRows] = await pool.query<RowDataPacket[]>('SHOW FULL PROCESSLIST');
    const [engineRows] = await pool.query<RowDataPacket[]>('SHOW ENGINES').catch(() => [[] as RowDataPacket[]]);
    const [charsetRows] = await pool
      .query<RowDataPacket[]>('SHOW CHARACTER SET')
      .catch(() => [[] as RowDataPacket[]]);

    let uptimeSeconds: number | undefined;
    let activeConnections: number | undefined;
    const metrics: { label: string; value: string }[] = [];
    for (const r of statusRows) {
      const k = String(r.Variable_name);
      const v = String(r.Value);
      if (k === 'Uptime') uptimeSeconds = Number(v);
      else if (k === 'Threads_connected') activeConnections = Number(v);
      else metrics.push({ label: k, value: v });
    }

    const processes: ServerProcessInfo[] = procRows.map((p) => ({
      id: Number(p.Id),
      user: String(p.User ?? ''),
      host: String(p.Host ?? ''),
      database: p.db ? String(p.db) : null,
      command: String(p.Command ?? ''),
      timeSeconds: Number(p.Time ?? 0),
      state: String(p.State ?? ''),
      query: p.Info ? String(p.Info) : null,
    }));

    return {
      engine: 'mysql',
      version: String(verRows[0]?.version ?? 'MySQL'),
      uptimeSeconds,
      activeConnections,
      processes,
      metrics,
      engines: engineRows.map((e) => ({
        name: String(e.Engine),
        support: String(e.Support ?? ''),
        comment: e.Comment ? String(e.Comment) : undefined,
      })),
      charsets: charsetRows.slice(0, 40).map((c) => ({
        name: String(c.Charset),
        defaultCollation: String(c['Default collation'] ?? ''),
      })),
    };
  }

  async getServerVariables(): Promise<ServerVariableInfo[]> {
    const [rows] = await this.getPool().query<RowDataPacket[]>('SHOW GLOBAL VARIABLES');
    return rows.map((r) => ({
      name: String(r.Variable_name),
      value: String(r.Value ?? ''),
    }));
  }

  async setServerVariable(name: string, value: string): Promise<void> {
    const cleanName = name.trim();
    if (!SAFE_OPTION_RE.test(cleanName)) {
      throw new Error(`Nama variabel "${name}" tidak valid.`);
    }
    const trimmed = value.trim();
    const isNumeric = /^-?\d+(\.\d+)?$/.test(trimmed);
    const literal = isNumeric ? trimmed : mysql.escape(trimmed);
    await this.getPool().query(`SET GLOBAL ${cleanName} = ${literal}`);
  }

  async killProcess(processId: string | number): Promise<void> {
    const id = Number(processId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('ID proses tidak valid.');
    }
    await this.getPool().query('KILL ?', [id]);
  }

  async getRows(database: string, table: string, opts: GetRowsOptions): Promise<RowsResult> {
    const pool = this.getPool();
    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    const where = buildParameterizedWhere(opts.filters, {
      escapeId: mysql.escapeId,
      placeholder: () => '?',
      containsExpr: (col, p) => `${col} LIKE ${p}`,
    });

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM ${tableRef} ${where.sql}`,
      where.params,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const orderClause = opts.sortBy
      ? `ORDER BY ${mysql.escapeId(opts.sortBy)} ${opts.sortDir === 'desc' ? 'DESC' : 'ASC'}`
      : '';
    const offset = Math.max(0, (opts.page - 1) * opts.pageSize);

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM ${tableRef} ${where.sql} ${orderClause} LIMIT ? OFFSET ?`,
      [...where.params, opts.pageSize, offset],
    );

    return {
      rows,
      total,
      page: opts.page,
      pageSize: opts.pageSize,
    };
  }

  async insertRow(database: string, table: string, data: Record<string, unknown>): Promise<void> {
    const pool = this.getPool();
    const entries = Object.entries(data).filter(([, v]) => v !== undefined);
    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    if (entries.length === 0) {
      await pool.query(`INSERT INTO ${tableRef} () VALUES ()`);
      return;
    }
    const cols = entries.map(([k]) => mysql.escapeId(k)).join(', ');
    const placeholders = entries.map(() => '?').join(', ');
    const values = entries.map(([, v]) => v);
    await pool.query(`INSERT INTO ${tableRef} (${cols}) VALUES (${placeholders})`, values);
  }

  async updateRow(
    database: string,
    table: string,
    pk: Record<string, unknown>,
    data: Record<string, unknown>,
  ): Promise<void> {
    const pool = this.getPool();
    const pkEntries = Object.entries(pk);
    const dataEntries = Object.entries(data);
    if (pkEntries.length === 0) {
      throw new Error('Primary key diperlukan untuk mengubah baris.');
    }
    if (dataEntries.length === 0) return;

    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    const setSql = dataEntries.map(([k]) => `${mysql.escapeId(k)} = ?`).join(', ');
    const whereSql = pkEntries.map(([k]) => `${mysql.escapeId(k)} = ?`).join(' AND ');
    const params = [...dataEntries.map(([, v]) => v), ...pkEntries.map(([, v]) => v)];

    await pool.query(`UPDATE ${tableRef} SET ${setSql} WHERE ${whereSql}`, params);
  }

  async deleteRows(
    database: string,
    table: string,
    pks: Record<string, unknown>[],
  ): Promise<number> {
    const pool = this.getPool();
    if (pks.length === 0) return 0;

    const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;
    let deleted = 0;

    for (const pk of pks) {
      const pkEntries = Object.entries(pk);
      if (pkEntries.length === 0) continue;
      const whereSql = pkEntries.map(([k]) => `${mysql.escapeId(k)} = ?`).join(' AND ');
      const [res] = await pool.query<mysql.ResultSetHeader>(
        `DELETE FROM ${tableRef} WHERE ${whereSql}`,
        pkEntries.map(([, v]) => v),
      );
      deleted += res.affectedRows;
    }

    return deleted;
  }

  async executeRawQuery(database: string | undefined, sqlText: string): Promise<QueryResult> {
    const pool = this.getPool();
    const conn = await pool.getConnection();
    const start = performance.now();
    try {
      if (database) {
        await conn.changeUser({ database });
      }
      const [result, fields] = await conn.query(sqlText);
      const durationMs = Math.round(performance.now() - start);

      if (Array.isArray(result)) {
        const rows = result as Record<string, unknown>[];
        const columns =
          Array.isArray(fields) && fields.length > 0
            ? fields.map((f) => f.name)
            : rows.length > 0
              ? Object.keys(rows[0])
              : [];
        return { columns, rows, durationMs };
      }

      const header = result as mysql.ResultSetHeader;
      return {
        columns: [],
        rows: [],
        affectedRows: header.affectedRows,
        durationMs,
      };
    } finally {
      conn.release();
    }
  }

  translateError(err: unknown): FriendlyError {
    return translateMysqlError(err);
  }

  async exportDatabaseSql(database: string, opts?: ExportDatabaseOptions): Promise<string> {
    const pool = this.getPool();
    const includeStructure = opts?.includeStructure !== false;
    const includeData = opts?.includeData !== false;
    const allTables = (await this.listTableEntries(database)).filter((e) => !e.isView);
    const selectedSet = opts?.tables?.length ? new Set(opts.tables) : null;
    const tables = selectedSet ? allTables.filter((t) => selectedSet.has(t.name)) : allTables;

    const chunks: string[] = [
      `-- SimpleDB Backup: ${database}`,
      `CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(database)};`,
      `USE ${mysql.escapeId(database)};`,
      'SET FOREIGN_KEY_CHECKS=0;',
    ];

    for (const t of tables) {
      const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(t.name)}`;
      if (includeStructure) {
        const [ddlRows] = await pool.query<RowDataPacket[]>(`SHOW CREATE TABLE ${tableRef}`);
        const createSql = String(ddlRows[0]?.['Create Table'] ?? '');
        if (createSql) {
          chunks.push(`\nDROP TABLE IF EXISTS ${mysql.escapeId(t.name)};\n${createSql};`);
        }
      }

      if (includeData) {
        const chunkSize = 2000;
        let offset = 0;
        while (true) {
          const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT * FROM ${tableRef} LIMIT ? OFFSET ?`,
            [chunkSize, offset],
          );
          if (rows.length === 0) break;
          const cols = Object.keys(rows[0]);
          const colSql = cols.map((c) => mysql.escapeId(c)).join(', ');
          for (const r of rows) {
            const valSql = cols.map((c) => mysql.escape(r[c])).join(', ');
            chunks.push(`INSERT INTO ${mysql.escapeId(t.name)} (${colSql}) VALUES (${valSql});`);
          }
          if (rows.length < chunkSize) break;
          offset += chunkSize;
        }
      }
    }

    chunks.push('SET FOREIGN_KEY_CHECKS=1;\n');
    return chunks.join('\n');
  }

  async importSql(
    database: string,
    statements: string[],
    opts?: { disableForeignKeyChecks?: boolean; continueOnError?: boolean },
  ): Promise<Omit<ImportDatabaseResult, 'database' | 'skipped'>> {
    const conn = await this.getPool().getConnection();
    const disableFk = opts?.disableForeignKeyChecks ?? true;
    try {
      await conn.changeUser({ database });
      if (disableFk) {
        await conn.query('SET FOREIGN_KEY_CHECKS=0');
      }
      return await runImportStatements(
        statements,
        async (stmt) => {
          await conn.query(stmt);
        },
        opts?.continueOnError,
      );
    } finally {
      if (disableFk) {
        await conn.query('SET FOREIGN_KEY_CHECKS=1').catch(() => {});
      }
      conn.release();
    }
  }

  async listUsers(): Promise<DbUserInfo[]> {
    const pool = this.getPool();
    let rows: RowDataPacket[];
    try {
      const [res] = await pool.query<RowDataPacket[]>(
        `SELECT User AS username, Host AS host, account_locked,
          Select_priv, Insert_priv, Update_priv, Delete_priv, Create_priv, Drop_priv, Grant_priv
         FROM mysql.user
         WHERE User != ''
         ORDER BY User ASC`,
      );
      rows = res;
    } catch {
      const [res] = await pool.query<RowDataPacket[]>(
        `SELECT User AS username, Host AS host,
          Select_priv, Insert_priv, Update_priv, Delete_priv, Create_priv, Drop_priv, Grant_priv
         FROM mysql.user
         WHERE User != ''
         ORDER BY User ASC`,
      );
      rows = res;
    }
    return rows.map((r) => {
      const privs: string[] = [];
      if (r.Select_priv === 'Y') privs.push('SELECT');
      if (r.Insert_priv === 'Y') privs.push('INSERT');
      if (r.Update_priv === 'Y') privs.push('UPDATE');
      if (r.Delete_priv === 'Y') privs.push('DELETE');
      if (r.Create_priv === 'Y') privs.push('CREATE');
      if (r.Drop_priv === 'Y') privs.push('DROP');
      if (r.Grant_priv === 'Y') privs.push('GRANT');
      return {
        username: String(r.username),
        host: String(r.host),
        privileges: privs,
        accountLocked: r.account_locked === 'Y',
      };
    });
  }

  async createUser(input: CreateDbUserInput): Promise<void> {
    const pool = this.getPool();
    const userHost = `${mysql.escape(input.username.trim())}@${mysql.escape(input.host.trim() || 'localhost')}`;
    await pool.query(`CREATE USER IF NOT EXISTS ${userHost} IDENTIFIED BY ${mysql.escape(input.password)}`);

    const dbScope = input.database?.trim() ? mysql.escapeId(input.database.trim()) : '*';
    const tblScope =
      input.database?.trim() && input.table?.trim() ? mysql.escapeId(input.table.trim()) : '*';
    const target = `${dbScope}.${tblScope}`;
    const privSql = input.customPrivileges?.length
      ? sanitizePrivilegeList(input.customPrivileges)
      : input.role === 'ADMIN'
        ? 'ALL PRIVILEGES'
        : input.role === 'EDITOR'
          ? 'SELECT, INSERT, UPDATE, DELETE'
          : 'SELECT';
    await pool.query(`GRANT ${privSql} ON ${target} TO ${userHost}`);
    await pool.query('FLUSH PRIVILEGES');
  }

  async updateUser(input: UpdateDbUserInput): Promise<void> {
    const pool = this.getPool();
    const userHost = `${mysql.escape(input.username.trim())}@${mysql.escape(input.host.trim() || 'localhost')}`;
    if (input.newPassword) {
      await pool.query(`ALTER USER ${userHost} IDENTIFIED BY ${mysql.escape(input.newPassword)}`);
    }
    if (input.lockAccount !== undefined) {
      await pool.query(
        `ALTER USER ${userHost} ACCOUNT ${input.lockAccount ? 'LOCK' : 'UNLOCK'}`,
      );
    }
    if (input.privileges && input.privileges.length > 0) {
      const dbScope = input.database?.trim() ? mysql.escapeId(input.database.trim()) : '*';
      const tblScope =
        input.database?.trim() && input.table?.trim() ? mysql.escapeId(input.table.trim()) : '*';
      const target = `${dbScope}.${tblScope}`;
      await pool.query(`REVOKE ALL PRIVILEGES ON ${target} FROM ${userHost}`).catch(() => {});
      await pool.query(
        `GRANT ${sanitizePrivilegeList(input.privileges)} ON ${target} TO ${userHost}`,
      );
    }
    await pool.query('FLUSH PRIVILEGES');
  }

  async dropUser(username: string, host: string): Promise<void> {
    const pool = this.getPool();
    await pool.query(`DROP USER ${mysql.escape(username)}@${mysql.escape(host)}`);
    await pool.query('FLUSH PRIVILEGES');
  }
}
