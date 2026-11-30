import {
  assertSafeFkAction,
  assertSafeMaintenanceAction,
  assertValidDatabaseName,
  buildParameterizedWhere,
  isSystemDatabase,
  runImportStatements,
  validateColumnTypeExpression,
  type AbstractColumnType,
  type AlterTableInput,
  type ConnectionConfig,
  type CopyDatabaseInput,
  type CopyTableInput,
  type CreateCompositeIndexInput,
  type CreateDbUserInput,
  type CreateRoutineInput,
  type CreateTableInput,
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
  type TableSchema,
  type TableSummary,
  type UpdateDbUserInput,
} from '@simpledb/core';
import pg from 'pg';

const { Client, Pool } = pg;

export function escapePgId(id: string): string {
  return `"${id.replace(/"/g, '""')}"`;
}

export function abstractToPgType(type: AbstractColumnType): string {
  switch (type) {
    case 'short_text':
      return 'VARCHAR(255)';
    case 'long_text':
      return 'TEXT';
    case 'number':
      return 'INTEGER';
    case 'decimal':
      return 'NUMERIC(12,2)';
    case 'boolean':
      return 'BOOLEAN';
    case 'date':
      return 'DATE';
    case 'datetime':
      return 'TIMESTAMP';
    case 'json':
      return 'JSONB';
  }
}

export function pgToAbstractType(rawType: string): AbstractColumnType {
  const lower = rawType.toLowerCase();
  if (lower.includes('bool')) return 'boolean';
  if (lower.includes('numeric') || lower.includes('decimal') || lower.includes('real') || lower.includes('double')) {
    return 'decimal';
  }
  if (lower.includes('int') || lower.includes('serial')) return 'number';
  if (lower === 'date') return 'date';
  if (lower.includes('timestamp')) return 'datetime';
  if (lower.includes('json')) return 'json';
  if (lower === 'text') return 'long_text';
  return 'short_text';
}

export function translatePgError(err: unknown): FriendlyError {
  const e = (err ?? {}) as { code?: string; message?: string };
  const code = e.code ?? 'UNKNOWN';
  const rawMessage = e.message ?? String(err);

  const map: Record<string, { message: string; suggestion: string }> = {
    '28P01': {
      message: 'Username atau password PostgreSQL salah.',
      suggestion: 'Periksa kembali kredensial user PostgreSQL Anda.',
    },
    ECONNREFUSED: {
      message: 'Tidak bisa terhubung ke server PostgreSQL.',
      suggestion: 'Pastikan layanan PostgreSQL aktif dan port benar (default 5432).',
    },
    '23505': {
      message: 'Data duplikat pada kolom unik atau Primary Key.',
      suggestion: 'Gunakan nilai yang berbeda agar tidak bentrok.',
    },
    '23503': {
      message: 'Melanggar relasi Foreign Key dengan tabel lain.',
      suggestion: 'Pastikan data referensi tersedia atau hapus baris anak terlebih dahulu.',
    },
    '42601': {
      message: 'Penulisan perintah SQL ada yang keliru.',
      suggestion: 'Periksa sintaks PostgreSQL dan tanda kutip ganda untuk identifier.',
    },
    '42P01': {
      message: 'Tabel yang diminta tidak ditemukan.',
      suggestion: 'Muat ulang daftar tabel atau periksa nama tabel.',
    },
    '42P04': {
      message: 'Database dengan nama tersebut sudah ada.',
      suggestion: 'Gunakan nama database lain yang belum dipakai.',
    },
    '3D000': {
      message: 'Database yang diminta tidak ditemukan.',
      suggestion: 'Muat ulang daftar database atau periksa nama database.',
    },
    '55006': {
      message: 'Database sedang dipakai oleh koneksi lain.',
      suggestion: 'Tutup koneksi/aplikasi lain yang sedang membuka database tersebut lalu coba lagi.',
    },
  };

  const found = map[code];
  if (found) {
    return { code, message: found.message, suggestion: found.suggestion, rawMessage };
  }
  return {
    code,
    message: 'Terjadi kesalahan saat memproses permintaan PostgreSQL.',
    suggestion: 'Lihat detail teknis di bawah untuk informasi lengkap.',
    rawMessage,
  };
}

export class PostgresAdapter implements DatabaseAdapter {
  readonly engine = 'postgres' as const;
  private config: ConnectionConfig | null = null;
  private pools = new Map<string, pg.Pool>();

  private getPool(database?: string): pg.Pool {
    if (!this.config) {
      throw new Error('Koneksi PostgreSQL belum aktif.');
    }
    const targetDb = database || this.config.database || 'postgres';
    let pool = this.pools.get(targetDb);
    if (!pool) {
      pool = new Pool({
        host: this.config.host,
        port: this.config.port,
        user: this.config.user,
        password: this.config.password,
        database: targetDb,
        ssl: this.config.ssl
          ? { rejectUnauthorized: this.config.sslRejectUnauthorized ?? false }
          : undefined,
        max: 5,
        connectionTimeoutMillis: 5000,
      });
      this.pools.set(targetDb, pool);
    }
    return pool;
  }

  async testConnection(
    config: ConnectionConfig,
  ): Promise<{ ok: boolean; version?: string; error?: FriendlyError }> {
    const client = new Client({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database || 'postgres',
      ssl: config.ssl
        ? { rejectUnauthorized: config.sslRejectUnauthorized ?? false }
        : undefined,
      connectionTimeoutMillis: 5000,
    });
    try {
      await client.connect();
      const res = await client.query<{ version: string }>('SELECT version()');
      const version = res.rows[0]?.version?.split(' ').slice(0, 2).join(' ') ?? 'PostgreSQL';
      return { ok: true, version };
    } catch (err) {
      return { ok: false, error: this.translateError(err) };
    } finally {
      await client.end().catch(() => {});
    }
  }

  async connect(config: ConnectionConfig): Promise<void> {
    await this.disconnect();
    this.config = config;
    await this.getPool(config.database || 'postgres').query('SELECT 1');
  }

  async disconnect(): Promise<void> {
    for (const pool of this.pools.values()) {
      await pool.end().catch(() => {});
    }
    this.pools.clear();
    this.config = null;
  }

  async listDatabases(): Promise<string[]> {
    const res = await this.getPool().query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname ASC',
    );
    return res.rows.map((r) => r.datname);
  }

  private async closeDatabasePool(database: string): Promise<void> {
    const existing = this.pools.get(database);
    if (existing) {
      this.pools.delete(database);
      await existing.end().catch(() => {});
    }
  }

  private getAdminPool(avoidDb?: string): pg.Pool {
    const adminDb = avoidDb === 'postgres' ? 'template1' : 'postgres';
    return this.getPool(adminDb);
  }

  private assertWritableDb(name: string, actionLabel: string): string {
    const clean = assertValidDatabaseName(name);
    if (isSystemDatabase(this.engine, clean)) {
      throw new Error(`Database sistem "${clean}" tidak boleh ${actionLabel}.`);
    }
    return clean;
  }

  async createDatabase(name: string): Promise<void> {
    const clean = assertValidDatabaseName(name);
    await this.getAdminPool(clean).query(`CREATE DATABASE ${escapePgId(clean)}`);
  }

  async getDatabaseInfo(database: string): Promise<DatabaseInfo> {
    const res = await this.getPool(database).query<{
      charset: string;
      collation: string;
      size_bytes: string;
    }>(
      `SELECT pg_encoding_to_char(encoding) AS charset, datcollate AS collation, pg_database_size(datname)::text AS size_bytes
       FROM pg_database
       WHERE datname = $1`,
      [database],
    );
    const tables = await this.listTables(database);
    const totalRowsEstimate = tables.reduce((sum, t) => sum + t.rowCountEstimate, 0);
    const row = res.rows[0];
    return {
      name: database,
      tableCount: tables.length,
      totalRowsEstimate,
      sizeBytes: row?.size_bytes !== undefined ? Number(row.size_bytes) : null,
      charset: row?.charset,
      collation: row?.collation,
    };
  }

  async renameDatabase(oldName: string, newName: string): Promise<void> {
    const cleanOld = this.assertWritableDb(oldName, 'diubah namanya');
    const cleanNew = this.assertWritableDb(newName, 'digunakan sebagai tujuan');
    if (cleanOld === cleanNew) {
      throw new Error('Nama database baru harus berbeda dari nama saat ini.');
    }
    await this.closeDatabasePool(cleanOld);
    await this.getAdminPool(cleanOld).query(
      `ALTER DATABASE ${escapePgId(cleanOld)} RENAME TO ${escapePgId(cleanNew)}`,
    );
  }

  async copyDatabase(sourceName: string, input: CopyDatabaseInput): Promise<void> {
    const cleanSource = assertValidDatabaseName(sourceName);
    const cleanTarget = this.assertWritableDb(input.targetName, 'digunakan sebagai tujuan salinan');
    if (cleanSource === cleanTarget) {
      throw new Error('Nama database tujuan salinan harus berbeda dari database sumber.');
    }

    if (input.mode === 'STRUCTURE_AND_DATA') {
      if (input.createTarget === false) {
        throw new Error(
          'PostgreSQL menyalin struktur & data menggunakan TEMPLATE ke database baru. Centang "Buat database tujuan baru".',
        );
      }
      await this.closeDatabasePool(cleanSource);
      await this.getAdminPool(cleanSource).query(
        `CREATE DATABASE ${escapePgId(cleanTarget)} WITH TEMPLATE ${escapePgId(cleanSource)}`,
      );
      return;
    }

    const designer = await this.getDesignerData(cleanSource);
    const existing = await this.listDatabases();
    if (!existing.includes(cleanTarget)) {
      if (input.createTarget === false) {
        throw new Error(`Database tujuan "${cleanTarget}" belum ada.`);
      }
      await this.createDatabase(cleanTarget);
    }

    for (const schema of designer.schemas) {
      await this.createTable(cleanTarget, {
        name: schema.table,
        columns: schema.columns.map((c) => ({
          name: c.name,
          abstractType: c.abstractType,
          rawTypeOverride: c.isAutoIncrement ? undefined : c.rawType,
          nullable: c.nullable,
          isPrimaryKey: c.isPrimaryKey,
          isAutoIncrement: c.isAutoIncrement,
        })),
      });
    }

    for (const rel of designer.relations) {
      await this.alterTable(cleanTarget, rel.fromTable, {
        action: 'ADD_FOREIGN_KEY',
        column: rel.fromColumn,
        referencedTable: rel.toTable,
        referencedColumn: rel.toColumn,
        onDelete: rel.onDelete,
        onUpdate: rel.onUpdate,
      });
    }
  }

  async dropDatabase(database: string): Promise<void> {
    const clean = this.assertWritableDb(database, 'dihapus');
    await this.closeDatabasePool(clean);
    await this.getAdminPool(clean).query(`DROP DATABASE ${escapePgId(clean)}`);
  }

  async emptyDatabase(database: string): Promise<number> {
    const clean = this.assertWritableDb(database, 'dikosongkan');
    const tables = await this.listTables(clean);
    if (tables.length === 0) return 0;
    const pool = this.getPool(clean);
    for (const t of tables) {
      await pool.query(`DROP TABLE IF EXISTS ${escapePgId(t.name)} CASCADE`);
    }
    return tables.length;
  }

  async truncateDatabase(database: string): Promise<number> {
    const clean = this.assertWritableDb(database, 'dikosongkan datanya');
    const tables = await this.listTables(clean);
    if (tables.length === 0) return 0;
    const refs = tables.map((t) => escapePgId(t.name)).join(', ');
    await this.getPool(clean).query(`TRUNCATE TABLE ${refs} RESTART IDENTITY CASCADE`);
    return tables.length;
  }

  async maintainDatabase(
    database: string,
    action: DatabaseMaintenanceAction,
  ): Promise<DatabaseMaintenanceResult> {
    const safeAction = assertSafeMaintenanceAction(
      action,
      ['ANALYZE', 'VACUUM'],
      `Operasi ${action} hanya untuk MySQL/SQLite. Gunakan ANALYZE atau VACUUM di PostgreSQL.`,
    );
    await this.getPool(database).query(safeAction);
    return {
      action: safeAction,
      details: [`${safeAction} pada database "${database}" selesai dijalankan.`],
    };
  }

  async listTables(database: string): Promise<TableSummary[]> {
    const res = await this.getPool(database).query<{ name: string; row_est: string }>(
      `SELECT c.relname AS name, GREATEST(c.reltuples::bigint, 0)::text AS row_est
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY c.relname ASC`,
    );
    return res.rows.map((r) => ({
      name: r.name,
      rowCountEstimate: Number(r.row_est ?? 0),
    }));
  }

  async getTableSchema(database: string, table: string): Promise<TableSchema> {
    const pool = this.getPool(database);
    const colRes = await pool.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position ASC`,
      [table],
    );

    const pkRes = await pool.query<{ column_name: string }>(
      `SELECT a.attname AS column_name
       FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary`,
      [`public.${escapePgId(table)}`],
    );
    const pkSet = new Set(pkRes.rows.map((r) => r.column_name));

    const fkRes = await pool.query<{
      column_name: string;
      foreign_table: string;
      foreign_column: string;
    }>(
      `SELECT kcu.column_name, ccu.table_name AS foreign_table, ccu.column_name AS foreign_column
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public' AND tc.table_name = $1`,
      [table],
    );
    const fkMap = new Map<string, ForeignKeyDef>();
    for (const fk of fkRes.rows) {
      fkMap.set(fk.column_name, {
        column: fk.column_name,
        referencedTable: fk.foreign_table,
        referencedColumn: fk.foreign_column,
      });
    }

    const columns: TableColumn[] = colRes.rows.map((c) => {
      const def = c.column_default;
      const isAuto = Boolean(def && def.includes('nextval('));
      return {
        name: c.column_name,
        rawType: c.data_type,
        abstractType: pgToAbstractType(c.data_type),
        nullable: c.is_nullable === 'YES',
        isPrimaryKey: pkSet.has(c.column_name),
        isAutoIncrement: isAuto,
        isUnique: pkSet.has(c.column_name),
        defaultValue: def,
        foreignKey: fkMap.get(c.column_name),
      };
    });

    return {
      database,
      table,
      columns,
      primaryKeys: Array.from(pkSet),
    };
  }

  async getDesignerData(database: string): Promise<DesignerData> {
    const pool = this.getPool(database);
    const tables = await this.listTables(database);
    const schemas = await Promise.all(tables.map((t) => this.getTableSchema(database, t.name)));

    const relRes = await pool.query<{
      constraint_name: string;
      from_table: string;
      from_col: string;
      to_table: string;
      to_col: string;
      delete_rule: string;
      update_rule: string;
    }>(
      `SELECT
         tc.constraint_name,
         tc.table_name AS from_table,
         kcu.column_name AS from_col,
         ccu.table_name AS to_table,
         ccu.column_name AS to_col,
         rc.delete_rule,
         rc.update_rule
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       JOIN information_schema.referential_constraints rc
         ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`,
    );

    const relations: DatabaseRelation[] = relRes.rows.map((r) => ({
      constraintName: r.constraint_name,
      fromTable: r.from_table,
      fromColumn: r.from_col,
      toTable: r.to_table,
      toColumn: r.to_col,
      onDelete: r.delete_rule as ForeignKeyAction,
      onUpdate: r.update_rule as ForeignKeyAction,
    }));

    return { database, schemas, relations };
  }

  private resolvePgColumnType(
    abstractType: AbstractColumnType,
    rawTypeOverride?: string,
    lengthOrValues?: string,
  ): string {
    const validated = validateColumnTypeExpression(rawTypeOverride, lengthOrValues);
    if (validated.explicitType) return validated.explicitType;
    if (validated.baseType) {
      return validated.lengthOrValues
        ? `${validated.baseType}(${validated.lengthOrValues})`
        : validated.baseType;
    }
    const mapped = abstractToPgType(abstractType);
    if (validated.lengthOrValues) {
      return `${mapped.replace(/\([^)]*\)$/, '')}(${validated.lengthOrValues})`;
    }
    return mapped;
  }

  async createTable(database: string, input: CreateTableInput): Promise<void> {
    if (!input.columns.length) {
      throw new Error('Tabel harus memiliki minimal 1 kolom.');
    }
    const defs: string[] = [];
    const pks: string[] = [];
    for (const col of input.columns) {
      const colId = escapePgId(col.name.trim());
      const typeSql = col.isAutoIncrement
        ? 'SERIAL'
        : this.resolvePgColumnType(col.abstractType, col.rawTypeOverride, col.lengthOrValues);
      const isPrimary = col.indexType === 'PRIMARY' || !!col.isPrimaryKey;
      const nullSql = col.nullable && !isPrimary && !col.isAutoIncrement ? 'NULL' : 'NOT NULL';
      defs.push(`${colId} ${typeSql} ${nullSql}`);
      if (isPrimary) pks.push(colId);
    }
    if (pks.length > 0) {
      defs.push(`PRIMARY KEY (${pks.join(', ')})`);
    }
    await this.getPool(database).query(
      `CREATE TABLE ${escapePgId(input.name.trim())} (${defs.join(', ')})`,
    );
  }

  async alterTable(database: string, table: string, input: AlterTableInput): Promise<void> {
    const pool = this.getPool(database);
    const tableRef = escapePgId(table);
    switch (input.action) {
      case 'ADD_COLUMN': {
        const typeSql = this.resolvePgColumnType(
          input.column.abstractType,
          input.column.rawTypeOverride,
          input.column.lengthOrValues,
        );
        const nullSql = input.column.nullable ? 'NULL' : 'NOT NULL';
        await pool.query(
          `ALTER TABLE ${tableRef} ADD COLUMN ${escapePgId(input.column.name)} ${typeSql} ${nullSql}`,
        );
        break;
      }
      case 'MODIFY_COLUMN': {
        if (input.originalName !== input.column.name) {
          await pool.query(
            `ALTER TABLE ${tableRef} RENAME COLUMN ${escapePgId(input.originalName)} TO ${escapePgId(input.column.name)}`,
          );
        }
        const typeSql = this.resolvePgColumnType(
          input.column.abstractType,
          input.column.rawTypeOverride,
          input.column.lengthOrValues,
        );
        await pool.query(
          `ALTER TABLE ${tableRef} ALTER COLUMN ${escapePgId(input.column.name)} TYPE ${typeSql}`,
        );
        break;
      }
      case 'DROP_COLUMN':
        await pool.query(`ALTER TABLE ${tableRef} DROP COLUMN ${escapePgId(input.columnName)}`);
        break;
      case 'RENAME_TABLE':
        await pool.query(`ALTER TABLE ${tableRef} RENAME TO ${escapePgId(input.newName)}`);
        break;
      case 'ADD_FOREIGN_KEY': {
        const fkName = escapePgId(`fk_${table}_${input.column}`);
        const onDelete = assertSafeFkAction(input.onDelete, 'RESTRICT');
        const onUpdate = assertSafeFkAction(input.onUpdate, 'CASCADE');
        await pool.query(
          `ALTER TABLE ${tableRef} ADD CONSTRAINT ${fkName} FOREIGN KEY (${escapePgId(input.column)}) REFERENCES ${escapePgId(input.referencedTable)} (${escapePgId(input.referencedColumn)}) ON DELETE ${onDelete} ON UPDATE ${onUpdate}`,
        );
        break;
      }
      case 'DROP_FOREIGN_KEY':
        await pool.query(
          `ALTER TABLE ${tableRef} DROP CONSTRAINT ${escapePgId(input.constraintName)}`,
        );
        break;
      case 'ADD_INDEX': {
        const colRef = escapePgId(input.column);
        if (input.indexType === 'PRIMARY') {
          await pool.query(`ALTER TABLE ${tableRef} ADD PRIMARY KEY (${colRef})`);
        } else if (input.indexType === 'UNIQUE') {
          await pool.query(`ALTER TABLE ${tableRef} ADD CONSTRAINT ${escapePgId(`uq_${table}_${input.column}`)} UNIQUE (${colRef})`);
        } else {
          await pool.query(`CREATE INDEX ${escapePgId(`idx_${table}_${input.column}`)} ON ${tableRef} (${colRef})`);
        }
        break;
      }
      case 'DROP_INDEX':
        await pool.query(`DROP INDEX IF EXISTS ${escapePgId(input.indexName)}`);
        break;
      case 'CHANGE_OPTIONS':
        break;
    }
  }

  async dropTable(database: string, table: string): Promise<void> {
    await this.getPool(database).query(`DROP TABLE ${escapePgId(table)}`);
  }

  async getTableIndexes(database: string, table: string): Promise<TableIndexInfo[]> {
    const res = await this.getPool(database).query<{
      index_name: string;
      is_unique: boolean;
      is_primary: boolean;
      column_name: string;
      index_type: string;
    }>(
      `SELECT
         i.relname AS index_name,
         ix.indisunique AS is_unique,
         ix.indisprimary AS is_primary,
         a.attname AS column_name,
         am.amname AS index_type
       FROM pg_class t
       JOIN pg_namespace n ON n.oid = t.relnamespace
       JOIN pg_index ix ON t.oid = ix.indrelid
       JOIN pg_class i ON i.oid = ix.indexrelid
       JOIN pg_am am ON am.oid = i.relam
       JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
       WHERE n.nspname = 'public' AND t.relname = $1
       ORDER BY i.relname, array_position(ix.indkey, a.attnum)`,
      [table],
    );
    const map = new Map<string, TableIndexInfo>();
    for (const r of res.rows) {
      const existing = map.get(r.index_name);
      if (existing) {
        existing.columns.push(r.column_name);
      } else {
        map.set(r.index_name, {
          name: r.index_name,
          columns: [r.column_name],
          unique: Boolean(r.is_unique),
          primary: Boolean(r.is_primary),
          type: r.index_type.toUpperCase(),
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
    const pool = this.getPool(database);
    const tableRef = escapePgId(table);
    const colsSql = input.columns.map(escapePgId).join(', ');
    if (input.indexType === 'PRIMARY') {
      await pool.query(`ALTER TABLE ${tableRef} ADD PRIMARY KEY (${colsSql})`);
      return;
    }
    const idxName = escapePgId(
      input.indexName.trim() || `idx_${table}_${input.columns.join('_')}`,
    );
    if (input.indexType === 'UNIQUE') {
      await pool.query(`ALTER TABLE ${tableRef} ADD CONSTRAINT ${idxName} UNIQUE (${colsSql})`);
      return;
    }
    await pool.query(`CREATE INDEX ${idxName} ON ${tableRef} (${colsSql})`);
  }

  async getTableDdl(database: string, table: string): Promise<string> {
    const schema = await this.getTableSchema(database, table);
    const defs = schema.columns.map((c) => {
      const typeSql = c.isAutoIncrement ? 'SERIAL' : c.rawType;
      const nullSql = c.nullable ? 'NULL' : 'NOT NULL';
      const defSql =
        c.defaultValue && !c.isAutoIncrement ? ` DEFAULT ${c.defaultValue}` : '';
      return `  ${escapePgId(c.name)} ${typeSql} ${nullSql}${defSql}`;
    });
    if (schema.primaryKeys.length > 0) {
      defs.push(`  PRIMARY KEY (${schema.primaryKeys.map(escapePgId).join(', ')})`);
    }
    return `CREATE TABLE ${escapePgId(table)} (\n${defs.join(',\n')}\n);`;
  }

  async copyTable(database: string, sourceTable: string, input: CopyTableInput): Promise<void> {
    const targetName = input.targetName.trim();
    if (!targetName || targetName === sourceTable) {
      throw new Error('Nama tabel tujuan harus diisi dan berbeda dari tabel sumber.');
    }
    const srcRef = escapePgId(sourceTable);
    const dstRef = escapePgId(targetName);
    const pool = this.getPool(database);
    await pool.query(`CREATE TABLE ${dstRef} (LIKE ${srcRef} INCLUDING ALL)`);
    if (input.mode === 'STRUCTURE_AND_DATA') {
      await pool.query(`INSERT INTO ${dstRef} SELECT * FROM ${srcRef}`);
    }
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.getPool(database).query(`TRUNCATE TABLE ${escapePgId(table)} RESTART IDENTITY CASCADE`);
  }

  async listDatabaseObjects(database: string): Promise<DbObjectsSummary> {
    const pool = this.getPool(database);
    const viewRes = await pool.query<{ table_name: string; view_definition: string | null }>(
      `SELECT table_name, view_definition
       FROM information_schema.views
       WHERE table_schema = 'public'
       ORDER BY table_name ASC`,
    );
    const trigRes = await pool.query<{
      trigger_name: string;
      event_object_table: string;
      action_timing: string;
      event_manipulation: string;
      action_statement: string | null;
    }>(
      `SELECT trigger_name, event_object_table, action_timing, event_manipulation, action_statement
       FROM information_schema.triggers
       WHERE trigger_schema = 'public'
       ORDER BY trigger_name ASC`,
    );
    const routRes = await pool.query<{
      routine_name: string;
      routine_type: string;
      data_type: string | null;
      routine_definition: string | null;
    }>(
      `SELECT routine_name, routine_type, data_type, routine_definition
       FROM information_schema.routines
       WHERE routine_schema = 'public'
       ORDER BY routine_name ASC`,
    );
    return {
      views: viewRes.rows.map((r) => ({
        name: r.table_name,
        definition: r.view_definition ?? undefined,
      })),
      triggers: trigRes.rows.map((r) => ({
        name: r.trigger_name,
        table: r.event_object_table,
        timing: r.action_timing,
        event: r.event_manipulation,
        statement: r.action_statement ?? undefined,
      })),
      routines: routRes.rows.map((r) => ({
        name: r.routine_name,
        type: r.routine_type.toUpperCase() === 'FUNCTION' ? 'FUNCTION' : 'PROCEDURE',
        dataType: r.data_type ?? undefined,
        definition: r.routine_definition ?? undefined,
      })),
      events: [],
    };
  }

  async createView(database: string, name: string, selectSql: string): Promise<void> {
    const cleanName = assertValidDatabaseName(name);
    const body = selectSql.trim().replace(/;+\s*$/, '');
    if (!body) throw new Error('Query SELECT untuk view tidak boleh kosong.');
    await this.getPool(database).query(
      `CREATE OR REPLACE VIEW ${escapePgId(cleanName)} AS ${body}`,
    );
  }

  async dropView(database: string, name: string): Promise<void> {
    await this.getPool(database).query(`DROP VIEW IF EXISTS ${escapePgId(name)}`);
  }

  async dropTrigger(database: string, name: string, table?: string): Promise<void> {
    if (!table) {
      throw new Error('Nama tabel diperlukan untuk menghapus trigger di PostgreSQL.');
    }
    await this.getPool(database).query(
      `DROP TRIGGER IF EXISTS ${escapePgId(name)} ON ${escapePgId(table)}`,
    );
  }

  async createRoutine(database: string, input: CreateRoutineInput): Promise<void> {
    const cleanName = escapePgId(assertValidDatabaseName(input.name));
    const body = input.body.trim();
    if (!body) throw new Error('Isi routine tidak boleh kosong.');
    if (body.includes('$simpledb_body$')) {
      throw new Error('Isi routine mengandung tag delimiter terlarang ($simpledb_body$).');
    }
    const pool = this.getPool(database);
    if (input.type === 'FUNCTION') {
      const validatedRet = validateColumnTypeExpression(input.returns?.trim() || 'TEXT');
      const ret = validatedRet.explicitType ?? validatedRet.baseType ?? 'TEXT';
      await pool.query(
        `CREATE OR REPLACE FUNCTION ${cleanName}(${input.params}) RETURNS ${ret} LANGUAGE plpgsql AS $simpledb_body$ ${body} $simpledb_body$`,
      );
    } else {
      await pool.query(
        `CREATE OR REPLACE PROCEDURE ${cleanName}(${input.params}) LANGUAGE plpgsql AS $simpledb_body$ ${body} $simpledb_body$`,
      );
    }
  }

  async dropRoutine(
    database: string,
    name: string,
    type: 'PROCEDURE' | 'FUNCTION',
  ): Promise<void> {
    const verb = type === 'FUNCTION' ? 'DROP FUNCTION IF EXISTS' : 'DROP PROCEDURE IF EXISTS';
    await this.getPool(database).query(`${verb} ${escapePgId(name)}`);
  }

  async findAndReplace(
    database: string,
    table: string,
    input: FindReplaceInput,
  ): Promise<FindReplaceResult> {
    if (!input.column || input.find === '') {
      throw new Error('Pilih kolom dan ketik teks yang ingin dicari.');
    }
    const pool = this.getPool(database);
    const tableRef = escapePgId(table);
    const colRef = escapePgId(input.column);
    const likePattern = `%${input.find}%`;

    const previewRes = await pool.query<Record<string, unknown>>(
      `SELECT * FROM ${tableRef} WHERE ${colRef}::text LIKE $1 LIMIT 15`,
      [likePattern],
    );
    const countRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM ${tableRef} WHERE ${colRef}::text LIKE $1`,
      [likePattern],
    );
    const matched = Number(countRes.rows[0]?.cnt ?? 0);

    if (input.previewOnly) {
      return { matched, updated: 0, previews: previewRes.rows };
    }

    const upd = await pool.query(
      `UPDATE ${tableRef} SET ${colRef} = REPLACE(${colRef}::text, $1, $2) WHERE ${colRef}::text LIKE $3`,
      [input.find, input.replace, likePattern],
    );
    return { matched, updated: upd.rowCount ?? 0, previews: previewRes.rows };
  }

  async searchDatabase(
    database: string,
    keyword: string,
    limitPerTable = 10,
  ): Promise<GlobalSearchResultItem[]> {
    const q = keyword.trim();
    if (!q) return [];
    const pool = this.getPool(database);
    const tables = await this.listTables(database);
    const results: GlobalSearchResultItem[] = [];
    const likeParam = `%${q}%`;

    for (const t of tables) {
      const schema = await this.getTableSchema(database, t.name);
      if (schema.columns.length === 0) continue;
      const whereParts = schema.columns.map((c) => `${escapePgId(c.name)}::text ILIKE $1`);
      const res = await pool.query<Record<string, unknown>>(
        `SELECT * FROM ${escapePgId(t.name)} WHERE ${whereParts.join(' OR ')} LIMIT $2`,
        [likeParam, limitPerTable],
      );
      if (res.rows.length > 0) {
        const lowerQ = q.toLowerCase();
        const matchedColumns = schema.columns
          .filter((c) =>
            res.rows.some((r) => String(r[c.name] ?? '').toLowerCase().includes(lowerQ)),
          )
          .map((c) => c.name);
        results.push({ table: t.name, rows: res.rows, matchedColumns });
      }
    }
    return results;
  }

  async getServerStatus(): Promise<ServerStatusInfo> {
    const pool = this.getAdminPool();
    const verRes = await pool.query<{ version: string }>('SELECT version()');
    const uptimeRes = await pool
      .query<{ uptime: string }>(
        'SELECT GREATEST(EXTRACT(EPOCH FROM (now() - pg_postmaster_start_time()))::bigint, 0)::text AS uptime',
      )
      .catch(() => ({ rows: [] as { uptime: string }[] }));
    const procRes = await pool.query<{
      pid: number;
      usename: string | null;
      client_addr: string | null;
      datname: string | null;
      state: string | null;
      duration: number | null;
      query: string | null;
    }>(
      `SELECT pid, usename, client_addr::text, datname, state,
              COALESCE(EXTRACT(EPOCH FROM (now() - query_start))::int, 0) AS duration,
              query
       FROM pg_stat_activity
       WHERE pid <> pg_backend_pid()
       ORDER BY pid DESC`,
    );
    const processes: ServerProcessInfo[] = procRes.rows.map((p) => ({
      id: p.pid,
      user: p.usename ?? '',
      host: p.client_addr ?? 'local',
      database: p.datname,
      command: p.state ?? 'unknown',
      timeSeconds: Number(p.duration ?? 0),
      state: p.state ?? '',
      query: p.query,
    }));
    return {
      engine: 'postgres',
      version: verRes.rows[0]?.version?.split(' ').slice(0, 2).join(' ') ?? 'PostgreSQL',
      uptimeSeconds: uptimeRes.rows[0]?.uptime ? Number(uptimeRes.rows[0].uptime) : undefined,
      activeConnections: processes.length + 1,
      processes,
    };
  }

  async getServerVariables(): Promise<ServerVariableInfo[]> {
    const res = await this.getAdminPool().query<{ name: string; setting: string }>(
      'SELECT name, setting FROM pg_settings ORDER BY name ASC LIMIT 300',
    );
    return res.rows.map((r) => ({ name: r.name, value: r.setting }));
  }

  async setServerVariable(name: string, value: string): Promise<void> {
    if (!/^[A-Za-z0-9_.]+$/.test(name.trim())) {
      throw new Error(`Nama variabel "${name}" tidak valid.`);
    }
    const safeVal = `'${value.replace(/'/g, "''")}'`;
    await this.getAdminPool().query(`ALTER SYSTEM SET ${name.trim()} = ${safeVal}`);
    await this.getAdminPool().query('SELECT pg_reload_conf()');
  }

  async killProcess(processId: string | number): Promise<void> {
    const pid = Number(processId);
    if (!Number.isInteger(pid) || pid <= 0) {
      throw new Error('PID proses tidak valid.');
    }
    await this.getAdminPool().query('SELECT pg_terminate_backend($1)', [pid]);
  }

  async getRows(database: string, table: string, opts: GetRowsOptions): Promise<RowsResult> {
    const pool = this.getPool(database);
    const tableRef = escapePgId(table);
    const where = buildParameterizedWhere(opts.filters, {
      escapeId: escapePgId,
      placeholder: (i) => `$${i}`,
      containsExpr: (col, p) => `${col}::text ILIKE ${p}`,
      inColExpr: (col) => `${col}::text`,
    });
    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM ${tableRef} ${where.sql}`,
      where.params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);
    const orderSql = opts.sortBy
      ? `ORDER BY ${escapePgId(opts.sortBy)} ${opts.sortDir === 'desc' ? 'DESC' : 'ASC'}`
      : '';
    const offset = Math.max(0, (opts.page - 1) * opts.pageSize);
    const pIdx = where.params.length;
    const rowsRes = await pool.query(
      `SELECT * FROM ${tableRef} ${where.sql} ${orderSql} LIMIT $${pIdx + 1} OFFSET $${pIdx + 2}`,
      [...where.params, opts.pageSize, offset],
    );
    return { rows: rowsRes.rows, total, page: opts.page, pageSize: opts.pageSize };
  }

  async insertRow(database: string, table: string, data: Record<string, unknown>): Promise<void> {
    const entries = Object.entries(data).filter(([, v]) => v !== undefined);
    const tableRef = escapePgId(table);
    if (entries.length === 0) {
      await this.getPool(database).query(`INSERT INTO ${tableRef} DEFAULT VALUES`);
      return;
    }
    const cols = entries.map(([k]) => escapePgId(k)).join(', ');
    const placeholders = entries.map((_, i) => `$${i + 1}`).join(', ');
    await this.getPool(database).query(
      `INSERT INTO ${tableRef} (${cols}) VALUES (${placeholders})`,
      entries.map(([, v]) => v),
    );
  }

  async updateRow(
    database: string,
    table: string,
    pk: Record<string, unknown>,
    data: Record<string, unknown>,
  ): Promise<void> {
    const pkEntries = Object.entries(pk);
    const dataEntries = Object.entries(data);
    if (!pkEntries.length || !dataEntries.length) return;
    const setSql = dataEntries.map(([k], i) => `${escapePgId(k)} = $${i + 1}`).join(', ');
    const whereSql = pkEntries
      .map(([k], i) => `${escapePgId(k)} = $${dataEntries.length + i + 1}`)
      .join(' AND ');
    await this.getPool(database).query(
      `UPDATE ${escapePgId(table)} SET ${setSql} WHERE ${whereSql}`,
      [...dataEntries.map(([, v]) => v), ...pkEntries.map(([, v]) => v)],
    );
  }

  async deleteRows(
    database: string,
    table: string,
    pks: Record<string, unknown>[],
  ): Promise<number> {
    let deleted = 0;
    for (const pk of pks) {
      const pkEntries = Object.entries(pk);
      if (!pkEntries.length) continue;
      const whereSql = pkEntries.map(([k], i) => `${escapePgId(k)} = $${i + 1}`).join(' AND ');
      const res = await this.getPool(database).query(
        `DELETE FROM ${escapePgId(table)} WHERE ${whereSql}`,
        pkEntries.map(([, v]) => v),
      );
      deleted += res.rowCount ?? 0;
    }
    return deleted;
  }

  async executeRawQuery(database: string | undefined, sqlText: string): Promise<QueryResult> {
    const start = performance.now();
    const res = await this.getPool(database).query(sqlText);
    const durationMs = Math.round(performance.now() - start);
    if (res.command === 'SELECT' || res.rows.length > 0) {
      return {
        columns: res.fields.map((f) => f.name),
        rows: res.rows,
        durationMs,
      };
    }
    return {
      columns: [],
      rows: [],
      affectedRows: res.rowCount ?? 0,
      durationMs,
    };
  }

  async exportDatabaseSql(database: string, opts?: ExportDatabaseOptions): Promise<string> {
    const includeStructure = opts?.includeStructure !== false;
    const includeData = opts?.includeData !== false;
    const allTables = await this.listTables(database);
    const selectedSet = opts?.tables?.length ? new Set(opts.tables) : null;
    const tables = selectedSet ? allTables.filter((t) => selectedSet.has(t.name)) : allTables;

    const lines = [`-- SimpleDB PostgreSQL Backup: ${database}`];
    for (const t of tables) {
      if (includeStructure) {
        const ddl = await this.getTableDdl(database, t.name);
        lines.push(`\nDROP TABLE IF EXISTS ${escapePgId(t.name)} CASCADE;\n${ddl}`);
      }
      if (includeData) {
        const chunkSize = 2000;
        let page = 1;
        while (true) {
          const { rows } = await this.getRows(database, t.name, { page, pageSize: chunkSize });
          if (rows.length === 0) break;
          const cols = Object.keys(rows[0]);
          const colSql = cols.map(escapePgId).join(', ');
          for (const r of rows) {
            const valSql = cols
              .map((c) => {
                const v = r[c];
                if (v === null || v === undefined) return 'NULL';
                if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
                if (typeof v === 'boolean') return String(v);
                return `'${String(v).replace(/'/g, "''")}'`;
              })
              .join(', ');
            lines.push(`INSERT INTO ${escapePgId(t.name)} (${colSql}) VALUES (${valSql});`);
          }
          if (rows.length < chunkSize) break;
          page++;
        }
      }
    }
    return lines.join('\n');
  }

  async importSql(
    database: string,
    statements: string[],
    opts?: { disableForeignKeyChecks?: boolean; continueOnError?: boolean },
  ): Promise<Omit<ImportDatabaseResult, 'database' | 'skipped'>> {
    const client = await this.getPool(database).connect();
    let replicaEnabled = false;
    try {
      if (opts?.disableForeignKeyChecks) {
        await client
          .query("SET session_replication_role = 'replica'")
          .then(() => {
            replicaEnabled = true;
          })
          .catch(() => {});
      }
      return await runImportStatements(
        statements,
        async (stmt) => {
          await client.query(stmt);
        },
        opts?.continueOnError,
      );
    } finally {
      if (replicaEnabled) {
        await client.query("SET session_replication_role = 'origin'").catch(() => {});
      }
      client.release();
    }
  }

  async listUsers(): Promise<DbUserInfo[]> {
    const res = await this.getPool().query<{
      rolname: string;
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcanlogin: boolean;
    }>('SELECT rolname, rolsuper, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolname NOT LIKE \'pg_%\' ORDER BY rolname');
    return res.rows.map((r) => ({
      username: r.rolname,
      host: 'pg_roles',
      privileges: [
        ...(r.rolsuper ? ['SUPERUSER'] : []),
        ...(r.rolcreatedb ? ['CREATEDB'] : []),
        ...(r.rolcanlogin ? ['LOGIN'] : ['LOCKED']),
      ],
      accountLocked: !r.rolcanlogin,
    }));
  }

  async createUser(input: CreateDbUserInput): Promise<void> {
    const pool = this.getPool(input.database);
    const userId = escapePgId(input.username.trim());
    const safePass = `'${input.password.replace(/'/g, "''")}'`;
    await pool.query(`CREATE ROLE ${userId} WITH LOGIN PASSWORD ${safePass}`);
    const priv = input.customPrivileges?.length
      ? input.customPrivileges.filter((p) => ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRIGGER', 'ALL PRIVILEGES'].includes(p)).join(', ') || 'SELECT'
      : input.role === 'ADMIN'
        ? 'ALL PRIVILEGES'
        : input.role === 'EDITOR'
          ? 'SELECT, INSERT, UPDATE, DELETE'
          : 'SELECT';
    const target = input.table?.trim()
      ? `TABLE ${escapePgId(input.table.trim())}`
      : 'ALL TABLES IN SCHEMA public';
    await pool.query(`GRANT ${priv} ON ${target} TO ${userId}`);
  }

  async updateUser(input: UpdateDbUserInput): Promise<void> {
    const pool = this.getPool(input.database);
    const userId = escapePgId(input.username.trim());
    if (input.newPassword) {
      const safePass = `'${input.newPassword.replace(/'/g, "''")}'`;
      await pool.query(`ALTER ROLE ${userId} WITH PASSWORD ${safePass}`);
    }
    if (input.lockAccount !== undefined) {
      await pool.query(`ALTER ROLE ${userId} WITH ${input.lockAccount ? 'NOLOGIN' : 'LOGIN'}`);
    }
    if (input.privileges && input.privileges.length > 0) {
      const allowed = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRIGGER', 'ALL PRIVILEGES']);
      const priv = input.privileges.filter((p) => allowed.has(p)).join(', ');
      if (priv) {
        const target = input.table?.trim()
          ? `TABLE ${escapePgId(input.table.trim())}`
          : 'ALL TABLES IN SCHEMA public';
        await pool.query(`REVOKE ALL PRIVILEGES ON ${target} FROM ${userId}`).catch(() => {});
        await pool.query(`GRANT ${priv} ON ${target} TO ${userId}`);
      }
    }
  }

  async dropUser(username: string): Promise<void> {
    await this.getPool().query(`DROP ROLE IF EXISTS ${escapePgId(username)}`);
  }

  translateError(err: unknown): FriendlyError {
    return translatePgError(err);
  }
}
