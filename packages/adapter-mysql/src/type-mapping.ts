import type { AbstractColumnType } from '@simpledb/core';

export function abstractToMysqlType(type: AbstractColumnType): string {
  switch (type) {
    case 'short_text':
      return 'VARCHAR(255)';
    case 'long_text':
      return 'TEXT';
    case 'number':
      return 'INT';
    case 'decimal':
      return 'DECIMAL(12,2)';
    case 'boolean':
      return 'TINYINT(1)';
    case 'date':
      return 'DATE';
    case 'datetime':
      return 'DATETIME';
    case 'json':
      return 'JSON';
  }
}

export function mysqlToAbstractType(rawType: string): AbstractColumnType {
  const lower = rawType.toLowerCase();
  if (lower.includes('tinyint(1)') || lower === 'boolean' || lower === 'bool') {
    return 'boolean';
  }
  if (lower.includes('decimal') || lower.includes('float') || lower.includes('double')) {
    return 'decimal';
  }
  if (lower.includes('int')) {
    return 'number';
  }
  if (lower === 'date') {
    return 'date';
  }
  if (lower.includes('datetime') || lower.includes('timestamp')) {
    return 'datetime';
  }
  if (lower.includes('json')) {
    return 'json';
  }
  if (lower.includes('text')) {
    return 'long_text';
  }
  return 'short_text';
}
