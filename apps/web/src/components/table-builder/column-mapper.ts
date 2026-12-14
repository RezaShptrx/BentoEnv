import { type ColumnIndexType, type TableColumn } from '@simpledb/core';
import { parseRawTypeParts, rawTypeToAbstract, type ColumnEditorRow } from '../PhpMyAdminColumnGrid.js';

export function tableColumnToEditorRow(col: TableColumn): ColumnEditorRow {
  const parsed = parseRawTypeParts(col.rawType);
  const rawDefault = col.defaultValue;
  const isCurrentTs =
    rawDefault !== null && /^current_timestamp(\(\))?$/i.test(rawDefault.trim());

  const defaultType =
    rawDefault === null
      ? col.nullable
        ? 'NULL'
        : 'NONE'
      : isCurrentTs
        ? 'CURRENT_TIMESTAMP'
        : 'USER_DEFINED';

  const indexType: ColumnIndexType =
    col.indexType ?? (col.isPrimaryKey ? 'PRIMARY' : col.isUnique ? 'UNIQUE' : 'NONE');

  return {
    originalName: col.name,
    originalIndexType: indexType,
    hadForeignKey: !!col.foreignKey,
    name: col.name,
    abstractType: col.abstractType || rawTypeToAbstract(parsed.base),
    rawTypeOverride: parsed.base,
    lengthOrValues: parsed.len,
    nullable: col.nullable,
    isPrimaryKey: col.isPrimaryKey,
    isAutoIncrement: col.isAutoIncrement,
    isUnique: col.isUnique,
    indexType,
    defaultType,
    defaultValue: isCurrentTs ? '' : rawDefault ?? '',
    collation: col.collation ?? '',
    attribute:
      col.attribute ??
      (col.rawType.toLowerCase().includes('unsigned zerofill')
        ? 'UNSIGNED ZEROFILL'
        : col.rawType.toLowerCase().includes('unsigned')
          ? 'UNSIGNED'
          : col.extra?.toLowerCase().includes('on update current_timestamp')
            ? 'ON UPDATE CURRENT_TIMESTAMP'
            : 'NONE'),
    comment: col.comment ?? '',
    foreignKey: col.foreignKey
      ? {
          referencedTable: col.foreignKey.referencedTable,
          referencedColumn: col.foreignKey.referencedColumn,
          onDelete: 'RESTRICT',
          onUpdate: 'CASCADE',
        }
      : undefined,
    movePosition: 'KEEP',
    moveAfterColumn: undefined,
  };
}
