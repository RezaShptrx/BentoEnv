import {
  ArrowRightLeft,
  Cpu,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import {
  api,
  type EnvCatalogResponse,
  type EnvDownloadJobState,
  type EnvManifestModule,
  type EnvServiceStatusInfo,
  type EnvSettings,
  type EnvStackModuleId,
} from '../../api.js';
import { EnvConfigEditor } from './EnvConfigEditor.js';
import { formatBytes, openUrlSafely, type ModuleDetailTab } from './types.js';

interface EnvModuleDetailPanelProps {
  service: EnvServiceStatusInfo;
  manifestModule: EnvManifestModule;
  catalog: EnvCatalogResponse | null;
  downloads: EnvDownloadJobState[];
  settings?: EnvSettings;
  moduleTab: ModuleDetailTab;
  busyModule: EnvStackModuleId | null;
  refreshingCatalog: boolean;
  logText: string;
  onChangeTab: (tab: ModuleDetailTab) => void;
  onStart: (moduleId: EnvStackModuleId) => void;
  onStop: (moduleId: EnvStackModuleId) => void;
  onReloadService: (moduleId: EnvStackModuleId) => Promise<void>;
  onConnectDb: (moduleId: EnvStackModuleId) => void;
  onOpenPhpMyAdmin?: () => void;
  onInstallVersion: (moduleId: EnvStackModuleId, version: string) => void;
  onRefreshCatalog: () => void;
  onReloadLogs: (moduleId: EnvStackModuleId) => void;
  onOpenRegisterModal: (moduleId: EnvStackModuleId) => void;
  onOpenMigrationModal: (engine: 'mysql' | 'mariadb' | 'postgres') => void;
  onChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: unknown) => void;
}

export function EnvModuleDetailPanel({
  service,
  manifestModule,
  catalog,
  downloads,
  settings,
  moduleTab,
  busyModule,
  refreshingCatalog,
  logText,
  onChangeTab,
  onStart,
  onStop,
  onReloadService,
  onConnectDb,
  onOpenPhpMyAdmin,
  onInstallVersion,
  onRefreshCatalog,
  onReloadLogs,
  onOpenRegisterModal,
  onOpenMigrationModal,
  onChanged,
  onNotice,
  onError,
}: EnvModuleDetailPanelProps) {
  const [versionFilter, setVersionFilter] = useState<'all' | 'installed' | 'available'>('all');
  const [versionQuery, setVersionQuery] = useState('');

  const modDownloads = downloads.filter((d) => d.moduleId === service.moduleId);
  const installedMap = new Map(service.installedVersions.map((v) => [v.version, v]));
  const availableVersions = manifestModule.versions;
  const filteredVersions = availableVersions.filter((v) => {
    const has = installedMap.has(v.version);
    if (versionFilter === 'installed' && !has) return false;
    if (versionFilter === 'available' && has) return false;
    const q = versionQuery.trim().toLowerCase();
    if (q && !v.version.toLowerCase().includes(q) && !v.majorMinor.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const isDb = service.category === 'database';
  const canOpenClient = isDb || service.moduleId === 'redis';
  const distinctBranches = new Set(service.installedVersions.map((v) => v.majorMinor));
  const canMigrateDb =
    isDb &&
    (service.moduleId === 'mysql' ||
      service.moduleId === 'mariadb' ||
      service.moduleId === 'postgres') &&
    (service.installedVersions.length >= 2 || distinctBranches.size >= 2);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-bold text-[var(--color-foreground)]">{service.name}</h1>
            <span
              className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                service.running
                  ? 'bg-[#22C55E]/15 text-[var(--color-accent)]'
                  : 'bg-[var(--color-muted)] text-[var(--color-muted-foreground)]'
              }`}
            >
              {service.running
                ? `Berjalan :${service.port}${service.portMode === 'shifted' ? ' (Shift)' : ''}`
                : service.isServiceDaemon
                  ? 'Berhenti'
                  : 'Runtime CLI'}
            </span>
            {service.activeVersion && (
              <span className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-0.5 font-mono text-[11px]">
                v{service.activeVersion}
              </span>
            )}
            {service.running && service.memoryMb !== null && service.memoryMb !== undefined && (
              <span className="rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2 py-0.5 font-mono text-[11px] text-[#38BDF8]">
                CPU {service.cpuPercent ?? 0}% • RAM {service.memoryMb} MB
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
            {manifestModule.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {service.isServiceDaemon &&
            (service.running ? (
              <>
                <button
                  type="button"
                  disabled={busyModule === service.moduleId}
                  onClick={() => void onReloadService(service.moduleId)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] bg-[var(--color-background)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#38BDF8]" />
                  {service.moduleId === 'nginx' || service.moduleId === 'apache'
                    ? 'Reload Config'
                    : 'Restart'}
                </button>
                <button
                  type="button"
                  disabled={busyModule === service.moduleId}
                  onClick={() => onStop(service.moduleId)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-destructive)] px-3.5 text-xs font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop Service
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busyModule === service.moduleId || service.installedVersions.length === 0}
                onClick={() => onStart(service.moduleId)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {busyModule === service.moduleId ? 'Memulai...' : 'Start Service'}
              </button>
            ))}

          {canOpenClient && service.running && (
            <button
              type="button"
              onClick={() => onConnectDb(service.moduleId)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10"
            >
              <Database className="h-3.5 w-3.5" />
              {service.moduleId === 'redis'
                ? 'Buka Redis Browser'
                : window.bentoDesktop?.isDesktopApp
                  ? 'Buka DB di Browser'
                  : 'Buka di DB Client'}
            </button>
          )}

          {(service.moduleId === 'mysql' || service.moduleId === 'mariadb') &&
            service.running &&
            onOpenPhpMyAdmin && (
              <button
                type="button"
                onClick={onOpenPhpMyAdmin}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] px-3 text-xs font-medium hover:border-[var(--color-accent)] hover:bg-[var(--color-muted)]"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#38BDF8]" />
                Buka di phpMyAdmin
              </button>
            )}

          {service.moduleId === 'phpmyadmin' && service.running && service.port && (
            <button
              type="button"
              onClick={() => openUrlSafely(`http://127.0.0.1:${service.port}`)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka phpMyAdmin (:{service.port})
            </button>
          )}

          {service.moduleId === 'mailpit' && service.running && (
            <button
              type="button"
              onClick={() => openUrlSafely('http://127.0.0.1:8025')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] px-3 text-xs font-medium hover:border-[var(--color-accent)]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Webmail (:8025)
            </button>
          )}

          {canMigrateDb && (
            <button
              type="button"
              onClick={() =>
                onOpenMigrationModal(service.moduleId as 'mysql' | 'mariadb' | 'postgres')
              }
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] px-3 text-xs font-medium hover:bg-[var(--color-muted)]"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Migrasi Data
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2">
        <nav className="flex flex-wrap gap-1" aria-label="Tab Detail Modul">
          {(
            [
              { id: 'service', label: 'Service', icon: Cpu },
              { id: 'versions', label: `Versi (${availableVersions.length})`, icon: Download },
              { id: 'config', label: 'Konfigurasi & Port', icon: Settings },
              ...(service.isServiceDaemon
                ? [{ id: 'logs', label: 'Log', icon: Terminal } as const]
                : []),
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-medium ${
                moduleTab === id
                  ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => onOpenRegisterModal(service.moduleId)}
          className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-input-border)] px-2.5 text-xs hover:bg-[var(--color-muted)]"
        >
          <HardDrive className="h-3.5 w-3.5" />
          + Daftarkan Folder Lokal
        </button>
      </div>

      {moduleTab === 'versions' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-card)] p-0.5">
                {(
                  [
                    { id: 'all', label: `Semua (${availableVersions.length})` },
                    { id: 'installed', label: `Terpasang (${service.installedVersions.length})` },
                    {
                      id: 'available',
                      label: `Belum (${availableVersions.filter((v) => !installedMap.has(v.version)).length})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setVersionFilter(f.id)}
                    className={`rounded px-2.5 py-1 text-xs ${
                      versionFilter === f.id
                        ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                        : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--color-muted-foreground)]" />
                <input
                  type="search"
                  value={versionQuery}
                  onChange={(e) => setVersionQuery(e.target.value)}
                  placeholder="Cari versi..."
                  className="w-36 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] py-1 pl-8 pr-2 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[var(--color-muted-foreground)]">
              <span>
                Katalog:{' '}
                {catalog?.manifest.updatedAt
                  ? new Date(catalog.manifest.updatedAt).toLocaleString('id-ID')
                  : '-'}
              </span>
              <button
                type="button"
                disabled={refreshingCatalog}
                onClick={onRefreshCatalog}
                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[var(--color-input-border)] px-2 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
              >
                <RefreshCw className={`h-3 w-3 ${refreshingCatalog ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          {service.installedVersions.some((v) => v.isExternalDetected || v.version.startsWith('system-')) && (
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
              <p className="mb-2 font-semibold text-[var(--color-foreground)]">
                Terdeteksi di Sistem / Folder Lokal
              </p>
              <div className="space-y-1.5">
                {service.installedVersions
                  .filter((v) => v.isExternalDetected || !availableVersions.some((m) => m.version === v.version))
                  .map((rec) => {
                    const isActive = service.activeVersion === rec.version;
                    return (
                      <div
                        key={rec.executablePath}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-[var(--color-foreground)]">
                            {rec.version}
                          </span>
                          <span className="ml-2 break-all font-mono text-[11px] text-[var(--color-muted-foreground)]">
                            {rec.installDir}
                          </span>
                        </div>
                        {isActive ? (
                          <span className="font-mono text-[11px] font-semibold text-[var(--color-accent)]">
                            Aktif
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void api
                                .activateEnvModule(service.moduleId, rec.version)
                                .then(() => onChanged())
                            }
                            className="rounded border border-[var(--color-input-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                          >
                            Aktifkan
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Versi</th>
                  <th className="px-4 py-2.5">Cabang</th>
                  <th className="px-4 py-2.5">Verifikasi</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Operasi</th>
                </tr>
              </thead>
              <tbody>
                {filteredVersions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-[var(--color-muted-foreground)]"
                    >
                      Tidak ada versi pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredVersions.map((ver, idx) => {
                    const isInstalled = installedMap.has(ver.version);
                    const isActive = service.activeVersion === ver.version;
                    const activeJob = modDownloads.find((d) => d.version === ver.version);
                    const isBusyJob =
                      activeJob &&
                      (activeJob.status === 'downloading' ||
                        activeJob.status === 'verifying' ||
                        activeJob.status === 'extracting');
                    const integrityText = ver.sha256
                      ? `SHA256 (${ver.sha256.slice(0, 8)}...)`
                      : ver.md5
                        ? `MD5 (${ver.md5.slice(0, 8)}...)`
                        : ver.sizeBytes
                          ? `HTTPS (${formatBytes(ver.sizeBytes)})`
                          : 'HTTPS';

                    return (
                      <tr
                        key={ver.version}
                        className="border-b border-[var(--color-border)]/70 last:border-b-0 hover:bg-[var(--color-muted)]/30"
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-[var(--color-foreground)]">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span>{ver.version}</span>
                            {idx === 0 && versionFilter === 'all' && !versionQuery && (
                              <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-sans text-[10px]">
                                Terbaru
                              </span>
                            )}
                            {ver.isLts && (
                              <span className="rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 font-sans text-[10px] text-[var(--color-accent)]">
                                LTS
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[var(--color-muted-foreground)]">
                          {ver.majorMinor}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                          {integrityText}
                        </td>
                        <td className="px-4 py-2.5">
                          {isBusyJob ? (
                            <div className="min-w-[160px] space-y-1">
                              <div className="flex justify-between text-[11px]">
                                <span>{activeJob.message}</span>
                                <span className="font-mono">{activeJob.percent ?? 0}%</span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded bg-[var(--color-muted)]">
                                <div
                                  className="h-full bg-[var(--color-accent)] transition-all"
                                  style={{ width: `${activeJob.percent ?? 10}%` }}
                                />
                              </div>
                            </div>
                          ) : activeJob?.status === 'failed' && !isInstalled ? (
                            <span className="text-[11px] text-[var(--color-destructive)]">
                              Gagal: {activeJob.error}
                            </span>
                          ) : isActive ? (
                            <span className="font-semibold text-[var(--color-accent)]">Aktif</span>
                          ) : isInstalled ? (
                            <span>Terpasang</span>
                          ) : (
                            <span className="text-[var(--color-muted-foreground)]">Tersedia</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {isInstalled ? (
                              <>
                                {!isActive && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void api
                                        .activateEnvModule(service.moduleId, ver.version)
                                        .then(() => onChanged())
                                    }
                                    className="rounded border border-[var(--color-input-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                                  >
                                    Aktifkan
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={service.running && isActive}
                                  onClick={() =>
                                    void api
                                      .uninstallEnvModule(service.moduleId, ver.version)
                                      .then(() => onChanged())
                                  }
                                  aria-label={`Hapus ${service.name} ${ver.version}`}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2 py-1 text-xs text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)] disabled:opacity-30"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Hapus
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(isBusyJob)}
                                onClick={() => onInstallVersion(service.moduleId, ver.version)}
                                className="inline-flex items-center gap-1 rounded bg-[var(--color-accent)] px-3 py-1 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-50"
                              >
                                <Download className="h-3.5 w-3.5" />
                                {isBusyJob ? 'Mengunduh...' : 'Unduh'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : moduleTab === 'service' ? (
        <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          {service.installedVersions.length === 0 ? (
            <div className="rounded border border-dashed border-[var(--color-border)] p-6 text-center">
              <p className="font-semibold text-[var(--color-foreground)]">
                Belum ada versi {service.name} yang terpasang
              </p>
              <p className="mt-1 text-[var(--color-muted-foreground)]">
                Buka tab <strong>Versi</strong> lalu klik <strong>Unduh</strong> untuk instalasi otomatis satu klik.
              </p>
              <button
                type="button"
                onClick={() => onChangeTab('versions')}
                className="mt-3 rounded bg-[var(--color-accent)] px-4 py-1.5 font-semibold text-[var(--color-on-accent)]"
              >
                Pilih Versi {service.name}
              </button>
            </div>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="active-module-version"
                    className="mb-1 block text-[var(--color-muted-foreground)]"
                  >
                    Versi Aktif
                  </label>
                  <select
                    id="active-module-version"
                    value={service.activeVersion ?? ''}
                    disabled={service.running}
                    onChange={(e) =>
                      void api
                        .activateEnvModule(service.moduleId, e.target.value)
                        .then(() => onChanged())
                    }
                    className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
                  >
                    {service.installedVersions.map((v) => (
                      <option key={`${v.version}-${v.installDir}`} value={v.version}>
                        {v.version}
                        {v.isExternalDetected ? ' (Sistem)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="mb-1 block text-[var(--color-muted-foreground)]">
                    PID &amp; Port
                  </span>
                  <div className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono">
                    {service.running
                      ? `PID ${service.pid} • Port :${service.port} (${service.portMode === 'shifted' ? 'Auto-Shift' : 'Utama'})`
                      : `Tidak berjalan (Port target :${service.defaultPort ?? '—'})`}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-[11px]">
                <p className="break-all">
                  <span className="text-[var(--color-muted-foreground)]">Executable: </span>
                  {service.executablePath || '—'}
                </p>
                {service.dataDir && (
                  <p className="break-all">
                    <span className="text-[var(--color-muted-foreground)]">
                      DataDir terisolasi:{' '}
                    </span>
                    {service.dataDir}
                  </p>
                )}
              </div>

              {service.lastError && (
                <p className="rounded border border-[var(--color-destructive)]/40 bg-[#EF4444]/10 p-2.5 text-[var(--color-destructive)]">
                  {service.lastError}
                </p>
              )}
            </>
          )}
        </div>
      ) : moduleTab === 'config' ? (
        <EnvConfigEditor
          service={service}
          settings={settings}
          onSettingsSaved={(msg) => {
            onNotice(msg);
            void onChanged();
          }}
          onReloadService={onReloadService}
          onError={onError}
        />
      ) : (
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Log Proses {service.name}</span>
            <button
              type="button"
              onClick={() => onReloadLogs(service.moduleId)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[var(--color-input-border)] px-2.5 py-1 hover:bg-[var(--color-muted)]"
            >
              <RefreshCw className="h-3 w-3" />
              Muat Ulang
            </button>
          </div>
          <pre className="max-h-[55vh] overflow-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs">
            {logText || 'Belum ada output log.'}
          </pre>
        </div>
      )}
    </div>
  );
}
