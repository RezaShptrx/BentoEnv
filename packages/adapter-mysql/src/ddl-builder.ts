import mysql from 'mysql2/promise';
import {
  assertSafeFkAction,
  validateColumnTypeExpression,
  type AlterTableInput,
  type CreateColumnInput,
  type CreateTableInput,
} from '@simpledb/core';
import { abstractToMysqlType } from './type-mapping.js';

const IDENT_RE = /^[A-Za-z0-9_]+$/;

function assertSafeIdentifier(value: string, label: string): string {
  if (!IDENT_RE.test(value)) {
    throw new Error(`${label} "${value}" hanya boleh berisi huruf, angka, dan underscore.`);
  }
  return value;
}

function buildColumnTypeSql(col: CreateColumnInput): string {
  const validated = validateColumnTypeExpression(col.rawTypeOverride, col.lengthOrValues);
  if (validated.explicitType) return validated.explicitType;

  let baseType = validated.baseType;
  if (!baseType) {
    const mapped = abstractToMysqlType(col.abstractType);
    baseType = validated.lengthOrValues ? mapped.replace(/\([^)]*\)$/, '') : mapped;
  }
  return validated.lengthOrValues ? `${baseType}(${validated.lengthOrValues})` : baseType;
}

function buildColumnDefinitionSql(col: CreateColumnInput): {
  colId: string;
  definition: string;
  isPrimary: boolean;
} {
  if (!col.name.trim()) {
    throw new Error('Semua kolom harus memiliki nama.');
  }
  const colId = mysql.escapeId(col.name.trim());
  const sqlType = buildColumnTypeSql(col);
  const parts = [colId, sqlType];

  if (col.attribute === 'UNSIGNED' || col.attribute === 'UNSIGNED ZEROFILL') {
    parts.push(col.attribute);
  } else if (col.attribute === 'BINARY' && !col.collation?.trim()) {
    parts.push('BINARY');
  }

  if (col.collation?.trim()) {
    const collation = assertSafeIdentifier(col.collation.trim(), 'Collation');
    const charset = collation.split('_')[0];
    parts.push(`CHARACTER SET ${charset} COLLATE ${collation}`);
  }

  const isPrimary = col.indexType === 'PRIMARY' || !!col.isPrimaryKey;
  const isNull = col.nullable && !isPrimary && !col.isAutoIncrement;
  parts.push(isNull ? 'NULL' : 'NOT NULL');

  const defaultType =
    col.defaultType ??
    (col.defaultValue !== undefined && col.defaultValue !== '' ? 'USER_DEFINED' : 'NONE');

  if (defaultType === 'NULL' && isNull) {
    parts.push('DEFAULT NULL');
  } else if (defaultType === 'CURRENT_TIMESTAMP') {
    parts.push('DEFAULT CURRENT_TIMESTAMP');
  } else if (
    defaultType === 'USER_DEFINED' &&
    col.defaultValue !== undefined &&
    col.defaultValue !== ''
  ) {
    parts.push(`DEFAULT ${mysql.escape(col.defaultValue)}`);
  }

  if (col.attribute === 'ON UPDATE CURRENT_TIMESTAMP') {
    parts.push('ON UPDATE CURRENT_TIMESTAMP');
  }

  if (col.isAutoIncrement) {
    parts.push('AUTO_INCREMENT');
  }

  if (col.comment?.trim()) {
    parts.push(`COMMENT ${mysql.escape(col.comment.trim())}`);
  }

  return { colId, definition: parts.join(' '), isPrimary };
}

function buildIndexClause(col: CreateColumnInput, colId: string): string | null {
  const name = col.name.trim();
  if (col.indexType === 'UNIQUE' || col.isUnique) {
    return `UNIQUE KEY ${mysql.escapeId(`uq_${name}`)} (${colId})`;
  }
  if (col.indexType === 'INDEX') {
    return `KEY ${mysql.escapeId(`idx_${name}`)} (${colId})`;
  }
  if (col.indexType === 'FULLTEXT') {
    return `FULLTEXT KEY ${mysql.escapeId(`ft_${name}`)} (${colId})`;
  }
  if (col.indexType === 'SPATIAL') {
    return `SPATIAL KEY ${mysql.escapeId(`sp_${name}`)} (${colId})`;
  }
  return null;
}

function buildForeignKeyClause(tableName: string, col: CreateColumnInput, colId: string): string | null {
  if (!col.foreignKey?.referencedTable || !col.foreignKey?.referencedColumn) return null;
  const refTable = mysql.escapeId(col.foreignKey.referencedTable.trim());
  const refCol = mysql.escapeId(col.foreignKey.referencedColumn.trim());
  const onDelete = assertSafeFkAction(col.foreignKey.onDelete, 'RESTRICT');
  const onUpdate = assertSafeFkAction(col.foreignKey.onUpdate, 'CASCADE');
  const fkName = mysql.escapeId(`fk_${tableName}_${col.name.trim()}`);
  return `CONSTRAINT ${fkName} FOREIGN KEY (${colId}) REFERENCES ${refTable} (${refCol}) ON DELETE ${onDelete} ON UPDATE ${onUpdate}`;
}

export function buildCreateTableSql(database: string, input: CreateTableInput): string {
  if (!input.columns.length) {
    throw new Error('Tabel harus memiliki minimal 1 kolom.');
  }

  const colDefs: string[] = [];
  const primaryKeys: string[] = [];
  const indexes: string[] = [];
  const foreignKeys: string[] = [];

  for (const col of input.columns) {
    const { colId, definition, isPrimary } = buildColumnDefinitionSql(col);
    colDefs.push(definition);

    if (isPrimary) {
      primaryKeys.push(colId);
    } else {
      const idxClause = buildIndexClause(col, colId);
      if (idxClause) indexes.push(idxClause);
    }

    const fkClause = buildForeignKeyClause(input.name.trim(), col, colId);
    if (fkClause) foreignKeys.push(fkClause);
  }

  if (primaryKeys.length > 0) {
    colDefs.push(`PRIMARY KEY (${primaryKeys.join(', ')})`);
  }
  colDefs.push(...indexes, ...foreignKeys);

  const engine = input.engine?.trim()
    ? assertSafeIdentifier(input.engine.trim(), 'Engine')
    : 'InnoDB';
  const collation = input.collation?.trim()
    ? assertSafeIdentifier(input.collation.trim(), 'Collation')
    : 'utf8mb4_unicode_ci';
  const charset = collation.split('_')[0];
  const commentClause = input.comment?.trim() ? ` COMMENT=${mysql.escape(input.comment.trim())}` : '';

  const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(input.name.trim())}`;
  return `CREATE TABLE ${tableRef} (\n  ${colDefs.join(',\n  ')}\n) ENGINE=${engine} DEFAULT CHARSET=${charset} COLLATE=${collation}${commentClause}`;
}

export function buildAlterTableSql(
  database: string,
  table: string,
  input: AlterTableInput,
): string {
  const tableRef = `${mysql.escapeId(database)}.${mysql.escapeId(table)}`;

  switch (input.action) {
    case 'ADD_COLUMN': {
      const { colId, definition } = buildColumnDefinitionSql(input.column);
      let posClause = '';
      if (input.position === 'FIRST') {
        posClause = ' FIRST';
      } else if (input.afterColumn?.trim()) {
        posClause = ` AFTER ${mysql.escapeId(input.afterColumn.trim())}`;
      }
      const clauses = [`ADD COLUMN ${definition}${posClause}`];
      const idxClause = buildIndexClause(input.column, colId);
      if (idxClause) clauses.push(`ADD ${idxClause}`);
      const fkClause = buildForeignKeyClause(table, input.column, colId);
      if (fkClause) clauses.push(`ADD ${fkClause}`);
      return `ALTER TABLE ${tableRef} ${clauses.join(', ')}`;
    }

    case 'MODIFY_COLUMN': {
      const { definition } = buildColumnDefinitionSql(input.column);
      let posClause = '';
      if (input.position === 'FIRST') {
        posClause = ' FIRST';
      } else if (input.position === 'AFTER' && input.afterColumn?.trim()) {
        posClause = ` AFTER ${mysql.escapeId(input.afterColumn.trim())}`;
      }
      if (input.originalName.trim() !== input.column.name.trim()) {
        return `ALTER TABLE ${tableRef} CHANGE COLUMN ${mysql.escapeId(input.originalName.trim())} ${definition}${posClause}`;
      }
      return `ALTER TABLE ${tableRef} MODIFY COLUMN ${definition}${posClause}`;
    }

    case 'DROP_COLUMN':
      return `ALTER TABLE ${tableRef} DROP COLUMN ${mysql.escapeId(input.columnName.trim())}`;

    case 'ADD_INDEX': {
      const colName = input.column.trim();
      const colId = mysql.escapeId(colName);
      if (input.indexType === 'PRIMARY') {
        return `ALTER TABLE ${tableRef} ADD PRIMARY KEY (${colId})`;
      }
      if (input.indexType === 'UNIQUE') {
        return `ALTER TABLE ${tableRef} ADD UNIQUE KEY ${mysql.escapeId(`uq_${colName}`)} (${colId})`;
      }
      if (input.indexType === 'FULLTEXT') {
        return `ALTER TABLE ${tableRef} ADD FULLTEXT KEY ${mysql.escapeId(`ft_${colName}`)} (${colId})`;
      }
      if (input.indexType === 'SPATIAL') {
        return `ALTER TABLE ${tableRef} ADD SPATIAL KEY ${mysql.escapeId(`sp_${colName}`)} (${colId})`;
      }
      return `ALTER TABLE ${tableRef} ADD INDEX ${mysql.escapeId(`idx_${colName}`)} (${colId})`;
    }

    case 'DROP_INDEX': {
      const idx = input.indexName.trim();
      if (idx.toUpperCase() === 'PRIMARY') {
        return `ALTER TABLE ${tableRef} DROP PRIMARY KEY`;
      }
      return `ALTER TABLE ${tableRef} DROP INDEX ${mysql.escapeId(idx)}`;
    }

    case 'RENAME_TABLE': {
      const newRef = `${mysql.escapeId(database)}.${mysql.escapeId(input.newName.trim())}`;
      return `ALTER TABLE ${tableRef} RENAME TO ${newRef}`;
    }

    case 'CHANGE_OPTIONS': {
      const opts: string[] = [];
      if (input.engine?.trim()) {
        opts.push(`ENGINE=${assertSafeIdentifier(input.engine.trim(), 'Engine')}`);
      }
      if (input.collation?.trim()) {
        const collation = assertSafeIdentifier(input.collation.trim(), 'Collation');
        const charset = collation.split('_')[0];
        opts.push(`CONVERT TO CHARACTER SET ${charset} COLLATE ${collation}`);
      }
      if (input.comment !== undefined) {
        opts.push(`COMMENT=${mysql.escape(input.comment.trim())}`);
      }
      if (opts.length === 0) {
        throw new Error('Tidak ada opsi tabel yang diubah.');
      }
      return `ALTER TABLE ${tableRef} ${opts.join(' ')}`;
    }

    case 'ADD_FOREIGN_KEY': {
      const colName = input.column.trim();
      const fkName = mysql.escapeId(`fk_${table}_${colName}`);
      const colId = mysql.escapeId(colName);
      const refTable = mysql.escapeId(input.referencedTable.trim());
      const refCol = mysql.escapeId(input.referencedColumn.trim());
      const onDelete = assertSafeFkAction(input.onDelete, 'RESTRICT');
      const onUpdate = assertSafeFkAction(input.onUpdate, 'CASCADE');
      return `ALTER TABLE ${tableRef} ADD CONSTRAINT ${fkName} FOREIGN KEY (${colId}) REFERENCES ${refTable} (${refCol}) ON DELETE ${onDelete} ON UPDATE ${onUpdate}`;
    }

    case 'DROP_FOREIGN_KEY':
      return `ALTER TABLE ${tableRef} DROP FOREIGN KEY ${mysql.escapeId(input.constraintName.trim())}`;
  }
}
