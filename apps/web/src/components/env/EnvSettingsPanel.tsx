import { useState } from 'react';
import {
  api,
  type EnvPortPriorityPolicy,
  type EnvServiceStatusInfo,
  type EnvSettings,
  type EnvStackModuleId,
} from '../../api.js';

interface EnvSettingsPanelProps {
  settings: EnvSettings | undefined;
  activeBinDir?: string;
  services: EnvServiceStatusInfo[];
  onChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
}

export function EnvSettingsPanel({
  settings,
  activeBinDir,
  services,
  onChanged,
  onNotice,
}: EnvSettingsPanelProps) {
  const [manifestUrlInput, setManifestUrlInput] = useState(settings?.manifestUrl ?? '');

  if (!settings) return null;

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
          <div>
            <p className="font-semibold">Prioritaskan CLI BentoEnv di Windows User PATH</p>
            <p className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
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
