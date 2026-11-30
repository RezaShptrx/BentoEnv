import {
  assertSafeMaintenanceAction,
  buildParameterizedWhere,
  runImportStatements,
  validateColumnTypeExpression,
  type AbstractColumnType,
  type AlterTableInput,
  type ConnectionConfig,
  type CopyDatabaseInput,
  type CopyTableInput,
  type CreateCompositeIndexInput,
  type CreateTableInput,
  type CreateTriggerInput,
  type DatabaseAdapter,
  type DatabaseInfo,
  type DatabaseMaintenanceAction,
  type DatabaseMaintenanceResult,
  type DatabaseRelation,
  type DbObjectsSummary,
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
  type ServerStatusInfo,
  type ServerVariableInfo,
  type TableColumn,
  type TableIndexInfo,
  type TableSchema,
  type TableSummary,
} from '@simpledb/core';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

function escapeSqliteId(id: string): string {
  return `"${id.replace(/"/g, '""')}"`;
}

function toSqlInput(val: unknown): SQLInputValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'bigint') return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  return JSON.stringify(val);
}

export function abstractToSqliteType(type: AbstractColumnType): string {
  switch (type) {
    case 'number':
    case 'boolean':
      return 'INTEGER';
    case 'decimal':
      return 'REAL';
    default:
      return 'TEXT';
  }
}

export function sqliteToAbstractType(rawType: string): AbstractColumnType {
  const lower = rawType.toLowerCase();
  if (lower.includes('int')) return 'number';
  if (lower.includes('real') || lower.includes('floa') || lower.includes('doub')) return 'decimal';
  return 'short_text';
}

export class SQLiteAdapter implements DatabaseAdapter {
  readonly engine = 'sqlite' as const;
  private db: DatabaseSync | null = null;

  private getDb(): DatabaseSync {
    if (!this.db) {
      throw new Error('Koneksi SQLite belum aktif.');
    }
    return this.db;
  }

  async testConnection(
    config: ConnectionConfig,
  ): Promise<{ ok: boolean; version?: string; error?: FriendlyError }> {
    try {
      const target = config.filePath?.trim() || config.database?.trim() || ':memory:';
      const temp = new DatabaseSync(target);
      const row = temp.prepare('SELECT sqlite_version() AS v').get() as { v: string };
      temp.close();
      return { ok: true, version: `SQLite ${row.v}` };
    } catch (err) {
      return { ok: false, error: this.translateError(err) };
    }
  }

  async connect(config: ConnectionConfig): Promise<void> {
    await this.disconnect();
    const target = config.filePath?.trim() || config.database?.trim() || ':memory:';
    this.db = new DatabaseSync(target);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  async disconnect(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async listDatabases(): Promise<string[]> {
    return ['main'];
  }

  async createDatabase(): Promise<void> {
    throw new Error('SQLite menggunakan satu file database (main). Buat profil koneksi baru untuk file baru.');
  }

  async getDatabaseInfo(database: string): Promise<DatabaseInfo> {
    const db = this.getDb();
    const tables = await this.listTables();
    const totalRowsEstimate = tables.reduce((sum, t) => sum + t.rowCountEstimate, 0);
    const pageCountRow = db.prepare('PRAGMA page_count').get() as { page_count?: number } | undefined;
    const pageSizeRow = db.prepare('PRAGMA page_size').get() as { page_size?: number } | undefined;
    const encodingRow = db.prepare('PRAGMA encoding').get() as { encoding?: string } | undefined;
    const sizeBytes =
      pageCountRow?.page_count !== undefined && pageSizeRow?.page_size !== undefined
        ? Number(pageCountRow.page_count) * Number(pageSizeRow.page_size)
        : null;
    return {
      name: database,
      tableCount: tables.length,
      totalRowsEstimate,
      sizeBytes,
      charset: encodingRow?.encoding,
    };
  }

  async renameDatabase(_oldName: string, _newName: string): Promise<void> {
    throw new Error(
      'SQLite hanya memiliki satu database aktif (main) per file. Ubah nama file atau buat profil koneksi baru.',
    );
  }

  async copyDatabase(_sourceName: string, _input: CopyDatabaseInput): Promise<void> {
    throw new Error(
      'SQLite menggunakan satu file database (main). Gunakan fitur Backup Database (.sql) untuk menyalin ke file baru.',
    );
  }

  async dropDatabase(_database: string): Promise<void> {
    throw new Error(
      'Database "main" pada SQLite tidak bisa di-drop. Gunakan "Kosongkan Database" untuk menghapus seluruh tabel.',
    );
  }

  async emptyDatabase(_database: string): Promise<number> {
    const db = this.getDb();
    const tables = await this.listTables();
    if (tables.length === 0) return 0;
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      for (const t of tables) {
        db.exec(`DROP TABLE IF EXISTS ${escapeSqliteId(t.name)}`);
      }
      return tables.length;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  async truncateDatabase(_database: string): Promise<number> {
    const db = this.getDb();
    const tables = await this.listTables();
    if (tables.length === 0) return 0;
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      for (const t of tables) {
        db.exec(`DELETE FROM ${escapeSqliteId(t.name)}`);
      }
      const seqTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'")
        .get() as { name?: string } | undefined;
      if (seqTable?.name) {
        db.exec('DELETE FROM sqlite_sequence');
      }
      return tables.length;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  async maintainDatabase(
    _database: string,
    action: DatabaseMaintenanceAction,
  ): Promise<DatabaseMaintenanceResult> {
    const safeAction = assertSafeMaintenanceAction(
      action,
      ['ANALYZE', 'VACUUM', 'CHECK'],
      'OPTIMIZE hanya untuk MySQL. Gunakan VACUUM, ANALYZE, atau CHECK di SQLite.',
    );
    const db = this.getDb();
    if (safeAction === 'CHECK') {
      const rows = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
      return {
        action: safeAction,
        details: rows.map((r) => `integrity_check: ${r.integrity_check}`),
      };
    }
    db.exec(safeAction);
    return {
      action: safeAction,
      details: [`${safeAction} pada database SQLite selesai dijalankan.`],
    };
  }

  async listTables(): Promise<TableSummary[]> {
    const db = this.getDb();
    const rows = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
      )
      .all() as { name: string }[];

    return rows.map((r) => {
      const cnt = db.prepare(`SELECT COUNT(*) AS c FROM ${escapeSqliteId(r.name)}`).get() as { c: number };
      return { name: r.name, rowCountEstimate: Number(cnt?.c ?? 0) };
    });
  }

  async getTableSchema(database: string, table: string): Promise<TableSchema> {
    const db = this.getDb();
    const colRows = db.prepare(`PRAGMA table_info(${escapeSqliteId(table)})`).all() as {
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
      pk: number;
    }[];

    const fkRows = db.prepare(`PRAGMA foreign_key_list(${escapeSqliteId(table)})`).all() as {
      from: string;
      table: string;
      to: string;
    }[];
    const fkMap = new Map<string, ForeignKeyDef>();
    for (const fk of fkRows) {
      fkMap.set(fk.from, {
        column: fk.from,
        referencedTable: fk.table,
        referencedColumn: fk.to,
      });
    }

    const columns: TableColumn[] = colRows.map((c) => ({
      name: c.name,
      rawType: c.type || 'TEXT',
      abstractType: sqliteToAbstractType(c.type || 'TEXT'),
      nullable: c.notnull === 0 && c.pk === 0,
      isPrimaryKey: c.pk > 0,
      isAutoIncrement: c.pk > 0 && (c.type || '').toUpperCase().includes('INT'),
      isUnique: c.pk > 0,
      defaultValue: c.dflt_value,
      foreignKey: fkMap.get(c.name),
    }));

    return {
      database,
      table,
      columns,
      primaryKeys: columns.filter((c) => c.isPrimaryKey).map((c) => c.name),
    };
  }

  async getDesignerData(database: string): Promise<DesignerData> {
    const db = this.getDb();
    const tables = await this.listTables();
    const schemas = await Promise.all(tables.map((t) => this.getTableSchema(database, t.name)));
    const relations: DatabaseRelation[] = [];

    for (const t of tables) {
      const fkRows = db.prepare(`PRAGMA foreign_key_list(${escapeSqliteId(t.name)})`).all() as {
        id: number;
        table: string;
        from: string;
        to: string;
        on_delete: string;
        on_update: string;
      }[];
      for (const fk of fkRows) {
        relations.push({
          constraintName: `fk_${t.name}_${fk.from}_${fk.id}`,
          fromTable: t.name,
          fromColumn: fk.from,
          toTable: fk.table,
          toColumn: fk.to,
          onDelete: (fk.on_delete || 'RESTRICT') as ForeignKeyAction,
          onUpdate: (fk.on_update || 'RESTRICT') as ForeignKeyAction,
        });
      }
    }

    return { database, schemas, relations };
  }

  async createTable(_database: string, input: CreateTableInput): Promise<void> {
    const db = this.getDb();
    if (!input.columns.length) throw new Error('Tabel harus memiliki minimal 1 kolom.');
    const defs = input.columns.map((col) => {
      const colId = escapeSqliteId(col.name.trim());
      const validated = validateColumnTypeExpression(col.rawTypeOverride, col.lengthOrValues);
      const typeSql =
        validated.explicitType ?? validated.baseType ?? abstractToSqliteType(col.abstractType);
      const isPrimary = col.indexType === 'PRIMARY' || !!col.isPrimaryKey;
      const parts = [colId, typeSql];
      if (isPrimary) {
        parts.push('PRIMARY KEY');
        if (col.isAutoIncrement) parts.push('AUTOINCREMENT');
      } else if (!col.nullable) {
        parts.push('NOT NULL');
      }
      return parts.join(' ');
    });
    db.exec(`CREATE TABLE ${escapeSqliteId(input.name.trim())} (${defs.join(', ')})`);
  }

  async alterTable(_database: string, table: string, input: AlterTableInput): Promise<void> {
    const db = this.getDb();
    const tableRef = escapeSqliteId(table);
    switch (input.action) {
      case 'ADD_COLUMN': {
        const validated = validateColumnTypeExpression(
          input.column.rawTypeOverride,
          input.column.lengthOrValues,
        );
        const typeSql =
          validated.explicitType ??
          validated.baseType ??
          abstractToSqliteType(input.column.abstractType);
        const nullSql = input.column.nullable ? '' : " NOT NULL DEFAULT ''";
        db.exec(`ALTER TABLE ${tableRef} ADD COLUMN ${escapeSqliteId(input.column.name)} ${typeSql}${nullSql}`);
        break;
      }
      case 'DROP_COLUMN':
        db.exec(`ALTER TABLE ${tableRef} DROP COLUMN ${escapeSqliteId(input.columnName)}`);
        break;
      case 'RENAME_TABLE':
        db.exec(`ALTER TABLE ${tableRef} RENAME TO ${escapeSqliteId(input.newName)}`);
        break;
      case 'MODIFY_COLUMN':
        if (input.originalName !== input.column.name) {
          db.exec(
            `ALTER TABLE ${tableRef} RENAME COLUMN ${escapeSqliteId(input.originalName)} TO ${escapeSqliteId(input.column.name)}`,
          );
        }
        break;
      default:
        throw new Error('Operasi Alter Table ini belum didukung penuh oleh SQLite.');
    }
  }

  async dropTable(_database: string, table: string): Promise<void> {
    this.getDb().exec(`DROP TABLE ${escapeSqliteId(table)}`);
  }

  async getTableIndexes(_database: string, table: string): Promise<TableIndexInfo[]> {
    const db = this.getDb();
    const list = db
      .prepare(`PRAGMA index_list(${escapeSqliteId(table)})`)
      .all() as { name: string; unique: number; origin: string }[];

    const result: TableIndexInfo[] = [];
    for (const idx of list) {
      const cols = db
        .prepare(`PRAGMA index_info(${escapeSqliteId(idx.name)})`)
        .all() as { name: string }[];
      result.push({
        name: idx.name,
        columns: cols.map((c) => c.name),
        unique: idx.unique === 1,
        primary: idx.origin === 'pk',
        type: 'BTREE',
      });
    }
    return result;
  }

  async createCompositeIndex(
    _database: string,
    table: string,
    input: CreateCompositeIndexInput,
  ): Promise<void> {
    if (!input.columns.length) {
      throw new Error('Pilih minimal 1 kolom untuk membuat index.');
    }
    if (input.indexType === 'PRIMARY' || input.indexType === 'FULLTEXT') {
      throw new Error('SQLite tidak mendukung penambahan PRIMARY/FULLTEXT lewat ALTER INDEX.');
    }
    const idxName = escapeSqliteId(
      input.indexName.trim() || `idx_${table}_${input.columns.join('_')}`,
    );
    const colsSql = input.columns.map(escapeSqliteId).join(', ');
    const uniqueSql = input.indexType === 'UNIQUE' ? 'UNIQUE ' : '';
    this.getDb().exec(`CREATE ${uniqueSql}INDEX ${idxName} ON ${escapeSqliteId(table)} (${colsSql})`);
  }

  async getTableDdl(_database: string, table: string): Promise<string> {
    const row = this.getDb()
      .prepare("SELECT sql FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?")
      .get(table) as { sql?: string } | undefined;
    return row?.sql ? `${row.sql};` : '';
  }

  async copyTable(_database: string, sourceTable: string, input: CopyTableInput): Promise<void> {
    const targetName = input.targetName.trim();
    if (!targetName || targetName === sourceTable) {
      throw new Error('Nama tabel tujuan harus diisi dan berbeda dari tabel sumber.');
    }
    const srcRef = escapeSqliteId(sourceTable);
    const dstRef = escapeSqliteId(targetName);
    const whereSql = input.mode === 'STRUCTURE_ONLY' ? ' WHERE 1 = 0' : '';
    this.getDb().exec(`CREATE TABLE ${dstRef} AS SELECT * FROM ${srcRef}${whereSql}`);
  }

  async truncateTable(_database: string, table: string): Promise<void> {
    const db = this.getDb();
    db.exec(`DELETE FROM ${escapeSqliteId(table)}`);
  }

  async listDatabaseObjects(): Promise<DbObjectsSummary> {
    const db = this.getDb();
    const views = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'view' ORDER BY name ASC")
      .all() as { name: string; sql: string | null }[];
    const triggers = db
      .prepare(
        "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name ASC",
      )
      .all() as { name: string; tbl_name: string; sql: string | null }[];

    return {
      views: views.map((v) => ({ name: v.name, definition: v.sql ?? undefined })),
      triggers: triggers.map((t) => ({
        name: t.name,
        table: t.tbl_name,
        timing: 'CUSTOM',
        event: 'TRIGGER',
        statement: t.sql ?? undefined,
      })),
      routines: [],
      events: [],
    };
  }

  async createView(_database: string, name: string, selectSql: string): Promise<void> {
    const body = selectSql.trim().replace(/;+\s*$/, '');
    if (!body) throw new Error('Query SELECT untuk view tidak boleh kosong.');
    const db = this.getDb();
    db.exec(`DROP VIEW IF EXISTS ${escapeSqliteId(name.trim())}`);
    db.exec(`CREATE VIEW ${escapeSqliteId(name.trim())} AS ${body}`);
  }

  async dropView(_database: string, name: string): Promise<void> {
    this.getDb().exec(`DROP VIEW IF EXISTS ${escapeSqliteId(name)}`);
  }

  async createTrigger(_database: string, input: CreateTriggerInput): Promise<void> {
    const body = input.body.trim();
    if (!body) throw new Error('Isi trigger tidak boleh kosong.');
    const timing = input.timing === 'BEFORE' ? 'BEFORE' : 'AFTER';
    const event =
      input.event === 'INSERT' || input.event === 'UPDATE' ? input.event : 'DELETE';
    const wrapped = /^BEGIN\b/i.test(body) ? body : `BEGIN ${body.replace(/;+\s*$/, '')}; END`;
    this.getDb().exec(
      `CREATE TRIGGER ${escapeSqliteId(input.name.trim())} ${timing} ${event} ON ${escapeSqliteId(input.table)} FOR EACH ROW ${wrapped}`,
    );
  }

  async dropTrigger(_database: string, name: string): Promise<void> {
    this.getDb().exec(`DROP TRIGGER IF EXISTS ${escapeSqliteId(name)}`);
  }

  async findAndReplace(
    _database: string,
    table: string,
    input: FindReplaceInput,
  ): Promise<FindReplaceResult> {
    if (!input.column || input.find === '') {
      throw new Error('Pilih kolom dan ketik teks yang ingin dicari.');
    }
    const db = this.getDb();
    const tableRef = escapeSqliteId(table);
    const colRef = escapeSqliteId(input.column);
    const likePattern = `%${input.find}%`;

    const previews = db
      .prepare(`SELECT * FROM ${tableRef} WHERE CAST(${colRef} AS TEXT) LIKE ? LIMIT 15`)
      .all(likePattern) as Record<string, unknown>[];
    const cnt = db
      .prepare(`SELECT COUNT(*) AS cnt FROM ${tableRef} WHERE CAST(${colRef} AS TEXT) LIKE ?`)
      .get(likePattern) as { cnt: number };
    const matched = Number(cnt?.cnt ?? 0);

    if (input.previewOnly) {
      return { matched, updated: 0, previews };
    }

    const res = db
      .prepare(
        `UPDATE ${tableRef} SET ${colRef} = REPLACE(${colRef}, ?, ?) WHERE CAST(${colRef} AS TEXT) LIKE ?`,
      )
      .run(input.find, input.replace, likePattern);
    return { matched, updated: Number(res.changes), previews };
  }

  async getServerVariables(): Promise<ServerVariableInfo[]> {
    const db = this.getDb();
    const pragmas = ['journal_mode', 'foreign_keys', 'synchronous', 'encoding', 'page_size', 'cache_size'];
    const vars: ServerVariableInfo[] = [];
    for (const p of pragmas) {
      const row = db.prepare(`PRAGMA ${p}`).get() as Record<string, unknown> | undefined;
      if (row) {
        const val = Object.values(row)[0];
        vars.push({ name: `PRAGMA ${p}`, value: String(val ?? '') });
      }
    }
    return vars;
  }

  async searchDatabase(
    database: string,
    keyword: string,
    limitPerTable = 10,
  ): Promise<GlobalSearchResultItem[]> {
    const q = keyword.trim();
    if (!q) return [];
    const db = this.getDb();
    const tables = await this.listTables();
    const results: GlobalSearchResultItem[] = [];
    const likeParam = `%${q}%`;

    for (const t of tables) {
      const schema = await this.getTableSchema(database, t.name);
      if (schema.columns.length === 0) continue;
      const whereParts = schema.columns.map((c) => `CAST(${escapeSqliteId(c.name)} AS TEXT) LIKE ?`);
      const params = schema.columns.map(() => likeParam);
      const rows = db
        .prepare(
          `SELECT * FROM ${escapeSqliteId(t.name)} WHERE ${whereParts.join(' OR ')} LIMIT ?`,
        )
        .all(...params, limitPerTable) as Record<string, unknown>[];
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
    const row = this.getDb().prepare('SELECT sqlite_version() AS v').get() as { v: string };
    return {
      engine: 'sqlite',
      version: `SQLite ${row.v}`,
      activeConnections: 1,
      processes: [],
    };
  }

  async getRows(_database: string, table: string, opts: GetRowsOptions): Promise<RowsResult> {
    const db = this.getDb();
    const tableRef = escapeSqliteId(table);
    const where = buildParameterizedWhere(opts.filters, {
      escapeId: escapeSqliteId,
      placeholder: () => '?',
      containsExpr: (col, p) => `${col} LIKE ${p}`,
    });
    const cnt = db
      .prepare(`SELECT COUNT(*) AS total FROM ${tableRef} ${where.sql}`)
      .get(...where.params) as { total: number };
    const orderSql = opts.sortBy
      ? `ORDER BY ${escapeSqliteId(opts.sortBy)} ${opts.sortDir === 'desc' ? 'DESC' : 'ASC'}`
      : '';
    const offset = Math.max(0, (opts.page - 1) * opts.pageSize);
    const rows = db
      .prepare(`SELECT * FROM ${tableRef} ${where.sql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...where.params, opts.pageSize, offset) as Record<string, unknown>[];
    return { rows, total: Number(cnt?.total ?? 0), page: opts.page, pageSize: opts.pageSize };
  }

  async insertRow(_database: string, table: string, data: Record<string, unknown>): Promise<void> {
    const db = this.getDb();
    const entries = Object.entries(data).filter(([, v]) => v !== undefined);
    const tableRef = escapeSqliteId(table);
    if (entries.length === 0) {
      db.exec(`INSERT INTO ${tableRef} DEFAULT VALUES`);
      return;
    }
    const cols = entries.map(([k]) => escapeSqliteId(k)).join(', ');
    const placeholders = entries.map(() => '?').join(', ');
    db.prepare(`INSERT INTO ${tableRef} (${cols}) VALUES (${placeholders})`).run(
      ...entries.map(([, v]) => toSqlInput(v)),
    );
  }

  async updateRow(
    _database: string,
    table: string,
    pk: Record<string, unknown>,
    data: Record<string, unknown>,
  ): Promise<void> {
    const pkEntries = Object.entries(pk);
    const dataEntries = Object.entries(data);
    if (!pkEntries.length || !dataEntries.length) return;
    const setSql = dataEntries.map(([k]) => `${escapeSqliteId(k)} = ?`).join(', ');
    const whereSql = pkEntries.map(([k]) => `${escapeSqliteId(k)} = ?`).join(' AND ');
    this.getDb()
      .prepare(`UPDATE ${escapeSqliteId(table)} SET ${setSql} WHERE ${whereSql}`)
      .run(...dataEntries.map(([, v]) => toSqlInput(v)), ...pkEntries.map(([, v]) => toSqlInput(v)));
  }

  async deleteRows(
    _database: string,
    table: string,
    pks: Record<string, unknown>[],
  ): Promise<number> {
    let deleted = 0;
    for (const pk of pks) {
      const pkEntries = Object.entries(pk);
      if (!pkEntries.length) continue;
      const whereSql = pkEntries.map(([k]) => `${escapeSqliteId(k)} = ?`).join(' AND ');
      const res = this.getDb()
        .prepare(`DELETE FROM ${escapeSqliteId(table)} WHERE ${whereSql}`)
        .run(...pkEntries.map(([, v]) => toSqlInput(v)));
      deleted += Number(res.changes);
    }
    return deleted;
  }

  async executeRawQuery(_database: string | undefined, sqlText: string): Promise<QueryResult> {
    const db = this.getDb();
    const start = performance.now();
    const trimmed = sqlText.trim();
    if (/^(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(trimmed)) {
      const rows = db.prepare(trimmed).all() as Record<string, unknown>[];
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
      return { columns, rows, durationMs: Math.round(performance.now() - start) };
    }
    db.exec(trimmed);
    return {
      columns: [],
      rows: [],
      affectedRows: 0,
      durationMs: Math.round(performance.now() - start),
    };
  }

  async exportDatabaseSql(database: string, opts?: ExportDatabaseOptions): Promise<string> {
    const db = this.getDb();
    const includeStructure = opts?.includeStructure !== false;
    const includeData = opts?.includeData !== false;
    const master = db
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
      )
      .all() as { name: string; sql: string }[];
    const selectedSet = opts?.tables?.length ? new Set(opts.tables) : null;
    const tables = selectedSet ? master.filter((t) => selectedSet.has(t.name)) : master;

    const lines = [`-- SimpleDB SQLite Backup (${database})`];
    for (const t of tables) {
      if (includeStructure) {
        lines.push(`\nDROP TABLE IF EXISTS ${escapeSqliteId(t.name)};\n${t.sql};`);
      }
      if (includeData) {
        const chunkSize = 2000;
        let page = 1;
        while (true) {
          const { rows } = await this.getRows(database, t.name, { page, pageSize: chunkSize });
          if (rows.length === 0) break;
          const cols = Object.keys(rows[0]);
          const colSql = cols.map(escapeSqliteId).join(', ');
          for (const r of rows) {
            const valSql = cols
              .map((c) => {
                const v = r[c];
                if (v === null || v === undefined) return 'NULL';
                if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
                return `'${String(v).replace(/'/g, "''")}'`;
              })
              .join(', ');
            lines.push(`INSERT INTO ${escapeSqliteId(t.name)} (${colSql}) VALUES (${valSql});`);
          }
          if (rows.length < chunkSize) break;
          page++;
        }
      }
    }
    return lines.join('\n');
  }

  async importSql(
    _database: string,
    statements: string[],
    opts?: { disableForeignKeyChecks?: boolean; continueOnError?: boolean },
  ): Promise<Omit<ImportDatabaseResult, 'database' | 'skipped'>> {
    const db = this.getDb();
    const disableFk = opts?.disableForeignKeyChecks ?? true;
    if (disableFk) {
      db.exec('PRAGMA foreign_keys = OFF;');
    }
    try {
      return await runImportStatements(
        statements,
        (stmt) => {
          db.exec(stmt);
        },
        opts?.continueOnError,
      );
    } finally {
      if (disableFk) {
        db.exec('PRAGMA foreign_keys = ON;');
      }
    }
  }

  translateError(err: unknown): FriendlyError {
    const rawMessage = err instanceof Error ? err.message : String(err);
    let message = 'Terjadi kesalahan pada SQLite.';
    let suggestion = 'Periksa sintaks query atau path file database SQLite.';

    if (rawMessage.includes('UNIQUE constraint failed')) {
      message = 'Data duplikat pada kolom unik atau Primary Key.';
      suggestion = 'Gunakan nilai yang berbeda.';
    } else if (rawMessage.includes('FOREIGN KEY constraint failed')) {
      message = 'Melanggar relasi Foreign Key.';
      suggestion = 'Pastikan data induk tersedia atau hapus baris anak terlebih dahulu.';
    } else if (rawMessage.includes('syntax error')) {
      message = 'Penulisan perintah SQL ada yang keliru.';
      suggestion = 'Periksa sintaks SQLite.';
    }
    return { code: 'SQLITE_ERROR', message, suggestion, rawMessage };
  }
}
