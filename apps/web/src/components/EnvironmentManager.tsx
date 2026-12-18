import type { FriendlyError, PublicConnection } from '@simpledb/core';
import { CheckCircle2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  api,
  ApiError,
  type EnvCatalogResponse,
  type EnvPortConflictInfo,
  type EnvStackModuleId,
  type EnvStackPreset,
  type EnvStatusResponse,
} from '../api.js';
import { CommandPaletteModal, type CommandPaletteItem } from './CommandPaletteModal.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import {
  EnvDbMigrationModal,
  EnvPortConflictModal,
  EnvRegisterBinaryModal,
  EnvStartupUpdateModal,
} from './env/EnvModals.js';
import { EnvModuleDetailPanel } from './env/EnvModuleDetailPanel.js';
import { EnvOverviewPanel } from './env/EnvOverviewPanel.js';
import { EnvSettingsPanel } from './env/EnvSettingsPanel.js';
import { EnvSidebar } from './env/EnvSidebar.js';
import { EnvSitesPanel } from './env/EnvSitesPanel.js';
import {
  openUrlSafely,
  type DesktopDownloadUpdateInfo,
  type DesktopUpdateInfo,
  type ModuleDetailTab,
  type SidebarSection,
} from './env/types.js';

interface EnvironmentManagerProps {
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  onBack?: () => void;
  onConnectSynced?: (connection: PublicConnection) => void;
}

export function EnvironmentManager({
  theme,
  onToggleTheme,
  onBack,
  onConnectSynced,
}: EnvironmentManagerProps) {
  const [section, setSection] = useState<SidebarSection>('overview');
  const [moduleTab, setModuleTab] = useState<ModuleDetailTab>('service');

  const [statusData, setStatusData] = useState<EnvStatusResponse | null>(null);
  const [catalog, setCatalog] = useState<EnvCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [busyModule, setBusyModule] = useState<EnvStackModuleId | null>(null);
  const [busyStackId, setBusyStackId] = useState<string | null>(null);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [logText, setLogText] = useState('');

  // Modals
  const [conflictModal, setConflictModal] = useState<{
    moduleId: EnvStackModuleId;
    conflict: EnvPortConflictInfo;
  } | null>(null);
  const [registerModalModule, setRegisterModalModule] = useState<EnvStackModuleId | null>(null);
  const [migrationEngine, setMigrationEngine] = useState<'mysql' | 'mariadb' | 'postgres' | null>(
    null,
  );

  // Desktop app update state
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [appUpdate, setAppUpdate] = useState<DesktopUpdateInfo | null>(null);
  const [downloadingAppUpdate, setDownloadingAppUpdate] = useState(false);
  const [appDownloadPct, setAppDownloadPct] = useState(0);
  const [downloadedInstaller, setDownloadedInstaller] = useState<DesktopDownloadUpdateInfo | null>(
    null,
  );
  const [startupPopupOpen, setStartupPopupOpen] = useState(false);
  const [openingPhpMyAdmin, setOpeningPhpMyAdmin] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const startupPopupShownRef = useRef(false);

  const reportError = useCallback((err: unknown) => {
    setError(
      err instanceof ApiError && err.friendly
        ? err.friendly
        : err instanceof Error
          ? err.message
          : String(err),
    );
  }, []);

  const loadAll = useCallback(async (forceCatalogRefresh = false) => {
    try {
      const [st, cat] = await Promise.all([
        api.getEnvStatus(),
        api.getEnvCatalog(forceCatalogRefresh),
      ]);
      setStatusData(st);
      setCatalog(cat);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memuat status BentoEnv.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    const bridge = window.bentoDesktop;
    if (!bridge?.isDesktopApp) return;

    void bridge.getAppVersion?.().then((v) => setAppVersion(v)).catch(() => {});
    void bridge
      .getUpdateStatus?.()
      .then((info) => {
        if (info) {
          setAppUpdate(info);
          if (info.status === 'update-available' && !startupPopupShownRef.current) {
            startupPopupShownRef.current = true;
            setStartupPopupOpen(true);
          }
        }
      })
      .catch(() => {});

    const unsubStatus = bridge.onUpdateStatus?.((info) => {
      setAppUpdate(info);
      if (info.status === 'update-available') {
        if (!startupPopupShownRef.current || info.isStartupCheck) {
          startupPopupShownRef.current = true;
          setStartupPopupOpen(true);
        }
      }
    });
    const unsubProgress = bridge.onUpdateDownloadProgress?.((p) => {
      setAppDownloadPct(p.percent);
    });

    return () => {
      unsubStatus?.();
      unsubProgress?.();
    };
  }, []);

  useEffect(() => {
    const hasActive = statusData?.downloads.some(
      (d) => d.status === 'downloading' || d.status === 'verifying' || d.status === 'extracting',
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadAll(false);
    }, 900);
    return () => clearInterval(timer);
  }, [statusData?.downloads, loadAll]);

  // Poll CPU/RAM metrics while services are running
  useEffect(() => {
    const hasRunning = statusData?.services.some((s) => s.running);
    if (!hasRunning) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAll(false);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [statusData?.services, loadAll]);

  // Global Ctrl+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadLogs = useCallback(async (modId: EnvStackModuleId) => {
    try {
      const res = await api.getEnvServiceLogs(modId);
      setLogText(res.logs || 'Belum ada output log.');
    } catch {
      setLogText('Gagal membaca log.');
    }
  }, []);

  const isModuleSection =
    section !== 'overview' && section !== 'sites' && section !== 'settings';
  const activeModuleId: EnvStackModuleId | null = isModuleSection ? section : null;

  useEffect(() => {
    if (activeModuleId && moduleTab === 'logs') {
      void loadLogs(activeModuleId);
    }
  }, [activeModuleId, moduleTab, loadLogs]);

  const handleSelectModule = (moduleId: EnvStackModuleId) => {
    const svc = statusData?.services.find((s) => s.moduleId === moduleId);
    setSection(moduleId);
    setModuleTab(svc && svc.installedVersions.length > 0 ? 'service' : 'versions');
  };

  const handleDownloadAppUpdate = async () => {
    if (!window.bentoDesktop?.downloadUpdate) return;
    setDownloadingAppUpdate(true);
    setAppDownloadPct(0);
    setError(null);
    try {
      const res = await window.bentoDesktop.downloadUpdate();
      if (!res.ok) {
        setError(res.error ?? 'Gagal mengunduh update aplikasi.');
        return;
      }
      setDownloadedInstaller(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh update aplikasi.');
    } finally {
      setDownloadingAppUpdate(false);
    }
  };

  const handleInstallAppUpdate = async () => {
    if (!downloadedInstaller?.filePath || !window.bentoDesktop?.installDownloadedUpdate) return;
    const launched = await window.bentoDesktop.installDownloadedUpdate(downloadedInstaller.filePath);
    if (!launched) {
      setError('Gagal membuka file installer. Jalankan manual dari folder Downloads Anda.');
    }
  };

  const handleStart = async (moduleId: EnvStackModuleId, resolution?: 'takeover' | 'shift') => {
    setBusyModule(moduleId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.startEnvService(moduleId, { resolution });
      if (res.requiresResolution && res.conflict) {
        setConflictModal({ moduleId, conflict: res.conflict });
        return;
      }
      setConflictModal(null);
      if (res.status?.portMode === 'shifted') {
        setNotice(
          `${res.status.name} dialihkan ke port :${res.status.port} dan profil koneksi DB diperbarui.`,
        );
      } else if (res.status) {
        setNotice(`${res.status.name} aktif di port :${res.status.port}.`);
      }
      await loadAll(false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    } finally {
      setBusyModule(null);
    }
  };

  const handleStop = async (moduleId: EnvStackModuleId) => {
    setBusyModule(moduleId);
    setError(null);
    try {
      await api.stopEnvService(moduleId);
      await loadAll(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menghentikan service.',
      );
    } finally {
      setBusyModule(null);
    }
  };

  const handleStartPreset = async (preset: EnvStackPreset) => {
    setBusyStackId(preset.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.startEnvStack(preset.modules);
      if (res.conflicts.length > 0) {
        const first = res.conflicts[0];
        setConflictModal({ moduleId: first.moduleId, conflict: first.conflict });
      }
      if (res.failed.length > 0) {
        setError(res.failed.map((f) => `${f.moduleId}: ${f.error}`).join(' | '));
      } else {
        setNotice(
          `${preset.name}: ${res.started.length} service aktif${res.skipped.length > 0 ? `, ${res.skipped.length} belum terpasang` : ''}.`,
        );
      }
      await loadAll(false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    } finally {
      setBusyStackId(null);
    }
  };

  const handleReloadService = async (moduleId: EnvStackModuleId) => {
    setBusyModule(moduleId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.reloadEnvService(moduleId);
      setNotice(res.message);
      await loadAll(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal me-reload service.',
      );
    } finally {
      setBusyModule(null);
    }
  };

  const handleConnectDb = async (moduleId: EnvStackModuleId) => {
    const svc = statusData?.services.find((s) => s.moduleId === moduleId);
    if (!svc || !svc.port) return;
    try {
      const engine =
        moduleId === 'postgres'
          ? ('postgres' as const)
          : moduleId === 'redis'
            ? ('redis' as const)
            : ('mysql' as const);
      const saved = await api.saveConnection({
        name: `BentoEnv ${svc.name} (${svc.activeVersion ?? ''})`.trim(),
        engine,
        host: '127.0.0.1',
        port: svc.port,
        user: engine === 'postgres' ? 'postgres' : engine === 'redis' ? '' : 'root',
        password: '',
      });
      if (window.bentoDesktop?.isDesktopApp || !onConnectSynced) {
        openUrlSafely(`${window.location.origin}/?autoConnId=${encodeURIComponent(saved.connection.id)}`);
        setNotice(
          `${engine === 'redis' ? 'Redis Browser' : 'Database Client'} dibuka di browser terhubung ke ${svc.name} (127.0.0.1:${svc.port}).`,
        );
        return;
      }
      const res = await api.connect(saved.connection.id);
      onConnectSynced(res.connection);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal terhubung ke database.',
      );
    }
  };

  const handleOpenPhpMyAdmin = async (engine: 'mysql' | 'mariadb', dbPort?: number | null) => {
    setOpeningPhpMyAdmin(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.openPhpMyAdmin({
        engine,
        dbPort: dbPort ?? undefined,
      });
      await loadAll(false);
      openUrlSafely(res.url);
      setNotice(
        `phpMyAdmin disiapkan via ${res.serverType.toUpperCase()} (${res.url}).${res.downloaded ? ' Paket phpMyAdmin baru saja diunduh.' : ''}`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuka phpMyAdmin.',
      );
    } finally {
      setOpeningPhpMyAdmin(false);
    }
  };

  const handleInstallVersion = async (moduleId: EnvStackModuleId, version: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.installEnvModule(moduleId, version);
      await loadAll(false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memulai unduhan.');
    }
  };

  const services = statusData?.services ?? [];
  const currentSvc = activeModuleId ? services.find((s) => s.moduleId === activeModuleId) : null;
  const currentManifestMod = activeModuleId
    ? catalog?.manifest.modules.find((m) => m.id === activeModuleId)
    : null;
  const migrationSvc = migrationEngine
    ? services.find((s) => s.moduleId === migrationEngine)
    : undefined;

  const paletteItems: CommandPaletteItem[] = useMemo(() => {
    const nav: CommandPaletteItem[] = [
      {
        id: 'nav-overview',
        label: 'Ringkasan Stack & Layanan',
        category: 'Navigasi',
        keywords: 'overview home dashboard',
        onSelect: () => setSection('overview'),
      },
      {
        id: 'nav-sites',
        label: 'Host & Virtual Host (.test + HTTPS)',
        category: 'Navigasi',
        keywords: 'vhost domain ssl',
        onSelect: () => setSection('sites'),
      },
      {
        id: 'nav-settings',
        label: 'Pengaturan Port, PATH, Startup & Backup',
        category: 'Navigasi',
        keywords: 'settings backup startup path',
        onSelect: () => setSection('settings'),
      },
      ...services.map((svc) => ({
        id: `mod-${svc.moduleId}`,
        label: `${svc.name}${svc.running ? ` (:${svc.port})` : ''}`,
        category: svc.category,
        hint: svc.activeVersion ? `v${svc.activeVersion}` : 'belum terpasang',
        onSelect: () => {
          setSection(svc.moduleId);
          setModuleTab(svc.installedVersions.length > 0 ? 'service' : 'versions');
        },
      })),
      ...(statusData?.sites ?? []).map((site) => ({
        id: `site-${site.id}`,
        label: `Buka ${site.sslEnabled ? 'https' : 'http'}://${site.domain}`,
        category: 'Site',
        hint: site.documentRoot,
        onSelect: () =>
          openUrlSafely(
            `${site.sslEnabled ? 'https' : 'http'}://${site.domain}${!site.sslEnabled && site.httpPort !== 80 ? `:${site.httpPort}` : ''}`,
          ),
      })),
    ];
    return nav;
  }, [services, statusData?.sites]);

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[var(--color-background)] text-[var(--color-foreground)] md:flex-row">
      <EnvSidebar
        section={section}
        services={services}
        sitesCount={statusData?.sites.length ?? 0}
        appVersion={appVersion}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onSelectSection={setSection}
        onSelectModule={handleSelectModule}
        onOpenDbClient={() => openUrlSafely(`${window.location.origin}/`)}
        onBack={onBack}
        onStopAll={() => void api.stopAllEnvServices().then(() => loadAll(false))}
        onOpenCommandPalette={() => setPaletteOpen(true)}
      />

      <main className="min-w-0 flex-1 overflow-y-auto p-4 md:p-5">
        <div className="mx-auto max-w-5xl space-y-4">
          {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

          {notice && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--color-accent)]/50 bg-[var(--color-accent)]/10 px-4 py-2.5 text-xs text-[var(--color-foreground)]">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-accent)]" />
                {notice}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="font-medium underline"
              >
                Tutup
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center text-sm text-[var(--color-muted-foreground)]">
              Memuat katalog versi dan memeriksa layanan lokal...
            </div>
          ) : currentSvc && currentManifestMod ? (
            <EnvModuleDetailPanel
              service={currentSvc}
              manifestModule={currentManifestMod}
              catalog={catalog}
              downloads={statusData?.downloads ?? []}
              settings={statusData?.settings}
              moduleTab={moduleTab}
              busyModule={busyModule}
              refreshingCatalog={refreshingCatalog}
              logText={logText}
              onChangeTab={setModuleTab}
              onStart={(id) => void handleStart(id)}
              onStop={(id) => void handleStop(id)}
              onReloadService={handleReloadService}
              onConnectDb={(id) => void handleConnectDb(id)}
              onOpenPhpMyAdmin={(eng, p) => void handleOpenPhpMyAdmin(eng, p)}
              openingPhpMyAdmin={openingPhpMyAdmin}
              onInstallVersion={(id, ver) => void handleInstallVersion(id, ver)}
              onRefreshCatalog={() => {
                setRefreshingCatalog(true);
                void loadAll(true).finally(() => setRefreshingCatalog(false));
              }}
              onReloadLogs={(id) => void loadLogs(id)}
              onOpenRegisterModal={setRegisterModalModule}
              onOpenMigrationModal={setMigrationEngine}
              onChanged={() => loadAll(false)}
              onNotice={setNotice}
              onError={reportError}
            />
          ) : section === 'sites' ? (
            <EnvSitesPanel
              sites={statusData?.sites ?? []}
              sslStatus={statusData?.sslStatus}
              onChanged={() => loadAll(false)}
              onNotice={setNotice}
              onError={reportError}
            />
          ) : section === 'settings' ? (
            <EnvSettingsPanel
              settings={statusData?.settings}
              activeBinDir={statusData?.activeBinDir}
              services={services}
              onChanged={() => loadAll(false)}
              onNotice={setNotice}
              onError={reportError}
            />
          ) : (
            <EnvOverviewPanel
              statusData={statusData}
              catalog={catalog}
              services={services}
              sslStatus={statusData?.sslStatus}
              stackPresets={statusData?.stackPresets ?? []}
              busyStackId={busyStackId}
              onStartService={(id) => void handleStart(id)}
              onStopService={(id) => void handleStop(id)}
              onSelectModule={handleSelectModule}
              onOpenVersions={(id) => {
                setSection(id);
                setModuleTab('versions');
              }}
              onStartPreset={(preset) => void handleStartPreset(preset)}
              onNavigateSection={setSection}
            />
          )}
        </div>
      </main>

      <EnvPortConflictModal
        conflictModal={conflictModal}
        onClose={() => setConflictModal(null)}
        onResolve={(moduleId, resolution) => void handleStart(moduleId, resolution)}
      />

      <EnvRegisterBinaryModal
        moduleId={registerModalModule}
        onClose={() => setRegisterModalModule(null)}
        onRegistered={async (msg) => {
          setNotice(msg);
          await loadAll(false);
        }}
        onError={reportError}
      />

      <EnvDbMigrationModal
        openEngine={migrationEngine}
        service={migrationSvc}
        onClose={() => setMigrationEngine(null)}
        onCompleted={async (msg) => {
          setNotice(msg);
          await loadAll(false);
        }}
        onError={reportError}
      />

      <EnvStartupUpdateModal
        open={startupPopupOpen}
        updateInfo={appUpdate}
        downloading={downloadingAppUpdate}
        downloadPct={appDownloadPct}
        downloadedInstaller={downloadedInstaller}
        onClose={() => setStartupPopupOpen(false)}
        onDownload={() => void handleDownloadAppUpdate()}
        onInstall={() => void handleInstallAppUpdate()}
      />

      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={paletteItems}
        placeholder="Cari modul (nginx, php, redis...), host .test, atau pengaturan..."
      />
    </div>
  );
}
