import type { PublicConnection, TableSummary } from '@simpledb/core';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from './api.js';
import { CommandPaletteModal, type CommandPaletteItem } from './components/CommandPaletteModal.js';
import { Modal } from './components/Modal.js';
import { WorkspaceLayout, type WorkspaceTab } from './components/WorkspaceLayout.js';

const EnvironmentManager = lazy(() =>
  import('./components/EnvironmentManager.js').then((m) => ({ default: m.EnvironmentManager })),
);
const ConnectionPage = lazy(() =>
  import('./pages/ConnectionPage.js').then((m) => ({ default: m.ConnectionPage })),
);
const GuidePage = lazy(() =>
  import('./pages/GuidePage.js').then((m) => ({ default: m.GuidePage })),
);
const AiAssistantDrawer = lazy(() =>
  import('./components/AiAssistantDrawer.js').then((m) => ({ default: m.AiAssistantDrawer })),
);
const DataBrowser = lazy(() =>
  import('./components/DataBrowser.js').then((m) => ({ default: m.DataBrowser })),
);
const DatabaseImport = lazy(() =>
  import('./components/DatabaseImport.js').then((m) => ({ default: m.DatabaseImport })),
);
const DatabaseObjects = lazy(() =>
  import('./components/DatabaseObjects.js').then((m) => ({ default: m.DatabaseObjects })),
);
const DatabaseOperations = lazy(() =>
  import('./components/DatabaseOperations.js').then((m) => ({ default: m.DatabaseOperations })),
);
const GlobalSearch = lazy(() =>
  import('./components/GlobalSearch.js').then((m) => ({ default: m.GlobalSearch })),
);
const ImportExportModal = lazy(() =>
  import('./components/ImportExportModal.js').then((m) => ({ default: m.ImportExportModal })),
);
const SchemaDesigner = lazy(() =>
  import('./components/SchemaDesigner.js').then((m) => ({ default: m.SchemaDesigner })),
);
const ServerAndDiffTools = lazy(() =>
  import('./components/ServerAndDiffTools.js').then((m) => ({ default: m.ServerAndDiffTools })),
);
const SqlWorkspace = lazy(() =>
  import('./components/SqlWorkspace.js').then((m) => ({ default: m.SqlWorkspace })),
);
const CreateTablePage = lazy(() =>
  import('./components/TableBuilder.js').then((m) => ({ default: m.CreateTablePage })),
);
const SchemaView = lazy(() =>
  import('./components/TableBuilder.js').then((m) => ({ default: m.SchemaView })),
);
const UserManager = lazy(() =>
  import('./components/UserManager.js').then((m) => ({ default: m.UserManager })),
);
const RedisWorkspace = lazy(() =>
  import('./components/RedisWorkspace.js').then((m) => ({ default: m.RedisWorkspace })),
);

function LazyFallback() {
  return (
    <div className="flex min-h-[240px] w-full items-center justify-center p-8 text-xs text-[var(--color-muted-foreground)]">
      Memuat modul antarmuka...
    </div>
  );
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('simpledb:theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [connection, setConnection] = useState<PublicConnection | null>(null);
  const [databases, setDatabases] = useState<string[]>([]);
  const [selectedDb, setSelectedDb] = useState('');
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [selectedTable, setSelectedTable] = useState('');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('db_tables');

  const [createDbOpen, setCreateDbOpen] = useState(false);
  const [newDbName, setNewDbName] = useState('');
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const isDesktopApp = Boolean(window.bentoDesktop?.isDesktopApp);
  const forceEnvMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mode') === 'env';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('simpledb:theme', theme);
    } catch {
      // Abaikan
    }
  }, [theme]);

  // Auto-connect ketika dibuka di browser lewat tombol "Buka DB di Browser" dari app desktop
  useEffect(() => {
    if (isDesktopApp || forceEnvMode) return;
    const params = new URLSearchParams(window.location.search);
    const autoConnId = params.get('autoConnId');
    if (!autoConnId) return;
    window.history.replaceState({}, '', window.location.pathname);
    void api
      .connect(autoConnId)
      .then((res) => setConnection(res.connection))
      .catch(() => {
        // Tetap tampilkan ConnectionPage jika koneksi otomatis gagal
      });
  }, [isDesktopApp, forceEnvMode]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const loadDatabases = useCallback(
    async (connId: string, preferredDb?: string) => {
      const res = await api.listDatabases(connId);
      setDatabases(res.databases);
      if (preferredDb && res.databases.includes(preferredDb)) {
        setSelectedDb(preferredDb);
      } else if ((!selectedDb || !res.databases.includes(selectedDb)) && res.databases.length > 0) {
        const firstUserDb =
          res.databases.find(
            (d) => !['information_schema', 'performance_schema', 'mysql', 'sys'].includes(d),
          ) ?? res.databases[0];
        setSelectedDb(firstUserDb);
      } else if (res.databases.length === 0) {
        setSelectedDb('');
      }
    },
    [selectedDb],
  );

  const loadTables = useCallback(async (connId: string, db: string) => {
    if (!db) {
      setTables([]);
      setSelectedTable('');
      return;
    }
    const res = await api.listTables(connId, db);
    setTables(res.tables);
    setSelectedTable((prev) => (prev && res.tables.some((t) => t.name === prev) ? prev : ''));
  }, []);

  useEffect(() => {
    if (!connection || connection.engine === 'redis') return;
    void loadDatabases(connection.id, connection.database);
  }, [connection, loadDatabases]);

  useEffect(() => {
    if (!connection || connection.engine === 'redis' || !selectedDb) return;
    void loadTables(connection.id, selectedDb);
  }, [connection, selectedDb, loadTables]);

  useEffect(() => {
    if (!connection || connection.engine === 'redis') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [connection]);

  const paletteItems: CommandPaletteItem[] = useMemo(() => {
    const base: CommandPaletteItem[] = [
      {
        id: 'act-sql',
        label: 'Buka SQL Query Workspace',
        category: 'Aksi',
        keywords: 'query editor sql',
        onSelect: () => {
          setSelectedTable('');
          setActiveTab('db_sql');
        },
      },
      {
        id: 'act-tables',
        label: 'Direktori Tabel Database',
        category: 'Navigasi',
        onSelect: () => {
          setSelectedTable('');
          setActiveTab('db_tables');
        },
      },
      {
        id: 'act-create-table',
        label: 'Buat Tabel Baru',
        category: 'Aksi',
        onSelect: () => {
          setSelectedTable('');
          setActiveTab('create_table');
        },
      },
      {
        id: 'act-ai',
        label: 'Buka AI Database Assistant',
        category: 'Aksi',
        onSelect: () => setAiDrawerOpen(true),
      },
      {
        id: 'act-designer',
        label: 'Schema Designer (ERD)',
        category: 'Navigasi',
        onSelect: () => {
          setSelectedTable('');
          setActiveTab('designer');
        },
      },
      ...tables.map((t) => ({
        id: `tbl-${t.name}`,
        label: t.name,
        category: 'Tabel',
        hint: `${t.rowCountEstimate ?? 0} baris`,
        onSelect: () => {
          setSelectedTable(t.name);
          setActiveTab('data');
        },
      })),
    ];
    return base;
  }, [tables]);

  if (isDesktopApp || forceEnvMode) {
    return (
      <Suspense fallback={<LazyFallback />}>
        <EnvironmentManager theme={theme} onToggleTheme={toggleTheme} />
      </Suspense>
    );
  }

  if (guideOpen) {
    return (
      <Suspense fallback={<LazyFallback />}>
        <GuidePage
          theme={theme}
          onToggleTheme={toggleTheme}
          isConnected={!!connection}
          onBack={() => setGuideOpen(false)}
          onJumpToTab={
            connection
              ? (tab) => {
                  setSelectedTable('');
                  setActiveTab(tab);
                  setGuideOpen(false);
                }
              : undefined
          }
        />
      </Suspense>
    );
  }

  if (!connection) {
    return (
      <Suspense fallback={<LazyFallback />}>
        <ConnectionPage
          theme={theme}
          onToggleTheme={toggleTheme}
          onConnected={(conn) => setConnection(conn)}
          onOpenGuide={() => setGuideOpen(true)}
        />
      </Suspense>
    );
  }

  if (connection.engine === 'redis') {
    return (
      <Suspense fallback={<LazyFallback />}>
        <RedisWorkspace
          connection={connection}
          theme={theme}
          onToggleTheme={toggleTheme}
          onDisconnect={async () => {
            await api.disconnect(connection.id);
            setConnection(null);
          }}
        />
      </Suspense>
    );
  }

  const handleCreateDb = async (e: FormEvent) => {
    e.preventDefault();
    const name = newDbName.trim();
    if (!name) return;
    await api.createDatabase(connection.id, name);
    setNewDbName('');
    setCreateDbOpen(false);
    await loadDatabases(connection.id, name);
  };

  return (
    <Suspense fallback={<LazyFallback />}>
      <WorkspaceLayout
        connection={connection}
        databases={databases}
        selectedDb={selectedDb}
        onSelectDb={(db) => {
          setSelectedDb(db);
          setSelectedTable('');
          setActiveTab('db_tables');
        }}
        onCreateDb={() => setCreateDbOpen(true)}
        tables={tables}
        selectedTable={selectedTable}
        onSelectTable={(t) => {
          setSelectedTable(t);
          setActiveTab((prev) =>
            prev === 'schema' || prev === 'table_sql' ? prev : 'data',
          );
        }}
        onExitTable={() => {
          setSelectedTable('');
          setActiveTab('db_tables');
        }}
        onCreateTable={() => {
          setSelectedTable('');
          setActiveTab('create_table');
        }}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenAiAgent={() => setAiDrawerOpen(true)}
        onOpenImportExport={() => setImportExportOpen(true)}
        onOpenImportDb={() => {
          setSelectedTable('');
          setActiveTab('db_import');
        }}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onDisconnect={async () => {
          await api.disconnect(connection.id);
          setConnection(null);
          setSelectedDb('');
          setSelectedTable('');
        }}
      >
        {!selectedDb ? (
          <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center">
            <p className="text-sm font-medium text-[var(--color-foreground)]">
              Pilih atau buat database di sidebar kiri untuk memulai
            </p>
          </div>
        ) : !selectedTable ? (
          activeTab === 'create_table' ? (
            <CreateTablePage
              connId={connection.id}
              database={selectedDb}
              existingTables={tables.map((t) => t.name)}
              onCancel={() => setActiveTab('db_tables')}
              onCreated={(tableName) => {
                void loadTables(connection.id, selectedDb).then(() => {
                  setSelectedTable(tableName);
                  setActiveTab('schema');
                });
              }}
            />
          ) : activeTab === 'db_sql' ? (
            <SqlWorkspace
              connId={connection.id}
              engine={connection.engine}
              database={selectedDb}
              tableNames={tables.map((t) => t.name)}
              scope="database"
            />
          ) : activeTab === 'db_import' ? (
            <DatabaseImport
              connId={connection.id}
              engine={connection.engine}
              database={selectedDb}
              onImported={(targetDb, isNewDb) => {
                if (isNewDb) {
                  void loadDatabases(connection.id, targetDb);
                } else {
                  void loadTables(connection.id, selectedDb);
                }
              }}
            />
          ) : activeTab === 'db_objects' ? (
            <DatabaseObjects
              connId={connection.id}
              database={selectedDb}
              tableNames={tables.map((t) => t.name)}
            />
          ) : activeTab === 'db_search' ? (
            <GlobalSearch
              connId={connection.id}
              database={selectedDb}
              onOpenTable={(tbl) => {
                setSelectedTable(tbl);
                setActiveTab('data');
              }}
            />
          ) : activeTab === 'db_tools' ? (
            <ServerAndDiffTools
              connId={connection.id}
              databases={databases}
              currentDb={selectedDb}
              onSchemaMigrated={(targetDb) => {
                if (targetDb === selectedDb) {
                  void loadTables(connection.id, selectedDb);
                }
              }}
            />
          ) : activeTab === 'users' ? (
            <UserManager connId={connection.id} database={selectedDb} />
          ) : activeTab === 'db_operations' ? (
            <DatabaseOperations
              connId={connection.id}
              engine={connection.engine}
              database={selectedDb}
              tableNames={tables.map((t) => t.name)}
              onDatabaseRenamed={(newName) => {
                setSelectedTable('');
                void loadDatabases(connection.id, newName);
              }}
              onDatabaseCopied={(targetName, openTarget) => {
                void loadDatabases(connection.id, openTarget ? targetName : selectedDb).then(() => {
                  if (openTarget) {
                    setSelectedTable('');
                    setActiveTab('db_tables');
                  }
                });
              }}
              onDatabaseDropped={() => {
                setSelectedTable('');
                setActiveTab('db_tables');
                setSelectedDb('');
                void loadDatabases(connection.id);
              }}
              onTablesChanged={() => {
                void loadTables(connection.id, selectedDb);
              }}
            />
          ) : activeTab === 'designer' ? (
            <SchemaDesigner
              connId={connection.id}
              database={selectedDb}
              onOpenTable={(tbl, tab) => {
                setSelectedTable(tbl);
                setActiveTab(tab);
              }}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--color-foreground)]">
                    Daftar Tabel di {selectedDb}
                  </h2>
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    Anda berada di level database. Gunakan tab SQL Database untuk query lintas tabel, atau pilih tabel untuk membuka datanya.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('create_table')}
                  className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-on-accent)]"
                >
                  + Buat Tabel Baru
                </button>
              </div>
              {tables.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center">
                  <p className="text-sm font-medium text-[var(--color-foreground)]">
                    Database {selectedDb} belum memiliki tabel
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Nama Tabel</th>
                        <th className="px-4 py-2.5">Perkiraan Baris</th>
                        <th className="px-4 py-2.5 text-right">Buka</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tables.map((t) => (
                        <tr
                          key={t.name}
                          className="border-b border-[var(--color-border)]/60 last:border-b-0 hover:bg-[var(--color-muted)]/40"
                        >
                          <td className="px-4 py-2.5 font-mono font-semibold text-[var(--color-foreground)]">
                            {t.name}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[var(--color-muted-foreground)]">
                            {t.rowCountEstimate}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTable(t.name);
                                  setActiveTab('data');
                                }}
                                className="rounded border border-[var(--color-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                              >
                                Data
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTable(t.name);
                                  setActiveTab('schema');
                                }}
                                className="rounded border border-[var(--color-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                              >
                                Struktur
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTable(t.name);
                                  setActiveTab('table_sql');
                                }}
                                className="rounded border border-[var(--color-border)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                              >
                                SQL Tabel
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        ) : activeTab === 'table_sql' ? (
          <SqlWorkspace
            connId={connection.id}
            engine={connection.engine}
            database={selectedDb}
            tableNames={tables.map((t) => t.name)}
            selectedTable={selectedTable}
            scope="table"
          />
        ) : activeTab === 'data' ? (
          <DataBrowser
            connId={connection.id}
            database={selectedDb}
            table={selectedTable}
          />
        ) : (
          <SchemaView
            connId={connection.id}
            database={selectedDb}
            table={selectedTable}
            existingTables={tables.map((t) => t.name)}
            onTableDropped={() => {
              setSelectedTable('');
              setActiveTab('db_tables');
              void loadTables(connection.id, selectedDb);
            }}
            onTableRenamed={(newName) => {
              void loadTables(connection.id, selectedDb).then(() => setSelectedTable(newName));
            }}
            onTablesChanged={() => {
              void loadTables(connection.id, selectedDb);
            }}
          />
        )}
      </WorkspaceLayout>

      <Modal open={createDbOpen} title="Buat Database Baru" onClose={() => setCreateDbOpen(false)}>
        <form onSubmit={(e) => void handleCreateDb(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
              Nama Database
            </label>
            <input
              required
              value={newDbName}
              onChange={(e) => setNewDbName(e.target.value)}
              placeholder="misal: toko_online"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateDbOpen(false)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[38px] rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)]"
            >
              Buat Database
            </button>
          </div>
        </form>
      </Modal>

      {selectedDb && selectedTable && (
        <ImportExportModal
          open={importExportOpen}
          connId={connection.id}
          database={selectedDb}
          table={selectedTable}
          onClose={() => setImportExportOpen(false)}
          onImported={() => void loadTables(connection.id, selectedDb)}
        />
      )}

      <AiAssistantDrawer
        open={aiDrawerOpen}
        connId={connection.id}
        database={selectedDb}
        onClose={() => setAiDrawerOpen(false)}
        onSchemaChanged={() => {
          if (selectedDb) void loadTables(connection.id, selectedDb);
        }}
      />

      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={paletteItems}
        placeholder="Cari nama tabel, buka SQL, Designer, atau AI Agent..."
      />
    </Suspense>
  );
}
