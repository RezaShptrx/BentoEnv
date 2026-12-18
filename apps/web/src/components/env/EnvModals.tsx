import { ArrowRightLeft, Download, ExternalLink, FolderOpen, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  type EnvPortConflictInfo,
  type EnvServiceStatusInfo,
  type EnvStackModuleId,
} from '../../api.js';
import { Modal } from '../Modal.js';
import { formatBytes, openUrlSafely, type DesktopDownloadUpdateInfo, type DesktopUpdateInfo } from './types.js';

interface ConflictModalProps {
  conflictModal: { moduleId: EnvStackModuleId; conflict: EnvPortConflictInfo } | null;
  onClose: () => void;
  onResolve: (moduleId: EnvStackModuleId, resolution: 'shift' | 'takeover') => void;
}

export function EnvPortConflictModal({ conflictModal, onClose, onResolve }: ConflictModalProps) {
  return (
    <Modal
      open={Boolean(conflictModal)}
      title={`Port :${conflictModal?.conflict.port ?? ''} Sedang Dipakai`}
      onClose={onClose}
    >
      {conflictModal && (
        <div className="space-y-4 text-xs">
          <div className="flex items-start gap-2.5 rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-[var(--color-foreground)]">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
            <div className="space-y-1">
              <p className="font-semibold">
                Proses bentrok: {conflictModal.conflict.processName} (PID{' '}
                {conflictModal.conflict.pid || '?'})
              </p>
              {conflictModal.conflict.windowsServiceName && (
                <p className="font-mono text-[11px]">
                  Windows Service: {conflictModal.conflict.windowsServiceName}
                </p>
              )}
              <p className="text-[var(--color-muted-foreground)]">
                Pilih ambil alih untuk menghentikan service lama agar BentoEnv memakai port utama,
                atau gunakan port kosong alternatif.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] rounded border border-[var(--color-input-border)] px-3"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => onResolve(conflictModal.moduleId, 'shift')}
              className="min-h-[36px] rounded border border-[var(--color-input-border)] bg-[var(--color-muted)] px-3 font-semibold text-[var(--color-foreground)]"
            >
              Geser ke Port Kosong
            </button>
            <button
              type="button"
              onClick={() => onResolve(conflictModal.moduleId, 'takeover')}
              className="min-h-[36px] rounded bg-[var(--color-accent)] px-3.5 font-semibold text-[var(--color-on-accent)]"
            >
              Ambil Alih Port (UAC)
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

interface RegisterModalProps {
  moduleId: EnvStackModuleId | null;
  onClose: () => void;
  onRegistered: (msg: string) => Promise<void>;
  onError: (err: unknown) => void;
}

export function EnvRegisterBinaryModal({
  moduleId,
  onClose,
  onRegistered,
  onError,
}: RegisterModalProps) {
  const [version, setVersion] = useState('');
  const [dir, setDir] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!moduleId) return;
    try {
      await api.registerEnvModule(moduleId, version, dir);
      setVersion('');
      setDir('');
      await onRegistered(`Versi ${moduleId}@${version} berhasil didaftarkan.`);
      onClose();
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mendaftarkan folder.');
    }
  };

  return (
    <Modal
      open={Boolean(moduleId)}
      title={`Daftarkan Folder Lokal ${moduleId ?? ''}`}
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
        <div>
          <label htmlFor="reg-ver" className="mb-1 block text-[var(--color-muted-foreground)]">
            Label Versi *
          </label>
          <input
            id="reg-ver"
            required
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="mis. 8.4.3 atau 2.4.71"
            className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
          />
        </div>
        <div>
          <label htmlFor="reg-dir" className="mb-1 block text-[var(--color-muted-foreground)]">
            Path Folder Instalasi *
          </label>
          <div className="flex gap-1.5">
            <input
              id="reg-dir"
              required
              value={dir}
              onChange={(e) => setDir(e.target.value)}
              placeholder="C:\Program Files\MySQL\MySQL Server 8.4"
              className="min-w-0 flex-1 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
            {window.bentoDesktop?.pickFolder && (
              <button
                type="button"
                onClick={() => void window.bentoDesktop?.pickFolder().then((p) => p && setDir(p))}
                aria-label="Pilih folder"
                className="rounded border border-[var(--color-input-border)] px-2.5"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] rounded border border-[var(--color-input-border)] px-3"
          >
            Batal
          </button>
          <button
            type="submit"
            className="min-h-[34px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
          >
            Simpan &amp; Aktifkan
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface DbMigrationModalProps {
  openEngine: 'mysql' | 'mariadb' | 'postgres' | null;
  service: EnvServiceStatusInfo | undefined;
  onClose: () => void;
  onCompleted: (msg: string) => Promise<void>;
  onError: (err: unknown) => void;
}

export function EnvDbMigrationModal({
  openEngine,
  service,
  onClose,
  onCompleted,
  onError,
}: DbMigrationModalProps) {
  const versions = service?.installedVersions.map((v) => v.version) ?? [];
  const [sourceVersion, setSourceVersion] = useState(versions[0] ?? '');
  const [targetVersion, setTargetVersion] = useState(versions[1] ?? '');
  const [dbs, setDbs] = useState<string[]>([]);
  const [selectedDbs, setSelectedDbs] = useState<string[]>([]);
  const [loadingDbs, setLoadingDbs] = useState(false);
  const [migrating, setMigrating] = useState(false);

  const effectiveSource = versions.includes(sourceVersion) ? sourceVersion : versions[0] ?? '';
  const effectiveTarget =
    versions.includes(targetVersion) && targetVersion !== effectiveSource
      ? targetVersion
      : versions.find((v) => v !== effectiveSource) ?? '';

  const handleLoadDbs = async () => {
    if (!openEngine || !effectiveSource) return;
    setLoadingDbs(true);
    try {
      const res = await api.listEnvDbDatabases(openEngine, effectiveSource);
      setDbs(res.databases);
      setSelectedDbs(res.databases);
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membaca daftar database.');
    } finally {
      setLoadingDbs(false);
    }
  };

  const handleMigrate = async () => {
    if (!openEngine || !effectiveSource || !effectiveTarget) return;
    setMigrating(true);
    try {
      const res = await api.migrateEnvDatabases({
        engine: openEngine,
        sourceVersion: effectiveSource,
        targetVersion: effectiveTarget,
        databases: selectedDbs.length > 0 ? selectedDbs : undefined,
      });
      await onCompleted(res.message);
      onClose();
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Migrasi database gagal.');
    } finally {
      setMigrating(false);
    }
  };

  return (
    <Modal
      open={Boolean(openEngine)}
      title={`Migrasi Database Antar Versi (${openEngine?.toUpperCase() ?? ''})`}
      onClose={onClose}
    >
      <div className="space-y-4 text-xs">
        <p className="text-[var(--color-muted-foreground)]">
          Dump database dari <code className="font-mono">datadir</code> versi sumber lalu pulihkan
          ke versi tujuan secara otomatis tanpa mencampur folder data.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mig-src" className="mb-1 block text-[var(--color-muted-foreground)]">
              Versi Sumber
            </label>
            <select
              id="mig-src"
              value={effectiveSource}
              onChange={(e) => {
                setSourceVersion(e.target.value);
                setDbs([]);
              }}
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            >
              {versions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="mig-dst" className="mb-1 block text-[var(--color-muted-foreground)]">
              Versi Tujuan
            </label>
            <select
              id="mig-dst"
              value={effectiveTarget}
              onChange={(e) => setTargetVersion(e.target.value)}
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            >
              {versions
                .filter((v) => v !== effectiveSource)
                .map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div className="space-y-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Database Pengguna di Versi Sumber</span>
            <button
              type="button"
              disabled={loadingDbs || !effectiveSource}
              onClick={() => void handleLoadDbs()}
              className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2.5 py-1 hover:bg-[var(--color-muted)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loadingDbs ? 'animate-spin' : ''}`} />
              {loadingDbs ? 'Memuat...' : 'Muat Daftar DB'}
            </button>
          </div>
          {dbs.length === 0 ? (
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              Klik &ldquo;Muat Daftar DB&rdquo; untuk memilih database tertentu, atau langsung migrasikan semua database pengguna.
            </p>
          ) : (
            <div className="grid max-h-36 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {dbs.map((db) => {
                const checked = selectedDbs.includes(db);
                return (
                  <label key={db} className="flex items-center gap-2 font-mono">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedDbs((prev) =>
                          checked ? prev.filter((d) => d !== db) : [...prev, db],
                        )
                      }
                    />
                    <span>{db}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={migrating}
            onClick={onClose}
            className="min-h-[36px] rounded border border-[var(--color-input-border)] px-3"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={migrating || !effectiveSource || !effectiveTarget}
            onClick={() => void handleMigrate()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            {migrating ? 'Memigrasikan...' : 'Jalankan Migrasi'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface StartupUpdateModalProps {
  open: boolean;
  updateInfo: DesktopUpdateInfo | null;
  downloading: boolean;
  downloadPct: number;
  downloadedInstaller?: DesktopDownloadUpdateInfo | null;
  onClose: () => void;
  onDownload: () => void;
  onInstall?: () => void;
}

export function EnvStartupUpdateModal({
  open,
  updateInfo,
  downloading,
  downloadPct,
  downloadedInstaller,
  onClose,
  onDownload,
  onInstall,
}: StartupUpdateModalProps) {
  if (!updateInfo || updateInfo.status !== 'update-available') return null;

  return (
    <Modal
      open={open}
      title={`Update BentoEnv v${updateInfo.latestVersion} Tersedia`}
      onClose={onClose}
    >
      <div className="space-y-4 text-xs">
        <div className="flex items-start gap-3 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 p-3.5">
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#38BDF8]" />
          <div className="space-y-1">
            <p className="font-semibold text-[var(--color-foreground)]">
              Versi baru v{updateInfo.latestVersion} siap diunduh (terpasang v
              {updateInfo.currentVersion}).
            </p>
            {downloadedInstaller?.ok && downloadedInstaller.filePath ? (
              <p className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
                Siap dipasang: {downloadedInstaller.fileName} (
                {downloadedInstaller.sha256Verified
                  ? 'SHA-256 terverifikasi'
                  : 'Ukuran terverifikasi'}
                )
              </p>
            ) : updateInfo.recommendedAsset ? (
              <p className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
                {updateInfo.recommendedAsset.name} ({formatBytes(updateInfo.recommendedAsset.size)})
              </p>
            ) : null}
          </div>
        </div>

        {downloading && (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded bg-[var(--color-muted)]">
              <div
                className="h-full bg-[#38BDF8] transition-all"
                style={{ width: `${downloadPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              Mengunduh installer dari GitHub Releases... {downloadPct}%
            </p>
          </div>
        )}

        {updateInfo.releaseNotes && (
          <div className="max-h-40 overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
            <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[var(--color-muted-foreground)]">
              {updateInfo.releaseNotes}
            </pre>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded border border-[var(--color-input-border)] px-3 hover:bg-[var(--color-muted)]"
          >
            Nanti Saja
          </button>
          {downloadedInstaller?.ok && downloadedInstaller.filePath && onInstall ? (
            <button
              type="button"
              onClick={onInstall}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded border border-[var(--color-accent)] bg-[var(--color-card)] px-3.5 font-semibold text-[var(--color-accent)] hover:bg-[var(--color-muted)]"
            >
              Hentikan Service &amp; Jalankan Installer
            </button>
          ) : (
            updateInfo.recommendedAsset && (
              <button
                type="button"
                disabled={downloading}
                onClick={onDownload}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded border border-[var(--color-input-border)] bg-[var(--color-card)] px-3.5 font-semibold hover:bg-[var(--color-muted)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {downloading ? `Mengunduh ${downloadPct}%` : 'Unduh Langsung'}
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => openUrlSafely(updateInfo.releaseUrl)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] hover:brightness-110"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Buka Halaman GitHub Update
          </button>
        </div>
      </div>
    </Modal>
  );
}
