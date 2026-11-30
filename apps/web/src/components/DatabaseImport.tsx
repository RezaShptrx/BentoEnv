import {
  splitSqlStatements,
  type EngineType,
  type FriendlyError,
  type ImportDatabaseResult,
} from '@simpledb/core';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCode2,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';

interface DatabaseImportProps {
  connId: string;
  engine: EngineType;
  database: string;
  onImported: (targetDb: string, isNewDb: boolean) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DatabaseImport({
  connId,
  engine,
  database,
  onImported,
}: DatabaseImportProps) {
  const [targetMode, setTargetMode] = useState<'current' | 'new'>('current');
  const [newDbName, setNewDbName] = useState('');
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [sqlText, setSqlText] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [disableForeignKeyChecks, setDisableForeignKeyChecks] = useState(true);
  const [ignoreUseStatements, setIgnoreUseStatements] = useState(true);
  const [continueOnError, setContinueOnError] = useState(false);

  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [result, setResult] = useState<ImportDatabaseResult | null>(null);

  const isSqlite = engine === 'sqlite';

  const statementCount = useMemo(() => {
    if (!sqlText.trim()) return 0;
    return splitSqlStatements(sqlText).length;
  }, [sqlText]);

  const loadSqlFile = async (file: File) => {
    setError(null);
    setResult(null);
    const text = await file.text();
    setFileName(file.name);
    setFileSize(file.size);
    setSqlText(text);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadSqlFile(file);
  };

  const handleDrop = async (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await loadSqlFile(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const targetDb = targetMode === 'new' && !isSqlite ? newDbName.trim() : database;
    if (!targetDb || !sqlText.trim()) return;

    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.importSql(connId, targetDb, sqlText, {
        createDatabaseIfMissing: targetMode === 'new' && !isSqlite,
        disableForeignKeyChecks,
        continueOnError,
        ignoreUseStatements,
      });
      setResult(res);
      onImported(targetDb, targetMode === 'new' && !isSqlite);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : err instanceof Error
            ? err.message
            : 'Gagal mengimpor database SQL.',
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-[var(--color-accent)]" />
          <h2 className="text-base font-semibold text-[var(--color-foreground)]">
            Impor Database (.sql)
          </h2>
        </div>
        <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
          Unggah file dump SQL (phpMyAdmin, mysqldump, pg_dump, atau backup SimpleDB) atau tempel skrip SQL langsung untuk dijalankan ke database.
        </p>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {/* Target Database */}
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[var(--color-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Database Tujuan
            </h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3">
              <input
                type="radio"
                name="importTargetMode"
                checked={targetMode === 'current'}
                onChange={() => setTargetMode('current')}
                className="mt-0.5"
              />
              <div>
                <p className="font-semibold text-[var(--color-foreground)]">Database Aktif</p>
                <p className="mt-0.5 font-mono text-[11px] text-[var(--color-accent)]">
                  {database}
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3 ${
                isSqlite ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
              }`}
            >
              <input
                type="radio"
                name="importTargetMode"
                checked={targetMode === 'new'}
                disabled={isSqlite}
                onChange={() => setTargetMode('new')}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[var(--color-foreground)]">
                  Buat Database Baru
                </p>
                {targetMode === 'new' && !isSqlite ? (
                  <input
                    required
                    value={newDbName}
                    onChange={(e) => setNewDbName(e.target.value)}
                    placeholder="nama_database_baru"
                    className="mt-1.5 w-full rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1.5 font-mono text-xs text-[var(--color-foreground)]"
                  />
                ) : (
                  <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                    {isSqlite
                      ? 'Tidak tersedia di SQLite (hanya database main).'
                      : 'Buat database baru otomatis sebelum eksekusi SQL.'}
                  </p>
                )}
              </div>
            </label>
          </div>
        </div>

        {/* Sumber SQL */}
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-[var(--color-accent)]" />
              <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
                File atau Skrip SQL
              </h3>
            </div>
            <div className="inline-flex rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-0.5">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  inputMode === 'file'
                    ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                    : 'text-[var(--color-muted-foreground)]'
                }`}
              >
                Pilih File .sql
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  inputMode === 'paste'
                    ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                    : 'text-[var(--color-muted-foreground)]'
                }`}
              >
                Tempel / Edit SQL
              </button>
            </div>
          </div>

          {inputMode === 'file' ? (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => void handleDrop(e)}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                dragActive
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10'
                  : 'border-[var(--color-border)] bg-[var(--color-background)] hover:border-[var(--color-accent)]/60'
              }`}
            >
              <Upload className="mb-2 h-6 w-6 text-[var(--color-accent)]" />
              <p className="font-medium text-[var(--color-foreground)]">
                {fileName ? fileName : 'Klik atau seret file .sql ke sini'}
              </p>
              <p className="mt-1 text-[11px] text-[var(--color-muted-foreground)]">
                {fileName
                  ? `${formatFileSize(fileSize)} • ${statementCount} perintah SQL terdeteksi`
                  : 'Mendukung file .sql / .txt dump UTF-8'}
              </p>
              <input
                type="file"
                accept=".sql,.txt,application/sql,text/plain"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>
          ) : (
            <textarea
              rows={10}
              value={sqlText}
              onChange={(e) => {
                setSqlText(e.target.value);
                setResult(null);
              }}
              placeholder="Tempel perintah CREATE TABLE, INSERT INTO, dll di sini..."
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs text-[var(--color-foreground)]"
            />
          )}

          {sqlText && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--color-muted-foreground)]">
                <span>
                  Terdeteksi <strong className="text-[var(--color-foreground)]">{statementCount}</strong> perintah SQL
                  ({formatFileSize(new Blob([sqlText]).size)})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSqlText('');
                    setFileName('');
                    setFileSize(0);
                    setResult(null);
                  }}
                  className="inline-flex items-center gap-1 text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                >
                  <Trash2 className="h-3 w-3" />
                  Bersihkan
                </button>
              </div>
              {inputMode === 'file' && (
                <pre className="max-h-40 overflow-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                  {sqlText.slice(0, 1500)}
                  {sqlText.length > 1500 ? '\n... (terpotong di pratinjau)' : ''}
                </pre>
              )}
            </div>
          )}
        </div>

        {/* Opsi Impor */}
        <div className="space-y-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <h3 className="text-sm font-semibold text-[var(--color-foreground)]">Opsi Eksekusi</h3>
          <label className="flex items-center gap-2 text-[var(--color-foreground)]">
            <input
              type="checkbox"
              checked={disableForeignKeyChecks}
              onChange={(e) => setDisableForeignKeyChecks(e.target.checked)}
            />
            Nonaktifkan pengecekan Foreign Key selama impor berlangsung
          </label>
          <label className="flex items-center gap-2 text-[var(--color-foreground)]">
            <input
              type="checkbox"
              checked={ignoreUseStatements}
              onChange={(e) => setIgnoreUseStatements(e.target.checked)}
            />
            Abaikan perintah <code className="rounded bg-[var(--color-muted)] px-1">USE database</code> di dalam file dump agar tetap masuk ke database tujuan
          </label>
          <label className="flex items-center gap-2 text-[var(--color-foreground)]">
            <input
              type="checkbox"
              checked={continueOnError}
              onChange={(e) => setContinueOnError(e.target.checked)}
            />
            Lanjutkan eksekusi jika ada perintah yang gagal (Continue on Error)
          </label>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={
                importing ||
                !sqlText.trim() ||
                (targetMode === 'new' && !isSqlite && !newDbName.trim())
              }
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              {importing
                ? 'Mengimpor Database...'
                : `Jalankan Impor (${statementCount} Perintah)`}
            </button>
          </div>
        </div>
      </form>

      {result && (
        <div
          className={`space-y-3 rounded-lg border p-4 text-xs ${
            result.failed > 0
              ? 'border-amber-500/50 bg-amber-500/10'
              : 'border-[var(--color-accent)]/50 bg-[#22C55E]/10'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
              {result.failed > 0 ? (
                <AlertTriangle className="h-4 w-4 text-amber-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-[var(--color-accent)]" />
              )}
              <span>
                Impor ke <span className="font-mono">{result.database}</span> selesai ({result.durationMs} ms)
              </span>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-[11px]">
              <span className="rounded bg-[var(--color-background)] px-2 py-0.5">
                Berhasil: {result.executed}
              </span>
              {result.skipped > 0 && (
                <span className="rounded bg-[var(--color-background)] px-2 py-0.5">
                  Dilewati: {result.skipped}
                </span>
              )}
              {result.failed > 0 && (
                <span className="rounded bg-[var(--color-background)] px-2 py-0.5 text-[var(--color-destructive)]">
                  Gagal: {result.failed}
                </span>
              )}
            </div>
          </div>

          {result.errors.length > 0 && (
            <div className="max-h-48 space-y-2 overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
              {result.errors.map((errItem) => (
                <div key={errItem.statementIndex} className="border-b border-[var(--color-border)]/50 pb-2 last:border-b-0 last:pb-0">
                  <p className="font-semibold text-[var(--color-destructive)]">
                    Perintah #{errItem.statementIndex}: {errItem.message}
                  </p>
                  <pre className="mt-0.5 truncate font-mono text-[11px] text-[var(--color-muted-foreground)]">
                    {errItem.statementPreview}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
