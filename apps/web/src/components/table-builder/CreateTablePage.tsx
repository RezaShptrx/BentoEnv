import { type FriendlyError } from '@simpledb/core';
import { ArrowLeft, Code2, Database, Plus, Settings2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api.js';
import { FriendlyErrorAlert } from '../FriendlyErrorAlert.js';
import { buildColumnPreviewSql, COLLATION_GROUPS, createEmptyColumn, PhpMyAdminColumnGrid, STORAGE_ENGINES, type ColumnEditorRow } from '../PhpMyAdminColumnGrid.js';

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
