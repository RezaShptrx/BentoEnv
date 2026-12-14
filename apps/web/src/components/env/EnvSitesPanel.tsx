import { Code2, ExternalLink, FolderOpen, Lock, Plus, ShieldCheck, Terminal } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type EnvSslCaStatus, type EnvVHostSiteConfig } from '../../api.js';
import { openUrlSafely } from './types.js';

interface EnvSitesPanelProps {
  sites: EnvVHostSiteConfig[];
  sslStatus?: EnvSslCaStatus;
  onChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: unknown) => void;
}

export function EnvSitesPanel({
  sites,
  sslStatus,
  onChanged,
  onNotice,
  onError,
}: EnvSitesPanelProps) {
  const [domain, setDomain] = useState('');
  const [root, setRoot] = useState('');
  const [serverType, setServerType] = useState<'nginx' | 'apache'>('nginx');
  const [targetType, setTargetType] = useState<'php' | 'static' | 'node_proxy'>('php');
  const [httpPort, setHttpPort] = useState(80);
  const [proxyPort, setProxyPort] = useState(3000);
  const [useHosts, setUseHosts] = useState(true);
  const [sslEnabled, setSslEnabled] = useState(false);
  const [trustingCa, setTrustingCa] = useState(false);

  const handlePickFolder = async () => {
    const picked = await window.bentoDesktop?.pickFolder();
    if (picked) setRoot(picked);
  };

  const handleSaveSite = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.saveEnvSite({
        domain,
        documentRoot: root,
        serverType,
        targetType,
        httpPort,
        proxyPort: targetType === 'node_proxy' ? proxyPort : undefined,
        useHostsFile: useHosts,
        sslEnabled,
      });
      setDomain('');
      setRoot('');
      onNotice('Virtual host berhasil disimpan dan disinkronkan.');
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menyimpan virtual host.');
    }
  };

  const handleTrustCa = async () => {
    setTrustingCa(true);
    try {
      const res = await api.trustEnvRootCa();
      onNotice(
        res.sslStatus.trustedInWindows
          ? 'BentoEnv Local Root CA berhasil dipercaya di Windows CurrentUser Store.'
          : 'Root CA dibuat, namun verifikasi trust Windows belum terdeteksi.',
      );
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memasang Root CA.');
    } finally {
      setTrustingCa(false);
    }
  };

  const handleToggleSiteSsl = async (site: EnvVHostSiteConfig) => {
    try {
      await api.toggleEnvSiteSsl(site.id, !site.sslEnabled);
      onNotice(
        `HTTPS untuk ${site.domain} ${!site.sslEnabled ? 'diaktifkan (:443)' : 'dinonaktifkan'}. Restart Nginx/Apache agar berlaku.`,
      );
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengubah HTTPS site.');
    }
  };

  const handleDesktopAction = async (
    action: 'folder' | 'vscode' | 'terminal',
    site: EnvVHostSiteConfig,
  ) => {
    const bridge = window.bentoDesktop;
    if (!bridge?.isDesktopApp) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(site.documentRoot).catch(() => {});
        onNotice(`Path proyek disalin: ${site.documentRoot}`);
      }
      return;
    }
    const ok =
      action === 'folder'
        ? await bridge.openPathFolder?.(site.documentRoot)
        : action === 'vscode'
          ? await bridge.openSiteVsCode?.(site.documentRoot)
          : await bridge.openSiteTerminal?.(site.documentRoot);
    if (!ok) {
      onError(`Folder ${site.documentRoot} tidak ditemukan di disk.`);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-[var(--color-foreground)]">
          Host &amp; Virtual Host (.test + HTTPS)
        </h1>
        <p className="text-xs text-[var(--color-muted-foreground)]">
          Kelola domain lokal proyek PHP, static HTML, atau reverse proxy Node.js dengan SSL lokal otomatis.
        </p>
      </div>

      {/* Local Root CA Trust Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
            <ShieldCheck
              className={`h-4 w-4 ${
                sslStatus?.trustedInWindows ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted-foreground)]'
              }`}
            />
            <span>
              BentoEnv Local Root CA:{' '}
              {sslStatus?.trustedInWindows
                ? 'Terpercaya di Windows (CurrentUser)'
                : sslStatus?.exists
                  ? 'Sudah dibuat (Belum di-trust Windows)'
                  : 'Belum dibuat'}
            </span>
          </div>
          {sslStatus?.caCertPath && (
            <p className="break-all font-mono text-[11px] text-[var(--color-muted-foreground)]">
              {sslStatus.caCertPath}
            </p>
          )}
        </div>
        {!sslStatus?.trustedInWindows && (
          <button
            type="button"
            disabled={trustingCa}
            onClick={() => void handleTrustCa()}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] bg-[var(--color-background)] px-3 font-medium hover:border-[var(--color-accent)] disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            {trustingCa ? 'Memasang Root CA...' : 'Pasang Root CA ke Windows'}
          </button>
        )}
      </div>

      <form
        onSubmit={(e) => void handleSaveSite(e)}
        className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
      >
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label htmlFor="site-domain" className="mb-1 block text-[var(--color-muted-foreground)]">
              Domain *
            </label>
            <input
              id="site-domain"
              required
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="mis. toko.test"
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
          </div>
          <div>
            <label htmlFor="site-root" className="mb-1 block text-[var(--color-muted-foreground)]">
              Folder Project *
            </label>
            <div className="flex gap-1.5">
              <input
                id="site-root"
                required
                value={root}
                onChange={(e) => setRoot(e.target.value)}
                placeholder="C:\projects\toko\public"
                className="min-w-0 flex-1 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
              {window.bentoDesktop?.pickFolder && (
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  aria-label="Pilih folder project"
                  className="rounded border border-[var(--color-input-border)] px-2.5 hover:bg-[var(--color-muted)]"
                >
                  <FolderOpen className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="site-server" className="mb-1 block text-[var(--color-muted-foreground)]">
                Server
              </label>
              <select
                id="site-server"
                value={serverType}
                onChange={(e) => setServerType(e.target.value as 'nginx' | 'apache')}
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2 py-2"
              >
                <option value="nginx">Nginx</option>
                <option value="apache">Apache</option>
              </select>
            </div>
            <div>
              <label htmlFor="site-target" className="mb-1 block text-[var(--color-muted-foreground)]">
                Tipe
              </label>
              <select
                id="site-target"
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as 'php' | 'static' | 'node_proxy')}
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2 py-2"
              >
                <option value="php">PHP</option>
                <option value="static">Static</option>
                <option value="node_proxy">Node Proxy</option>
              </select>
            </div>
            <div>
              <label htmlFor="site-port" className="mb-1 block text-[var(--color-muted-foreground)]">
                {targetType === 'node_proxy' ? 'Port App' : 'Port'}
              </label>
              <input
                id="site-port"
                type="number"
                value={targetType === 'node_proxy' ? proxyPort : httpPort}
                onChange={(e) =>
                  targetType === 'node_proxy'
                    ? setProxyPort(Number(e.target.value))
                    : setHttpPort(Number(e.target.value))
                }
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={useHosts}
                onChange={(e) => setUseHosts(e.target.checked)}
              />
              Tulis ke Windows <code className="font-mono">hosts</code> (UAC)
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={sslEnabled}
                onChange={(e) => setSslEnabled(e.target.checked)}
              />
              <Lock className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Aktifkan HTTPS Lokal (:443)
            </label>
          </div>
          <button
            type="submit"
            className="inline-flex min-h-[36px] items-center gap-1 rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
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
              <th className="px-4 py-2.5">Server / Protokol</th>
              <th className="px-4 py-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {sites.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-[var(--color-muted-foreground)]">
                  Belum ada host terdaftar.
                </td>
              </tr>
            ) : (
              sites.map((site) => {
                const proto = site.sslEnabled ? 'https' : 'http';
                const portSuffix = !site.sslEnabled && site.httpPort !== 80 ? `:${site.httpPort}` : '';
                const url = `${proto}://${site.domain}${portSuffix}`;
                const handleDesktopAction = async (
    action: 'folder' | 'vscode' | 'terminal',
    site: EnvVHostSiteConfig,
  ) => {
    const bridge = window.bentoDesktop;
    if (!bridge?.isDesktopApp) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(site.documentRoot).catch(() => {});
        onNotice(`Path proyek disalin: ${site.documentRoot}`);
      }
      return;
    }
    const ok =
      action === 'folder'
        ? await bridge.openPathFolder?.(site.documentRoot)
        : action === 'vscode'
          ? await bridge.openSiteVsCode?.(site.documentRoot)
          : await bridge.openSiteTerminal?.(site.documentRoot);
    if (!ok) {
      onError(`Folder ${site.documentRoot} tidak ditemukan di disk.`);
    }
  };

  return (
                  <tr
                    key={site.id}
                    className="border-b border-[var(--color-border)]/70 last:border-b-0"
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-[var(--color-accent)]">
                      {site.domain}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[var(--color-muted-foreground)]">
                      {site.documentRoot}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span>
                          {site.serverType.toUpperCase()} / {site.targetType} (:{site.httpPort})
                        </span>
                        {site.sslEnabled && (
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--color-accent)]">
                            <Lock className="h-2.5 w-2.5" />
                            HTTPS
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          title="Buka Folder Proyek"
                          onClick={() => void handleDesktopAction('folder', site)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                        >
                          <FolderOpen className="h-3 w-3" />
                          <span className="hidden lg:inline">Folder</span>
                        </button>
                        <button
                          type="button"
                          title="Buka di Terminal (PATH BentoEnv aktif)"
                          onClick={() => void handleDesktopAction('terminal', site)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                        >
                          <Terminal className="h-3 w-3" />
                          <span className="hidden lg:inline">Terminal</span>
                        </button>
                        <button
                          type="button"
                          title="Buka di VS Code"
                          onClick={() => void handleDesktopAction('vscode', site)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                        >
                          <Code2 className="h-3 w-3" />
                          <span className="hidden lg:inline">VS Code</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleSiteSsl(site)}
                          className="rounded border border-[var(--color-input-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                        >
                          {site.sslEnabled ? 'Matikan SSL' : 'Aktifkan SSL'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openUrlSafely(url)}
                          className="inline-flex items-center gap-1 rounded border border-[var(--color-input-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Buka
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void api.deleteEnvSite(site.id).then(() => onChanged())
                          }
                          className="rounded border border-[var(--color-input-border)] px-2 py-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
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
  );
}
