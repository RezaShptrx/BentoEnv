import { CheckCircle2, RefreshCw, RotateCcw, Save, Search } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  type EnvModuleConfigPayload,
  type EnvPhpExtensionInfo,
  type EnvServiceStatusInfo,
  type EnvSettings,
  type EnvStackModuleId,
} from '../../api.js';

interface EnvConfigEditorProps {
  service: EnvServiceStatusInfo;
  settings?: EnvSettings;
  onSettingsSaved: (msg: string) => void;
  onReloadService?: (moduleId: EnvStackModuleId) => Promise<void>;
  onError: (err: unknown) => void;
}

export function EnvConfigEditor({
  service,
  settings,
  onSettingsSaved,
  onReloadService,
  onError,
}: EnvConfigEditorProps) {
  const [portInput, setPortInput] = useState(
    String(settings?.customPorts[service.moduleId] ?? service.defaultPort ?? ''),
  );
  const [configData, setConfigData] = useState<EnvModuleConfigPayload | null>(null);
  const [editorText, setEditorText] = useState('');
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const [phpExtensions, setPhpExtensions] = useState<EnvPhpExtensionInfo[]>([]);
  const [extSearch, setExtSearch] = useState('');
  const [togglingExt, setTogglingExt] = useState<string | null>(null);

  useEffect(() => {
    setPortInput(String(settings?.customPorts[service.moduleId] ?? service.defaultPort ?? ''));
  }, [service.moduleId, service.defaultPort, settings]);

  const loadConfig = useCallback(async () => {
    if (service.installedVersions.length === 0) {
      setConfigData(null);
      setEditorText('');
      setPhpExtensions([]);
      return;
    }
    setLoadingConfig(true);
    try {
      const cfgRes = await api.getEnvModuleConfig(service.moduleId);
      setConfigData(cfgRes.config);
      setEditorText(cfgRes.config.content);
      if (service.moduleId === 'php') {
        const extRes = await api.getEnvPhpExtensions();
        setPhpExtensions(extRes.extensions);
      } else {
        setPhpExtensions([]);
      }
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memuat konfigurasi.');
    } finally {
      setLoadingConfig(false);
    }
  }, [service.moduleId, service.installedVersions.length, onError]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSavePort = async (e: FormEvent) => {
    e.preventDefault();
    const portNum = Number(portInput);
    if (!portNum) return;
    try {
      await api.updateEnvSettings({
        customPorts: { ...settings?.customPorts, [service.moduleId]: portNum },
      });
      onSettingsSaved(`Port default ${service.name} disimpan ke :${portNum}.`);
    } catch (err) {
      onError(err);
    }
  };

  const handleSaveConfigText = async (reloadAfterSave = false) => {
    setSavingConfig(true);
    try {
      const res = await api.saveEnvModuleConfig(service.moduleId, editorText);
      setConfigData(res.config);
      setEditorText(res.config.content);
      if (reloadAfterSave && onReloadService) {
        await onReloadService(service.moduleId);
      } else {
        onSettingsSaved(
          `${res.config.fileName} berhasil disimpan.${service.running ? ' Reload atau restart service agar perubahan berlaku.' : ''}`,
        );
      }
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menyimpan konfigurasi.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleExt = async (ext: EnvPhpExtensionInfo) => {
    setTogglingExt(ext.name);
    try {
      const res = await api.toggleEnvPhpExtension(ext.name, !ext.enabled);
      setPhpExtensions(res.extensions);
      const cfgRes = await api.getEnvModuleConfig('php');
      setConfigData(cfgRes.config);
      setEditorText(cfgRes.config.content);
      onSettingsSaved(
        `Ekstensi PHP ${ext.name} ${!ext.enabled ? 'diaktifkan' : 'dinonaktifkan'}.${service.running ? ' Restart PHP untuk menerapkan.' : ''}`,
      );
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengubah ekstensi PHP.');
    } finally {
      setTogglingExt(null);
    }
  };

  const filteredExtensions = phpExtensions.filter((e) =>
    e.name.toLowerCase().includes(extSearch.trim().toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleSavePort(e)}
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
      >
        {service.isServiceDaemon ? (
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="module-target-port"
                className="mb-1 block font-medium text-[var(--color-muted-foreground)]"
              >
                Port Target {service.name}
              </label>
              <input
                id="module-target-port"
                type="number"
                min={1}
                max={65535}
                value={portInput}
                onChange={(e) => setPortInput(e.target.value)}
                className="w-36 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
            <button
              type="submit"
              className="min-h-[36px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              Simpan Port
            </button>
          </div>
        ) : (
          <p className="text-[var(--color-muted-foreground)]">
            {service.name} berjalan sebagai runtime CLI melalui shim aktif di{' '}
            <code className="font-mono">{service.executablePath || 'BentoEnv active PATH'}</code>.
          </p>
        )}
      </form>

      {service.moduleId === 'php' && phpExtensions.length > 0 && (
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">
                Ekstensi PHP ({phpExtensions.filter((e) => e.enabled).length} aktif dari{' '}
                {phpExtensions.length})
              </p>
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                Aktifkan ekstensi langsung di <code className="font-mono">php.ini</code> tanpa edit manual.
              </p>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--color-muted-foreground)]" />
              <input
                type="search"
                value={extSearch}
                onChange={(e) => setExtSearch(e.target.value)}
                placeholder="Cari ekstensi (pdo_mysql, gd...)"
                className="w-56 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] py-1.5 pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>

          <div className="grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {filteredExtensions.map((ext) => (
              <label
                key={ext.name}
                className={`flex min-h-[38px] items-center justify-between gap-2 rounded border px-3 py-1.5 ${
                  ext.enabled
                    ? 'border-[var(--color-accent)]/60 bg-[var(--color-accent)]/10'
                    : 'border-[var(--color-border)] bg-[var(--color-background)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ext.enabled}
                    disabled={togglingExt === ext.name}
                    onChange={() => void handleToggleExt(ext)}
                  />
                  <span className="truncate font-mono font-medium">{ext.name}</span>
                </span>
                {ext.enabled && (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
                )}
              </label>
            ))}
          </div>
        </div>
      )}

      {service.installedVersions.length > 0 && (
        <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--color-foreground)]">
                Editor File Konfigurasi {configData ? `(${configData.fileName})` : ''}
              </p>
              {configData && (
                <p className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
                  {configData.filePath}
                </p>
              )}
              {configData?.note && (
                <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                  {configData.note}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingConfig}
                onClick={() => void loadConfig()}
                className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-input-border)] px-2.5 hover:bg-[var(--color-muted)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingConfig ? 'animate-spin' : ''}`} />
                Muat Ulang
              </button>
              {configData?.editable && (
                <>
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => void handleSaveConfigText(false)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-3 font-semibold text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingConfig ? 'Menyimpan...' : 'Simpan'}
                  </button>
                  {service.isServiceDaemon && onReloadService && (
                    <button
                      type="button"
                      disabled={savingConfig || !service.running}
                      onClick={() => void handleSaveConfigText(true)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded bg-[var(--color-accent)] px-3.5 font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {service.moduleId === 'nginx' || service.moduleId === 'apache'
                        ? 'Simpan & Reload'
                        : 'Simpan & Restart Service'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {loadingConfig ? (
            <p className="py-6 text-center text-[var(--color-muted-foreground)]">
              Membaca file konfigurasi...
            </p>
          ) : configData?.editable ? (
            <textarea
              aria-label={`Editor konfigurasi ${configData.fileName}`}
              value={editorText}
              onChange={(e) => setEditorText(e.target.value)}
              rows={15}
              spellCheck={false}
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] p-3 font-mono text-xs leading-relaxed text-[var(--color-foreground)]"
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
