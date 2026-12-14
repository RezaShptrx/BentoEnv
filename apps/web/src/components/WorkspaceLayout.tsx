import type { PublicConnection, TableSummary } from '@simpledb/core';
import {
  Activity,
  Archive,
  ArrowLeft,
  Bot,
  Code2,
  Database,
  Download,
  GitFork,
  Layers,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search,
  Settings2,
  Sun,
  Table2,
  Terminal,
  Upload,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

export type WorkspaceTab =
  | 'db_tables'
  | 'create_table'
  | 'db_sql'
  | 'db_import'
  | 'db_objects'
  | 'db_search'
  | 'designer'
  | 'users'
  | 'db_operations'
  | 'db_tools'
  | 'data'
  | 'schema'
  | 'table_sql';

interface WorkspaceLayoutProps {
  connection: PublicConnection;
  databases: string[];
  selectedDb: string;
  onSelectDb: (db: string) => void;
  onCreateDb: () => void;
  tables: TableSummary[];
  selectedTable: string;
  onSelectTable: (table: string) => void;
  onExitTable: () => void;
  onCreateTable: () => void;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenAiAgent: () => void;
  onOpenImportExport: () => void;
  onOpenImportDb: () => void;
  onOpenCommandPalette?: () => void;
  onDisconnect: () => void;
  children: ReactNode;
}

export function WorkspaceLayout({
  connection,
  databases,
  selectedDb,
  onSelectDb,
  onCreateDb,
  tables,
  selectedTable,
  onSelectTable,
  onExitTable,
  onCreateTable,
  activeTab,
  onChangeTab,
  theme,
  onToggleTheme,
  onOpenAiAgent,
  onOpenImportExport,
  onOpenImportDb,
  onOpenCommandPalette,
  onDisconnect,
  children,
}: WorkspaceLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--color-card)]">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--color-accent)]">
              {connection.engine}
            </span>
            <p className="truncate text-sm font-bold text-[var(--color-foreground)]">
              {connection.name}
            </p>
          </div>
          <p className="truncate font-mono text-xs text-[var(--color-muted-foreground)]">
            {connection.engine === 'sqlite'
              ? connection.filePath || 'SQLite'
              : `${connection.host}:${connection.port}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onDisconnect}
          title="Putuskan koneksi"
          aria-label="Putuskan koneksi"
          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-[var(--color-border)] p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="db-selector"
            className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]"
          >
            Database
          </label>
          {connection.engine !== 'sqlite' && (
            <button
              type="button"
              onClick={onCreateDb}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--color-muted)]"
            >
              <Plus className="h-3.5 w-3.5" />
              Baru
            </button>
          )}
        </div>
        <select
          id="db-selector"
          value={selectedDb}
          onChange={(e) => onSelectDb(e.target.value)}
          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 text-sm text-[var(--color-foreground)]"
        >
          <option value="">Pilih database...</option>
          {databases.map((db) => (
            <option key={db} value={db}>
              {db}
            </option>
          ))}
        </select>

        {selectedDb && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <a
              href={`/api/db/${connection.id}/${encodeURIComponent(selectedDb)}/backup`}
              download
              className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              <Archive className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Backup
            </a>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onOpenImportDb();
              }}
              className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              Impor DB
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {selectedTable && (
          <button
            type="button"
            onClick={() => {
              onExitTable();
              setDrawerOpen(false);
            }}
            className="mb-3 flex min-h-[34px] w-full items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            Keluar ke Database ({selectedDb})
          </button>
        )}

        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            Tabel ({tables.length})
          </span>
          {selectedDb && (
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onCreateTable();
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--color-muted)]"
            >
              <Plus className="h-3.5 w-3.5" />
              Buat Tabel
            </button>
          )}
        </div>

        {!selectedDb ? (
          <p className="py-4 text-xs text-[var(--color-muted-foreground)]">
            Pilih database di atas untuk melihat daftar tabel.
          </p>
        ) : tables.length === 0 ? (
          <p className="py-4 text-xs text-[var(--color-muted-foreground)]">
            Database ini belum memiliki tabel.
          </p>
        ) : (
          <ul className="space-y-1">
            {tables.map((t) => {
              const active = t.name === selectedTable;
              return (
                <li key={t.name}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTable(t.name);
                      setDrawerOpen(false);
                    }}
                    className={`flex min-h-[40px] w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm ${
                      active
                        ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                        : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)]/60 hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Table2 className="h-4 w-4 shrink-0" />
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-xs text-[var(--color-muted-foreground)]">
                      {t.rowCountEstimate}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--color-background)] text-[var(--color-foreground)]">
      <aside className="hidden w-64 shrink-0 border-r border-[var(--color-border)] lg:block">
        {sidebarContent}
      </aside>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigasi database"
        >
          <div className="fixed inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-50 w-72 max-w-[85vw] border-r border-[var(--color-border)]">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Tutup menu"
              className="absolute right-2 top-2.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-card)] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu tabel"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[var(--color-border)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              <Database className="h-4 w-4 shrink-0 text-[var(--color-accent)]" />
              {selectedTable ? (
                <button
                  type="button"
                  onClick={onExitTable}
                  title="Kembali ke direktori database"
                  className="truncate font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:underline"
                >
                  {selectedDb || 'Belum pilih DB'}
                </button>
              ) : (
                <span className="truncate font-semibold text-[var(--color-foreground)]">
                  {selectedDb || 'Belum pilih DB'}
                </span>
              )}
              {selectedTable && (
                <>
                  <span className="text-[var(--color-muted-foreground)]">/</span>
                  <span className="truncate font-semibold text-[var(--color-foreground)]">
                    {selectedTable}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedTable && (
              <button
                type="button"
                onClick={onExitTable}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Keluar Tabel
              </button>
            )}

            <nav className="flex flex-wrap items-center rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-0.5">
              {(selectedTable
                ? ([
                    { id: 'data', label: 'Data', icon: Table2 },
                    { id: 'schema', label: 'Struktur', icon: Wrench },
                    { id: 'table_sql', label: 'SQL Tabel', icon: Code2 },
                  ] as const)
                : ([
                    { id: 'db_tables', label: 'Tabel', icon: Table2 },
                    { id: 'create_table', label: 'Buat Tabel', icon: Plus },
                    { id: 'db_sql', label: 'SQL Database', icon: Terminal },
                    { id: 'db_import', label: 'Impor', icon: Upload },
                    { id: 'db_objects', label: 'Objek', icon: Layers },
                    { id: 'db_search', label: 'Cari', icon: Search },
                    { id: 'designer', label: 'Designer', icon: GitFork },
                    { id: 'users', label: 'User', icon: Users },
                    { id: 'db_operations', label: 'Operasi', icon: Settings2 },
                    { id: 'db_tools', label: 'Alat', icon: Activity },
                  ] as const)
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeTab(id)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                    activeTab === id
                      ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                      : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </nav>

            {selectedTable && (
              <button
                type="button"
                onClick={onOpenImportExport}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Import / Export</span>
              </button>
            )}

            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Cari tabel & navigasi cepat (Ctrl+K)"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1 text-xs font-medium text-[var(--color-muted-foreground)] hover:border-[var(--color-accent)] hover:text-[var(--color-foreground)]"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Lompat</span>
                <kbd className="rounded border border-[var(--color-border)] px-1 font-mono text-[10px]">
                  Ctrl+K
                </kbd>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAiAgent}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110"
            >
              <Bot className="h-3.5 w-3.5" />
              AI Agent
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Ganti tema terang atau gelap"
              title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-5">{children}</main>
      </div>
    </div>
  );
}
