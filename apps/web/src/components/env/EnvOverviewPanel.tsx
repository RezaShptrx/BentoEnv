import { Activity, ExternalLink, Globe, Play, ShieldCheck, Square, Terminal, Zap } from 'lucide-react';
import type {
  EnvCatalogResponse,
  EnvServiceStatusInfo,
  EnvSslCaStatus,
  EnvStackModuleId,
  EnvStackPreset,
  EnvStatusResponse,
} from '../../api.js';
import { openUrlSafely, type SidebarSection } from './types.js';

interface EnvOverviewPanelProps {
  statusData: EnvStatusResponse | null;
  catalog: EnvCatalogResponse | null;
  services: EnvServiceStatusInfo[];
  sslStatus?: EnvSslCaStatus;
  stackPresets: EnvStackPreset[];
  busyStackId: string | null;
  onStartService: (moduleId: EnvStackModuleId) => void;
  onStopService: (moduleId: EnvStackModuleId) => void;
  onSelectModule: (moduleId: EnvStackModuleId) => void;
  onOpenVersions: (moduleId: EnvStackModuleId) => void;
  onStartPreset: (preset: EnvStackPreset) => void;
  onNavigateSection: (section: SidebarSection) => void;
}

export function EnvOverviewPanel({
  statusData,
  catalog,
  services,
  sslStatus,
  stackPresets,
  busyStackId,
  onStartService,
  onStopService,
  onSelectModule,
  onOpenVersions,
  onStartPreset,
  onNavigateSection,
}: EnvOverviewPanelProps) {
  const runningServices = services.filter((s) => s.running);
  const installedCount = services.filter((s) => s.installedVersions.length > 0).length;
  const sslSitesCount = (statusData?.sites ?? []).filter((s) => s.sslEnabled).length;
  const mailpitSvc = services.find((s) => s.moduleId === 'mailpit');
  const pmaSvc = services.find((s) => s.moduleId === 'phpmyadmin');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-[var(--color-foreground)]">
            Ringkasan Stack &amp; Layanan Lokal
          </h1>
          <p className="font-mono text-xs text-[var(--color-muted-foreground)]">
            {statusData?.homeDir}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pmaSvc?.running && pmaSvc.port && (
            <button
              type="button"
              onClick={() => openUrlSafely(`http://127.0.0.1:${pmaSvc.port}`)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] bg-[var(--color-card)] px-3 text-xs font-medium hover:border-[var(--color-accent)]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Buka phpMyAdmin (:{pmaSvc.port})
            </button>
          )}
          {mailpitSvc?.running && (
            <button
              type="button"
              onClick={() => openUrlSafely('http://127.0.0.1:8025')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-input-border)] bg-[var(--color-card)] px-3 text-xs font-medium hover:border-[var(--color-accent)]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Buka Mailpit Webmail (:8025)
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5">
          <div className="flex items-center justify-between text-xs text-[var(--color-muted-foreground)]">
            <span>Service Berjalan</span>
            <Activity className="h-4 w-4 text-[var(--color-accent)]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-bold text-[var(--color-foreground)]">
            {runningServices.length}
            <span className="ml-1.5 text-xs font-normal text-[var(--color-muted-foreground)]">
              dari {installedCount} terpasang
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('settings')}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 text-left hover:border-[var(--color-input-border)]"
        >
          <div className="flex items-center justify-between text-xs text-[var(--color-muted-foreground)]">
            <span>Prioritas CLI PATH</span>
            <Terminal className="h-4 w-4 text-[#38BDF8]" />
          </div>
          <p className="mt-1.5 text-sm font-bold text-[var(--color-foreground)]">
            {statusData?.settings.pathPriorityEnabled ? 'Aktif (BentoEnv Dulu)' : 'Nonaktif'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('sites')}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 text-left hover:border-[var(--color-input-border)]"
        >
          <div className="flex items-center justify-between text-xs text-[var(--color-muted-foreground)]">
            <span>Virtual Host (.test)</span>
            <Globe className="h-4 w-4 text-[#38BDF8]" />
          </div>
          <p className="mt-1.5 font-mono text-lg font-bold text-[var(--color-foreground)]">
            {statusData?.sites.length ?? 0}
            <span className="ml-1.5 font-sans text-xs font-normal text-[var(--color-muted-foreground)]">
              ({sslSitesCount} HTTPS)
            </span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('sites')}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 text-left hover:border-[var(--color-input-border)]"
        >
          <div className="flex items-center justify-between text-xs text-[var(--color-muted-foreground)]">
            <span>Root CA HTTPS Lokal</span>
            <ShieldCheck
              className={`h-4 w-4 ${
                sslStatus?.trustedInWindows ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted-foreground)]'
              }`}
            />
          </div>
          <p className="mt-1.5 text-sm font-bold text-[var(--color-foreground)]">
            {sslStatus?.trustedInWindows
              ? 'Dipercaya Windows'
              : sslStatus?.exists
                ? 'Perlu Trust Store'
                : 'Belum Dibuat'}
          </p>
        </button>
      </div>

      {/* 1-Click Stack Presets */}
      {stackPresets.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-foreground)]">
            <Zap className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            Preset Stack 1-Klik
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {stackPresets.map((preset) => (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--color-foreground)]">{preset.name}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                    {preset.description}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyStackId !== null}
                  onClick={() => onStartPreset(preset)}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-md border border-[var(--color-accent)]/60 bg-[var(--color-accent)]/10 px-3 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)] hover:text-[var(--color-on-accent)] disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {busyStackId === preset.id ? 'Menyalakan...' : 'Start Stack'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Module Status Grid */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-[var(--color-foreground)]">Semua Modul ({services.length})</p>
        <div className="grid gap-3 md:grid-cols-2">
          {services.map((svc) => {
            const availCount =
              catalog?.manifest.modules.find((m) => m.id === svc.moduleId)?.versions.length ?? 0;
            return (
              <div
                key={svc.moduleId}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onSelectModule(svc.moduleId)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full ${
                        svc.running
                          ? 'bg-[var(--color-accent)]'
                          : svc.installedVersions.length > 0
                            ? 'bg-[#64748B]'
                            : 'bg-[var(--color-border)]'
                      }`}
                    />
                    <span className="font-semibold text-[var(--color-foreground)] hover:underline">
                      {svc.name}
                    </span>
                    {svc.activeVersion && (
                      <span className="rounded border border-[var(--color-border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)]">
                        {svc.activeVersion}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                    {svc.installedVersions.length} terpasang • {availCount} versi tersedia
                    {svc.running && svc.memoryMb !== null && svc.memoryMb !== undefined && (
                      <span className="ml-2 text-[#38BDF8]">
                        • CPU {svc.cpuPercent ?? 0}% • RAM {svc.memoryMb} MB
                      </span>
                    )}
                  </p>
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  {svc.isServiceDaemon &&
                    (svc.running ? (
                      <button
                        type="button"
                        onClick={() => onStopService(svc.moduleId)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[var(--color-destructive)] px-2.5 font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                      >
                        <Square className="h-3 w-3" />
                        :{svc.port}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={svc.installedVersions.length === 0}
                        onClick={() => onStartService(svc.moduleId)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded bg-[var(--color-accent)] px-2.5 font-semibold text-[var(--color-on-accent)] disabled:opacity-30"
                      >
                        <Play className="h-3 w-3" />
                        Start
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => onOpenVersions(svc.moduleId)}
                    className="min-h-[32px] rounded border border-[var(--color-input-border)] px-2.5 hover:bg-[var(--color-muted)]"
                  >
                    Versi
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
