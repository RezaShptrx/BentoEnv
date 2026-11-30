import {
  describeDummyStrategy,
  isPasswordColumnName,
  type FilterCondition,
  type FilterOperator,
  type FindReplaceResult,
  type FriendlyError,
  type HashAlgorithm,
  type SqlFieldFunction,
  type TableColumn,
  type TableSchema,
} from '@simpledb/core';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Eye,
  EyeOff,
  Filter,
  ListPlus,
  Lock,
  Maximize2,
  Pencil,
  Plus,
  RefreshCw,
  Replace,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface DataBrowserProps {
  connId: string;
  database: string;
  table: string;
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function extractBinaryBytes(val: unknown): Uint8Array | null {
  if (!val) return null;
  if (val instanceof Uint8Array) return val;
  if (
    typeof val === 'object' &&
    'type' in val &&
    'data' in val &&
    (val as { type?: unknown }).type === 'Buffer' &&
    Array.isArray((val as { data?: unknown }).data)
  ) {
    return new Uint8Array((val as { data: number[] }).data);
  }
  return null;
}

function detectImageDataUrl(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  let mime: string | null = null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    mime = 'image/png';
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    mime = 'image/jpeg';
  } else if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    mime = 'image/gif';
  } else if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45
  ) {
    mime = 'image/webp';
  }
  if (!mime) return null;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

function toHexDump(bytes: Uint8Array): string {
  return Array.from(bytes.slice(0, 512))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
}

export function DataBrowser({ connId, database, table }: DataBrowserProps) {
  const [schema, setSchema] = useState<TableSchema | null>(null);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortBy, setSortBy] = useState<string | undefined>();
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [filterCol, setFilterCol] = useState('');
  const [filterOp, setFilterOp] = useState<FilterOperator>('contains');
  const [filterVal, setFilterVal] = useState('');
  const [activeFilters, setActiveFilters] = useState<FilterCondition[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const [editingCell, setEditingCell] = useState<{ rowIndex: number; col: string } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [expandedCell, setExpandedCell] = useState<{
    row: Record<string, unknown>;
    col: TableColumn;
    value: string;
    binary?: Uint8Array | null;
  } | null>(null);

  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [colsMenuOpen, setColsMenuOpen] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditCol, setBulkEditCol] = useState('');
  const [bulkEditVal, setBulkEditVal] = useState('');
  const [bulkEditNull, setBulkEditNull] = useState(false);

  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [frCol, setFrCol] = useState('');
  const [frFind, setFrFind] = useState('');
  const [frReplace, setFrReplace] = useState('');
  const [frResult, setFrResult] = useState<FindReplaceResult | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingRowPk, setEditingRowPk] = useState<Record<string, unknown> | null>(null);
  const [newRowData, setNewRowData] = useState<Record<string, string>>({});
  const [sqlFunctions, setSqlFunctions] = useState<Record<string, SqlFieldFunction>>({});
  const [hashSettings, setHashSettings] = useState<
    Record<string, { enabled: boolean; algorithm: HashAlgorithm }>
  >({});
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [fkChoices, setFkChoices] = useState<Record<string, { value: string; label: string }[]>>({});
  const [seedModalOpen, setSeedModalOpen] = useState(false);
  const [seedCount, setSeedCount] = useState(10);
  const [seedHashPasswords, setSeedHashPasswords] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [schemaRes, rowsRes] = await Promise.all([
        api.getSchema(connId, database, table),
        api.getRows(connId, database, table, {
          page,
          pageSize,
          sortBy,
          sortDir,
          filters: activeFilters,
        }),
      ]);
      setSchema(schemaRes.schema);
      setRows(rowsRes.rows);
      setTotal(rowsRes.total);
      setSelectedIndices(new Set());
      if (!filterCol && schemaRes.schema.columns.length > 0) {
        setFilterCol(schemaRes.schema.columns[0].name);
      }
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memuat data tabel.');
    } finally {
      setLoading(false);
    }
  }, [connId, database, table, page, pageSize, sortBy, sortDir, activeFilters, filterCol]);

  useEffect(() => {
    setPage(1);
    setSortBy(undefined);
    setActiveFilters([]);
    setFilterCol('');
  }, [database, table]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const canModifyRows = (schema?.primaryKeys.length ?? 0) > 0;

  const extractPk = (row: Record<string, unknown>): Record<string, unknown> => {
    const pk: Record<string, unknown> = {};
    for (const key of schema?.primaryKeys ?? []) {
      pk[key] = row[key];
    }
    return pk;
  };

  const commitInlineEdit = async () => {
    if (!editingCell || !canModifyRows) {
      setEditingCell(null);
      return;
    }
    const row = rows[editingCell.rowIndex];
    const col = editingCell.col;
    const oldVal = row[col];
    if (formatCellValue(oldVal) === editValue) {
      setEditingCell(null);
      return;
    }
    try {
      await api.updateRow(connId, database, table, extractPk(row), {
        [col]: editValue === '' ? null : editValue,
      });
      setEditingCell(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menyimpan perubahan.');
    }
  };

  const openRowModal = useCallback(
    (existingRow?: Record<string, unknown>, asDuplicate = false) => {
      if (!schema) return;
      const initialData: Record<string, string> = {};
      const initialHash: Record<string, { enabled: boolean; algorithm: HashAlgorithm }> = {};

      for (const col of schema.columns) {
        const isPass = isPasswordColumnName(col.name);
        if (isPass) {
          initialHash[col.name] = { enabled: true, algorithm: 'bcrypt' };
        }
        if (existingRow) {
          if (asDuplicate && col.isAutoIncrement) continue;
          const val = existingRow[col.name];
          initialData[col.name] = isPass
            ? ''
            : val === null || val === undefined
              ? ''
              : formatCellValue(val);
        }
      }

      setEditingRowPk(existingRow && !asDuplicate ? extractPk(existingRow) : null);
      setNewRowData(initialData);
      setSqlFunctions({});
      setHashSettings(initialHash);
      setVisiblePasswords({});
      setFkChoices({});
      setAddModalOpen(true);

      // Ambil opsi Foreign Key secara paralel untuk Smart Input Form
      const fkCols = schema.columns.filter((c) => c.foreignKey);
      if (fkCols.length > 0) {
        void Promise.all(
          fkCols.map(async (c) => {
            const fk = c.foreignKey!;
            try {
              const res = await api.getRows(connId, database, fk.referencedTable, {
                page: 1,
                pageSize: 100,
              });
              const opts = res.rows.map((r) => {
                const val = String(r[fk.referencedColumn] ?? '');
                const labelKey = Object.keys(r).find(
                  (k) => k !== fk.referencedColumn && typeof r[k] === 'string',
                );
                const label = labelKey ? `${val} — ${String(r[labelKey])}` : val;
                return { value: val, label };
              });
              return [c.name, opts] as const;
            } catch {
              return [c.name, []] as const;
            }
          }),
        ).then((entries) => {
          setFkChoices(Object.fromEntries(entries));
        });
      }
    },
    [schema, connId, database],
  );

  const handleSeed = async (e: FormEvent) => {
    e.preventDefault();
    setSeeding(true);
    setError(null);
    try {
      await api.seedTable(connId, database, table, seedCount, seedHashPasswords);
      setSeedModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengisi data contoh.');
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveRow = async (e: FormEvent) => {
    e.preventDefault();
    if (!schema) return;
    const payload: Record<string, unknown> = {};
    const hashFields: Record<string, HashAlgorithm> = {};

    for (const col of schema.columns) {
      const val = newRowData[col.name];
      const fn = sqlFunctions[col.name];
      const isPass = isPasswordColumnName(col.name);

      if (editingRowPk && isPass && (!val || val === '') && (!fn || fn === 'NONE')) {
        continue;
      }
      if (!editingRowPk && col.isAutoIncrement && !val && (!fn || fn === 'NONE')) continue;
      if ((val === undefined || val === '') && (!fn || fn === 'NONE')) {
        if (col.nullable) payload[col.name] = null;
        continue;
      }
      if (col.abstractType === 'boolean' && (!fn || fn === 'NONE')) {
        payload[col.name] = val === 'true' || val === '1' ? 1 : 0;
      } else {
        payload[col.name] = val ?? '';
      }

      const hashOpt = hashSettings[col.name];
      if (hashOpt?.enabled && typeof payload[col.name] === 'string') {
        hashFields[col.name] = hashOpt.algorithm;
      }
    }

    try {
      if (editingRowPk) {
        await api.updateRow(connId, database, table, editingRowPk, payload, hashFields, sqlFunctions);
      } else {
        await api.insertRow(connId, database, table, payload, hashFields, sqlFunctions);
      }
      setAddModalOpen(false);
      setEditingRowPk(null);
      setNewRowData({});
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : editingRowPk
            ? 'Gagal memperbarui baris.'
            : 'Gagal menambah baris.',
      );
    }
  };

  const handleConfirmDelete = async () => {
    const pks = Array.from(selectedIndices).map((idx) => extractPk(rows[idx]));
    try {
      await api.deleteRows(connId, database, table, pks);
      setDeleteModalOpen(false);
      await loadData();
    } catch (err) {
      setDeleteModalOpen(false);
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menghapus baris.');
    }
  };

  const columns = useMemo<ColumnDef<Record<string, unknown>>[]>(() => {
    if (!schema) return [];
    const selectCol: ColumnDef<Record<string, unknown>> = {
      id: '_select',
      header: () => (
        <input
          type="checkbox"
          aria-label="Pilih semua baris"
          checked={rows.length > 0 && selectedIndices.size === rows.length}
          onChange={(e) => {
            if (e.target.checked) {
              setSelectedIndices(new Set(rows.map((_, i) => i)));
            } else {
              setSelectedIndices(new Set());
            }
          }}
        />
      ),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <input
            type="checkbox"
            aria-label={`Pilih baris ${row.index + 1}`}
            checked={selectedIndices.has(row.index)}
            onChange={(e) => {
              const next = new Set(selectedIndices);
              if (e.target.checked) next.add(row.index);
              else next.delete(row.index);
              setSelectedIndices(next);
            }}
          />
          {canModifyRows && (
            <>
              <button
                type="button"
                onClick={() => openRowModal(row.original)}
                title="Edit baris ini"
                aria-label={`Edit baris ${row.index + 1}`}
                className="rounded p-1 text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => openRowModal(row.original, true)}
                title="Duplikat baris ini"
                aria-label={`Duplikat baris ${row.index + 1}`}
                className="rounded p-1 text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
              >
                <Copy className="h-3 w-3" />
              </button>
            </>
          )}
        </div>
      ),
    };

    const dataCols: ColumnDef<Record<string, unknown>>[] = schema.columns
      .filter((col) => !hiddenCols.has(col.name))
      .map((col: TableColumn) => ({
      accessorKey: col.name,
      header: () => (
        <button
          type="button"
          onClick={() => {
            if (sortBy === col.name) {
              setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
            } else {
              setSortBy(col.name);
              setSortDir('asc');
            }
          }}
          className="flex items-center gap-1 text-left font-semibold text-[var(--color-foreground)]"
        >
          <span>{col.name}</span>
          {col.isPrimaryKey && (
            <span className="rounded bg-[var(--color-muted)] px-1 font-mono text-[10px] text-[var(--color-accent)]">
              PK
            </span>
          )}
          <span className="font-mono text-[10px] font-normal text-[var(--color-muted-foreground)]">
            {col.rawType}
          </span>
          {sortBy === col.name &&
            (sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
        </button>
      ),
      cell: ({ row }) => {
        const isEditing = editingCell?.rowIndex === row.index && editingCell.col === col.name;
        const rawVal = row.original[col.name];
        if (isEditing) {
          return (
            <input
              autoFocus
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={() => void commitInlineEdit()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitInlineEdit();
                if (e.key === 'Escape') setEditingCell(null);
              }}
              className="w-full rounded border border-[var(--color-accent)] bg-[var(--color-background)] px-1.5 py-0.5 font-mono text-xs text-[var(--color-foreground)]"
            />
          );
        }
        const binary = extractBinaryBytes(rawVal);
        const formatted = binary ? `<BLOB ${binary.length} bytes>` : formatCellValue(rawVal);
        const isExpandable =
          Boolean(binary) ||
          col.abstractType === 'json' ||
          col.abstractType === 'long_text' ||
          formatted.length > 40 ||
          typeof rawVal === 'object';
        return (
          <div className="group flex max-w-[280px] items-center justify-between gap-1">
            <div
              onDoubleClick={() => {
                if (!canModifyRows || binary) return;
                setEditingCell({ rowIndex: row.index, col: col.name });
                setEditValue(rawVal === null || rawVal === undefined ? '' : formatted);
              }}
              title={canModifyRows ? 'Klik dua kali untuk edit' : 'Tabel butuh Primary Key untuk edit'}
              className={`min-w-0 flex-1 truncate font-mono text-xs ${
                rawVal === null || binary
                  ? 'italic text-[var(--color-muted-foreground)]'
                  : 'text-[var(--color-foreground)]'
              }`}
            >
              {formatted}
            </div>
            {isExpandable && (
              <button
                type="button"
                title="Lihat / Edit isi lengkap"
                onClick={() =>
                  setExpandedCell({
                    row: row.original,
                    col,
                    binary,
                    value: binary
                      ? toHexDump(binary)
                      : rawVal === null || rawVal === undefined
                        ? ''
                        : typeof rawVal === 'object'
                          ? JSON.stringify(rawVal, null, 2)
                          : formatted,
                  })
                }
                className="shrink-0 rounded p-0.5 text-[var(--color-muted-foreground)] opacity-60 hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)] group-hover:opacity-100"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      },
    }));

    return [selectCol, ...dataCols];
  }, [schema, rows, selectedIndices, hiddenCols, sortBy, sortDir, editingCell, editValue, canModifyRows, openRowModal]);

  const tableInstance = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const applyFilter = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    const needsValue = filterOp !== 'is_null' && filterOp !== 'is_not_null';
    if (!filterCol || (needsValue && !filterVal.trim())) {
      setActiveFilters([]);
    } else {
      setActiveFilters([
        { column: filterCol, operator: filterOp, value: needsValue ? filterVal.trim() : '' },
      ]);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={applyFilter} className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
            <Filter className="h-3.5 w-3.5" />
            <span>Filter:</span>
          </div>
          <select
            aria-label="Kolom filter"
            value={filterCol}
            onChange={(e) => setFilterCol(e.target.value)}
            className="min-h-[36px] rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-xs text-[var(--color-foreground)]"
          >
            {schema?.columns.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Operator filter"
            value={filterOp}
            onChange={(e) => setFilterOp(e.target.value as FilterOperator)}
            className="min-h-[36px] rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-xs text-[var(--color-foreground)]"
          >
            <option value="contains">mengandung</option>
            <option value="eq">sama dengan (=)</option>
            <option value="neq">tidak sama (!=)</option>
            <option value="gt">lebih besar (&gt;)</option>
            <option value="gte">lebih besar/sama (&gt;=)</option>
            <option value="lt">lebih kecil (&lt;)</option>
            <option value="lte">lebih kecil/sama (&lt;=)</option>
            <option value="between">antara (a, b)</option>
            <option value="in">salah satu (a, b, c)</option>
            <option value="is_null">kosong (IS NULL)</option>
            <option value="is_not_null">tidak kosong (NOT NULL)</option>
          </select>
          {filterOp !== 'is_null' && filterOp !== 'is_not_null' && (
            <input
              value={filterVal}
              onChange={(e) => setFilterVal(e.target.value)}
              placeholder={
                filterOp === 'between'
                  ? 'awal, akhir'
                  : filterOp === 'in'
                    ? 'nilai1, nilai2'
                    : 'Ketik nilai...'
              }
              className="min-h-[36px] rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-xs text-[var(--color-foreground)]"
            />
          )}
          <button
            type="submit"
            className="min-h-[36px] rounded-md border border-[var(--color-border)] bg-[var(--color-muted)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:brightness-110"
          >
            Terapkan
          </button>
          {activeFilters.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilterVal('');
                setActiveFilters([]);
              }}
              className="text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              Reset
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIndices.size > 0 && canModifyRows && (
            <>
              <button
                type="button"
                onClick={() => {
                  setBulkEditCol(schema?.columns[0]?.name ?? '');
                  setBulkEditVal('');
                  setBulkEditNull(false);
                  setBulkEditOpen(true);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-accent)] bg-[var(--color-accent)]/15 px-3 py-1.5 text-xs font-semibold text-[var(--color-accent)]"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit ({selectedIndices.size})
              </button>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-destructive)] px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus ({selectedIndices.size})
              </button>
            </>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setColsMenuOpen((v) => !v)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              <Columns3 className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Kolom
            </button>
            {colsMenuOpen && schema && (
              <div className="absolute right-0 top-10 z-30 w-52 space-y-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-2.5 text-xs shadow-xl">
                <p className="mb-1 font-semibold text-[var(--color-muted-foreground)]">
                  Tampilkan Kolom
                </p>
                {schema.columns.map((c) => {
                  const visible = !hiddenCols.has(c.name);
                  return (
                    <label key={c.name} className="flex items-center gap-2 font-mono">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(e) =>
                          setHiddenCols((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.delete(c.name);
                            else next.add(c.name);
                            return next;
                          })
                        }
                      />
                      <span className="truncate">{c.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setFrCol(schema?.columns[0]?.name ?? '');
              setFrFind('');
              setFrReplace('');
              setFrResult(null);
              setFindReplaceOpen(true);
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <Replace className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            Cari & Ganti
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Muat ulang data"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSeedModalOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <ListPlus className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            Isi Data Contoh
          </button>
          <button
            type="button"
            onClick={() => openRowModal()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Baris
          </button>
        </div>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center text-sm text-[var(--color-muted-foreground)]">
          Memuat data tabel {table}...
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center">
          <p className="text-sm font-medium text-[var(--color-foreground)]">
            Belum ada data di tabel {table}
          </p>
          <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
            {activeFilters.length > 0
              ? 'Tidak ada baris yang cocok dengan filter.'
              : 'Tambahkan baris pertama Anda sekarang.'}
          </p>
          <button
            type="button"
            onClick={() => openRowModal()}
            className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-[var(--color-on-accent)]"
          >
            <Plus className="h-4 w-4" />
            Tambah Baris
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
              {tableInstance.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((header) => (
                    <th key={header.id} className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold">
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {tableInstance.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[var(--color-border)]/60 last:border-b-0 hover:bg-[var(--color-muted)]/40"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="whitespace-nowrap px-3 py-2">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-muted-foreground)]">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Total <strong className="font-mono text-[var(--color-foreground)]">{total}</strong> baris
            {canModifyRows ? ' · Klik dua kali sel untuk edit' : ''}
          </span>
          <label className="inline-flex items-center gap-1.5">
            <span>Tampilkan:</span>
            <select
              aria-label="Jumlah baris per halaman"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1 font-mono text-xs text-[var(--color-foreground)]"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-border)] px-2.5 text-[var(--color-foreground)] disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Sebelumnya
          </button>
          <span className="font-mono">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-border)] px-2.5 text-[var(--color-foreground)] disabled:opacity-40"
          >
            Berikutnya
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <Modal
        open={addModalOpen}
        title={editingRowPk ? `Edit Baris di ${table}` : `Tambah Baris ke ${table}`}
        onClose={() => {
          setAddModalOpen(false);
          setEditingRowPk(null);
        }}
      >
        <form onSubmit={(e) => void handleSaveRow(e)} className="max-h-[70vh] space-y-3.5 overflow-y-auto pr-1">
          {schema?.columns.map((col) => {
            const isPassCol = isPasswordColumnName(col.name);
            const hashOpt = hashSettings[col.name] ?? { enabled: false, algorithm: 'bcrypt' as HashAlgorithm };
            const showPlain = !!visiblePasswords[col.name];

            return (
              <div key={col.name}>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--color-foreground)]">
                  <span className="flex items-center gap-1.5">
                    {col.name}
                    {!col.nullable && !col.isAutoIncrement && (
                      <span className="text-[var(--color-destructive)]">*</span>
                    )}
                    {isPassCol && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#22C55E]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-accent)]">
                        <Lock className="h-2.5 w-2.5" />
                        Password
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
                    {col.isAutoIncrement ? 'Otomatis' : col.rawType}
                  </span>
                </label>

                {col.foreignKey && (fkChoices[col.name]?.length ?? 0) > 0 ? (
                  <select
                    value={newRowData[col.name] ?? ''}
                    onChange={(e) => setNewRowData({ ...newRowData, [col.name]: e.target.value })}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                  >
                    <option value="">
                      Pilih dari {col.foreignKey.referencedTable} ({col.foreignKey.referencedColumn})...
                    </option>
                    {fkChoices[col.name].map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : col.abstractType === 'boolean' ? (
                  <select
                    value={newRowData[col.name] ?? ''}
                    onChange={(e) => setNewRowData({ ...newRowData, [col.name]: e.target.value })}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-foreground)]"
                  >
                    <option value="">{col.nullable ? 'Kosong (NULL)' : 'Pilih...'}</option>
                    <option value="1">True (1)</option>
                    <option value="0">False (0)</option>
                  </select>
                ) : isPassCol ? (
                  <div className="space-y-2">
                    <div className="relative flex items-center">
                      <input
                        type={showPlain ? 'text' : 'password'}
                        placeholder={
                          editingRowPk
                            ? 'Kosongkan jika tidak mengubah password'
                            : 'Masukkan password...'
                        }
                        value={newRowData[col.name] ?? ''}
                        onChange={(e) => setNewRowData({ ...newRowData, [col.name]: e.target.value })}
                        className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] py-2 pl-3 pr-10 font-mono text-sm text-[var(--color-foreground)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setVisiblePasswords((p) => ({ ...p, [col.name]: !showPlain }))
                        }
                        aria-label={showPlain ? 'Sembunyikan password' : 'Tampilkan password'}
                        className="absolute right-2 rounded p-1 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                      >
                        {showPlain ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-muted)]/40 px-2.5 py-2 text-xs">
                      <label className="inline-flex items-center gap-1.5 font-medium text-[var(--color-foreground)]">
                        <input
                          type="checkbox"
                          checked={hashOpt.enabled}
                          onChange={(e) =>
                            setHashSettings((prev) => ({
                              ...prev,
                              [col.name]: { ...hashOpt, enabled: e.target.checked },
                            }))
                          }
                        />
                        Auto Hash sebelum simpan
                      </label>

                      {hashOpt.enabled && (
                        <select
                          aria-label={`Algoritma hash untuk ${col.name}`}
                          value={hashOpt.algorithm}
                          onChange={(e) =>
                            setHashSettings((prev) => ({
                              ...prev,
                              [col.name]: {
                                ...hashOpt,
                                algorithm: e.target.value as HashAlgorithm,
                              },
                            }))
                          }
                          className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono text-[11px]"
                        >
                          <option value="bcrypt">bcrypt (Rekomendasi)</option>
                          <option value="sha256">SHA-256</option>
                          <option value="md5">MD5 (Legacy)</option>
                        </select>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <input
                      type={
                        col.abstractType === 'number' || col.abstractType === 'decimal'
                          ? 'number'
                          : col.abstractType === 'date'
                            ? 'date'
                            : 'text'
                      }
                      step={col.abstractType === 'decimal' ? 'any' : undefined}
                      placeholder={col.isAutoIncrement ? 'Biarkan kosong untuk otomatis' : ''}
                      value={newRowData[col.name] ?? ''}
                      onChange={(e) => setNewRowData({ ...newRowData, [col.name]: e.target.value })}
                      className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                    />
                    {!col.isAutoIncrement && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={`Fungsi SQL untuk ${col.name}`}
                          value={sqlFunctions[col.name] ?? 'NONE'}
                          onChange={(e) =>
                            setSqlFunctions({
                              ...sqlFunctions,
                              [col.name]: e.target.value as SqlFieldFunction,
                            })
                          }
                          className="rounded border border-[var(--color-border)] bg-[var(--color-muted)]/60 px-2 py-0.5 font-mono text-[10px] text-[var(--color-foreground)]"
                        >
                          <option value="NONE">Fungsi SQL: —</option>
                          <option value="NOW">NOW()</option>
                          <option value="CURRENT_DATE">CURRENT_DATE()</option>
                          <option value="UUID">UUID()</option>
                          <option value="UPPER">UPPER(nilai)</option>
                          <option value="LOWER">LOWER(nilai)</option>
                          <option value="TRIM">TRIM(nilai)</option>
                          <option value="MD5">MD5(nilai)</option>
                          <option value="SHA256">SHA256(nilai)</option>
                        </select>
                        {(col.abstractType === 'date' || col.abstractType === 'datetime') && (
                          <button
                            type="button"
                            onClick={() => {
                              const now = new Date();
                              const iso = now.toISOString();
                              const val =
                                col.abstractType === 'date'
                                  ? iso.slice(0, 10)
                                  : `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
                              setNewRowData({ ...newRowData, [col.name]: val });
                            }}
                            className="rounded border border-[var(--color-border)] bg-[var(--color-muted)]/50 px-2 py-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                          >
                            Isi NOW()
                          </button>
                        )}
                        {col.abstractType === 'short_text' && (
                          <button
                            type="button"
                            onClick={() =>
                              setNewRowData({ ...newRowData, [col.name]: crypto.randomUUID() })
                            }
                            className="rounded border border-[var(--color-border)] bg-[var(--color-muted)]/50 px-2 py-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                          >
                            Generate UUID
                          </button>
                        )}
                        {col.name.toLowerCase().includes('slug') && (
                          <button
                            type="button"
                            onClick={() => {
                              const sourceVal =
                                newRowData.nama || newRowData.name || newRowData.title || newRowData.judul || 'item-baru';
                              const slug = sourceVal
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-')
                                .replace(/^-|-$/g, '');
                              setNewRowData({ ...newRowData, [col.name]: slug });
                            }}
                            className="rounded border border-[var(--color-border)] bg-[var(--color-muted)]/50 px-2 py-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                          >
                            Buat Slug
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => {
                setAddModalOpen(false);
                setEditingRowPk(null);
              }}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs font-medium text-[var(--color-foreground)]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[38px] rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)]"
            >
              {editingRowPk ? 'Simpan Perubahan' : 'Simpan Baris'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={seedModalOpen}
        title={`Isi Data Contoh (Seeder) — ${table}`}
        onClose={() => setSeedModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSeed(e)} className="space-y-4 text-xs">
          <p className="text-[var(--color-foreground)]">
            Sistem otomatis mengenali kolom seperti umur, jenis kelamin, email, telepon, alamat,
            tanggal lahir, ENUM, dan password.
          </p>
          {schema && (
            <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5">
              {schema.columns.map((col) => (
                <div key={col.name} className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[var(--color-foreground)]">
                    {col.name}
                  </span>
                  <span className="truncate text-[11px] text-[var(--color-muted-foreground)]">
                    {describeDummyStrategy(col)}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div>
            <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
              Jumlah Baris Contoh
            </label>
            <select
              value={seedCount}
              onChange={(e) => setSeedCount(Number(e.target.value))}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm"
            >
              <option value={5}>5 baris</option>
              <option value={10}>10 baris</option>
              <option value={20}>20 baris</option>
              <option value={50}>50 baris</option>
            </select>
          </div>
          {schema?.columns.some((c) => isPasswordColumnName(c.name)) && (
            <label className="inline-flex items-center gap-2 font-medium text-[var(--color-foreground)]">
              <input
                type="checkbox"
                checked={seedHashPasswords}
                onChange={(e) => setSeedHashPasswords(e.target.checked)}
              />
              Auto Hash kolom password dengan bcrypt
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSeedModalOpen(false)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={seeding}
              className="min-h-[38px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
            >
              {seeding ? 'Mengisi data...' : `Buat ${seedCount} Baris`}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!expandedCell}
        title={expandedCell ? `Isi Sel: ${expandedCell.col.name}` : ''}
        onClose={() => setExpandedCell(null)}
        maxWidthClass="max-w-2xl"
      >
        {expandedCell && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[var(--color-muted-foreground)]">
                Tipe: {expandedCell.col.rawType}
                {expandedCell.binary ? ` · ${expandedCell.binary.length} bytes (Hex Preview)` : ''}
              </span>
              {!expandedCell.binary && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const formatted = JSON.stringify(JSON.parse(expandedCell.value), null, 2);
                      setExpandedCell({ ...expandedCell, value: formatted });
                    } catch {
                      // Bukan JSON valid, abaikan
                    }
                  }}
                  className="rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] hover:bg-[var(--color-muted)]"
                >
                  Rapikan JSON
                </button>
              )}
            </div>
            {expandedCell.binary && detectImageDataUrl(expandedCell.binary) && (
              <div className="flex justify-center rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
                <img
                  src={detectImageDataUrl(expandedCell.binary)!}
                  alt={expandedCell.col.name}
                  className="max-h-52 rounded object-contain"
                />
              </div>
            )}
            <textarea
              rows={12}
              readOnly={!canModifyRows || Boolean(expandedCell.binary)}
              value={expandedCell.value}
              onChange={(e) => setExpandedCell({ ...expandedCell, value: e.target.value })}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs text-[var(--color-foreground)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExpandedCell(null)}
                className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
              >
                Tutup
              </button>
              {canModifyRows && !expandedCell.binary && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.updateRow(
                        connId,
                        database,
                        table,
                        extractPk(expandedCell.row),
                        {
                          [expandedCell.col.name]:
                            expandedCell.value === '' ? null : expandedCell.value,
                        },
                      );
                      setExpandedCell(null);
                      await loadData();
                    } catch (err) {
                      setError(
                        err instanceof ApiError && err.friendly
                          ? err.friendly
                          : 'Gagal menyimpan nilai sel.',
                      );
                    }
                  }}
                  className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
                >
                  Simpan Nilai
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk Edit Selected Rows */}
      <Modal
        open={bulkEditOpen}
        title={`Edit Massal (${selectedIndices.size} Baris Terpilih)`}
        onClose={() => setBulkEditOpen(false)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!bulkEditCol) return;
            const pks = Array.from(selectedIndices).map((idx) => extractPk(rows[idx]));
            try {
              await api.bulkUpdateRows(connId, database, table, pks, {
                [bulkEditCol]: bulkEditNull ? null : bulkEditVal,
              });
              setBulkEditOpen(false);
              await loadData();
            } catch (err) {
              setError(
                err instanceof ApiError && err.friendly
                  ? err.friendly
                  : 'Gagal memperbarui baris terpilih.',
              );
            }
          }}
          className="space-y-3.5 text-xs"
        >
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Kolom yang Diubah</label>
            <select
              value={bulkEditCol}
              onChange={(e) => setBulkEditCol(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            >
              {schema?.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={bulkEditNull}
              onChange={(e) => setBulkEditNull(e.target.checked)}
            />
            Set menjadi NULL
          </label>
          {!bulkEditNull && (
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Nilai Baru</label>
              <input
                value={bulkEditVal}
                onChange={(e) => setBulkEditVal(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBulkEditOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              Terapkan ke {selectedIndices.size} Baris
            </button>
          </div>
        </form>
      </Modal>

      {/* Find & Replace Modal */}
      <Modal
        open={findReplaceOpen}
        title={`Cari & Ganti Massal — ${table}`}
        onClose={() => setFindReplaceOpen(false)}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Kolom Target</label>
            <select
              value={frCol}
              onChange={(e) => setFrCol(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            >
              {schema?.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Cari Teks</label>
              <input
                value={frFind}
                onChange={(e) => setFrFind(e.target.value)}
                placeholder="teks lama..."
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Ganti Dengan</label>
              <input
                value={frReplace}
                onChange={(e) => setFrReplace(e.target.value)}
                placeholder="teks baru..."
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={!frCol || !frFind}
              onClick={async () => {
                const res = await api.findAndReplace(connId, database, table, {
                  column: frCol,
                  find: frFind,
                  replace: frReplace,
                  previewOnly: true,
                });
                setFrResult(res.result);
              }}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-3.5 font-medium hover:bg-[var(--color-muted)] disabled:opacity-40"
            >
              Pratinjau Cocok
            </button>
            <button
              type="button"
              disabled={!frCol || !frFind}
              onClick={async () => {
                const res = await api.findAndReplace(connId, database, table, {
                  column: frCol,
                  find: frFind,
                  replace: frReplace,
                  previewOnly: false,
                });
                setFrResult(res.result);
                await loadData();
              }}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
            >
              Ganti Massal
            </button>
          </div>
          {frResult && (
            <div className="space-y-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
              <p className="font-semibold text-[var(--color-foreground)]">
                Cocok: {frResult.matched} baris · Diperbarui: {frResult.updated} baris
              </p>
              {frResult.previews.length > 0 && (
                <pre className="max-h-36 overflow-auto font-mono text-[11px] text-[var(--color-muted-foreground)]">
                  {JSON.stringify(frResult.previews.slice(0, 5), null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={deleteModalOpen}
        title="Konfirmasi Hapus Data (Safe Guard)"
        onClose={() => setDeleteModalOpen(false)}
      >
        <div className="space-y-4 text-sm">
          <p className="text-[var(--color-foreground)]">
            Anda akan menghapus <strong>{selectedIndices.size}</strong> baris dari tabel{' '}
            <code className="rounded bg-[var(--color-muted)] px-1.5 py-0.5">{table}</code>. Aksi ini
            tidak dapat dibatalkan.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteModalOpen(false)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs font-medium"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDelete()}
              className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-black"
            >
              Ya, Hapus Permanen
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
