import {
  isSystemDatabase,
  type CopyDatabaseMode,
  type DatabaseInfo,
  type DatabaseMaintenanceAction,
  type DatabaseMaintenanceResult,
  type EngineType,
  type FriendlyError,
} from '@simpledb/core';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  Database,
  Eraser,
  FileCode2,
  FolderX,
  Pencil,
  RefreshCw,
  Settings2,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';
import { COLLATION_GROUPS } from './PhpMyAdminColumnGrid.js';

interface DatabaseOperationsProps {
  connId: string;
  engine: EngineType;
  database: string;
  tableNames?: string[];
  onDatabaseRenamed: (newName: string) => void;
  onDatabaseCopied: (targetName: string, openTarget?: boolean) => void;
  onDatabaseDropped: () => void;
  onTablesChanged: () => void;
}

type DangerAction = 'truncate' | 'empty' | 'drop';

function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getErrorPayload(err: unknown, fallback: string): FriendlyError | string {
  if (err instanceof ApiError && err.friendly) return err.friendly;
  return err instanceof Error && err.message ? err.message : fallback;
}

export function DatabaseOperations({
  connId,
  engine,
  database,
  tableNames = [],
  onDatabaseRenamed,
  onDatabaseCopied,
  onDatabaseDropped,
  onTablesChanged,
}: DatabaseOperationsProps) {
  const [info, setInfo] = useState<DatabaseInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [notice, setNotice] = useState<{ text: string; switchToDb?: string } | null>(null);

  const [renameValue, setRenameValue] = useState(database);
  const [copyTarget, setCopyTarget] = useState(`${database}_copy`);
  const [copyMode, setCopyMode] = useState<CopyDatabaseMode>('STRUCTURE_AND_DATA');
  const [createTarget, setCreateTarget] = useState(true);
  const [collation, setCollation] = useState('utf8mb4_unicode_ci');

  const [maintenanceResult, setMaintenanceResult] = useState<DatabaseMaintenanceResult | null>(
    null,
  );
  const [sqlFileName, setSqlFileName] = useState('');
  const [sqlImportText, setSqlImportText] = useState('');
  const [backupStructure, setBackupStructure] = useState(true);
  const [backupData, setBackupData] = useState(true);
  const [backupGzip, setBackupGzip] = useState(false);
  const [backupTables, setBackupTables] = useState<string[]>([]);

  const [dangerAction, setDangerAction] = useState<DangerAction | null>(null);
  const [confirmDbName, setConfirmDbName] = useState('');

  const isSystemDb = isSystemDatabase(engine, database);
  const isSqlite = engine === 'sqlite';

  const loadInfo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDatabaseInfo(connId, database);
      setInfo(res.info);
      if (res.info.collation) {
        setCollation(res.info.collation);
      }
    } catch (err) {
      setError(getErrorPayload(err, 'Gagal memuat informasi database.'));
    } finally {
      setLoading(false);
    }
  }, [connId, database]);

  useEffect(() => {
    setRenameValue(database);
    setCopyTarget(`${database}_copy`);
    setMaintenanceResult(null);
    setNotice(null);
    setSqlFileName('');
    setSqlImportText('');
    void loadInfo();
  }, [database, loadInfo]);

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    const next = renameValue.trim();
    if (!next || next === database) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.renameDatabase(connId, database, next);
      onDatabaseRenamed(res.newName);
    } catch (err) {
      setError(getErrorPayload(err, 'Gagal mengubah nama database.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (e: FormEvent) => {
    e.preventDefault();
    const target = copyTarget.trim();
    if (!target) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.copyDatabase(connId, database, {
        targetName: target,
        mode: copyMode,
        createTarget,
      });
      setNotice({
        text: `Database "${database}" berhasil disalin ke "${res.targetName}".`,
        switchToDb: res.targetName,
      });
      onDatabaseCopied(res.targetName);
    } catch (err) {
      setError(getErrorPayload(err, 'Gagal menyalin database.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOptions = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateDatabaseOptions(connId, database, { collation });
      setNotice({ text: `Collation database "${database}" diperbarui menjadi ${collation}.` });
      await loadInfo();
    } catch (err) {
      setError(getErrorPayload(err, 'Gagal memperbarui opsi database.'));
    } finally {
      setBusy(false);
    }
  };

  const handleMaintain = async (action: DatabaseMaintenanceAction) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.maintainDatabase(connId, database, action);
      setMaintenanceResult(res.result);
      await loadInfo();
    } catch (err) {
      setError(getErrorPayload(err, `Gagal menjalankan ${action}.`));
    } finally {
      setBusy(false);
    }
  };

  const handleSqlFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSqlFileName(file.name);
    setSqlImportText(await file.text());
  };

  const handleImportSql = async () => {
    if (!sqlImportText.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.importSql(connId, database, sqlImportText);
      setNotice({ text: `Berhasil mengeksekusi ${res.executed} perintah SQL ke "${database}".` });
      setSqlFileName('');
      setSqlImportText('');
      onTablesChanged();
      await loadInfo();
    } catch (err) {
      setError(getErrorPayload(err, 'Gagal mengimpor file SQL.'));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDanger = async (e: FormEvent) => {
    e.preventDefault();
    if (!dangerAction) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (dangerAction === 'drop') {
        await api.dropDatabase(connId, database, confirmDbName);
        setDangerAction(null);
        onDatabaseDropped();
        return;
      }
      if (dangerAction === 'empty') {
        const res = await api.emptyDatabase(connId, database, confirmDbName);
        setDangerAction(null);
        setNotice({ text: `${res.droppedTables} tabel berhasil dihapus dari "${database}".` });
        onTablesChanged();
        await loadInfo();
        return;
      }
      const res = await api.truncateDatabase(connId, database, confirmDbName);
      setDangerAction(null);
      setNotice({ text: `Data dari ${res.truncatedTables} tabel di "${database}" dikosongkan.` });
      onTablesChanged();
      await loadInfo();
    } catch (err) {
      setDangerAction(null);
      setError(getErrorPayload(err, 'Operasi gagal dijalankan.'));
    } finally {
      setBusy(false);
    }
  };

  const allKnownCollations = new Set(COLLATION_GROUPS.flatMap((g) => g.items));
  const maintenanceActions: { action: DatabaseMaintenanceAction; label: string }[] =
    engine === 'mysql'
      ? [
          { action: 'ANALYZE', label: 'Analyze Tables' },
          { action: 'OPTIMIZE', label: 'Optimize Tables' },
          { action: 'CHECK', label: 'Check Tables' },
        ]
      : engine === 'postgres'
        ? [
            { action: 'ANALYZE', label: 'Analyze' },
            { action: 'VACUUM', label: 'Vacuum' },
          ]
        : [
            { action: 'ANALYZE', label: 'Analyze' },
            { action: 'VACUUM', label: 'Vacuum' },
            { action: 'CHECK', label: 'Integrity Check' },
          ];

  const dangerMeta: Record<
    DangerAction,
    { title: string; description: string; buttonLabel: string }
  > = {
    truncate: {
      title: 'Kosongkan Data Semua Tabel (Truncate)',
      description: `Semua baris data pada setiap tabel di "${database}" akan dihapus, namun struktur tabel tetap dipertahankan.`,
      buttonLabel: 'Ya, Kosongkan Semua Data',
    },
    empty: {
      title: 'Kosongkan Database (Hapus Semua Tabel)',
      description: `Seluruh tabel di dalam "${database}" akan dihapus (DROP TABLE), tetapi database "${database}" tetap ada.`,
      buttonLabel: 'Ya, Hapus Semua Tabel',
    },
    drop: {
      title: 'Hapus Database Permanen (Drop Database)',
      description: `Database "${database}" beserta seluruh tabel, struktur, dan datanya akan dihapus permanen.`,
      buttonLabel: 'Ya, Hapus Database',
    },
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <div>
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-[var(--color-accent)]" />
            <h2 className="text-base font-semibold text-[var(--color-foreground)]">
              Operasi Database: <span className="font-mono text-[var(--color-accent)]">{database}</span>
            </h2>
          </div>
          {loading ? (
            <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
              Memuat statistik database...
            </p>
          ) : info ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--color-muted-foreground)]">
              <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                {info.tableCount} tabel
              </span>
              <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                ~{info.totalRowsEstimate.toLocaleString()} baris
              </span>
              <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                Ukuran: {formatBytes(info.sizeBytes)}
              </span>
              {info.charset && (
                <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                  Charset: {info.charset}
                </span>
              )}
              {info.collation && (
                <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                  Collation: {info.collation}
                </span>
              )}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => void loadInfo()}
          disabled={loading || busy}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Muat Ulang Info
        </button>
      </div>

      {isSystemDb && (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-[var(--color-foreground)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p>
            Database <span className="font-mono font-semibold">{database}</span> adalah database sistem / bawaan engine{' '}
            <span className="font-mono uppercase">{engine}</span>. Operasi ubah nama dan hapus database dinonaktifkan untuk melindungi server.
          </p>
        </div>
      )}

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-accent)]/50 bg-[#22C55E]/10 p-3 text-xs text-[var(--color-foreground)]">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-accent)]" />
            {notice.text}
          </span>
          {notice.switchToDb && (
            <button
              type="button"
              onClick={() => onDatabaseCopied(notice.switchToDb!, true)}
              className="rounded border border-[var(--color-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10"
            >
              Buka "{notice.switchToDb}"
            </button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Ubah Nama Database */}
        <form
          onSubmit={(e) => void handleRename(e)}
          className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
        >
          <div className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-[var(--color-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Ubah Nama Database (Rename)
            </h3>
          </div>
          <p className="text-[var(--color-muted-foreground)]">
            {isSqlite
              ? 'SQLite hanya memiliki satu database aktif (main) per file.'
              : engine === 'mysql'
                ? 'Membuat database baru, memindahkan seluruh tabel dengan RENAME TABLE, lalu menghapus database lama.'
                : 'Menjalankan ALTER DATABASE RENAME TO pada server PostgreSQL.'}
          </p>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Database Baru</label>
            <div className="flex gap-2">
              <input
                required
                disabled={busy || isSystemDb || isSqlite}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                placeholder="nama_database_baru"
                className="flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-[var(--color-foreground)] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={busy || isSystemDb || isSqlite || !renameValue.trim() || renameValue.trim() === database}
                className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
              >
                Ubah Nama
              </button>
            </div>
          </div>
        </form>

        {/* Salin Database */}
        <form
          onSubmit={(e) => void handleCopy(e)}
          className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
        >
          <div className="flex items-center gap-2">
            <Copy className="h-4 w-4 text-[var(--color-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Salin Database (Copy / Clone)
            </h3>
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Database Tujuan</label>
            <input
              required
              disabled={busy || isSqlite}
              value={copyTarget}
              onChange={(e) => setCopyTarget(e.target.value)}
              placeholder={`${database}_copy`}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-[var(--color-foreground)] disabled:opacity-50"
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-[var(--color-foreground)]">
              <input
                type="radio"
                name="copyMode"
                checked={copyMode === 'STRUCTURE_AND_DATA'}
                onChange={() => setCopyMode('STRUCTURE_AND_DATA')}
                disabled={busy || isSqlite}
              />
              Struktur dan Data
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--color-foreground)]">
              <input
                type="radio"
                name="copyMode"
                checked={copyMode === 'STRUCTURE_ONLY'}
                onChange={() => setCopyMode('STRUCTURE_ONLY')}
                disabled={busy || isSqlite}
              />
              Hanya Struktur
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-1.5 text-[var(--color-muted-foreground)]">
              <input
                type="checkbox"
                checked={createTarget}
                onChange={(e) => setCreateTarget(e.target.checked)}
                disabled={busy || isSqlite}
              />
              Buat database tujuan jika belum ada
            </label>
            <button
              type="submit"
              disabled={busy || isSqlite || !copyTarget.trim() || copyTarget.trim() === database}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
            >
              Salin Database
            </button>
          </div>
        </form>

        {/* Opsi & Collation (MySQL) */}
        {engine === 'mysql' && (
          <form
            onSubmit={(e) => void handleSaveOptions(e)}
            className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
          >
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[var(--color-accent)]" />
              <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
                Penyortiran Default (Collation & Charset)
              </h3>
            </div>
            <p className="text-[var(--color-muted-foreground)]">
              Mengubah default CHARACTER SET dan COLLATE untuk tabel baru di database ini.
            </p>
            <div className="flex gap-2">
              <select
                value={collation}
                disabled={busy || isSystemDb}
                onChange={(e) => setCollation(e.target.value)}
                className="flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono text-[var(--color-foreground)] disabled:opacity-50"
              >
                {!allKnownCollations.has(collation) && (
                  <option value={collation}>{collation}</option>
                )}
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
              <button
                type="submit"
                disabled={busy || isSystemDb}
                className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
              >
                Simpan
              </button>
            </div>
          </form>
        )}

        {/* Perawatan / Maintenance */}
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-[var(--color-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Perawatan & Optimasi Tabel
            </h3>
          </div>
          <p className="text-[var(--color-muted-foreground)]">
            Perbarui statistik indeks, cek integritas, atau rapikan ruang penyimpanan tabel.
          </p>
          <div className="flex flex-wrap gap-2">
            {maintenanceActions.map((m) => (
              <button
                key={m.action}
                type="button"
                disabled={busy}
                onClick={() => void handleMaintain(m.action)}
                className="min-h-[34px] rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)] hover:bg-[var(--color-muted)] disabled:opacity-40"
              >
                {m.label}
              </button>
            ))}
          </div>
          {maintenanceResult && (
            <div className="max-h-36 overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
              {maintenanceResult.details.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          )}
        </div>

        {/* Backup Kustom & Import SQL */}
        <div
          className={`space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs ${
            engine !== 'mysql' ? 'lg:col-span-2' : ''
          }`}
        >
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-[var(--color-accent)]" />
            <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
              Backup Kustom & Restore SQL Database
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={backupStructure}
                onChange={(e) => setBackupStructure(e.target.checked)}
              />
              Sertakan Struktur (DDL)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={backupData}
                onChange={(e) => setBackupData(e.target.checked)}
              />
              Sertakan Data (INSERT)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={backupGzip}
                onChange={(e) => setBackupGzip(e.target.checked)}
              />
              Kompres Gzip (.sql.gz)
            </label>
          </div>
          {tableNames.length > 0 && (
            <div className="space-y-1">
              <span className="text-[11px] text-[var(--color-muted-foreground)]">
                Filter tabel (kosongkan untuk semua {tableNames.length} tabel):
              </span>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {tableNames.map((tbl) => {
                  const checked = backupTables.includes(tbl);
                  return (
                    <label
                      key={tbl}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${
                        checked
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                          : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setBackupTables((prev) =>
                            e.target.checked ? [...prev, tbl] : prev.filter((t) => t !== tbl),
                          )
                        }
                      />
                      {tbl}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <a
              href={`/api/db/${connId}/${encodeURIComponent(database)}/backup?structure=${backupStructure ? '1' : '0'}&data=${backupData ? '1' : '0'}&gzip=${backupGzip ? '1' : '0'}${backupTables.length ? `&tables=${encodeURIComponent(backupTables.join(','))}` : ''}`}
              download
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              <Archive className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Download Backup ({backupGzip ? '.sql.gz' : '.sql'})
            </a>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".sql"
                onChange={(e) => void handleSqlFile(e)}
                className="max-w-[240px] text-xs text-[var(--color-muted-foreground)] file:mr-2 file:rounded file:border-0 file:bg-[var(--color-muted)] file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-[var(--color-foreground)]"
              />
              {sqlImportText && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleImportSql()}
                  className="min-h-[34px] rounded-md bg-[var(--color-accent)] px-3 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
                >
                  Jalankan {sqlFileName || 'SQL'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Zona Berbahaya */}
      <div className="space-y-3 rounded-lg border border-[var(--color-destructive)]/40 bg-[var(--color-card)] p-4 text-xs">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[var(--color-destructive)]" />
          <h3 className="text-sm font-semibold text-[var(--color-destructive)]">
            Zona Berbahaya (Destruktif)
          </h3>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="flex flex-col justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">Truncate Semua Tabel</p>
              <p className="mt-1 text-[var(--color-muted-foreground)]">
                Menghapus seluruh baris data di semua tabel, tapi struktur tabel tetap ada.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || (isSystemDb && !isSqlite)}
              onClick={() => {
                setConfirmDbName('');
                setDangerAction('truncate');
              }}
              className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded border border-amber-500/60 px-3 font-semibold text-amber-400 hover:bg-amber-500/10 disabled:opacity-40"
            >
              <Eraser className="h-3.5 w-3.5" />
              Kosongkan Data Tabel
            </button>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">Kosongkan Database</p>
              <p className="mt-1 text-[var(--color-muted-foreground)]">
                Menghapus seluruh tabel (DROP TABLE), namun database tetap dipertahankan.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || (isSystemDb && !isSqlite)}
              onClick={() => {
                setConfirmDbName('');
                setDangerAction('empty');
              }}
              className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded border border-[var(--color-destructive)]/70 px-3 font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10 disabled:opacity-40"
            >
              <FolderX className="h-3.5 w-3.5" />
              Hapus Semua Tabel
            </button>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">Hapus Database (Drop)</p>
              <p className="mt-1 text-[var(--color-muted-foreground)]">
                Menghapus database <span className="font-mono">{database}</span> beserta seluruh isinya secara permanen.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || isSystemDb || isSqlite}
              onClick={() => {
                setConfirmDbName('');
                setDangerAction('drop');
              }}
              className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded bg-[var(--color-destructive)] px-3 font-semibold text-white hover:brightness-110 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Drop Database
            </button>
          </div>
        </div>
      </div>

      {dangerAction && (
        <Modal
          open={true}
          title={dangerMeta[dangerAction].title}
          onClose={() => setDangerAction(null)}
        >
          <form onSubmit={(e) => void handleConfirmDanger(e)} className="space-y-4 text-xs">
            <p className="text-[var(--color-muted-foreground)]">
              {dangerMeta[dangerAction].description}
            </p>
            <p className="text-[var(--color-foreground)]">
              Ketik nama database <span className="font-mono font-bold text-[var(--color-destructive)]">{database}</span> untuk konfirmasi:
            </p>
            <input
              required
              autoFocus
              value={confirmDbName}
              onChange={(e) => setConfirmDbName(e.target.value)}
              placeholder={database}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDangerAction(null)}
                className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy || confirmDbName !== database}
                className="min-h-[36px] rounded-md bg-[var(--color-destructive)] px-4 font-semibold text-white disabled:opacity-40"
              >
                {dangerMeta[dangerAction].buttonLabel}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
