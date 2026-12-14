import { Archive, Download, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiError,
  type EnvBackupEntry,
  type EnvPortPriorityPolicy,
  type EnvServiceStatusInfo,
  type EnvSettings,
  type EnvStackModuleId,
} from '../../api.js';
import { formatBytes } from './types.js';

interface EnvSettingsPanelProps {
  settings: EnvSettings | undefined;
  activeBinDir?: string;
  services: EnvServiceStatusInfo[];
  onChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError?: (err: unknown) => void;
}

export function EnvSettingsPanel({
  settings,
  activeBinDir,
  services,
  onChanged,
  onNotice,
  onError,
}: EnvSettingsPanelProps) {
  const [manifestUrlInput, setManifestUrlInput] = useState(settings?.manifestUrl ?? '');
  const [openAtLogin, setOpenAtLogin] = useState<boolean | null>(null);
  const [backups, setBackups] = useState<EnvBackupEntry[]>([]);
  const [backupsDir, setBackupsDir] = useState('');
  const [runningBackup, setRunningBackup] = useState(false);

  const loadBackups = useCallback(async () => {
    try {
      const res = await api.listEnvBackups();
      setBackups(res.backups);
      setBackupsDir(res.backupsDir);
    } catch {
      // Abaikan jika backend lama belum mendukung endpoint backups
    }
  }, []);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  useEffect(() => {
    const bridge = window.bentoDesktop;
    if (!bridge?.isDesktopApp || !bridge.getLoginItem) return;
    void bridge
      .getLoginItem()
      .then((val) => setOpenAtLogin(Boolean(val)))
      .catch(() => {});
  }, []);

  if (!settings) return null;

  const handleToggleLoginItem = async () => {
    const bridge = window.bentoDesktop;
    if (!bridge?.setLoginItem) return;
    const next = await bridge.setLoginItem(!openAtLogin);
    setOpenAtLogin(next);
    onNotice(
      next
        ? 'BentoEnv diatur untuk berjalan otomatis saat Windows Startup.'
        : 'Auto-launch saat Windows Startup dinonaktifkan.',
    );
  };

  const handleRunBackupNow = async () => {
    setRunningBackup(true);
    try {
      const res = await api.runEnvBackup();
      if (res.created.length > 0) {
        onNotice(`Backup selesai: ${res.created.length} file SQL disimpan ke folder backups.`);
      } else if (res.skippedReason) {
        onNotice(res.skippedReason);
      }
      await loadBackups();
    } catch (err) {
      onError?.(err instanceof ApiError && err.friendly ? err.friendly : err);
    } finally {
      setRunningBackup(false);
    }
  };

  const daemonServices = services.filter((s) => s.isServiceDaemon);

  const toggleAutoStartModule = async (moduleId: EnvStackModuleId) => {
    const exists = settings.autoStartModules.includes(moduleId);
    const next = exists
      ? settings.autoStartModules.filter((id) => id !== moduleId)
      : [...settings.autoStartModules, moduleId];
    await api.updateEnvSettings({ autoStartModules: next });
    await onChanged();
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-bold text-[var(--color-foreground)]">
        Pengaturan Port, PATH &amp; Auto-Start
      </h1>

      <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div>
          <label
            htmlFor="settings-port-policy"
            className="mb-1 block font-semibold text-[var(--color-foreground)]"
          >
            Kebijakan Prioritas Port Utama (80, 443, 3306, 5432, 6379)
          </label>
          <select
            id="settings-port-policy"
            value={settings.portPolicy}
            onChange={(e) =>
              void api
                .updateEnvSettings({ portPolicy: e.target.value as EnvPortPriorityPolicy })
                .then(() => onChanged())
            }
            className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2"
          >
            <option value="confirm_takeover">
              Konfirmasi Takeover (Pilih ambil alih atau geser port saat bentrok)
            </option>
            <option value="auto_takeover">
              Prioritas Penuh Otomatis (Hentikan service bentrok lewat UAC)
            </option>
            <option value="auto_shift">
              Auto-Shift Port (Otomatis geser ke port kosong &amp; sinkron koneksi DB)
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
          <div className="min-w-0">
            <p className="font-semibold">Prioritaskan CLI BentoEnv di Windows User PATH</p>
            <p className="break-all font-mono text-[11px] text-[var(--color-muted-foreground)]">
              {activeBinDir}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void api
                .updateEnvSettings({ pathPriorityEnabled: !settings.pathPriorityEnabled })
                .then(() => {
                  onNotice(
                    !settings.pathPriorityEnabled
                      ? 'Folder shim BentoEnv ditempatkan paling depan pada Windows User PATH.'
                      : 'Prioritas Windows User PATH BentoEnv dinonaktifkan.',
                  );
                  return onChanged();
                })
            }
            className={`min-h-[34px] rounded px-4 font-semibold ${
              settings.pathPriorityEnabled
                ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                : 'border border-[var(--color-input-border)] bg-[var(--color-card)]'
            }`}
          >
            {settings.pathPriorityEnabled ? 'Aktif' : 'Nonaktif'}
          </button>
        </div>

        {/* Auto-Start Services on Launch */}
        <div className="space-y-3 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">
                Auto-Start Service Saat BentoEnv Dibuka
              </p>
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                Menjalankan service terpilih secara otomatis di latar belakang setiap startup.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void api
                  .updateEnvSettings({ autoStartOnLaunch: !settings.autoStartOnLaunch })
                  .then(() => onChanged())
              }
              className={`min-h-[34px] rounded px-4 font-semibold ${
                settings.autoStartOnLaunch
                  ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                  : 'border border-[var(--color-input-border)] bg-[var(--color-card)]'
              }`}
            >
              {settings.autoStartOnLaunch ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
            {daemonServices.map((svc) => {
              const checked = settings.autoStartModules.includes(svc.moduleId);
              return (
                <label
                  key={svc.moduleId}
                  className={`flex min-h-[36px] items-center gap-2 rounded border px-2.5 py-1 ${
                    checked
                      ? 'border-[var(--color-accent)]/60 bg-[var(--color-accent)]/10'
                      : 'border-[var(--color-border)] bg-[var(--color-card)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => void toggleAutoStartModule(svc.moduleId)}
                  />
                  <span>{svc.name}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Windows Auto-Launch (Desktop Only) */}
        {window.bentoDesktop?.isDesktopApp && openAtLogin !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">
                Jalankan BentoEnv Saat Windows Startup
              </p>
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                Otomatis membuka BentoEnv ke system tray saat Anda masuk ke Windows.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleLoginItem()}
              className={`min-h-[34px] rounded px-4 font-semibold ${
                openAtLogin
                  ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                  : 'border border-[var(--color-input-border)] bg-[var(--color-card)]'
              }`}
            >
              {openAtLogin ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>
        )}

        {/* Scheduled Local DB Auto-Backup */}
        <div className="space-y-3 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 font-semibold text-[var(--color-foreground)]">
                <Archive className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
                Backup Database Lokal Terjadwal
              </p>
              <p className="break-all font-mono text-[11px] text-[var(--color-muted-foreground)]">
                {backupsDir || '~/.bentoenv/backups'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningBackup}
                onClick={() => void handleRunBackupNow()}
                className="min-h-[34px] rounded border border-[var(--color-input-border)] bg-[var(--color-card)] px-3 font-medium hover:bg-[var(--color-muted)] disabled:opacity-50"
              >
                {runningBackup ? 'Membackup...' : 'Backup Sekarang'}
              </button>
              <button
                type="button"
                onClick={() =>
                  void api
                    .updateEnvSettings({ autoBackupEnabled: !settings.autoBackupEnabled })
                    .then(() => {
                      onNotice(
                        !settings.autoBackupEnabled
                          ? 'Jadwal auto-backup database lokal diaktifkan.'
                          : 'Jadwal auto-backup database lokal dinonaktifkan.',
                      );
                      return onChanged();
                    })
                }
                className={`min-h-[34px] rounded px-4 font-semibold ${
                  settings.autoBackupEnabled
                    ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                    : 'border border-[var(--color-input-border)] bg-[var(--color-card)]'
                }`}
              >
                {settings.autoBackupEnabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-backup-interval"
                className="mb-1 block text-[11px] text-[var(--color-muted-foreground)]"
              >
                Interval Backup Otomatis
              </label>
              <select
                id="settings-backup-interval"
                value={settings.autoBackupIntervalHours ?? 24}
                onChange={(e) =>
                  void api
                    .updateEnvSettings({ autoBackupIntervalHours: Number(e.target.value) })
                    .then(() => onChanged())
                }
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-card)] px-2.5 py-1.5"
              >
                <option value={6}>Setiap 6 Jam</option>
                <option value={12}>Setiap 12 Jam</option>
                <option value={24}>Setiap 24 Jam</option>
                <option value={72}>Setiap 3 Hari</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="settings-backup-retention"
                className="mb-1 block text-[11px] text-[var(--color-muted-foreground)]"
              >
                Retensi Maksimal (File Disimpan)
              </label>
              <select
                id="settings-backup-retention"
                value={settings.autoBackupRetention ?? 7}
                onChange={(e) =>
                  void api
                    .updateEnvSettings({ autoBackupRetention: Number(e.target.value) })
                    .then(() => onChanged())
                }
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-card)] px-2.5 py-1.5"
              >
                <option value={3}>3 file terbaru</option>
                <option value={7}>7 file terbaru</option>
                <option value={14}>14 file terbaru</option>
                <option value={30}>30 file terbaru</option>
              </select>
            </div>
          </div>

          {backups.length > 0 && (
            <div className="max-h-40 space-y-1.5 overflow-y-auto border-t border-[var(--color-border)] pt-2">
              {backups.map((item) => (
                <div
                  key={item.fileName}
                  className="flex items-center justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono font-medium text-[var(--color-foreground)]">
                      {item.fileName}
                    </p>
                    <p className="text-[var(--color-muted-foreground)]">
                      {formatBytes(item.sizeBytes) || `${item.sizeBytes} B`} •{' '}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={api.getEnvBackupDownloadUrl(item.fileName)}
                      download={item.fileName}
                      className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                    >
                      <Download className="h-3 w-3" />
                      Unduh
                    </a>
                    <button
                      type="button"
                      aria-label={`Hapus ${item.fileName}`}
                      onClick={() =>
                        void api.deleteEnvBackup(item.fileName).then(() => loadBackups())
                      }
                      className="rounded border border-[var(--color-input-border)] p-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void api
              .updateEnvSettings({ manifestUrl: manifestUrlInput.trim() })
              .then(() => {
                onNotice('URL manifest kustom diperbarui.');
                return onChanged();
              });
          }}
          className="space-y-2 border-t border-[var(--color-border)] pt-3"
        >
          <label
            htmlFor="settings-manifest-url"
            className="block font-semibold text-[var(--color-foreground)]"
          >
            URL Manifest Katalog Kustom (Opsional, HTTPS)
          </label>
          <p className="text-[11px] text-[var(--color-muted-foreground)]">
            Kosongkan agar BentoEnv otomatis menyinkronkan katalog versi dari rilis resmi vendor.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              id="settings-manifest-url"
              type="url"
              value={manifestUrlInput}
              onChange={(e) => setManifestUrlInput(e.target.value)}
              placeholder="Kosongkan untuk pakai katalog bawaan & rilis resmi"
              className="min-w-0 flex-1 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
            <button
              type="submit"
              className="min-h-[34px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              Simpan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
