import {
  ABSTRACT_TYPES,
  type AbstractColumnType,
  type ColumnAttributeType,
  type ColumnDefaultType,
  type ColumnIndexType,
  type CreateColumnInput,
  type ForeignKeyAction,
} from '@simpledb/core';
import { ChevronDown, ChevronRight, KeyRound, Link2, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';

export interface ColumnEditorRow extends CreateColumnInput {
  originalName?: string;
  originalIndexType?: ColumnIndexType;
  hadForeignKey?: boolean;
  movePosition?: 'KEEP' | 'FIRST' | 'AFTER';
  moveAfterColumn?: string;
}

export const STORAGE_ENGINES = [
  'InnoDB',
  'MyISAM',
  'MEMORY',
  'CSV',
  'ARCHIVE',
  'BLACKHOLE',
  'MRG_MYISAM',
];

export const MYSQL_TYPE_GROUPS: { label: string; types: string[] }[] = [
  {
    label: 'Sering Dipakai',
    types: ['INT', 'VARCHAR', 'TEXT', 'DATE'],
  },
  {
    label: 'Numerik',
    types: [
      'TINYINT',
      'SMALLINT',
      'MEDIUMINT',
      'INT',
      'BIGINT',
      'DECIMAL',
      'FLOAT',
      'DOUBLE',
      'REAL',
      'BIT',
      'BOOLEAN',
      'SERIAL',
    ],
  },
  {
    label: 'Tanggal dan Waktu',
    types: ['DATE', 'DATETIME', 'TIMESTAMP', 'TIME', 'YEAR'],
  },
  {
    label: 'String / Teks',
    types: [
      'CHAR',
      'VARCHAR',
      'TINYTEXT',
      'TEXT',
      'MEDIUMTEXT',
      'LONGTEXT',
      'BINARY',
      'VARBINARY',
      'TINYBLOB',
      'BLOB',
      'MEDIUMBLOB',
      'LONGBLOB',
      'ENUM',
      'SET',
    ],
  },
  {
    label: 'Spasial',
    types: [
      'GEOMETRY',
      'POINT',
      'LINESTRING',
      'POLYGON',
      'MULTIPOINT',
      'MULTILINESTRING',
      'MULTIPOLYGON',
      'GEOMETRYCOLLECTION',
    ],
  },
  {
    label: 'JSON',
    types: ['JSON'],
  },
];

export const COLLATION_GROUPS: { label: string; items: string[] }[] = [
  {
    label: 'utf8mb4 (Rekomendasi)',
    items: [
      'utf8mb4_unicode_ci',
      'utf8mb4_general_ci',
      'utf8mb4_0900_ai_ci',
      'utf8mb4_unicode_520_ci',
      'utf8mb4_bin',
    ],
  },
  {
    label: 'utf8mb3',
    items: ['utf8mb3_general_ci', 'utf8mb3_unicode_ci', 'utf8mb3_bin'],
  },
  {
    label: 'latin1',
    items: ['latin1_swedish_ci', 'latin1_general_ci', 'latin1_bin'],
  },
  {
    label: 'ascii / binary',
    items: ['ascii_general_ci', 'ascii_bin', 'binary'],
  },
];

export function mapAbstractToDefaultRaw(type: AbstractColumnType): { raw: string; len: string } {
  switch (type) {
    case 'short_text':
      return { raw: 'VARCHAR', len: '255' };
    case 'long_text':
      return { raw: 'TEXT', len: '' };
    case 'number':
      return { raw: 'INT', len: '' };
    case 'decimal':
      return { raw: 'DECIMAL', len: '12,2' };
    case 'boolean':
      return { raw: 'TINYINT', len: '1' };
    case 'date':
      return { raw: 'DATE', len: '' };
    case 'datetime':
      return { raw: 'DATETIME', len: '' };
    case 'json':
      return { raw: 'JSON', len: '' };
  }
}

export function rawTypeToAbstract(rawType: string): AbstractColumnType {
  const upper = rawType.toUpperCase();
  if (upper === 'BOOLEAN' || upper === 'BIT') return 'boolean';
  if (['DECIMAL', 'FLOAT', 'DOUBLE', 'REAL'].includes(upper)) return 'decimal';
  if (['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'BIGINT', 'SERIAL'].includes(upper)) return 'number';
  if (upper === 'DATE' || upper === 'YEAR') return 'date';
  if (upper === 'DATETIME' || upper === 'TIMESTAMP' || upper === 'TIME') return 'datetime';
  if (upper === 'JSON') return 'json';
  if (['TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT'].includes(upper)) return 'long_text';
  return 'short_text';
}

export function getSuggestedLengthForType(rawType: string): string {
  const upper = rawType.toUpperCase();
  if (upper === 'VARCHAR' || upper === 'VARBINARY') return '255';
  if (upper === 'CHAR' || upper === 'BINARY') return '50';
  if (upper === 'DECIMAL') return '12,2';
  if (upper === 'ENUM' || upper === 'SET') return "'opsi_1','opsi_2'";
  return '';
}

export function getLengthPlaceholder(rawType: string): string {
  const upper = rawType.toUpperCase();
  if (upper === 'VARCHAR' || upper === 'CHAR') return 'mis. 255';
  if (upper === 'DECIMAL' || upper === 'FLOAT' || upper === 'DOUBLE') return 'mis. 12,2';
  if (upper === 'ENUM' || upper === 'SET') return "'a','b','c'";
  if (['INT', 'BIGINT', 'TINYINT', 'SMALLINT', 'MEDIUMINT'].includes(upper)) return 'opsional (mis. 11)';
  return 'opsional';
}

export function createEmptyColumn(name = ''): ColumnEditorRow {
  return {
    name,
    abstractType: 'short_text',
    rawTypeOverride: 'VARCHAR',
    lengthOrValues: '255',
    nullable: true,
    indexType: 'NONE',
    defaultType: 'NONE',
    defaultValue: '',
    collation: '',
    attribute: 'NONE',
    comment: '',
    isPrimaryKey: false,
    isAutoIncrement: false,
    isUnique: false,
    movePosition: 'KEEP',
  };
}

export function parseRawTypeParts(rawType: string): { base: string; len: string } {
  const m = rawType.match(/^([A-Za-z]+)\s*\(([^)]+)\)/);
  if (m) return { base: m[1].toUpperCase(), len: m[2] };
  return { base: rawType.split(/\s+/)[0].toUpperCase(), len: '' };
}

export function buildColumnPreviewSql(col: CreateColumnInput): string {
  const colName = col.name.trim() || 'kolom';
  const typeName = (col.rawTypeOverride || mapAbstractToDefaultRaw(col.abstractType).raw).toUpperCase();
  const typeSql = col.lengthOrValues?.trim() ? `${typeName}(${col.lengthOrValues.trim()})` : typeName;
  const parts = [`\`${colName}\``, typeSql];

  if (col.attribute === 'UNSIGNED' || col.attribute === 'UNSIGNED ZEROFILL') {
    parts.push(col.attribute);
  } else if (col.attribute === 'BINARY' && !col.collation?.trim()) {
    parts.push('BINARY');
  }

  if (col.collation?.trim()) {
    const charset = col.collation.trim().split('_')[0];
    parts.push(`CHARACTER SET ${charset} COLLATE ${col.collation.trim()}`);
  }

  const isPrimary = col.indexType === 'PRIMARY' || !!col.isPrimaryKey;
  const isNull = !!col.nullable && !isPrimary && !col.isAutoIncrement;
  parts.push(isNull ? 'NULL' : 'NOT NULL');

  if (col.defaultType === 'NULL' && isNull) {
    parts.push('DEFAULT NULL');
  } else if (col.defaultType === 'CURRENT_TIMESTAMP') {
    parts.push('DEFAULT CURRENT_TIMESTAMP');
  } else if (col.defaultType === 'USER_DEFINED' && col.defaultValue !== undefined && col.defaultValue !== '') {
    parts.push(`DEFAULT '${col.defaultValue.replace(/'/g, "''")}'`);
  }

  if (col.attribute === 'ON UPDATE CURRENT_TIMESTAMP') {
    parts.push('ON UPDATE CURRENT_TIMESTAMP');
  }
  if (col.isAutoIncrement) {
    parts.push('AUTO_INCREMENT');
  }
  if (col.comment?.trim()) {
    parts.push(`COMMENT '${col.comment.trim().replace(/'/g, "''")}'`);
  }
  return parts.join(' ');
}

interface PhpMyAdminColumnGridProps {
  connId: string;
  database: string;
  mode: 'create' | 'add' | 'modify';
  columns: ColumnEditorRow[];
  onChange: (next: ColumnEditorRow[]) => void;
  existingTables: string[];
  existingColumnNames?: string[];
  currentTableName?: string;
  useSimpleTypes?: boolean;
}

export function PhpMyAdminColumnGrid({
  connId,
  database,
  mode,
  columns,
  onChange,
  existingTables,
  existingColumnNames = [],
  currentTableName,
  useSimpleTypes = false,
}: PhpMyAdminColumnGridProps) {
  const [expandedFkRows, setExpandedFkRows] = useState<Record<number, boolean>>({});
  const [refColumnsCache, setRefColumnsCache] = useState<Record<string, string[]>>({});

  const updateRow = (idx: number, patch: Partial<ColumnEditorRow>) => {
    onChange(columns.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  const fetchRefColumns = async (tableName: string) => {
    if (!tableName || refColumnsCache[tableName]) return;
    try {
      const res = await api.getSchema(connId, database, tableName);
      setRefColumnsCache((prev) => ({
        ...prev,
        [tableName]: res.schema.columns.map((c) => c.name),
      }));
    } catch {
      // Abaikan jika gagal mengambil kolom referensi
    }
  };

  useEffect(() => {
    for (const col of columns) {
      const refTable = col.foreignKey?.referencedTable;
      if (refTable && !refColumnsCache[refTable]) {
        void fetchRefColumns(refTable);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns]);

  const fkTables = existingTables.filter((t) => t !== currentTableName);

  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-background)]">
      <table className="w-full min-w-[1220px] border-collapse text-left text-xs">
        <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)] text-[11px] font-semibold text-[var(--color-foreground)]">
          <tr>
            <th className="w-8 px-2 py-2.5 text-center">#</th>
            <th className="px-2 py-2.5">Nama *</th>
            <th className="px-2 py-2.5">Jenis</th>
            <th className="px-2 py-2.5">Panjang/Nilai</th>
            <th className="px-2 py-2.5">Bawaan (Default)</th>
            <th className="px-2 py-2.5">Penyortiran (Collation)</th>
            <th className="px-2 py-2.5">Atribut</th>
            <th className="px-2 py-2.5 text-center">Null</th>
            <th className="px-2 py-2.5">Indeks</th>
            <th className="px-2 py-2.5 text-center" title="Auto Increment">
              A_I
            </th>
            <th className="px-2 py-2.5">Komentar</th>
            {mode === 'modify' && <th className="px-2 py-2.5">Pindahkan kolom</th>}
            <th className="px-2 py-2.5 text-center">Relasi FK</th>
            {mode !== 'modify' && <th className="w-9 px-2 py-2.5"></th>}
          </tr>
        </thead>
        <tbody>
          {columns.map((col, idx) => {
            const fkOpen = !!expandedFkRows[idx] || !!col.foreignKey?.referencedTable;
            const rawType = (col.rawTypeOverride || 'VARCHAR').toUpperCase();
            const refTable = col.foreignKey?.referencedTable ?? '';
            const refCols = refTable ? refColumnsCache[refTable] ?? [] : [];

            return (
              <Fragment key={idx}>
                <tr
                  className={`border-b border-[var(--color-border)]/70 ${
                    idx % 2 === 0 ? 'bg-[var(--color-card)]/40' : 'bg-[var(--color-background)]'
                  }`}
                >
                  <td className="px-2 py-2 text-center font-mono text-[11px] text-[var(--color-muted-foreground)]">
                    {idx + 1}
                  </td>

                  <td className="p-1.5">
                    <input
                      required={mode !== 'create'}
                      value={col.name}
                      onChange={(e) => updateRow(idx, { name: e.target.value })}
                      placeholder="nama_kolom"
                      className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1.5 font-mono text-xs text-[var(--color-foreground)]"
                    />
                  </td>

                  <td className="p-1.5">
                    {useSimpleTypes ? (
                      <select
                        value={col.abstractType}
                        onChange={(e) => {
                          const nextType = e.target.value as AbstractColumnType;
                          const mapped = mapAbstractToDefaultRaw(nextType);
                          updateRow(idx, {
                            abstractType: nextType,
                            rawTypeOverride: mapped.raw,
                            lengthOrValues: mapped.len,
                          });
                        }}
                        className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1.5 text-xs text-[var(--color-foreground)]"
                      >
                        {ABSTRACT_TYPES.map((t) => (
                          <option key={t.type} value={t.type}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        value={rawType}
                        onChange={(e) => {
                          const nextRaw = e.target.value;
                          const prevSuggested = getSuggestedLengthForType(rawType);
                          const nextSuggested = getSuggestedLengthForType(nextRaw);
                          const shouldUpdateLen =
                            !col.lengthOrValues || col.lengthOrValues === prevSuggested;
                          updateRow(idx, {
                            rawTypeOverride: nextRaw,
                            abstractType: rawTypeToAbstract(nextRaw),
                            lengthOrValues: shouldUpdateLen ? nextSuggested : col.lengthOrValues,
                          });
                        }}
                        className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1.5 font-mono text-xs text-[var(--color-foreground)]"
                      >
                        {MYSQL_TYPE_GROUPS.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.types.map((t) => (
                              <option key={`${group.label}-${t}`} value={t}>
                                {t}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    )}
                  </td>

                  <td className="p-1.5">
                    <input
                      value={col.lengthOrValues ?? ''}
                      onChange={(e) => updateRow(idx, { lengthOrValues: e.target.value })}
                      placeholder={getLengthPlaceholder(rawType)}
                      className="w-28 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1.5 font-mono text-xs text-[var(--color-foreground)]"
                    />
                  </td>

                  <td className="p-1.5">
                    <div className="space-y-1">
                      <select
                        value={col.defaultType ?? 'NONE'}
                        onChange={(e) => {
                          const dt = e.target.value as ColumnDefaultType;
                          updateRow(idx, {
                            defaultType: dt,
                            nullable: dt === 'NULL' ? true : col.nullable,
                          });
                        }}
                        className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-1.5 py-1.5 text-xs text-[var(--color-foreground)]"
                      >
                        <option value="NONE">Tidak ada</option>
                        <option value="USER_DEFINED">Seperti yang ditentukan:</option>
                        <option value="NULL">NULL</option>
                        <option value="CURRENT_TIMESTAMP">CURRENT_TIMESTAMP</option>
                      </select>
                      {col.defaultType === 'USER_DEFINED' && (
                        <input
                          value={col.defaultValue ?? ''}
                          onChange={(e) => updateRow(idx, { defaultValue: e.target.value })}
                          placeholder="nilai bawaan"
                          className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono text-xs text-[var(--color-foreground)]"
                        />
                      )}
                    </div>
                  </td>

                  <td className="p-1.5">
                    <select
                      value={col.collation ?? ''}
                      onChange={(e) => updateRow(idx, { collation: e.target.value })}
                      className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-1.5 py-1.5 font-mono text-xs text-[var(--color-foreground)]"
                    >
                      <option value="">(Bawaan tabel)</option>
                      {COLLATION_GROUPS.map((grp) => (
                        <optgroup key={grp.label} label={grp.label}>
                          {grp.items.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </td>

                  <td className="p-1.5">
                    <select
                      value={col.attribute ?? 'NONE'}
                      onChange={(e) =>
                        updateRow(idx, { attribute: e.target.value as ColumnAttributeType })
                      }
                      className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-1.5 py-1.5 text-xs text-[var(--color-foreground)]"
                    >
                      <option value="NONE">—</option>
                      <option value="BINARY">BINARY</option>
                      <option value="UNSIGNED">UNSIGNED</option>
                      <option value="UNSIGNED ZEROFILL">UNSIGNED ZEROFILL</option>
                      <option value="ON UPDATE CURRENT_TIMESTAMP">on update CURRENT_TIMESTAMP</option>
                    </select>
                  </td>

                  <td className="p-1.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Null kolom ${col.name || idx + 1}`}
                      checked={!!col.nullable}
                      onChange={(e) => updateRow(idx, { nullable: e.target.checked })}
                    />
                  </td>

                  <td className="p-1.5">
                    <div className="flex items-center gap-1">
                      {col.indexType === 'PRIMARY' && (
                        <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
                      )}
                      <select
                        value={col.indexType ?? (col.isPrimaryKey ? 'PRIMARY' : 'NONE')}
                        onChange={(e) => {
                          const indexType = e.target.value as ColumnIndexType;
                          updateRow(idx, {
                            indexType,
                            isPrimaryKey: indexType === 'PRIMARY',
                            isUnique: indexType === 'UNIQUE',
                            nullable: indexType === 'PRIMARY' ? false : col.nullable,
                          });
                        }}
                        className="w-24 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-1.5 py-1.5 text-xs text-[var(--color-foreground)]"
                      >
                        <option value="NONE">---</option>
                        <option value="PRIMARY">PRIMARY</option>
                        <option value="UNIQUE">UNIQUE</option>
                        <option value="INDEX">INDEX</option>
                        <option value="FULLTEXT">FULLTEXT</option>
                        <option value="SPATIAL">SPATIAL</option>
                      </select>
                    </div>
                  </td>

                  <td className="p-1.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={`A_I kolom ${col.name || idx + 1}`}
                      checked={!!col.isAutoIncrement}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        updateRow(idx, {
                          isAutoIncrement: checked,
                          nullable: checked ? false : col.nullable,
                          indexType:
                            checked && (!col.indexType || col.indexType === 'NONE')
                              ? 'PRIMARY'
                              : col.indexType,
                          isPrimaryKey: checked ? true : col.isPrimaryKey,
                        });
                      }}
                    />
                  </td>

                  <td className="p-1.5">
                    <input
                      value={col.comment ?? ''}
                      onChange={(e) => updateRow(idx, { comment: e.target.value })}
                      placeholder="komentar"
                      className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1.5 text-xs text-[var(--color-foreground)]"
                    />
                  </td>

                  {mode === 'modify' && (
                    <td className="p-1.5">
                      <select
                        value={
                          col.movePosition === 'FIRST'
                            ? '__FIRST__'
                            : col.movePosition === 'AFTER' && col.moveAfterColumn
                              ? `AFTER:${col.moveAfterColumn}`
                              : '__KEEP__'
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__KEEP__') {
                            updateRow(idx, { movePosition: 'KEEP', moveAfterColumn: undefined });
                          } else if (val === '__FIRST__') {
                            updateRow(idx, { movePosition: 'FIRST', moveAfterColumn: undefined });
                          } else if (val.startsWith('AFTER:')) {
                            updateRow(idx, {
                              movePosition: 'AFTER',
                              moveAfterColumn: val.slice(6),
                            });
                          }
                        }}
                        className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-1.5 py-1.5 text-xs text-[var(--color-foreground)]"
                      >
                        <option value="__KEEP__">(tidak berubah)</option>
                        <option value="__FIRST__">Pertama (FIRST)</option>
                        {existingColumnNames
                          .filter((name) => name !== (col.originalName || col.name))
                          .map((name) => (
                            <option key={name} value={`AFTER:${name}`}>
                              Setelah {name}
                            </option>
                          ))}
                      </select>
                    </td>
                  )}

                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFkRows((prev) => ({ ...prev, [idx]: !fkOpen }))
                      }
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${
                        col.foreignKey?.referencedTable
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10 text-[var(--color-accent)]'
                          : 'border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      {fkOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      <Link2 className="h-3 w-3" />
                      {col.foreignKey?.referencedTable ? col.foreignKey.referencedTable : 'Relasi'}
                    </button>
                  </td>

                  {mode !== 'modify' && (
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        disabled={columns.length <= 1}
                        onClick={() => onChange(columns.filter((_, i) => i !== idx))}
                        aria-label={`Hapus baris kolom ${idx + 1}`}
                        className="text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)] disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  )}
                </tr>

                {fkOpen && (
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-muted)]/30">
                    <td colSpan={mode === 'modify' ? 13 : 13} className="px-4 py-2.5">
                      <div className="flex flex-wrap items-end gap-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-muted-foreground)]">
                            Tabel Referensi (Foreign Key)
                          </label>
                          <select
                            value={refTable}
                            onChange={(e) => {
                              const nextTable = e.target.value;
                              if (nextTable) {
                                void fetchRefColumns(nextTable);
                                updateRow(idx, {
                                  foreignKey: {
                                    referencedTable: nextTable,
                                    referencedColumn: 'id',
                                    onDelete: col.foreignKey?.onDelete ?? 'RESTRICT',
                                    onUpdate: col.foreignKey?.onUpdate ?? 'CASCADE',
                                  },
                                });
                              } else {
                                updateRow(idx, { foreignKey: undefined });
                              }
                            }}
                            className="w-44 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                          >
                            <option value="">-- Tanpa Foreign Key --</option>
                            {fkTables.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-muted-foreground)]">
                            Kolom Referensi
                          </label>
                          {refCols.length > 0 ? (
                            <select
                              disabled={!refTable}
                              value={col.foreignKey?.referencedColumn ?? 'id'}
                              onChange={(e) =>
                                col.foreignKey &&
                                updateRow(idx, {
                                  foreignKey: {
                                    ...col.foreignKey,
                                    referencedColumn: e.target.value,
                                  },
                                })
                              }
                              className="w-40 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs disabled:opacity-40"
                            >
                              {refCols.map((rc) => (
                                <option key={rc} value={rc}>
                                  {rc}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              disabled={!refTable}
                              value={col.foreignKey?.referencedColumn ?? ''}
                              onChange={(e) =>
                                col.foreignKey &&
                                updateRow(idx, {
                                  foreignKey: {
                                    ...col.foreignKey,
                                    referencedColumn: e.target.value,
                                  },
                                })
                              }
                              placeholder="id"
                              className="w-40 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs disabled:opacity-40"
                            />
                          )}
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-muted-foreground)]">
                            ON DELETE
                          </label>
                          <select
                            disabled={!refTable}
                            value={col.foreignKey?.onDelete ?? 'RESTRICT'}
                            onChange={(e) =>
                              col.foreignKey &&
                              updateRow(idx, {
                                foreignKey: {
                                  ...col.foreignKey,
                                  onDelete: e.target.value as ForeignKeyAction,
                                },
                              })
                            }
                            className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs disabled:opacity-40"
                          >
                            <option value="RESTRICT">RESTRICT</option>
                            <option value="CASCADE">CASCADE</option>
                            <option value="SET NULL">SET NULL</option>
                            <option value="NO ACTION">NO ACTION</option>
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--color-muted-foreground)]">
                            ON UPDATE
                          </label>
                          <select
                            disabled={!refTable}
                            value={col.foreignKey?.onUpdate ?? 'CASCADE'}
                            onChange={(e) =>
                              col.foreignKey &&
                              updateRow(idx, {
                                foreignKey: {
                                  ...col.foreignKey,
                                  onUpdate: e.target.value as ForeignKeyAction,
                                },
                              })
                            }
                            className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs disabled:opacity-40"
                          >
                            <option value="CASCADE">CASCADE</option>
                            <option value="RESTRICT">RESTRICT</option>
                            <option value="SET NULL">SET NULL</option>
                            <option value="NO ACTION">NO ACTION</option>
                          </select>
                        </div>

                        {col.foreignKey?.referencedTable && (
                          <button
                            type="button"
                            onClick={() => updateRow(idx, { foreignKey: undefined })}
                            className="rounded border border-[var(--color-border)] px-2.5 py-1.5 text-[11px] text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                          >
                            Hapus FK
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
