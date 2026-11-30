import {
  type AlterTableInput,
  type ColumnIndexType,
  type CopyDatabaseMode,
  type ForeignKeyAction,
  type FriendlyError,
  type TableColumn,
  type TableIndexInfo,
  type TablePartitionInfo,
  type TableSchema,
} from '@simpledb/core';
import {
  ArrowLeft,
  CheckSquare,
  Code2,
  Copy,
  Database,
  Eraser,
  GripVertical,
  KeyRound,
  Link2,
  Pencil,
  Plus,
  Printer,
  Settings2,
  Square,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';
import {
  buildColumnPreviewSql,
  COLLATION_GROUPS,
  createEmptyColumn,
  parseRawTypeParts,
  PhpMyAdminColumnGrid,
  rawTypeToAbstract,
  STORAGE_ENGINES,
  type ColumnEditorRow,
} from './PhpMyAdminColumnGrid.js';

function tableColumnToEditorRow(col: TableColumn): ColumnEditorRow {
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

interface SchemaViewProps {
  connId: string;
  database: string;
  table: string;
  existingTables: string[];
  onTableDropped: () => void;
  onTableRenamed: (newName: string) => void;
  onTablesChanged?: () => void;
}

type SchemaSubPage = 'overview' | 'add_columns' | 'edit_columns' | 'options';

export function SchemaView({
  connId,
  database,
  table,
  existingTables,
  onTableDropped,
  onTableRenamed,
  onTablesChanged,
}: SchemaViewProps) {
  const [schema, setSchema] = useState<TableSchema | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [subPage, setSubPage] = useState<SchemaSubPage>('overview');

  // Selection for batch edit / phpMyAdmin actions
  const [selectedCols, setSelectedCols] = useState<string[]>([]);

  // Safe Guard destructive confirmation modals
  const [dropOpen, setDropOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [dropColTarget, setDropColTarget] = useState<string | null>(null);

  // Add column(s) full-page state
  const [addBarCount, setAddBarCount] = useState(1);
  const [addExtraCount, setAddExtraCount] = useState(1);
  const [addPosition, setAddPosition] = useState<'LAST' | 'FIRST' | 'AFTER'>('LAST');
  const [afterColumn, setAfterColumn] = useState('');
  const [addRows, setAddRows] = useState<ColumnEditorRow[]>([createEmptyColumn()]);
  const [useSimpleTypes, setUseSimpleTypes] = useState(false);
  const [showAddSqlPreview, setShowAddSqlPreview] = useState(false);

  // Modify column(s) full-page state
  const [editRows, setEditRows] = useState<ColumnEditorRow[]>([]);
  const [showEditSqlPreview, setShowEditSqlPreview] = useState(false);

  // Table options / rename full-page state
  const [renameValue, setRenameValue] = useState(table);
  const [optEngine, setOptEngine] = useState('InnoDB');
  const [optCollation, setOptCollation] = useState('utf8mb4_unicode_ci');
  const [optComment, setOptComment] = useState('');
  const [fkCol, setFkCol] = useState('');
  const [fkRefTable, setFkRefTable] = useState('');
  const [fkRefCol, setFkRefCol] = useState('id');
  const [fkOnDelete, setFkOnDelete] = useState<ForeignKeyAction>('RESTRICT');
  const [fkOnUpdate, setFkOnUpdate] = useState<ForeignKeyAction>('CASCADE');

  const [savingAlter, setSavingAlter] = useState(false);

  // Indexes, DDL, Copy & Truncate state
  const [indexes, setIndexes] = useState<TableIndexInfo[]>([]);
  const [tableDdl, setTableDdl] = useState('');
  const [copyTargetName, setCopyTargetName] = useState(`${table}_copy`);
  const [copyMode, setCopyMode] = useState<CopyDatabaseMode>('STRUCTURE_AND_DATA');
  const [tableNotice, setTableNotice] = useState<string | null>(null);
  const [truncateOpen, setTruncateOpen] = useState(false);
  const [compIdxName, setCompIdxName] = useState('');
  const [compIdxType, setCompIdxType] = useState<'INDEX' | 'UNIQUE' | 'PRIMARY' | 'FULLTEXT'>('INDEX');
  const [compIdxCols, setCompIdxCols] = useState<string[]>([]);
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const [partitions, setPartitions] = useState<TablePartitionInfo[]>([]);
  const [partSupported, setPartSupported] = useState(false);
  const [partMethod, setPartMethod] = useState<'HASH' | 'KEY' | 'RANGE'>('HASH');
  const [partColumn, setPartColumn] = useState('');
  const [partCount, setPartCount] = useState(4);

  const loadSchema = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, idxRes, ddlRes, partRes] = await Promise.all([
        api.getSchema(connId, database, table),
        api.getTableIndexes(connId, database, table).catch(() => ({ indexes: [] as TableIndexInfo[] })),
        api.getTableDdl(connId, database, table).catch(() => ({ ddl: '' })),
        api
          .getTablePartitions(connId, database, table)
          .catch(() => ({ supported: false, partitions: [] as TablePartitionInfo[] })),
      ]);
      setSchema(res.schema);
      setIndexes(idxRes.indexes);
      setTableDdl(ddlRes.ddl);
      setPartSupported(partRes.supported);
      setPartitions(partRes.partitions);
      setRenameValue(table);
      setCopyTargetName(`${table}_copy`);
      if (res.schema.engine) setOptEngine(res.schema.engine);
      if (res.schema.collation) setOptCollation(res.schema.collation);
      setOptComment(res.schema.comment ?? '');
      const colNames = res.schema.columns.map((c) => c.name);
      setAfterColumn(colNames[colNames.length - 1] ?? '');
      setFkCol((prev) => (prev && colNames.includes(prev) ? prev : colNames[0] ?? ''));
      setPartColumn((prev) => (prev && colNames.includes(prev) ? prev : colNames[0] ?? ''));
      setSelectedCols([]);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memuat struktur tabel.');
    } finally {
      setLoading(false);
    }
  }, [connId, database, table]);

  useEffect(() => {
    setSubPage('overview');
    void loadSchema();
  }, [loadSchema]);

  const runAlter = async (input: AlterTableInput, onDone?: () => void) => {
    setSavingAlter(true);
    setError(null);
    try {
      await api.alterTable(connId, database, table, input);
      onDone?.();
      await loadSchema();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengubah struktur tabel.');
    } finally {
      setSavingAlter(false);
    }
  };

  const openAddColumnsPage = (
    count = 1,
    position: 'LAST' | 'FIRST' | 'AFTER' = 'LAST',
    afterCol = schema?.columns[schema.columns.length - 1]?.name ?? '',
  ) => {
    const safeCount = Math.max(1, Math.min(30, count));
    setAddRows(Array.from({ length: safeCount }, () => createEmptyColumn()));
    setAddPosition(position);
    setAfterColumn(afterCol);
    setShowAddSqlPreview(false);
    setError(null);
    setSubPage('add_columns');
  };

  const openEditColumnsPage = (colsToEdit: TableColumn[]) => {
    if (colsToEdit.length === 0) return;
    setEditRows(colsToEdit.map(tableColumnToEditorRow));
    setShowEditSqlPreview(false);
    setError(null);
    setSubPage('edit_columns');
  };

  const handleSaveAddColumns = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAlter(true);
    setError(null);
    try {
      let currentAfter = afterColumn;
      for (let i = 0; i < addRows.length; i++) {
        const col = addRows[i];
        const pos: 'FIRST' | 'LAST' | 'AFTER' =
          addPosition === 'FIRST'
            ? i === 0
              ? 'FIRST'
              : 'AFTER'
            : addPosition === 'AFTER'
              ? 'AFTER'
              : 'LAST';
        const afterTarget =
          pos === 'AFTER' ? (i === 0 && addPosition === 'AFTER' ? afterColumn : currentAfter) : undefined;

        await api.alterTable(connId, database, table, {
          action: 'ADD_COLUMN',
          column: col,
          position: pos,
          afterColumn: afterTarget,
        });
        currentAfter = col.name.trim();
      }
      setSubPage('overview');
      await loadSchema();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menambahkan kolom.');
    } finally {
      setSavingAlter(false);
    }
  };

  const handleSaveEditColumns = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAlter(true);
    setError(null);
    try {
      for (const row of editRows) {
        const origName = row.originalName || row.name;
        await api.alterTable(connId, database, table, {
          action: 'MODIFY_COLUMN',
          originalName: origName,
          column: row,
          position: row.movePosition ?? 'KEEP',
          afterColumn: row.movePosition === 'AFTER' ? row.moveAfterColumn : undefined,
        });

        const nextColName = row.name.trim();
        if (
          row.indexType &&
          row.indexType !== 'NONE' &&
          row.indexType !== row.originalIndexType
        ) {
          await api.alterTable(connId, database, table, {
            action: 'ADD_INDEX',
            column: nextColName,
            indexType: row.indexType,
          });
        }

        if (!row.hadForeignKey && row.foreignKey?.referencedTable && row.foreignKey?.referencedColumn) {
          await api.alterTable(connId, database, table, {
            action: 'ADD_FOREIGN_KEY',
            column: nextColName,
            referencedTable: row.foreignKey.referencedTable,
            referencedColumn: row.foreignKey.referencedColumn,
            onDelete: row.foreignKey.onDelete,
            onUpdate: row.foreignKey.onUpdate,
          });
        }
      }
      setSubPage('overview');
      await loadSchema();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengubah kolom.');
    } finally {
      setSavingAlter(false);
    }
  };

  const handleDropTable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.dropTable(connId, database, table, confirmName);
      setDropOpen(false);
      onTableDropped();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menghapus tabel.');
    }
  };

  const buildAddSqlPreview = () => {
    let currentAfter = afterColumn;
    return addRows
      .map((col, i) => {
        const pos =
          addPosition === 'FIRST'
            ? i === 0
              ? ' FIRST'
              : ` AFTER \`${currentAfter}\``
            : addPosition === 'AFTER'
              ? ` AFTER \`${i === 0 ? afterColumn : currentAfter}\``
              : '';
        currentAfter = col.name.trim() || 'kolom';
        const fkSql = col.foreignKey?.referencedTable
          ? `, ADD CONSTRAINT \`fk_${table}_${currentAfter}\` FOREIGN KEY (\`${currentAfter}\`) REFERENCES \`${col.foreignKey.referencedTable}\` (\`${col.foreignKey.referencedColumn}\`) ON DELETE ${col.foreignKey.onDelete ?? 'RESTRICT'} ON UPDATE ${col.foreignKey.onUpdate ?? 'CASCADE'}`
          : '';
        return `ALTER TABLE \`${database}\`.\`${table}\` ADD COLUMN ${buildColumnPreviewSql(col)}${pos}${fkSql};`;
      })
      .join('\n');
  };

  const buildEditSqlPreview = () => {
    return editRows
      .map((row) => {
        const orig = row.originalName || row.name;
        const posClause =
          row.movePosition === 'FIRST'
            ? ' FIRST'
            : row.movePosition === 'AFTER' && row.moveAfterColumn
              ? ` AFTER \`${row.moveAfterColumn}\``
              : '';
        const stmt =
          orig.trim() !== row.name.trim()
            ? `ALTER TABLE \`${database}\`.\`${table}\` CHANGE COLUMN \`${orig}\` ${buildColumnPreviewSql(row)}${posClause};`
            : `ALTER TABLE \`${database}\`.\`${table}\` MODIFY COLUMN ${buildColumnPreviewSql(row)}${posClause};`;
        const idxLine =
          row.indexType && row.indexType !== 'NONE' && row.indexType !== row.originalIndexType
            ? `\nALTER TABLE \`${database}\`.\`${table}\` ADD ${row.indexType === 'PRIMARY' ? 'PRIMARY KEY' : `${row.indexType} KEY`} (\`${row.name.trim()}\`);`
            : '';
        return stmt + idxLine;
      })
      .join('\n');
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-sm text-[var(--color-muted-foreground)]">
        Memuat struktur kolom {table}...
      </div>
    );
  }

  const allColNames = schema?.columns.map((c) => c.name) ?? [];
  const allSelected = allColNames.length > 0 && selectedCols.length === allColNames.length;

  // ==================== FULL-PAGE: TAMBAH KOLOM ====================
  if (subPage === 'add_columns') {
    return (
      <form onSubmit={(e) => void handleSaveAddColumns(e)} className="space-y-4">
        {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSubPage('overview')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Struktur
            </button>
            <div>
              <h2 className="text-base font-semibold text-[var(--color-foreground)]">
                Tambah Kolom ke Tabel: <span className="font-mono text-[var(--color-accent)]">{table}</span>
              </h2>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Editor penuh ala phpMyAdmin untuk menambahkan satu atau beberapa kolom sekaligus.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-[var(--color-muted-foreground)]">
              <input
                type="checkbox"
                checked={useSimpleTypes}
                onChange={(e) => setUseSimpleTypes(e.target.checked)}
              />
              Mode tipe sederhana
            </label>
          </div>
        </div>

        {/* phpMyAdmin Position & Add More Rows Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[var(--color-foreground)]">Posisi kolom baru:</span>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="addPos"
                checked={addPosition === 'LAST'}
                onChange={() => setAddPosition('LAST')}
              />
              Di akhir tabel
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="addPos"
                checked={addPosition === 'FIRST'}
                onChange={() => setAddPosition('FIRST')}
              />
              Di awal tabel (FIRST)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="addPos"
                checked={addPosition === 'AFTER'}
                onChange={() => setAddPosition('AFTER')}
              />
              Setelah:
            </label>
            <select
              disabled={addPosition !== 'AFTER'}
              value={afterColumn}
              onChange={(e) => setAfterColumn(e.target.value)}
              className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono text-xs disabled:opacity-40"
            >
              {allColNames.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span>Tambahkan</span>
            <input
              type="number"
              min={1}
              max={20}
              value={addExtraCount}
              onChange={(e) => setAddExtraCount(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-center font-mono text-xs"
            />
            <span>baris</span>
            <button
              type="button"
              onClick={() =>
                setAddRows((prev) => [
                  ...prev,
                  ...Array.from({ length: Math.min(20, addExtraCount) }, () => createEmptyColumn()),
                ])
              }
              className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-muted)] px-2.5 font-medium text-[var(--color-accent)] hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5" />
              Kirim
            </button>
          </div>
        </div>

        <PhpMyAdminColumnGrid
          connId={connId}
          database={database}
          mode="add"
          columns={addRows}
          onChange={setAddRows}
          existingTables={existingTables}
          existingColumnNames={allColNames}
          currentTableName={table}
          useSimpleTypes={useSimpleTypes}
        />

        {showAddSqlPreview && (
          <pre className="max-h-56 overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs text-[var(--color-accent)]">
            {buildAddSqlPreview()}
          </pre>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
          <button
            type="button"
            onClick={() => setShowAddSqlPreview((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <Code2 className="h-3.5 w-3.5" />
            {showAddSqlPreview ? 'Sembunyikan Pratinjau SQL' : 'Pratinjau SQL'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubPage('overview')}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingAlter}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-5 text-xs font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
            >
              {savingAlter ? 'Menyimpan...' : `Simpan (${addRows.length} Kolom)`}
            </button>
          </div>
        </div>
      </form>
    );
  }

  // ==================== FULL-PAGE: RUBAH KOLOM ====================
  if (subPage === 'edit_columns') {
    return (
      <form onSubmit={(e) => void handleSaveEditColumns(e)} className="space-y-4">
        {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSubPage('overview')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Struktur
            </button>
            <div>
              <h2 className="text-base font-semibold text-[var(--color-foreground)]">
                Ubah Kolom pada Tabel: <span className="font-mono text-[var(--color-accent)]">{table}</span>
              </h2>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Mengubah {editRows.length} kolom ({editRows.map((r) => r.originalName || r.name).join(', ')}) dengan opsi lengkap phpMyAdmin.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
            <input
              type="checkbox"
              checked={useSimpleTypes}
              onChange={(e) => setUseSimpleTypes(e.target.checked)}
            />
            Mode tipe sederhana
          </label>
        </div>

        <PhpMyAdminColumnGrid
          connId={connId}
          database={database}
          mode="modify"
          columns={editRows}
          onChange={setEditRows}
          existingTables={existingTables}
          existingColumnNames={allColNames}
          currentTableName={table}
          useSimpleTypes={useSimpleTypes}
        />

        {showEditSqlPreview && (
          <pre className="max-h-56 overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs text-[var(--color-accent)]">
            {buildEditSqlPreview()}
          </pre>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
          <button
            type="button"
            onClick={() => setShowEditSqlPreview((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <Code2 className="h-3.5 w-3.5" />
            {showEditSqlPreview ? 'Sembunyikan Pratinjau SQL' : 'Pratinjau SQL'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubPage('overview')}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingAlter}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-5 text-xs font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
            >
              {savingAlter ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </div>
      </form>
    );
  }

  // ==================== FULL-PAGE: OPERASI & OPSI TABEL ====================
  if (subPage === 'options') {
    return (
      <div className="space-y-4">
        {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

        <div className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
          <button
            type="button"
            onClick={() => setSubPage('overview')}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Struktur
          </button>
          <div>
            <h2 className="text-base font-semibold text-[var(--color-foreground)]">
              Operasi & Opsi Tabel: <span className="font-mono text-[var(--color-accent)]">{table}</span>
            </h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Ubah nama tabel, storage engine, collation, komentar tabel, atau tambah relasi Foreign Key.
            </p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const nextName = renameValue.trim();
              if (!nextName || nextName === table) return;
              void runAlter({ action: 'RENAME_TABLE', newName: nextName }, () => {
                setSubPage('overview');
                onTableRenamed(nextName);
              });
            }}
            className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
          >
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">Ganti Nama Tabel</h3>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Tabel Baru</label>
              <div className="flex gap-2">
                <input
                  required
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
                />
                <button
                  type="submit"
                  disabled={savingAlter || renameValue.trim() === table}
                  className="rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
                >
                  Kirim
                </button>
              </div>
            </div>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runAlter(
                {
                  action: 'CHANGE_OPTIONS',
                  engine: optEngine,
                  collation: optCollation,
                  comment: optComment,
                },
                () => setSubPage('overview'),
              );
            }}
            className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
          >
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Opsi Tabel (Engine, Collation, Komentar)
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">Storage Engine</label>
                <select
                  value={optEngine}
                  onChange={(e) => setOptEngine(e.target.value)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2"
                >
                  {STORAGE_ENGINES.map((eng) => (
                    <option key={eng} value={eng}>
                      {eng}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">Penyortiran (Collation)</label>
                <select
                  value={optCollation}
                  onChange={(e) => setOptCollation(e.target.value)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
                >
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
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Komentar Tabel</label>
              <input
                value={optComment}
                onChange={(e) => setOptComment(e.target.value)}
                placeholder="Catatan tabel"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingAlter}
                className="min-h-[34px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
              >
                Simpan Opsi
              </button>
            </div>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!fkCol || !fkRefTable || !fkRefCol) return;
              void runAlter(
                {
                  action: 'ADD_FOREIGN_KEY',
                  column: fkCol,
                  referencedTable: fkRefTable,
                  referencedColumn: fkRefCol,
                  onDelete: fkOnDelete,
                  onUpdate: fkOnUpdate,
                },
                () => setSubPage('overview'),
              );
            }}
            className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs lg:col-span-2"
          >
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Tampilan Relasi / Tambah Foreign Key
            </h3>
            <div className="grid gap-3 sm:grid-cols-5">
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">Kolom Tabel Ini</label>
                <select
                  value={fkCol}
                  onChange={(e) => setFkCol(e.target.value)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
                >
                  {allColNames.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">Tabel Referensi</label>
                <select
                  required
                  value={fkRefTable}
                  onChange={(e) => setFkRefTable(e.target.value)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
                >
                  <option value="">-- Pilih tabel --</option>
                  {existingTables
                    .filter((t) => t !== table)
                    .map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">Kolom Referensi</label>
                <input
                  required
                  value={fkRefCol}
                  onChange={(e) => setFkRefCol(e.target.value)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">ON DELETE</label>
                <select
                  value={fkOnDelete}
                  onChange={(e) => setFkOnDelete(e.target.value as ForeignKeyAction)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
                >
                  <option value="RESTRICT">RESTRICT</option>
                  <option value="CASCADE">CASCADE</option>
                  <option value="SET NULL">SET NULL</option>
                  <option value="NO ACTION">NO ACTION</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">ON UPDATE</label>
                <select
                  value={fkOnUpdate}
                  onChange={(e) => setFkOnUpdate(e.target.value as ForeignKeyAction)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
                >
                  <option value="CASCADE">CASCADE</option>
                  <option value="RESTRICT">RESTRICT</option>
                  <option value="SET NULL">SET NULL</option>
                  <option value="NO ACTION">NO ACTION</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingAlter || !fkRefTable}
                className="min-h-[34px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
              >
                Tambahkan Relasi FK
              </button>
            </div>
          </form>

          {/* Salin / Duplikat Tabel */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!copyTargetName.trim()) return;
              setSavingAlter(true);
              setError(null);
              setTableNotice(null);
              try {
                await api.copyTable(connId, database, table, {
                  targetName: copyTargetName.trim(),
                  mode: copyMode,
                });
                setTableNotice(`Tabel "${table}" berhasil disalin ke "${copyTargetName.trim()}".`);
                onTablesChanged?.();
              } catch (err) {
                setError(
                  err instanceof ApiError && err.friendly
                    ? err.friendly
                    : 'Gagal menyalin tabel.',
                );
              } finally {
                setSavingAlter(false);
              }
            }}
            className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
          >
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Salin / Duplikat Tabel
            </h3>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Tabel Tujuan</label>
              <input
                required
                value={copyTargetName}
                onChange={(e) => setCopyTargetName(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="copyTableMode"
                  checked={copyMode === 'STRUCTURE_AND_DATA'}
                  onChange={() => setCopyMode('STRUCTURE_AND_DATA')}
                />
                Struktur & Data
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="copyTableMode"
                  checked={copyMode === 'STRUCTURE_ONLY'}
                  onChange={() => setCopyMode('STRUCTURE_ONLY')}
                />
                Hanya Struktur
              </label>
            </div>
            {tableNotice && (
              <p className="rounded bg-[#22C55E]/15 px-2.5 py-1.5 text-[var(--color-accent)]">
                {tableNotice}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingAlter || !copyTargetName.trim() || copyTargetName.trim() === table}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Tabel
              </button>
            </div>
          </form>

          {/* Kosongkan Tabel (Truncate) & Preview DDL */}
          <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
                DDL Tabel & Truncate
              </h3>
              <button
                type="button"
                disabled={savingAlter}
                onClick={() => setTruncateOpen(true)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded border border-amber-500/60 px-2.5 font-semibold text-amber-400 hover:bg-amber-500/10"
              >
                <Eraser className="h-3.5 w-3.5" />
                Kosongkan Tabel (Truncate)
              </button>
            </div>
            {tableDdl ? (
              <div className="space-y-2">
                <pre className="max-h-40 overflow-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                  {tableDdl}
                </pre>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(tableDdl)}
                  className="rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] hover:bg-[var(--color-muted)]"
                >
                  Salin DDL SQL
                </button>
              </div>
            ) : (
              <p className="text-[var(--color-muted-foreground)]">DDL tidak tersedia.</p>
            )}
          </div>

          {/* Partisi Tabel */}
          {partSupported && (
            <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
                  Partisi Tabel ({partitions.length})
                </h3>
                {partitions.length > 0 && (
                  <button
                    type="button"
                    disabled={savingAlter}
                    onClick={async () => {
                      setSavingAlter(true);
                      try {
                        await api.removeTablePartitioning(connId, database, table);
                        await loadSchema();
                      } catch (err) {
                        setError(
                          err instanceof ApiError && err.friendly
                            ? err.friendly
                            : 'Gagal menghapus partisi.',
                        );
                      } finally {
                        setSavingAlter(false);
                      }
                    }}
                    className="rounded border border-[var(--color-destructive)]/60 px-2.5 py-1 text-[11px] text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                  >
                    Hapus Partisi (REMOVE PARTITIONING)
                  </button>
                )}
              </div>
              {partitions.length > 0 ? (
                <div className="overflow-x-auto rounded border border-[var(--color-border)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                      <tr>
                        <th className="px-3 py-1.5">Partisi</th>
                        <th className="px-3 py-1.5">Metode</th>
                        <th className="px-3 py-1.5">Ekspresi</th>
                        <th className="px-3 py-1.5">Baris</th>
                      </tr>
                    </thead>
                    <tbody>
                      {partitions.map((pt) => (
                        <tr key={pt.name} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                          <td className="px-3 py-1.5 font-mono font-semibold">{pt.name}</td>
                          <td className="px-3 py-1.5 font-mono">{pt.method}</td>
                          <td className="px-3 py-1.5 font-mono">{pt.expression}</td>
                          <td className="px-3 py-1.5 font-mono">{pt.tableRows}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!partColumn) return;
                    setSavingAlter(true);
                    setError(null);
                    try {
                      await api.createTablePartition(connId, database, table, {
                        method: partMethod,
                        column: partColumn,
                        partitionsCount: partCount,
                      });
                      await loadSchema();
                    } catch (err) {
                      setError(
                        err instanceof ApiError && err.friendly
                          ? err.friendly
                          : 'Gagal membuat partisi tabel.',
                      );
                    } finally {
                      setSavingAlter(false);
                    }
                  }}
                  className="flex flex-wrap items-end gap-2"
                >
                  <div>
                    <label className="mb-1 block text-[var(--color-muted-foreground)]">Metode</label>
                    <select
                      value={partMethod}
                      onChange={(e) => setPartMethod(e.target.value as 'HASH' | 'KEY' | 'RANGE')}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5"
                    >
                      <option value="HASH">HASH</option>
                      <option value="KEY">KEY</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[var(--color-muted-foreground)]">Kolom Kunci</label>
                    <select
                      value={partColumn}
                      onChange={(e) => setPartColumn(e.target.value)}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono"
                    >
                      {allColNames.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[var(--color-muted-foreground)]">Jumlah Partisi</label>
                    <input
                      type="number"
                      min={2}
                      max={64}
                      value={partCount}
                      onChange={(e) => setPartCount(Number(e.target.value) || 4)}
                      className="w-20 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingAlter || !partColumn}
                    className="min-h-[34px] rounded bg-[var(--color-accent)] px-3 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
                  >
                    Terapkan Partisi
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== STRUKTUR TABEL OVERVIEW (phpMyAdmin Style) ====================
  return (
    <div className="space-y-4">
      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-foreground)]">
            Struktur Tabel: <span className="font-mono text-[var(--color-accent)]">{table}</span>
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--color-muted-foreground)]">
            <span>{schema?.columns.length ?? 0} kolom</span>
            {schema?.engine && (
              <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                Engine: {schema.engine}
              </span>
            )}
            {schema?.collation && (
              <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                Collation: {schema.collation}
              </span>
            )}
            {schema?.comment && (
              <span className="italic">"{schema.comment}"</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openAddColumnsPage(1, 'LAST')}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Kolom
          </button>
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Dokumen
          </button>
          <button
            type="button"
            onClick={() => {
              setRenameValue(table);
              setSubPage('options');
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Operasi / Opsi Tabel
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmName('');
              setDropOpen(true);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-destructive)] px-3 text-xs font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Tabel
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
        <table className="w-full min-w-[980px] border-collapse text-left text-xs">
          <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)] text-[11px] font-semibold">
            <tr>
              <th className="w-8 px-3 py-2.5 text-center">
                <button
                  type="button"
                  aria-label="Pilih semua kolom"
                  onClick={() => setSelectedCols(allSelected ? [] : allColNames)}
                  className="text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                >
                  {allSelected ? <CheckSquare className="h-4 w-4 text-[var(--color-accent)]" /> : <Square className="h-4 w-4" />}
                </button>
              </th>
              <th className="w-8 px-2 py-2.5 text-center">#</th>
              <th className="px-3 py-2.5">Nama</th>
              <th className="px-3 py-2.5">Jenis</th>
              <th className="px-3 py-2.5">Penyortiran</th>
              <th className="px-3 py-2.5">Atribut</th>
              <th className="px-3 py-2.5">Null</th>
              <th className="px-3 py-2.5">Bawaan</th>
              <th className="px-3 py-2.5">Komentar</th>
              <th className="px-3 py-2.5">Ekstra</th>
              <th className="px-3 py-2.5 text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody>
            {schema?.columns.map((col, idx) => {
              const checked = selectedCols.includes(col.name);
              return (
                <tr
                  key={col.name}
                  draggable
                  onDragStart={() => setDragCol(col.name)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={async () => {
                    if (!dragCol || dragCol === col.name || !schema) {
                      setDragCol(null);
                      return;
                    }
                    const sourceColObj = schema.columns.find((c) => c.name === dragCol);
                    setDragCol(null);
                    if (!sourceColObj) return;
                    const targetIdx = idx;
                    const prevCol = targetIdx > 0 ? schema.columns[targetIdx - 1]?.name : undefined;
                    await runAlter({
                      action: 'MODIFY_COLUMN',
                      originalName: sourceColObj.name,
                      column: tableColumnToEditorRow(sourceColObj),
                      position: targetIdx === 0 ? 'FIRST' : 'AFTER',
                      afterColumn: targetIdx === 0 ? undefined : col.name === prevCol ? prevCol : col.name,
                    });
                  }}
                  className={`border-b border-[var(--color-border)]/60 last:border-b-0 ${
                    dragCol === col.name
                      ? 'opacity-50'
                      : checked
                        ? 'bg-[var(--color-accent)]/5'
                        : 'hover:bg-[var(--color-muted)]/30'
                  }`}
                >
                  <td className="px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Pilih kolom ${col.name}`}
                      checked={checked}
                      onChange={(e) =>
                        setSelectedCols((prev) =>
                          e.target.checked
                            ? [...prev, col.name]
                            : prev.filter((name) => name !== col.name),
                        )
                      }
                    />
                  </td>
                  <td
                    title="Seret untuk ubah urutan kolom (MySQL)"
                    className="cursor-grab px-2 py-2.5 text-center font-mono text-[11px] text-[var(--color-muted-foreground)]"
                  >
                    <span className="inline-flex items-center gap-0.5">
                      <GripVertical className="h-3 w-3 opacity-60" />
                      {idx + 1}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-[var(--color-foreground)]">
                        {col.name}
                      </span>
                      {col.isPrimaryKey && (
                        <span
                          title="Primary Key"
                          className="inline-flex items-center gap-0.5 rounded bg-[#22C55E]/15 px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-accent)]"
                        >
                          <KeyRound className="h-2.5 w-2.5" />
                          PRI
                        </span>
                      )}
                      {!col.isPrimaryKey && col.isUnique && (
                        <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                          UNI
                        </span>
                      )}
                      {!col.isPrimaryKey && !col.isUnique && col.indexType === 'INDEX' && (
                        <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                          IDX
                        </span>
                      )}
                      {col.foreignKey && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                          <Link2 className="h-2.5 w-2.5" />
                          {col.foreignKey.referencedTable}.{col.foreignKey.referencedColumn}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <span className="text-[var(--color-accent)]">{col.rawType}</span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                    {col.collation || '—'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                    {col.attribute && col.attribute !== 'NONE' ? col.attribute : '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    {col.nullable ? 'Ya' : 'Tidak'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    {col.defaultValue !== null ? (
                      col.defaultValue
                    ) : (
                      <span className="italic text-[var(--color-muted-foreground)]">
                        {col.nullable ? 'NULL' : 'Tidak ada'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-[var(--color-muted-foreground)]">
                    {col.comment || '—'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--color-accent)]">
                    {col.extra || (col.isAutoIncrement ? 'AUTO_INCREMENT' : '—')}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openEditColumnsPage([col])}
                        className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[var(--color-border)] px-2 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
                      >
                        <Pencil className="h-3 w-3" />
                        Ubah
                      </button>
                      <button
                        type="button"
                        disabled={(schema?.columns.length ?? 0) <= 1}
                        onClick={() => setDropColTarget(col.name)}
                        className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[var(--color-border)] px-2 text-xs text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)] disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                        Hapus
                      </button>
                      {!col.isPrimaryKey && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAlter({
                              action: 'ADD_INDEX',
                              column: col.name,
                              indexType: 'PRIMARY',
                            })
                          }
                          title="Jadikan Primary Key"
                          className="min-h-[28px] rounded border border-[var(--color-border)] px-2 text-[11px] text-[var(--color-muted-foreground)] hover:text-[var(--color-accent)]"
                        >
                          Utama
                        </button>
                      )}
                      {!col.isUnique && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAlter({
                              action: 'ADD_INDEX',
                              column: col.name,
                              indexType: 'UNIQUE',
                            })
                          }
                          title="Tambah Unique Index"
                          className="min-h-[28px] rounded border border-[var(--color-border)] px-2 text-[11px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                        >
                          Unik
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* phpMyAdmin "Dengan yang terpilih" + "Tambahkan N kolom" footer bars */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedCols(allSelected ? [] : allColNames)}
            className="rounded border border-[var(--color-border)] px-2.5 py-1 hover:bg-[var(--color-muted)]"
          >
            {allSelected ? 'Batal Pilih Semua' : 'Pilih Semua'}
          </button>
          <span className="text-[var(--color-muted-foreground)]">Dengan yang terpilih ({selectedCols.length}):</span>
          <button
            type="button"
            disabled={selectedCols.length === 0}
            onClick={() => {
              const targetCols = (schema?.columns ?? []).filter((c) => selectedCols.includes(c.name));
              openEditColumnsPage(targetCols);
            }}
            className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1 font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)] disabled:opacity-40"
          >
            <Pencil className="h-3 w-3" />
            Ubah Kolom Terpilih
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            openAddColumnsPage(addBarCount, addPosition, afterColumn);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="font-medium text-[var(--color-foreground)]">Tambahkan</span>
          <input
            type="number"
            min={1}
            max={30}
            value={addBarCount}
            onChange={(e) => setAddBarCount(Math.max(1, Number(e.target.value) || 1))}
            className="w-14 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-center font-mono"
          />
          <span>kolom</span>
          <select
            value={addPosition}
            onChange={(e) => setAddPosition(e.target.value as 'LAST' | 'FIRST' | 'AFTER')}
            className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1"
          >
            <option value="LAST">Di akhir tabel</option>
            <option value="FIRST">Di awal tabel</option>
            <option value="AFTER">Setelah:</option>
          </select>
          {addPosition === 'AFTER' && (
            <select
              value={afterColumn}
              onChange={(e) => setAfterColumn(e.target.value)}
              className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono"
            >
              {allColNames.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            className="rounded bg-[var(--color-accent)] px-3 py-1 font-semibold text-[var(--color-on-accent)] hover:brightness-110"
          >
            Kirim
          </button>
        </form>
      </div>

      {/* Daftar Index & Buat Index Komposit */}
      <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
            Indeks Tabel ({indexes.length})
          </h3>
          <span className="text-[11px] text-[var(--color-muted-foreground)]">
            Kelola index tunggal maupun index komposit (multi-kolom)
          </span>
        </div>

        {indexes.length > 0 && (
          <div className="overflow-x-auto rounded border border-[var(--color-border)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                <tr>
                  <th className="px-3 py-2">Nama Index</th>
                  <th className="px-3 py-2">Jenis</th>
                  <th className="px-3 py-2">Kolom</th>
                  <th className="px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {indexes.map((idx) => (
                  <tr key={idx.name} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                    <td className="px-3 py-2 font-mono font-semibold text-[var(--color-foreground)]">
                      {idx.name}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      {idx.primary ? 'PRIMARY' : idx.unique ? 'UNIQUE' : 'INDEX'}
                      {idx.type ? ` (${idx.type})` : ''}
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--color-accent)]">
                      {idx.columns.join(', ')}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!idx.primary && (
                        <button
                          type="button"
                          disabled={savingAlter}
                          onClick={() =>
                            void runAlter({ action: 'DROP_INDEX', indexName: idx.name })
                          }
                          className="rounded border border-[var(--color-border)] px-2 py-0.5 text-[11px] text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)]"
                        >
                          Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (compIdxCols.length === 0) return;
            setSavingAlter(true);
            setError(null);
            try {
              await api.createCompositeIndex(connId, database, table, {
                indexName: compIdxName.trim(),
                columns: compIdxCols,
                indexType: compIdxType,
              });
              setCompIdxName('');
              setCompIdxCols([]);
              await loadSchema();
            } catch (err) {
              setError(
                err instanceof ApiError && err.friendly
                  ? err.friendly
                  : 'Gagal membuat index komposit.',
              );
            } finally {
              setSavingAlter(false);
            }
          }}
          className="space-y-2.5 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3"
        >
          <p className="font-semibold text-[var(--color-foreground)]">Buat Index / Index Komposit Baru</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={compIdxName}
              onChange={(e) => setCompIdxName(e.target.value)}
              placeholder="Nama index (opsional)"
              className="rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1.5 font-mono"
            />
            <select
              value={compIdxType}
              onChange={(e) =>
                setCompIdxType(e.target.value as 'INDEX' | 'UNIQUE' | 'PRIMARY' | 'FULLTEXT')
              }
              className="rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1.5"
            >
              <option value="INDEX">INDEX</option>
              <option value="UNIQUE">UNIQUE</option>
              <option value="PRIMARY">PRIMARY</option>
              <option value="FULLTEXT">FULLTEXT</option>
            </select>
            <button
              type="submit"
              disabled={savingAlter || compIdxCols.length === 0}
              className="min-h-[32px] rounded bg-[var(--color-accent)] px-3 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
            >
              Buat Index ({compIdxCols.length} kolom)
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {allColNames.map((colName) => {
              const picked = compIdxCols.includes(colName);
              return (
                <label
                  key={colName}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] ${
                    picked
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                      : 'border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={picked}
                    onChange={(e) =>
                      setCompIdxCols((prev) =>
                        e.target.checked
                          ? [...prev, colName]
                          : prev.filter((c) => c !== colName),
                      )
                    }
                  />
                  {colName}
                </label>
              );
            })}
          </div>
        </form>
      </div>

      {/* Safe Guard Confirmation Modals (Destructive Drops Only) */}
      <Modal
        open={!!dropColTarget}
        title="Hapus Kolom (Safe Guard)"
        onClose={() => setDropColTarget(null)}
      >
        <div className="space-y-4 text-sm">
          <p className="text-[var(--color-foreground)]">
            Kolom <code className="rounded bg-[var(--color-muted)] px-1.5 py-0.5">{dropColTarget}</code>{' '}
            beserta seluruh datanya di tabel <strong>{table}</strong> akan dihapus permanen.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDropColTarget(null)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={savingAlter}
              onClick={() => {
                if (!dropColTarget) return;
                void runAlter(
                  { action: 'DROP_COLUMN', columnName: dropColTarget },
                  () => setDropColTarget(null),
                );
              }}
              className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-black"
            >
              Hapus Kolom
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={printOpen}
        title={`Print View / Dokumentasi Skema — ${table}`}
        onClose={() => setPrintOpen(false)}
        maxWidthClass="max-w-3xl"
      >
        {schema && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[var(--color-muted-foreground)]">
                Database: <strong className="font-mono text-[var(--color-foreground)]">{database}</strong> · Tabel:{' '}
                <strong className="font-mono text-[var(--color-foreground)]">{table}</strong>
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const md = [
                      `# Skema Tabel \`${database}.${table}\``,
                      '',
                      '| Kolom | Tipe | Null | Default | Key | Komentar |',
                      '| --- | --- | --- | --- | --- | --- |',
                      ...schema.columns.map(
                        (c) =>
                          `| ${c.name} | ${c.rawType} | ${c.nullable ? 'YES' : 'NO'} | ${c.defaultValue ?? ''} | ${c.isPrimaryKey ? 'PRI' : c.isUnique ? 'UNI' : ''} | ${c.comment ?? ''} |`,
                      ),
                    ].join('\n');
                    const blob = new Blob([md], { type: 'text/markdown' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${table}-schema.md`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="rounded border border-[var(--color-border)] px-3 py-1.5 font-medium hover:bg-[var(--color-muted)]"
                >
                  Unduh Markdown (.md)
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded bg-[var(--color-accent)] px-3 py-1.5 font-semibold text-[var(--color-on-accent)]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak / PDF
                </button>
              </div>
            </div>
            <div className="max-h-96 overflow-auto rounded border border-[var(--color-border)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                  <tr>
                    <th className="px-3 py-2">Kolom</th>
                    <th className="px-3 py-2">Tipe</th>
                    <th className="px-3 py-2">Null</th>
                    <th className="px-3 py-2">Key</th>
                    <th className="px-3 py-2">Default</th>
                    <th className="px-3 py-2">Komentar</th>
                  </tr>
                </thead>
                <tbody>
                  {schema.columns.map((c) => (
                    <tr key={c.name} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                      <td className="px-3 py-1.5 font-mono font-semibold">{c.name}</td>
                      <td className="px-3 py-1.5 font-mono">{c.rawType}</td>
                      <td className="px-3 py-1.5">{c.nullable ? 'Ya' : 'Tidak'}</td>
                      <td className="px-3 py-1.5 font-mono">
                        {c.isPrimaryKey ? 'PRI' : c.isUnique ? 'UNI' : '—'}
                      </td>
                      <td className="px-3 py-1.5 font-mono">{c.defaultValue ?? '—'}</td>
                      <td className="px-3 py-1.5">{c.comment || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={truncateOpen} title="Kosongkan Tabel (Truncate)" onClose={() => setTruncateOpen(false)}>
        <div className="space-y-4 text-sm">
          <p className="text-[var(--color-foreground)]">
            Seluruh baris data pada tabel <code className="font-mono font-bold">{table}</code> akan dihapus permanen, namun struktur kolom tetap dipertahankan.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTruncateOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={savingAlter}
              onClick={async () => {
                setSavingAlter(true);
                try {
                  await api.truncateTable(connId, database, table);
                  setTruncateOpen(false);
                  setTableNotice(`Tabel "${table}" berhasil dikosongkan.`);
                  onTablesChanged?.();
                } catch (err) {
                  setTruncateOpen(false);
                  setError(
                    err instanceof ApiError && err.friendly
                      ? err.friendly
                      : 'Gagal mengosongkan tabel.',
                  );
                } finally {
                  setSavingAlter(false);
                }
              }}
              className="min-h-[36px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-white"
            >
              Ya, Kosongkan Tabel
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={dropOpen} title="Hapus Tabel Permanen (Safe Guard)" onClose={() => setDropOpen(false)}>
        <form onSubmit={(e) => void handleDropTable(e)} className="space-y-4 text-sm">
          <p className="text-[var(--color-foreground)]">
            Semua data dan struktur tabel <code className="font-mono font-bold">{table}</code> akan
            hilang permanen. Ketik <strong>{table}</strong> untuk konfirmasi.
          </p>
          <input
            required
            value={confirmName}
            onChange={(e) => setConfirmName(e.target.value)}
            placeholder={table}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDropOpen(false)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={confirmName !== table}
              className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-black disabled:opacity-40"
            >
              Hapus Tabel
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== FULL-PAGE: BUAT TABEL BARU (phpMyAdmin Style) ====================

interface CreateTablePageProps {
  connId: string;
  database: string;
  existingTables: string[];
  onCancel: () => void;
  onCreated: (tableName: string) => void;
}

function getDefaultCreateColumns(): ColumnEditorRow[] {
  return [
    {
      ...createEmptyColumn('id'),
      abstractType: 'number',
      rawTypeOverride: 'INT',
      lengthOrValues: '',
      nullable: false,
      indexType: 'PRIMARY',
      isPrimaryKey: true,
      isAutoIncrement: true,
    },
    createEmptyColumn(''),
    createEmptyColumn(''),
    createEmptyColumn(''),
  ];
}

export function CreateTablePage({
  connId,
  database,
  existingTables,
  onCancel,
  onCreated,
}: CreateTablePageProps) {
  const [tableName, setTableName] = useState('');
  const [engine, setEngine] = useState('InnoDB');
  const [collation, setCollation] = useState('utf8mb4_unicode_ci');
  const [tableComment, setTableComment] = useState('');
  const [columns, setColumns] = useState<ColumnEditorRow[]>(getDefaultCreateColumns);
  const [extraColCount, setExtraColCount] = useState(1);
  const [useSimpleTypes, setUseSimpleTypes] = useState(false);
  const [showSqlPreview, setShowSqlPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const buildSqlPreviewText = () => {
    const tName = tableName.trim() || 'tabel_baru';
    const validCols = columns.filter((c) => c.name.trim() !== '');
    const colsToShow = validCols.length > 0 ? validCols : columns.slice(0, 1);
    const colLines = colsToShow.map((c) => `  ${buildColumnPreviewSql(c)}`);
    const pks = colsToShow
      .filter((c) => c.indexType === 'PRIMARY' || c.isPrimaryKey)
      .map((c) => `\`${c.name.trim() || 'kolom'}\``);
    if (pks.length > 0) {
      colLines.push(`  PRIMARY KEY (${pks.join(', ')})`);
    }
    for (const c of colsToShow) {
      const colName = c.name.trim();
      if (!colName || c.indexType === 'PRIMARY' || c.isPrimaryKey) continue;
      if (c.indexType === 'UNIQUE') colLines.push(`  UNIQUE KEY \`uq_${colName}\` (\`${colName}\`)`);
      else if (c.indexType === 'INDEX') colLines.push(`  KEY \`idx_${colName}\` (\`${colName}\`)`);
      else if (c.indexType === 'FULLTEXT') colLines.push(`  FULLTEXT KEY \`ft_${colName}\` (\`${colName}\`)`);
      else if (c.indexType === 'SPATIAL') colLines.push(`  SPATIAL KEY \`sp_${colName}\` (\`${colName}\`)`);
      if (c.foreignKey?.referencedTable) {
        colLines.push(
          `  CONSTRAINT \`fk_${tName}_${colName}\` FOREIGN KEY (\`${colName}\`) REFERENCES \`${c.foreignKey.referencedTable}\` (\`${c.foreignKey.referencedColumn}\`) ON DELETE ${c.foreignKey.onDelete ?? 'RESTRICT'} ON UPDATE ${c.foreignKey.onUpdate ?? 'CASCADE'}`,
        );
      }
    }
    const charset = collation.split('_')[0];
    const commentClause = tableComment.trim() ? ` COMMENT='${tableComment.trim().replace(/'/g, "''")}'` : '';
    return `CREATE TABLE \`${database}\`.\`${tName}\` (\n${colLines.join(',\n')}\n) ENGINE=${engine} DEFAULT CHARSET=${charset} COLLATE=${collation}${commentClause};`;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validColumns = columns.filter((c) => c.name.trim() !== '');
    if (validColumns.length === 0) {
      setError('Isi minimal satu nama kolom untuk membuat tabel.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.createTable(connId, database, {
        name: tableName.trim(),
        engine,
        collation,
        comment: tableComment.trim() || undefined,
        columns: validColumns,
      });
      const created = tableName.trim();
      setTableName('');
      setTableComment('');
      setColumns(getDefaultCreateColumns());
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat tabel.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Daftar Tabel
          </button>
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--color-foreground)]">
              <Database className="h-4 w-4 text-[var(--color-accent)]" />
              Buat Tabel Baru di Database <span className="font-mono text-[var(--color-accent)]">{database}</span>
            </h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Lengkapi nama tabel, kolom, indeks, penyortiran, atribut, hingga relasi Foreign Key ala phpMyAdmin. Baris kolom tanpa nama akan diabaikan.
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
          <input
            type="checkbox"
            checked={useSimpleTypes}
            onChange={(e) => setUseSimpleTypes(e.target.checked)}
          />
          Mode tipe sederhana
        </label>
      </div>

      {/* Table Metadata + Add N Columns Bar (phpMyAdmin Style) */}
      <div className="grid gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs md:grid-cols-5">
        <div>
          <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
            Nama Tabel *
          </label>
          <input
            required
            value={tableName}
            onChange={(e) => setTableName(e.target.value)}
            placeholder="misal: produk"
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono text-xs text-[var(--color-foreground)]"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
            Storage Engine
          </label>
          <select
            value={engine}
            onChange={(e) => setEngine(e.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 text-xs text-[var(--color-foreground)]"
          >
            {STORAGE_ENGINES.map((eng) => (
              <option key={eng} value={eng}>
                {eng}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
            Penyortiran (Collation)
          </label>
          <select
            value={collation}
            onChange={(e) => setCollation(e.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono text-xs text-[var(--color-foreground)]"
          >
            {COLLATION_GROUPS.map((grp) => (
              <optgroup key={grp.label} label={grp.label}>
                {grp.items.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
            Komentar Tabel
          </label>
          <input
            value={tableComment}
            onChange={(e) => setTableComment(e.target.value)}
            placeholder="Catatan tabel"
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 text-xs text-[var(--color-foreground)]"
          />
        </div>
        <div>
          <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
            Tambahkan Kolom
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={20}
              value={extraColCount}
              onChange={(e) => setExtraColCount(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 text-center font-mono text-xs"
            />
            <button
              type="button"
              onClick={() =>
                setColumns((prev) => [
                  ...prev,
                  ...Array.from({ length: Math.min(20, extraColCount) }, () => createEmptyColumn()),
                ])
              }
              className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-muted)] px-2.5 font-medium text-[var(--color-accent)] hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5" />
              Kirim
            </button>
          </div>
        </div>
      </div>

      {/* Note about blank rows */}
      <div className="text-xs text-[var(--color-muted-foreground)]">
        Struktur Kolom ({columns.filter((c) => c.name.trim() !== '').length} terisi / {columns.length} baris):
      </div>

      <PhpMyAdminColumnGrid
        connId={connId}
        database={database}
        mode="create"
        columns={columns.map((c) => ({ ...c }))}
        onChange={(next) => setColumns(next)}
        existingTables={existingTables}
        useSimpleTypes={useSimpleTypes}
      />

      {showSqlPreview && (
        <pre className="max-h-60 overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs text-[var(--color-accent)]">
          {buildSqlPreviewText()}
        </pre>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
        <button
          type="button"
          onClick={() => setShowSqlPreview((v) => !v)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
        >
          <Code2 className="h-3.5 w-3.5" />
          {showSqlPreview ? 'Sembunyikan Pratinjau SQL' : 'Pratinjau SQL'}
        </button>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[38px] rounded-md bg-[var(--color-accent)] px-5 text-xs font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan / Buat Tabel'}
          </button>
        </div>
      </div>
    </form>
  );
}
