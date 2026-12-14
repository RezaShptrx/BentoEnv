import {
  ArrowLeft,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Menu,
  Moon,
  Search,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { EnvServiceStatusInfo, EnvStackModuleId } from '../../api.js';
import type { SidebarSection } from './types.js';

interface EnvSidebarProps {
  section: SidebarSection;
  services: EnvServiceStatusInfo[];
  sitesCount: number;
  appVersion: string | null;
  checkingAppUpdate: boolean;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  onSelectSection: (section: SidebarSection) => void;
  onSelectModule: (moduleId: EnvStackModuleId) => void;
  onOpenDbClient: () => void;
  onBack?: () => void;
  onCheckAppUpdate: () => void;
  onStopAll: () => void;
  onOpenCommandPalette?: () => void;
}

const CATEGORY_GROUPS: Array<{
  label: string;
  categories: EnvServiceStatusInfo['category'][];
}> = [
  { label: 'Database', categories: ['database'] },
  { label: 'Cache & DevTools', categories: ['cache', 'devtools'] },
  { label: 'Web Server', categories: ['webserver'] },
  { label: 'Runtime & Bahasa', categories: ['runtime'] },
];

export function EnvSidebar({
  section,
  services,
  sitesCount,
  appVersion,
  checkingAppUpdate,
  theme,
  onToggleTheme,
  onSelectSection,
  onSelectModule,
  onOpenDbClient,
  onBack,
  onCheckAppUpdate,
  onStopAll,
  onOpenCommandPalette,
}: EnvSidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const runningCount = services.filter((s) => s.running).length;

  const handleModuleClick = (moduleId: EnvStackModuleId) => {
    onSelectModule(moduleId);
    setMobileOpen(false);
  };

  const handleSectionClick = (next: SidebarSection) => {
    onSelectSection(next);
    setMobileOpen(false);
  };

  const navBody = (
    <div className="flex h-full flex-col bg-[var(--color-card)]">
      <div className="border-b border-[var(--color-border)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <img src="/favicon.svg" alt="BentoEnv" className="h-7 w-7 rounded shadow-sm" />
            <div>
              <p className="text-sm font-bold leading-tight text-[var(--color-foreground)]">
                BentoEnv
              </p>
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                Environment Manager
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'light' ? 'Aktifkan mode gelap' : 'Aktifkan mode terang'}
                title={theme === 'light' ? 'Mode Gelap' : 'Mode Terang'}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--color-input-border)] text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Tutup menu"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--color-input-border)] text-[var(--color-muted-foreground)] md:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {window.bentoDesktop?.isDesktopApp || !onBack ? (
          <button
            type="button"
            onClick={onOpenDbClient}
            className="mt-3 flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-md border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)]"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            Buka DB Client (Browser)
          </button>
        ) : (
          <button
            type="button"
            onClick={onBack}
            className="mt-3 flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-md border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            Buka Database Client
          </button>
        )}
      </div>

      <nav
        className="flex-1 space-y-2.5 overflow-y-auto p-2.5 text-xs"
        aria-label="Navigasi BentoEnv"
      >
        <div className="space-y-0.5">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={() => {
                onOpenCommandPalette();
                setMobileOpen(false);
              }}
              className="mb-1.5 flex min-h-[32px] w-full items-center justify-between rounded-md border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 text-[11px] text-[var(--color-muted-foreground)] hover:border-[var(--color-accent)] hover:text-[var(--color-foreground)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="h-3 w-3" />
                Lompat Cepat
              </span>
              <kbd className="rounded border border-[var(--color-border)] px-1 font-mono text-[10px]">
                Ctrl+K
              </kbd>
            </button>
          )}
          <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            Workspace
          </p>
          <button
            type="button"
            onClick={() => handleSectionClick('overview')}
            className={`flex min-h-[32px] w-full items-center justify-between rounded-md px-2.5 text-left ${
              section === 'overview'
                ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5" />
              Overview Stack
            </span>
            {runningCount > 0 && (
              <span className="rounded bg-[var(--color-accent)]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--color-accent)]">
                {runningCount} aktif
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleSectionClick('sites')}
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
              {sitesCount}
            </span>
          </button>
        </div>

        {CATEGORY_GROUPS.map((group) => {
          const items = services.filter((s) => group.categories.includes(s.category));
          if (items.length === 0) return null;
          return (
            <div key={group.label} className="space-y-0.5">
              <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                {group.label}
              </p>
              {items.map((svc) => {
                const isSelected = section === svc.moduleId;
                return (
                  <button
                    key={svc.moduleId}
                    type="button"
                    onClick={() => handleModuleClick(svc.moduleId)}
                    className={`flex min-h-[30px] w-full items-center justify-between rounded-md px-2.5 text-left text-xs transition-colors ${
                      isSelected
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
                              : 'bg-[var(--color-border)]'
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
              })}
            </div>
          );
        })}

        <div className="space-y-1">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            Sistem
          </p>
          <button
            type="button"
            onClick={() => handleSectionClick('settings')}
            className={`flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 text-left ${
              section === 'settings'
                ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            Port, PATH &amp; Auto-Start
          </button>
        </div>
      </nav>

      <div className="space-y-2 border-t border-[var(--color-border)] p-2.5 text-xs">
        <button
          type="button"
          disabled={runningCount === 0}
          onClick={onStopAll}
          className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-md border border-[var(--color-destructive)]/60 px-2.5 font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10 disabled:opacity-40"
        >
          <Square className="h-3.5 w-3.5" />
          Hentikan Semua ({runningCount})
        </button>

        {window.bentoDesktop?.checkForUpdates && (
          <button
            type="button"
            disabled={checkingAppUpdate}
            onClick={onCheckAppUpdate}
            className="flex min-h-[32px] w-full items-center justify-between rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-[11px] text-[var(--color-muted-foreground)] hover:border-[var(--color-input-border)] hover:text-[var(--color-foreground)] disabled:opacity-50"
          >
            <span className="font-mono">{appVersion ? `v${appVersion}` : 'Desktop'}</span>
            <span className="inline-flex items-center gap-1 font-medium">
              <Download className={`h-3 w-3 ${checkingAppUpdate ? 'animate-pulse' : ''}`} />
              {checkingAppUpdate ? 'Memeriksa...' : 'Cek Update'}
            </span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 md:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="inline-flex min-h-[36px] items-center gap-2 rounded-md border border-[var(--color-input-border)] px-3 text-xs font-medium"
        >
          <Menu className="h-4 w-4" />
          Menu
        </button>
        <span className="text-xs font-bold">BentoEnv</span>
        {onToggleTheme ? (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Ganti tema"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[var(--color-input-border)]"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
        ) : (
          <span className="w-9" />
        )}
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="w-64 max-w-[85vw] border-r border-[var(--color-border)] shadow-xl">
            {navBody}
          </div>
          <div
            className="flex-1 bg-black/60"
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <aside className="hidden w-60 shrink-0 border-r border-[var(--color-border)] md:block">
        {navBody}
      </aside>
    </>
  );
}
