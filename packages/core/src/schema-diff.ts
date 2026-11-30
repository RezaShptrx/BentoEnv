import type {
  DesignerData,
  EngineType,
  SchemaDiffItem,
  SchemaDiffResult,
  TableColumn,
  TableSchema,
} from './types.js';

function quoteId(engine: EngineType, id: string): string {
  if (engine === 'mysql') {
    return `\`${id.replace(/`/g, '``')}\``;
  }
  return `"${id.replace(/"/g, '""')}"`;
}

function formatColDef(engine: EngineType, col: TableColumn): string {
  const colId = quoteId(engine, col.name);
  const typeSql = col.rawType || 'VARCHAR(255)';
  const nullSql = col.nullable ? 'NULL' : 'NOT NULL';
  const autoSql =
    col.isAutoIncrement && engine === 'mysql' ? ' AUTO_INCREMENT' : '';
  return `${colId} ${typeSql} ${nullSql}${autoSql}`;
}

function buildCreateTableDdl(engine: EngineType, schema: TableSchema): string {
  const tableId = quoteId(engine, schema.table);
  const defs = schema.columns.map((c) => `  ${formatColDef(engine, c)}`);
  if (schema.primaryKeys.length > 0) {
    const pks = schema.primaryKeys.map((pk) => quoteId(engine, pk)).join(', ');
    defs.push(`  PRIMARY KEY (${pks})`);
  }
  return `CREATE TABLE ${tableId} (\n${defs.join(',\n')}\n);`;
}

function buildModifyColumnSql(
  engine: EngineType,
  table: string,
  srcCol: TableColumn,
): string {
  const tblId = quoteId(engine, table);
  const colId = quoteId(engine, srcCol.name);
  if (engine === 'mysql') {
    return `ALTER TABLE ${tblId} MODIFY COLUMN ${formatColDef(engine, srcCol)};`;
  }
  if (engine === 'postgres') {
    const typeStmt = `ALTER TABLE ${tblId} ALTER COLUMN ${colId} TYPE ${srcCol.rawType};`;
    const nullStmt = `ALTER TABLE ${tblId} ALTER COLUMN ${colId} ${
      srcCol.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'
    };`;
    return `${typeStmt}\n${nullStmt}`;
  }
  return `-- SQLite tidak mendukung ALTER COLUMN langsung untuk ${tblId}.${colId}`;
}

/**
 * Membandingkan skema database sumber (acuan) terhadap database target dan menghasilkan
 * daftar perbedaan beserta SQL migrasi untuk menyamakan target dengan sumber.
 */
export function diffDatabaseSchemas(
  source: DesignerData,
  target: DesignerData,
  engine: EngineType,
): SchemaDiffResult {
  const items: SchemaDiffItem[] = [];
  const srcMap = new Map(source.schemas.map((s) => [s.table, s]));
  const dstMap = new Map(target.schemas.map((s) => [s.table, s]));

  // Tabel yang ada di sumber tapi belum ada di target -> CREATE TABLE
  for (const srcTbl of source.schemas) {
    const dstTbl = dstMap.get(srcTbl.table);
    if (!dstTbl) {
      items.push({
        kind: 'ADD_TABLE',
        table: srcTbl.table,
        detail: `Tabel "${srcTbl.table}" ada di ${source.database} tetapi belum ada di ${target.database}.`,
        sql: buildCreateTableDdl(engine, srcTbl),
      });
      continue;
    }

    const srcCols = new Map(srcTbl.columns.map((c) => [c.name, c]));
    const dstCols = new Map(dstTbl.columns.map((c) => [c.name, c]));

    for (const srcCol of srcTbl.columns) {
      const dstCol = dstCols.get(srcCol.name);
      if (!dstCol) {
        items.push({
          kind: 'ADD_COLUMN',
          table: srcTbl.table,
          column: srcCol.name,
          detail: `Kolom "${srcCol.name}" (${srcCol.rawType}) belum ada di ${target.database}.${srcTbl.table}.`,
          sql: `ALTER TABLE ${quoteId(engine, srcTbl.table)} ADD COLUMN ${formatColDef(engine, srcCol)};`,
        });
      } else if (
        srcCol.rawType.toLowerCase() !== dstCol.rawType.toLowerCase() ||
        srcCol.nullable !== dstCol.nullable
      ) {
        items.push({
          kind: 'MODIFY_COLUMN',
          table: srcTbl.table,
          column: srcCol.name,
          detail: `Perbedaan tipe/nullability kolom "${srcTbl.table}.${srcCol.name}": sumber (${srcCol.rawType}, ${srcCol.nullable ? 'NULL' : 'NOT NULL'}) vs target (${dstCol.rawType}, ${dstCol.nullable ? 'NULL' : 'NOT NULL'}).`,
          sql: buildModifyColumnSql(engine, srcTbl.table, srcCol),
        });
      }
    }

    for (const dstCol of dstTbl.columns) {
      if (!srcCols.has(dstCol.name)) {
        items.push({
          kind: 'DROP_COLUMN',
          table: dstTbl.table,
          column: dstCol.name,
          detail: `Kolom "${dstCol.name}" hanya ada di ${target.database}.${dstTbl.table}.`,
          sql: `ALTER TABLE ${quoteId(engine, dstTbl.table)} DROP COLUMN ${quoteId(engine, dstCol.name)};`,
        });
      }
    }
  }

  for (const dstTbl of target.schemas) {
    if (!srcMap.has(dstTbl.table)) {
      items.push({
        kind: 'DROP_TABLE',
        table: dstTbl.table,
        detail: `Tabel "${dstTbl.table}" hanya ada di ${target.database} (tidak ada di ${source.database}).`,
        sql: `DROP TABLE IF EXISTS ${quoteId(engine, dstTbl.table)};`,
      });
    }
  }

  return {
    sourceDatabase: source.database,
    targetDatabase: target.database,
    items,
    migrationSql: items.map((item) => item.sql).join('\n\n'),
  };
}
