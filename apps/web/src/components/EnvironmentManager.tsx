import type { FriendlyError, PublicConnection } from '@simpledb/core';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  type EnvCatalogResponse,
  type EnvPortConflictInfo,
  type EnvPortPriorityPolicy,
  type EnvStackModuleId,
  type EnvStatusResponse,
} from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface DesktopReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  kind: 'setup' | 'portable' | 'checksums' | 'other';
}

interface DesktopUpdateInfo {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion?: string;
  tagName?: string;
  releaseUrl: string;
  releaseNotes?: string;
  publishedAt?: string;
  recommendedAsset?: DesktopReleaseAssetInfo;
  alternateAsset?: DesktopReleaseAssetInfo;
  checkedAt: string;
  error?: string;
}

interface DesktopDownloadUpdateInfo {
  ok: boolean;
  filePath?: string;
  fileName?: string;
  size?: number;
  sha256?: string;
  sha256Verified: boolean;
  error?: string;
}

declare global {
  interface Window {
    bentoDesktop?: {
      isDesktopApp: boolean;
      platform: string;
      getAppVersion?: () => Promise<string>;
      pickFolder: () => Promise<string | null>;
      openExternal: (url: string) => Promise<boolean>;
      quitAndStopAll: () => Promise<void>;
      checkForUpdates?: () => Promise<DesktopUpdateInfo>;
      getUpdateStatus?: () => Promise<DesktopUpdateInfo | null>;
      downloadUpdate?: (kind?: 'setup' | 'portable') => Promise<DesktopDownloadUpdateInfo>;
      installDownloadedUpdate?: (filePath: string) => Promise<boolean>;
      onUpdateStatus?: (cb: (status: DesktopUpdateInfo) => void) => () => void;
      onUpdateDownloadProgress?: (
        cb: (progress: { percent: number; downloadedBytes: number; totalBytes: number }) => void,
      ) => () => void;
    };
  }
}

interface EnvironmentManagerProps {
  onBack?: () => void;
  onConnectSynced?: (connection: PublicConnection) => void;
}

type SidebarSection = 'overview' | 'sites' | 'settings' | EnvStackModuleId;
type ModuleDetailTab = 'service' | 'versions' | 'config' | 'logs';

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function EnvironmentManager({ onBack, onConnectSynced }: EnvironmentManagerProps) {
  const [section, setSection] = useState<SidebarSection>('mysql');
  const [moduleTab, setModuleTab] = useState<ModuleDetailTab>('versions');
  const [versionFilter, setVersionFilter] = useState<'all' | 'installed' | 'available'>('all');

  const [statusData, setStatusData] = useState<EnvStatusResponse | null>(null);
  const [catalog, setCatalog] = useState<EnvCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [busyModule, setBusyModule] = useState<EnvStackModuleId | null>(null);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Port conflict resolution modal
  const [conflictModal, setConflictModal] = useState<{
    moduleId: EnvStackModuleId;
    conflict: EnvPortConflictInfo;
  } | null>(null);

  // Register local folder modal
  const [registerModalModule, setRegisterModalModule] = useState<EnvStackModuleId | null>(null);
  const [registerVersion, setRegisterVersion] = useState('');
  const [registerDir, setRegisterDir] = useState('');

  // Settings local input
  const [manifestUrlInput, setManifestUrlInput] = useState('');
  const [customPortInput, setCustomPortInput] = useState('');

  // Sites (VHost .test) state
  const [siteDomain, setSiteDomain] = useState('');
  const [siteRoot, setSiteRoot] = useState('');
  const [siteServer, setSiteServer] = useState<'nginx' | 'apache'>('nginx');
  const [siteTarget, setSiteTarget] = useState<'php' | 'static' | 'node_proxy'>('php');
  const [siteHttpPort, setSiteHttpPort] = useState(80);
  const [siteProxyPort, setSiteProxyPort] = useState(3000);
  const [siteUseHosts, setSiteUseHosts] = useState(true);

  // Logs viewer state
  const [logText, setLogText] = useState('');

  // Desktop app update state
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [appUpdate, setAppUpdate] = useState<DesktopUpdateInfo | null>(null);
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false);
  const [downloadingAppUpdate, setDownloadingAppUpdate] = useState(false);
  const [appDownloadPct, setAppDownloadPct] = useState(0);
  const [downloadedInstaller, setDownloadedInstaller] = useState<DesktopDownloadUpdateInfo | null>(
    null,
  );
  const [appUpdateDismissed, setAppUpdateDismissed] = useState(false);

  const isModuleSection =
    section !== 'overview' && section !== 'sites' && section !== 'settings';
  const activeModuleId: EnvStackModuleId | null = isModuleSection ? section : null;

  const loadAll = useCallback(async (forceCatalogRefresh = false) => {
    try {
      const [st, cat] = await Promise.all([
        api.getEnvStatus(),
        api.getEnvCatalog(forceCatalogRefresh),
      ]);
      setStatusData(st);
      setCatalog(cat);
      setManifestUrlInput((prev) => prev || st.settings.manifestUrl || '');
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
        if (info) setAppUpdate(info);
      })
      .catch(() => {});

    const unsubStatus = bridge.onUpdateStatus?.((info) => {
      setAppUpdate(info);
      if (info.status === 'update-available') {
        setAppUpdateDismissed(false);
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

  const handleCheckAppUpdate = async () => {
    if (!window.bentoDesktop?.checkForUpdates) return;
    setCheckingAppUpdate(true);
    setError(null);
    try {
      const info = await window.bentoDesktop.checkForUpdates();
      setAppUpdate(info);
      setAppUpdateDismissed(false);
      if (info.status === 'up-to-date') {
        setNotice(`BentoEnv sudah versi terbaru (v${info.currentVersion}).`);
      } else if (info.status === 'error') {
        setError(info.error ?? 'Gagal memeriksa update aplikasi.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memeriksa update aplikasi.');
    } finally {
      setCheckingAppUpdate(false);
    }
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

  // Poll live download progress & completion automatically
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

  const loadLogs = useCallback(async (modId: EnvStackModuleId) => {
    try {
      const res = await api.getEnvServiceLogs(modId);
      setLogText(res.logs || '(Belum ada catatan log untuk service ini)');
    } catch {
      setLogText('(Gagal memuat log)');
    }
  }, []);

  useEffect(() => {
    if (activeModuleId && moduleTab === 'logs') {
      void loadLogs(activeModuleId);
    }
  }, [activeModuleId, moduleTab, loadLogs]);

  // Sync port field when switching module
  useEffect(() => {
    if (!activeModuleId || !statusData) return;
    const svc = statusData.services.find((s) => s.moduleId === activeModuleId);
    const configured =
      statusData.settings.customPorts[activeModuleId] ?? svc?.defaultPort ?? undefined;
    setCustomPortInput(configured ? String(configured) : '');
    // Jika sudah ada versi terpasang, tampilkan Service secara default; kalau belum, langsung tab Versi agar 1-klik unduh
    if (svc && svc.installedVersions.length > 0 && moduleTab === 'logs') {
      void loadLogs(activeModuleId);
    }
  }, [activeModuleId, statusData?.services.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectModule = (modId: EnvStackModuleId) => {
    setSection(modId);
    const svc = statusData?.services.find((s) => s.moduleId === modId);
    setModuleTab(svc && svc.installedVersions.length > 0 ? 'service' : 'versions');
  };

  const handleStart = async (
    moduleId: EnvStackModuleId,
    resolution?: 'takeover' | 'shift',
  ) => {
    setBusyModule(moduleId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.startEnvService(moduleId, resolution ? { resolution } : undefined);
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

  const openDbClientInBrowser = async (autoConnId?: string) => {
    const base = window.location.origin;
    const targetUrl = autoConnId
      ? `${base}/?autoConnId=${encodeURIComponent(autoConnId)}`
      : `${base}/`;
    if (window.bentoDesktop?.openExternal) {
      await window.bentoDesktop.openExternal(targetUrl);
      return;
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const handleConnectDb = async (moduleId: EnvStackModuleId) => {
    const svc = statusData?.services.find((s) => s.moduleId === moduleId);
    if (!svc || !svc.port) return;
    try {
      const engine = moduleId === 'postgres' ? ('postgres' as const) : ('mysql' as const);
      const saved = await api.saveConnection({
        name: `BentoEnv ${svc.name} (${svc.activeVersion || 'aktif'})`,
        engine,
        host: '127.0.0.1',
        port: svc.port,
        user: engine === 'postgres' ? 'postgres' : 'root',
        password: '',
      });
      if (window.bentoDesktop?.isDesktopApp || !onConnectSynced) {
        await openDbClientInBrowser(saved.connection.id);
        return;
      }
      await api.connect(saved.connection.id);
      onConnectSynced(saved.connection);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal terhubung ke database.',
      );
    }
  };

  const handleInstallVersion = async (moduleId: EnvStackModuleId, version: string) => {
    setError(null);
    setNotice(`Mengunduh ${moduleId} v${version}...`);
    try {
      await api.installEnvModule(moduleId, version);
      await loadAll(false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    }
  };

  const handlePickFolder = async (setter: (dir: string) => void) => {
    if (!window.bentoDesktop?.pickFolder) return;
    const picked = await window.bentoDesktop.pickFolder();
    if (picked) setter(picked);
  };

  const handleRegisterBinary = async (e: FormEvent) => {
    e.preventDefault();
    if (!registerModalModule) return;
    setError(null);
    try {
      await api.registerEnvModule(
        registerModalModule,
        registerVersion.trim() || 'custom',
        registerDir.trim(),
      );
      setRegisterModalModule(null);
      setRegisterVersion('');
      setRegisterDir('');
      setNotice('Binary lokal berhasil didaftarkan.');
      await loadAll(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mendaftarkan binary.',
      );
    }
  };

  const handleSaveSite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.saveEnvSite({
        domain: siteDomain.trim(),
        documentRoot: siteRoot.trim(),
        serverType: siteServer,
        targetType: siteTarget,
        httpPort: Number(siteHttpPort),
        proxyPort: siteTarget === 'node_proxy' ? Number(siteProxyPort) : undefined,
        useHostsFile: siteUseHosts,
        sslEnabled: false,
      });
      setSiteDomain('');
      setSiteRoot('');
      setNotice('Virtual Host berhasil dibuat.');
      await loadAll(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menyimpan Virtual Host.',
      );
    }
  };

  const services = statusData?.services ?? [];
  const settings = statusData?.settings;
  const currentSvc = activeModuleId
    ? services.find((s) => s.moduleId === activeModuleId) ?? null
    : null;
  const currentManifestMod = activeModuleId
    ? catalog?.manifest.modules.find((m) => m.id === activeModuleId) ?? null
    : null;

  const dbServices = services.filter((s) => s.category === 'database');
  const webServices = services.filter((s) => s.category === 'webserver');
  const runtimeServices = services.filter((s) => s.category === 'runtime');

  const renderSidebarModuleButton = (svc: (typeof services)[number]) => {
    const active = section === svc.moduleId;
    return (
      <button
        key={svc.moduleId}
        type="button"
        onClick={() => handleSelectModule(svc.moduleId)}
        className={`flex min-h-[36px] w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs ${
          active
            ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
            : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              svc.running
                ? 'bg-[var(--color-accent)]'
                : svc.installedVersions.length > 0
                  ? 'bg-[#64748B]'
                  : 'bg-[#334155]'
            }`}
          />
          <span className="truncate">{svc.name}</span>
        </span>
        <span className="ml-1 shrink-0 font-mono text-[10px] text-[var(--color-muted-foreground)]">
          {svc.running && svc.port
            ? `:${svc.port}`
            : svc.activeVersion
              ? svc.activeVersion.replace(/^system-/, 'sys ')
              : '—'}
        </span>
      </button>
    );
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--color-background)] text-[var(--color-foreground)]">
      {/* FlyEnv-style Left Sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-card)]">
        <div className="border-b border-[var(--color-border)] px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <img
                src="/favicon.svg"
                alt="BentoEnv"
                className="h-7 w-7 rounded shadow-sm"
              />
              <div>
                <p className="text-sm font-bold leading-tight text-[var(--color-foreground)]">
                  BentoEnv
                </p>
                <p className="text-[10px] text-[var(--color-muted-foreground)]">
                  Environment Manager
                </p>
              </div>
            </div>
          </div>

          {window.bentoDesktop?.isDesktopApp || !onBack ? (
            <button
              type="button"
              onClick={() => void openDbClientInBrowser()}
              className="mt-3 flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Buka DB Client (Browser)
            </button>
          ) : (
            <button
              type="button"
              onClick={onBack}
              className="mt-3 flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)]"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Buka Database Client
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-2.5 text-xs" aria-label="Menu FlyEnv BentoEnv">
          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
              Workspace
            </p>
            <button
              type="button"
              onClick={() => setSection('overview')}
              className={`flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 text-left ${
                section === 'overview'
                  ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Overview Semua Module
            </button>
            <button
              type="button"
              onClick={() => setSection('sites')}
              className={`flex min-h-[36px] w-full items-center justify-between rounded-md px-2.5 text-left ${
                section === 'sites'
                  ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
              }`}
            >
              <span className="flex items-center gap-2">
                <Globe className="h-3.5 w-3.5" />
                Host / Sites (.test)
              </span>
              <span className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                {statusData?.sites.length ?? 0}
              </span>
            </button>
          </div>

          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
              Database
            </p>
            {dbServices.map(renderSidebarModuleButton)}
          </div>

          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
              Web Server
            </p>
            {webServices.map(renderSidebarModuleButton)}
          </div>

          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
              Runtime &amp; Bahasa
            </p>
            {runtimeServices.map(renderSidebarModuleButton)}
          </div>

          <div className="space-y-1">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
              Sistem
            </p>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className={`flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 text-left ${
                section === 'settings'
                  ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Port, PATH &amp; Katalog
            </button>
          </div>
        </nav>

        <div className="space-y-2 border-t border-[var(--color-border)] p-2.5 text-xs">
          <button
            type="button"
            disabled={refreshingCatalog}
            onClick={() => {
              setRefreshingCatalog(true);
              setNotice('Menyinkronkan katalog versi terbaru dari rilis resmi...');
              void loadAll(true).finally(() => setRefreshingCatalog(false));
            }}
            className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 font-medium hover:bg-[var(--color-muted)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingCatalog ? 'animate-spin' : ''}`} />
            {refreshingCatalog ? 'Menyinkronkan...' : 'Cek Update Versi'}
          </button>
          {window.bentoDesktop?.checkForUpdates && (
            <button
              type="button"
              disabled={checkingAppUpdate}
              onClick={() => void handleCheckAppUpdate()}
              className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 font-medium hover:bg-[var(--color-muted)] disabled:opacity-50"
            >
              <Download className={`h-3.5 w-3.5 ${checkingAppUpdate ? 'animate-pulse' : ''}`} />
              {checkingAppUpdate
                ? 'Memeriksa...'
                : `Cek Update App${appVersion ? ` (v${appVersion})` : ''}`}
            </button>
          )}
          <button
            type="button"
            onClick={() => void api.stopAllEnvServices().then(() => loadAll(false))}
            className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded border border-[var(--color-destructive)]/60 px-2.5 font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
          >
            <Square className="h-3.5 w-3.5" />
            Hentikan Semua Service
          </button>
        </div>
      </aside>

      {/* Main FlyEnv Detail Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-5xl space-y-4">
            {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

            {notice && (
              <div className="flex items-center justify-between rounded-md border border-[var(--color-accent)]/50 bg-[var(--color-accent)]/10 px-4 py-2.5 text-xs text-[var(--color-foreground)]">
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

            {appUpdate?.status === 'update-available' && !appUpdateDismissed && (
              <div className="rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/10 px-4 py-3 text-xs text-[var(--color-foreground)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      Update BentoEnv v{appUpdate.latestVersion} tersedia (terpasang v
                      {appUpdate.currentVersion})
                    </p>
                    {downloadedInstaller?.ok && downloadedInstaller.filePath ? (
                      <p className="text-[11px] text-[var(--color-muted-foreground)]">
                        Siap dipasang:{' '}
                        <span className="font-mono">{downloadedInstaller.fileName}</span> (
                        {downloadedInstaller.sha256Verified
                          ? 'SHA-256 terverifikasi'
                          : 'Ukuran terverifikasi'}
                        )
                      </p>
                    ) : downloadingAppUpdate ? (
                      <p className="text-[11px] text-[var(--color-muted-foreground)]">
                        Mengunduh installer dari GitHub Releases... {appDownloadPct}%
                      </p>
                    ) : (
                      <p className="text-[11px] text-[var(--color-muted-foreground)]">
                        {appUpdate.recommendedAsset
                          ? `${appUpdate.recommendedAsset.name} (${formatBytes(appUpdate.recommendedAsset.size)})`
                          : 'Buka halaman GitHub Releases untuk mengunduh versi terbaru.'}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {downloadedInstaller?.ok && downloadedInstaller.filePath ? (
                      <button
                        type="button"
                        onClick={() => void handleInstallAppUpdate()}
                        className="rounded bg-[var(--color-accent)] px-3 py-1.5 font-semibold text-[var(--color-on-accent)] hover:opacity-90"
                      >
                        Hentikan Service &amp; Jalankan Installer
                      </button>
                    ) : (
                      appUpdate.recommendedAsset && (
                        <button
                          type="button"
                          disabled={downloadingAppUpdate}
                          onClick={() => void handleDownloadAppUpdate()}
                          className="rounded bg-[var(--color-accent)] px-3 py-1.5 font-semibold text-[var(--color-on-accent)] hover:opacity-90 disabled:opacity-50"
                        >
                          {downloadingAppUpdate ? `Mengunduh ${appDownloadPct}%` : 'Unduh Update'}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (window.bentoDesktop?.openExternal) {
                          void window.bentoDesktop.openExternal(appUpdate.releaseUrl);
                        } else {
                          window.open(appUpdate.releaseUrl, '_blank', 'noopener,noreferrer');
                        }
                      }}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-medium hover:bg-[var(--color-muted)]"
                    >
                      Lihat Rilis
                    </button>
                    <button
                      type="button"
                      onClick={() => setAppUpdateDismissed(true)}
                      className="px-1.5 py-1 text-[var(--color-muted-foreground)] underline hover:text-[var(--color-foreground)]"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
                {downloadingAppUpdate && (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-[var(--color-muted)]">
                    <div
                      className="h-full bg-[#38BDF8] transition-all"
                      style={{ width: `${appDownloadPct}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {loading ? (
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center text-sm text-[var(--color-muted-foreground)]">
                Memuat katalog versi dan memeriksa port Windows...
              </div>
            ) : currentSvc && currentManifestMod ? (
              /* ==================== MODULE DETAIL VIEW (FlyEnv Style) ==================== */
              (() => {
                const modDownloads = (statusData?.downloads ?? []).filter(
                  (d) => d.moduleId === currentSvc.moduleId,
                );
                const installedMap = new Map(
                  currentSvc.installedVersions.map((v) => [v.version, v]),
                );
                const availableVersions = currentManifestMod.versions;
                const filteredManifestVersions = availableVersions.filter((v) => {
                  const has = installedMap.has(v.version);
                  if (versionFilter === 'installed') return has;
                  if (versionFilter === 'available') return !has;
                  return true;
                });
                const isDb = currentSvc.category === 'database';

                return (
                  <div className="space-y-4">
                    {/* Top Module Banner */}
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h1 className="text-lg font-bold text-[var(--color-foreground)]">
                            {currentSvc.name}
                          </h1>
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                              currentSvc.running
                                ? 'bg-[#22C55E]/15 text-[var(--color-accent)]'
                                : 'bg-[var(--color-muted)] text-[var(--color-muted-foreground)]'
                            }`}
                          >
                            {currentSvc.running
                              ? `Berjalan :${currentSvc.port}${currentSvc.portMode === 'shifted' ? ' (Shift)' : ''}`
                              : currentSvc.isServiceDaemon
                                ? 'Berhenti'
                                : 'Runtime CLI'}
                          </span>
                          {currentSvc.activeVersion && (
                            <span className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-0.5 font-mono text-[11px]">
                              v{currentSvc.activeVersion}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
                          {currentManifestMod.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {currentSvc.isServiceDaemon &&
                          (currentSvc.running ? (
                            <button
                              type="button"
                              disabled={busyModule === currentSvc.moduleId}
                              onClick={() => void handleStop(currentSvc.moduleId)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-destructive)] px-3.5 text-xs font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                            >
                              <Square className="h-3.5 w-3.5" />
                              Stop Service
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={
                                busyModule === currentSvc.moduleId ||
                                currentSvc.installedVersions.length === 0
                              }
                              onClick={() => void handleStart(currentSvc.moduleId)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
                            >
                              <Play className="h-3.5 w-3.5" />
                              {busyModule === currentSvc.moduleId ? 'Memulai...' : 'Start Service'}
                            </button>
                          ))}

                        {isDb && currentSvc.running && (
                          <button
                            type="button"
                            onClick={() => void handleConnectDb(currentSvc.moduleId)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)]/10"
                          >
                            <Database className="h-3.5 w-3.5" />
                            {window.bentoDesktop?.isDesktopApp
                              ? 'Buka DB di Browser'
                              : 'Buka di DB Client'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* FlyEnv Sub-Tabs */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-2">
                      <nav className="flex flex-wrap gap-1">
                        {(
                          [
                            { id: 'service', label: 'Service', icon: Cpu },
                            {
                              id: 'versions',
                              label: `Versi (${availableVersions.length})`,
                              icon: Download,
                            },
                            { id: 'config', label: 'Konfigurasi & Port', icon: Settings },
                            ...(currentSvc.isServiceDaemon
                              ? [{ id: 'logs', label: 'Log', icon: Terminal } as const]
                              : []),
                          ] as const
                        ).map(({ id, label, icon: Icon }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setModuleTab(id)}
                            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium ${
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
                        onClick={() => {
                          setRegisterModalModule(currentSvc.moduleId);
                          setRegisterVersion('');
                          setRegisterDir('');
                        }}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[var(--color-border)] px-2.5 text-xs hover:bg-[var(--color-muted)]"
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                        + Daftarkan Folder Lokal
                      </button>
                    </div>

                    {/* Sub-Tab Content */}
                    {moduleTab === 'versions' ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-card)] p-0.5">
                            {(
                              [
                                { id: 'all', label: `Semua (${availableVersions.length})` },
                                {
                                  id: 'installed',
                                  label: `Terpasang (${currentSvc.installedVersions.length})`,
                                },
                                {
                                  id: 'available',
                                  label: `Belum Terpasang (${availableVersions.filter((v) => !installedMap.has(v.version)).length})`,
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

                          <div className="flex items-center gap-2 text-[11px] text-[var(--color-muted-foreground)]">
                            <span>
                              Update katalog:{' '}
                              {catalog?.manifest.updatedAt
                                ? new Date(catalog.manifest.updatedAt).toLocaleString('id-ID')
                                : '-'}
                            </span>
                            <button
                              type="button"
                              disabled={refreshingCatalog}
                              onClick={() => {
                                setRefreshingCatalog(true);
                                void loadAll(true).finally(() => setRefreshingCatalog(false));
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${refreshingCatalog ? 'animate-spin' : ''}`}
                              />
                              Refresh
                            </button>
                          </div>
                        </div>

                        {/* Locally Installed / System Detected Versions not listed in manifest */}
                        {currentSvc.installedVersions.filter(
                          (iv) => !availableVersions.some((av) => av.version === iv.version),
                        ).length > 0 && (
                          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
                            <p className="mb-2 font-semibold text-[var(--color-foreground)]">
                              Terdeteksi di Sistem / Folder Lokal
                            </p>
                            <div className="space-y-1.5">
                              {currentSvc.installedVersions
                                .filter((iv) => !availableVersions.some((av) => av.version === iv.version))
                                .map((iv) => {
                                  const isActive = currentSvc.activeVersion === iv.version;
                                  return (
                                    <div
                                      key={`${iv.version}-${iv.installDir}`}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
                                    >
                                      <div>
                                        <span className="font-mono font-semibold">{iv.version}</span>
                                        <span className="ml-2 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                                          {iv.installDir}
                                        </span>
                                      </div>
                                      {isActive ? (
                                        <span className="rounded bg-[var(--color-accent)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--color-accent)]">
                                          Aktif
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void api
                                              .activateEnvModule(currentSvc.moduleId, iv.version)
                                              .then(() => loadAll(false))
                                          }
                                          className="rounded border border-[var(--color-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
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

                        {/* Official Multi-Version Download Table (FlyEnv Style) */}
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
                              {filteredManifestVersions.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={5}
                                    className="px-4 py-6 text-center text-[var(--color-muted-foreground)]"
                                  >
                                    Tidak ada versi pada filter ini. Klik{' '}
                                    <strong>Refresh</strong> untuk menyinkronkan rilis terbaru.
                                  </td>
                                </tr>
                              ) : (
                                filteredManifestVersions.map((ver, idx) => {
                                  const isInstalled = installedMap.has(ver.version);
                                  const isActive = currentSvc.activeVersion === ver.version;
                                  const activeJob = modDownloads
                                    .filter((d) => d.version === ver.version)
                                    .slice(-1)[0];
                                  const isBusyJob =
                                    activeJob &&
                                    (activeJob.status === 'downloading' ||
                                      activeJob.status === 'verifying' ||
                                      activeJob.status === 'extracting');

                                  const integrityText = ver.sha256
                                    ? `SHA256 (${ver.sha256.slice(0, 8)}…)`
                                    : ver.md5
                                      ? `MD5 (${ver.md5.slice(0, 8)}…)`
                                      : ver.sizeBytes
                                        ? `HTTPS (${formatBytes(ver.sizeBytes)})`
                                        : 'HTTPS';

                                  return (
                                    <tr
                                      key={ver.version}
                                      className="border-b border-[var(--color-border)]/60 last:border-b-0 hover:bg-[var(--color-muted)]/30"
                                    >
                                      <td className="px-4 py-2.5 font-mono font-semibold text-[var(--color-foreground)]">
                                        {ver.version}
                                        {idx === 0 && (
                                          <span className="ml-2 rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-sans text-[10px]">
                                            Terbaru
                                          </span>
                                        )}
                                        {ver.isLts && (
                                          <span className="ml-1.5 rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 font-sans text-[10px] text-[var(--color-accent)]">
                                            LTS
                                          </span>
                                        )}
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
                                              <span className="font-mono">
                                                {activeJob.percent ?? 0}%
                                              </span>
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
                                          <span className="font-semibold text-[var(--color-accent)]">
                                            Aktif
                                          </span>
                                        ) : isInstalled ? (
                                          <span>Terpasang</span>
                                        ) : (
                                          <span className="text-[var(--color-muted-foreground)]">
                                            Tersedia
                                          </span>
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
                                                      .activateEnvModule(
                                                        currentSvc.moduleId,
                                                        ver.version,
                                                      )
                                                      .then(() => loadAll(false))
                                                  }
                                                  className="rounded border border-[var(--color-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                                                >
                                                  Aktifkan
                                                </button>
                                              )}
                                              <button
                                                type="button"
                                                disabled={currentSvc.running && isActive}
                                                onClick={() =>
                                                  void api
                                                    .uninstallEnvModule(
                                                      currentSvc.moduleId,
                                                      ver.version,
                                                    )
                                                    .then(() => loadAll(false))
                                                }
                                                aria-label={`Hapus ${currentSvc.name} ${ver.version}`}
                                                className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-xs text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)] disabled:opacity-30"
                                              >
                                                <Trash2 className="h-3.5 w-3.5" />
                                                Hapus
                                              </button>
                                            </>
                                          ) : (
                                            <button
                                              type="button"
                                              disabled={Boolean(isBusyJob)}
                                              onClick={() =>
                                                void handleInstallVersion(
                                                  currentSvc.moduleId,
                                                  ver.version,
                                                )
                                              }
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
                        {currentSvc.installedVersions.length === 0 ? (
                          <div className="rounded border border-dashed border-[var(--color-border)] p-6 text-center">
                            <p className="font-semibold text-[var(--color-foreground)]">
                              Belum ada versi {currentSvc.name} yang terpasang
                            </p>
                            <p className="mt-1 text-[var(--color-muted-foreground)]">
                              Klik tab <strong>Versi</strong> di atas lalu klik tombol{' '}
                              <strong>Unduh</strong> pada versi yang diinginkan untuk instalasi otomatis satu klik.
                            </p>
                            <button
                              type="button"
                              onClick={() => setModuleTab('versions')}
                              className="mt-3 inline-flex items-center gap-1.5 rounded bg-[var(--color-accent)] px-3.5 py-2 font-semibold text-[var(--color-on-accent)]"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Pilih &amp; Unduh Versi
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-[var(--color-muted-foreground)]">
                                  Versi Aktif
                                </label>
                                <select
                                  disabled={currentSvc.running}
                                  value={currentSvc.activeVersion ?? ''}
                                  onChange={(e) =>
                                    void api
                                      .activateEnvModule(currentSvc.moduleId, e.target.value)
                                      .then(() => loadAll(false))
                                  }
                                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono disabled:opacity-50"
                                >
                                  {currentSvc.installedVersions.map((v) => (
                                    <option key={`${v.version}-${v.installDir}`} value={v.version}>
                                      {v.version}
                                      {v.isExternalDetected ? ' (Sistem)' : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="mb-1 block text-[var(--color-muted-foreground)]">
                                  PID &amp; Port
                                </label>
                                <div className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono">
                                  {currentSvc.running
                                    ? `PID ${currentSvc.pid} • Port :${currentSvc.port} (${currentSvc.portMode === 'shifted' ? 'Auto-Shift' : 'Utama'})`
                                    : `Tidak berjalan (Port target :${currentSvc.defaultPort ?? '—'})`}
                                </div>
                              </div>
                            </div>

                            <div className="space-y-1.5 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-[11px]">
                              <p>
                                <span className="text-[var(--color-muted-foreground)]">
                                  Executable:{' '}
                                </span>
                                {currentSvc.executablePath || '—'}
                              </p>
                              {currentSvc.dataDir && (
                                <p>
                                  <span className="text-[var(--color-muted-foreground)]">
                                    DataDir terisolasi:{' '}
                                  </span>
                                  {currentSvc.dataDir}
                                </p>
                              )}
                            </div>

                            {currentSvc.lastError && (
                              <p className="rounded border border-[var(--color-destructive)]/40 bg-[#EF4444]/10 p-2.5 text-[var(--color-destructive)]">
                                {currentSvc.lastError}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    ) : moduleTab === 'config' ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const portNum = Number(customPortInput);
                          if (!portNum) return;
                          void api
                            .updateEnvSettings({
                              customPorts: {
                                ...settings?.customPorts,
                                [currentSvc.moduleId]: portNum,
                              },
                            })
                            .then(() => {
                              setNotice(`Port default ${currentSvc.name} disimpan ke :${portNum}.`);
                              return loadAll(false);
                            });
                        }}
                        className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
                      >
                        {currentSvc.isServiceDaemon ? (
                          <div className="flex flex-wrap items-end gap-3">
                            <div>
                              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                                Port Target {currentSvc.name}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={65535}
                                value={customPortInput}
                                onChange={(e) => setCustomPortInput(e.target.value)}
                                className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
                              />
                            </div>
                            <button
                              type="submit"
                              className="min-h-[34px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
                            >
                              Simpan Port
                            </button>
                          </div>
                        ) : (
                          <p className="text-[var(--color-muted-foreground)]">
                            {currentSvc.name} bekerja sebagai CLI runtime yang otomatis disinkronkan melalui shim di{' '}
                            <code className="font-mono">{statusData?.activeBinDir}</code>.
                          </p>
                        )}
                      </form>
                    ) : (
                      <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">Log Proses {currentSvc.name}</span>
                          <button
                            type="button"
                            onClick={() => void loadLogs(currentSvc.moduleId)}
                            className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 hover:bg-[var(--color-muted)]"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Muat Ulang
                          </button>
                        </div>
                        <pre className="max-h-[55vh] overflow-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs">
                          {logText}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : section === 'sites' ? (
              /* ==================== HOST / SITES (.test) ==================== */
              <div className="space-y-4">
                <div>
                  <h1 className="text-lg font-bold text-[var(--color-foreground)]">
                    Host &amp; Virtual Host (.test)
                  </h1>
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    Kelola domain lokal proyek PHP, static HTML, maupun reverse proxy Node.js ala FlyEnv.
                  </p>
                </div>

                <form
                  onSubmit={(e) => void handleSaveSite(e)}
                  className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
                >
                  <div className="grid gap-3 md:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[var(--color-muted-foreground)]">
                        Domain *
                      </label>
                      <input
                        required
                        value={siteDomain}
                        onChange={(e) => setSiteDomain(e.target.value)}
                        placeholder="mis. toko.test"
                        className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[var(--color-muted-foreground)]">
                        Folder Project *
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          required
                          value={siteRoot}
                          onChange={(e) => setSiteRoot(e.target.value)}
                          placeholder="C:\projects\toko\public"
                          className="flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
                        />
                        {window.bentoDesktop?.pickFolder && (
                          <button
                            type="button"
                            onClick={() => void handlePickFolder(setSiteRoot)}
                            aria-label="Pilih folder project"
                            className="rounded border border-[var(--color-border)] px-2.5 hover:bg-[var(--color-muted)]"
                          >
                            <FolderOpen className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="mb-1 block text-[var(--color-muted-foreground)]">
                          Server
                        </label>
                        <select
                          value={siteServer}
                          onChange={(e) => setSiteServer(e.target.value as 'nginx' | 'apache')}
                          className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2"
                        >
                          <option value="nginx">Nginx</option>
                          <option value="apache">Apache</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[var(--color-muted-foreground)]">
                          Tipe
                        </label>
                        <select
                          value={siteTarget}
                          onChange={(e) =>
                            setSiteTarget(e.target.value as 'php' | 'static' | 'node_proxy')
                          }
                          className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2"
                        >
                          <option value="php">PHP</option>
                          <option value="static">Static</option>
                          <option value="node_proxy">Node Proxy</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[var(--color-muted-foreground)]">
                          {siteTarget === 'node_proxy' ? 'Port App' : 'Port'}
                        </label>
                        <input
                          type="number"
                          value={siteTarget === 'node_proxy' ? siteProxyPort : siteHttpPort}
                          onChange={(e) =>
                            siteTarget === 'node_proxy'
                              ? setSiteProxyPort(Number(e.target.value))
                              : setSiteHttpPort(Number(e.target.value))
                          }
                          className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={siteUseHosts}
                        onChange={(e) => setSiteUseHosts(e.target.checked)}
                      />
                      Tulis otomatis ke file Windows <code className="font-mono">hosts</code> (UAC Admin)
                    </label>
                    <button
                      type="submit"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Host
                    </button>
                  </div>
                </form>

                <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Domain</th>
                        <th className="px-4 py-2.5">Folder</th>
                        <th className="px-4 py-2.5">Server / Tipe</th>
                        <th className="px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statusData?.sites.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-4 py-6 text-center text-[var(--color-muted-foreground)]"
                          >
                            Belum ada host terdaftar.
                          </td>
                        </tr>
                      ) : (
                        statusData?.sites.map((site) => {
                          const url = `http://${site.domain}${site.httpPort !== 80 ? `:${site.httpPort}` : ''}`;
                          return (
                            <tr
                              key={site.id}
                              className="border-b border-[var(--color-border)]/60 last:border-b-0"
                            >
                              <td className="px-4 py-2.5 font-mono font-semibold text-[var(--color-accent)]">
                                {site.domain}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[var(--color-muted-foreground)]">
                                {site.documentRoot}
                              </td>
                              <td className="px-4 py-2.5">
                                {site.serverType.toUpperCase()} / {site.targetType} (:{site.httpPort})
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      window.bentoDesktop?.openExternal
                                        ? void window.bentoDesktop.openExternal(url)
                                        : window.open(url, '_blank', 'noopener,noreferrer')
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    Buka
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void api.deleteEnvSite(site.id).then(() => loadAll(false))
                                    }
                                    className="rounded border border-[var(--color-border)] px-2 py-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                                  >
                                    Hapus
                                  </button>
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
            ) : section === 'settings' ? (
              /* ==================== SETTINGS: PORT, PATH & CATALOG ==================== */
              <div className="space-y-4">
                <h1 className="text-lg font-bold text-[var(--color-foreground)]">
                  Pengaturan Port, PATH &amp; Katalog
                </h1>

                {settings && (
                  <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
                    <div>
                      <label className="mb-1 block font-semibold text-[var(--color-foreground)]">
                        Kebijakan Prioritas Port Utama (80, 443, 3306, 5432)
                      </label>
                      <select
                        value={settings.portPolicy}
                        onChange={(e) =>
                          void api
                            .updateEnvSettings({
                              portPolicy: e.target.value as EnvPortPriorityPolicy,
                            })
                            .then(() => loadAll(false))
                        }
                        className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2"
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
                      <div>
                        <p className="font-semibold">Prioritaskan CLI BentoEnv di Windows User PATH</p>
                        <p className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
                          {statusData?.activeBinDir}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .updateEnvSettings({
                              pathPriorityEnabled: !settings.pathPriorityEnabled,
                            })
                            .then(() => loadAll(false))
                        }
                        className={`min-h-[34px] rounded px-3 font-semibold ${
                          settings.pathPriorityEnabled
                            ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                            : 'border border-[var(--color-border)]'
                        }`}
                      >
                        {settings.pathPriorityEnabled ? 'Aktif di PATH' : 'Aktifkan PATH'}
                      </button>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void api
                          .updateEnvSettings({ manifestUrl: manifestUrlInput.trim() })
                          .then(() => loadAll(true));
                      }}
                      className="flex flex-wrap items-end gap-2 pt-2"
                    >
                      <div className="min-w-[260px] flex-1">
                        <label className="mb-1 block font-semibold">
                          URL Katalog Manifest Kustom (Opsional)
                        </label>
                        <input
                          value={manifestUrlInput}
                          onChange={(e) => setManifestUrlInput(e.target.value)}
                          placeholder="Kosongkan untuk langsung sinkron dari sumber resmi tiap vendor"
                          className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        className="min-h-[34px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
                      >
                        Simpan &amp; Sinkron
                      </button>
                    </form>
                  </div>
                )}
              </div>
            ) : (
              /* ==================== OVERVIEW ==================== */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="text-lg font-bold text-[var(--color-foreground)]">
                      Ringkasan Module &amp; Layanan
                    </h1>
                    <p className="font-mono text-xs text-[var(--color-muted-foreground)]">
                      {statusData?.homeDir}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {services.map((svc) => {
                    const availCount =
                      catalog?.manifest.modules.find((m) => m.id === svc.moduleId)?.versions
                        .length ?? 0;
                    return (
                      <div
                        key={svc.moduleId}
                        className="flex items-center justify-between rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectModule(svc.moduleId)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="font-semibold text-[var(--color-foreground)] hover:underline">
                            {svc.name}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                            {svc.installedVersions.length} terpasang • {availCount} versi di katalog
                          </p>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {svc.isServiceDaemon ? (
                            svc.running ? (
                              <button
                                type="button"
                                onClick={() => void handleStop(svc.moduleId)}
                                className="rounded border border-[var(--color-destructive)] px-2.5 py-1 font-semibold text-[var(--color-destructive)]"
                              >
                                Stop :{svc.port}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={svc.installedVersions.length === 0}
                                onClick={() => void handleStart(svc.moduleId)}
                                className="rounded bg-[var(--color-accent)] px-2.5 py-1 font-semibold text-[var(--color-on-accent)] disabled:opacity-30"
                              >
                                Start
                              </button>
                            )
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setSection(svc.moduleId);
                              setModuleTab('versions');
                            }}
                            className="rounded border border-[var(--color-border)] px-2.5 py-1 hover:bg-[var(--color-muted)]"
                          >
                            Versi
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Port Conflict Resolution Dialog */}
      <Modal
        open={Boolean(conflictModal)}
        title={`Port :${conflictModal?.conflict.port ?? ''} Sedang Dipakai`}
        onClose={() => setConflictModal(null)}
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
                  Pilih ambil alih untuk menghentikan service lama agar BentoEnv memakai port utama, atau gunakan port kosong alternatif.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setConflictModal(null)}
                className="min-h-[36px] rounded border border-[var(--color-border)] px-3"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleStart(conflictModal.moduleId, 'shift')}
                className="min-h-[36px] rounded border border-[var(--color-border)] bg-[var(--color-muted)] px-3 font-semibold text-[var(--color-foreground)]"
              >
                Pakai Port Kosong Alternatif
              </button>
              <button
                type="button"
                onClick={() => void handleStart(conflictModal.moduleId, 'takeover')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded bg-[var(--color-accent)] px-3.5 font-semibold text-[var(--color-on-accent)]"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Ambil Alih Port :{conflictModal.conflict.port}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Register Local Folder Modal */}
      <Modal
        open={Boolean(registerModalModule)}
        title={`Daftarkan Binary Lokal (${registerModalModule ?? ''})`}
        onClose={() => setRegisterModalModule(null)}
      >
        <form onSubmit={(e) => void handleRegisterBinary(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
              Label Versi *
            </label>
            <input
              required
              value={registerVersion}
              onChange={(e) => setRegisterVersion(e.target.value)}
              placeholder="mis. 8.4.3 atau xampp-8.2"
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
              Folder Instalasi Module *
            </label>
            <div className="flex gap-1.5">
              <input
                required
                value={registerDir}
                onChange={(e) => setRegisterDir(e.target.value)}
                placeholder="mis. C:\xampp\mysql"
                className="flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
              {window.bentoDesktop?.pickFolder && (
                <button
                  type="button"
                  onClick={() => void handlePickFolder(setRegisterDir)}
                  className="rounded border border-[var(--color-border)] px-2.5 hover:bg-[var(--color-muted)]"
                >
                  <FolderOpen className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRegisterModalModule(null)}
              className="min-h-[36px] rounded border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[36px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              Simpan Binary
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
