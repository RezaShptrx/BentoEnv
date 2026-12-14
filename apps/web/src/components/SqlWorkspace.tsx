import { MySQL, PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import {
  formatSql,
  type EngineType,
  type FriendlyError,
  type QueryResult,
  type SavedSnippet,
  type SqlRiskReport,
} from '@simpledb/core';
import CodeMirror from '@uiw/react-codemirror';
import {
  BarChart3,
  Bookmark,
  BookmarkPlus,
  Code2,
  Database,
  Download,
  Gauge,
  History,
  Lock,
  Play,
  Plus,
  Puzzle,
  ShieldAlert,
  Sparkles,
  Table2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';
import { QueryChart } from './QueryChart.js';
import { SqlBlockBuilder } from './SqlBlockBuilder.js';

interface SqlWorkspaceProps {
  connId: string;
  engine?: EngineType;
  database: string;
  tableNames: string[];
  selectedTable?: string;
  scope: 'database' | 'table';
}

interface QueryTab {
  id: string;
  title: string;
  sql: string;
  result: QueryResult | null;
}

interface QueryShortcut {
  label: string;
  description: string;
  tableOnly: boolean;
  buildSql: (table: string) => string;
}

const QUERY_SHORTCUTS: QueryShortcut[] = [
  {
    label: 'SELECT *',
    description: 'Ambil 25 baris pertama',
    tableOnly: true,
    buildSql: (t) => `SELECT * FROM \`${t}\` LIMIT 25;`,
  },
  {
    label: 'WHERE',
    description: 'Filter baris dengan kondisi',
    tableOnly: true,
    buildSql: (t) => `SELECT * FROM \`${t}\` WHERE \`kolom\` = 'nilai' LIMIT 25;`,
  },
  {
    label: 'COUNT',
    description: 'Hitung jumlah baris',
    tableOnly: true,
    buildSql: (t) => `SELECT COUNT(*) AS total FROM \`${t}\`;`,
  },
  {
    label: 'GROUP BY',
    description: 'Kelompokkan dan hitung data',
    tableOnly: true,
    buildSql: (t) => `SELECT \`kolom\`, COUNT(*) AS jumlah FROM \`${t}\` GROUP BY \`kolom\`;`,
  },
  {
    label: 'JOIN',
    description: 'Gabungkan dua tabel',
    tableOnly: false,
    buildSql: (t) =>
      `SELECT a.*, b.*\nFROM \`${t}\` a\nINNER JOIN \`tabel_lain\` b ON a.\`id\` = b.\`${t}_id\`\nLIMIT 25;`,
  },
  {
    label: 'INSERT',
    description: 'Tambah baris baru',
    tableOnly: true,
    buildSql: (t) => `INSERT INTO \`${t}\` (\`kolom1\`, \`kolom2\`) VALUES ('nilai1', 'nilai2');`,
  },
  {
    label: 'UPDATE',
    description: 'Ubah baris tertentu',
    tableOnly: true,
    buildSql: (t) => `UPDATE \`${t}\` SET \`kolom\` = 'nilai_baru' WHERE \`id\` = 1;`,
  },
  {
    label: 'DELETE',
    description: 'Hapus baris tertentu',
    tableOnly: true,
    buildSql: (t) => `DELETE FROM \`${t}\` WHERE \`id\` = 1;`,
  },
  {
    label: 'CREATE TABLE',
    description: 'Buat tabel baru',
    tableOnly: false,
    buildSql: () =>
      `CREATE TABLE \`tabel_baru\` (\n  \`id\` INT NOT NULL AUTO_INCREMENT,\n  \`nama\` VARCHAR(255) NOT NULL,\n  \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (\`id\`)\n);`,
  },
  {
    label: 'ALTER ADD',
    description: 'Tambah kolom ke tabel',
    tableOnly: false,
    buildSql: (t) => `ALTER TABLE \`${t}\` ADD COLUMN \`kolom_baru\` VARCHAR(255) NULL;`,
  },
  {
    label: 'DESCRIBE',
    description: 'Lihat detail kolom tabel',
    tableOnly: true,
    buildSql: (t) => `DESCRIBE \`${t}\`;`,
  },
  {
    label: 'SHOW TABLES',
    description: 'Tampilkan semua tabel',
    tableOnly: false,
    buildSql: () => 'SHOW TABLES;',
  },
];

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function SqlWorkspace({
  connId,
  engine = 'mysql',
  database,
  tableNames,
  selectedTable,
  scope,
}: SqlWorkspaceProps) {
  const targetTable = selectedTable || tableNames[0] || 'nama_tabel';
  const defaultSql =
    scope === 'table' || tableNames[0] ? `SELECT * FROM \`${targetTable}\` LIMIT 25;` : 'SHOW TABLES;';

  const tabsStorageKey = `simpledb:sql-tabs:${connId}:${database || 'global'}:${scope}:${targetTable}`;
  const [sqlMode, setSqlMode] = useState<'editor' | 'builder'>('editor');
  const [resultView, setResultView] = useState<'table' | 'chart'>('table');
  const [tabs, setTabs] = useState<QueryTab[]>(() => {
    try {
      const saved = localStorage.getItem(tabsStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Array<{ id: string; title: string; sql: string }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((t) => ({ id: t.id, title: t.title, sql: t.sql, result: null }));
        }
      }
    } catch {
      // Abaikan storage rusak
    }
    return [{ id: 'tab-1', title: 'Query 1', sql: defaultSql, result: null }];
  });
  const [activeTabId, setActiveTabId] = useState(() => tabs[0]?.id ?? 'tab-1');
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [snippets, setSnippets] = useState<SavedSnippet[]>([]);
  const [snippetModalOpen, setSnippetModalOpen] = useState(false);
  const [snippetName, setSnippetName] = useState('');
  const [showSnippetsBar, setShowSnippetsBar] = useState(false);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [riskReport, setRiskReport] = useState<SqlRiskReport | null>(null);
  const [pendingExplainSql, setPendingExplainSql] = useState<string | null>(null);

  useEffect(() => {
    try {
      const serializable = tabs.map(({ id, title, sql: tabSql }) => ({ id, title, sql: tabSql }));
      localStorage.setItem(tabsStorageKey, JSON.stringify(serializable));
    } catch {
      // Abaikan jika quota localStorage penuh
    }
  }, [tabs, tabsStorageKey]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const queryText = activeTab?.sql ?? '';
  const result = activeTab?.result ?? null;

  const updateActiveTab = (patch: Partial<QueryTab>) => {
    setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, ...patch } : t)));
  };

  useEffect(() => {
    setError(null);
    setTabs([
      {
        id: 'tab-1',
        title: 'Query 1',
        sql:
          scope === 'table'
            ? `SELECT * FROM \`${targetTable}\` LIMIT 25;`
            : tableNames[0]
              ? `SELECT * FROM \`${targetTable}\` LIMIT 25;`
              : 'SHOW TABLES;',
        result: null,
      },
    ]);
    setActiveTabId('tab-1');
  }, [scope, targetTable]);

  useEffect(() => {
    void api
      .listSnippets()
      .then((res) => setSnippets(res.snippets))
      .catch(() => {});
  }, []);

  const runSqlText = async (sqlToRun: string, confirmDestructive = false, recordHistory = true) => {
    if (!sqlToRun.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.executeQuery(connId, database || undefined, sqlToRun, confirmDestructive, {
        scope,
        allowedTable: scope === 'table' ? targetTable : undefined,
      });
      updateActiveTab({ result: res.result });
      setRiskReport(null);
      setPendingExplainSql(null);
      if (recordHistory) {
        setHistory((prev) => [sqlToRun, ...prev.filter((q) => q !== sqlToRun)].slice(0, 10));
      }
    } catch (err) {
      if (err instanceof ApiError && err.requiresConfirmation && err.riskReport) {
        setRiskReport(err.riskReport);
        setPendingExplainSql(sqlToRun);
      } else {
        setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menjalankan query.');
      }
    } finally {
      setRunning(false);
    }
  };

  const handleExplain = () => {
    const trimmed = queryText.trim().replace(/;+\s*$/, '');
    if (!trimmed) return;
    const explainSql = /^EXPLAIN\b/i.test(trimmed)
      ? trimmed
      : engine === 'sqlite'
        ? `EXPLAIN QUERY PLAN ${trimmed}`
        : `EXPLAIN ${trimmed}`;
    setResultView('table');
    void runSqlText(explainSql, false, false);
  };

  const handleAddTab = useCallback(() => {
    setTabs((prev) => {
      const nextNum = prev.length + 1;
      const id = `tab-${Date.now()}`;
      setActiveTabId(id);
      return [...prev, { id, title: `Query ${nextNum}`, sql: defaultSql, result: null }];
    });
  }, [defaultSql]);

  const handleCloseTab = useCallback(
    (id: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === id);
        const nextTabs = prev.filter((t) => t.id !== id);
        if (activeTabId === id) {
          setActiveTabId(nextTabs[Math.max(0, idx - 1)].id);
        }
        return nextTabs;
      });
    },
    [activeTabId],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleAddTab();
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        handleCloseTab(activeTab.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleAddTab, handleCloseTab, activeTab.id]);

  const handleSaveSnippet = async (e: FormEvent) => {
    e.preventDefault();
    if (!snippetName.trim() || !queryText.trim()) return;
    const res = await api.saveSnippet(snippetName.trim(), queryText, database || undefined);
    setSnippets((prev) => [res.snippet, ...prev]);
    setSnippetName('');
    setSnippetModalOpen(false);
    setShowSnippetsBar(true);
  };

  const handleDeleteSnippet = async (id: string) => {
    await api.deleteSnippet(id);
    setSnippets((prev) => prev.filter((s) => s.id !== id));
  };

  const exportResultCsv = () => {
    if (!result || result.columns.length === 0) return;
    const header = result.columns.map(toCsvCell).join(',');
    const body = result.rows
      .map((r) => result.columns.map((c) => toCsvCell(r[c])).join(','))
      .join('\n');
    downloadBlob(`query-result-${Date.now()}.csv`, `${header}\n${body}`, 'text/csv;charset=utf-8');
  };

  const exportResultJson = () => {
    if (!result) return;
    downloadBlob(
      `query-result-${Date.now()}.json`,
      JSON.stringify(result.rows, null, 2),
      'application/json',
    );
  };

  const visibleShortcuts =
    scope === 'table' ? QUERY_SHORTCUTS.filter((s) => s.tableOnly) : QUERY_SHORTCUTS;

  const schemaMap =
    scope === 'table'
      ? { [targetTable]: [] }
      : Object.fromEntries(tableNames.map((t) => [t, []]));

  const dialect = engine === 'postgres' ? PostgreSQL : engine === 'sqlite' ? SQLite : MySQL;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--color-foreground)]">
              {scope === 'table' ? `SQL Tabel: ${targetTable}` : `SQL Database: ${database || 'Global'}`}
            </h2>
            {scope === 'table' ? (
              <span className="inline-flex items-center gap-1 rounded bg-amber-400/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                <Lock className="h-3 w-3" />
                Khusus data tabel {targetTable}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-[#22C55E]/15 px-2 py-0.5 text-[11px] font-medium text-[var(--color-accent)]">
                <Database className="h-3 w-3" />
                Akses semua tabel & semua query
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--color-muted-foreground)]">
            {scope === 'table'
              ? `Hanya dapat menjalankan SELECT, INSERT, UPDATE, DELETE, atau DESCRIBE pada tabel "${targetTable}".`
              : 'Dapat mengakses seluruh tabel, JOIN, CREATE/ALTER/DROP, dan query database lengkap.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-0.5">
            <button
              type="button"
              onClick={() => setSqlMode('editor')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-3 text-xs font-medium ${
                sqlMode === 'editor'
                  ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Editor SQL
            </button>
            <button
              type="button"
              onClick={() => setSqlMode('builder')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-3 text-xs font-medium ${
                sqlMode === 'builder'
                  ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
              }`}
            >
              <Puzzle className="h-3.5 w-3.5" />
              Mode Puzzle SQL
            </button>
          </div>

          {sqlMode === 'editor' && (
            <>
              <button
                type="button"
                onClick={() => updateActiveTab({ sql: formatSql(queryText) })}
                title="Rapikan format penulisan SQL"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                Format
              </button>
              <button
                type="button"
                disabled={running || !queryText.trim()}
                onClick={handleExplain}
                title="Analisis rencana eksekusi query (EXPLAIN)"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-50"
              >
                <Gauge className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                Explain
              </button>
              <button
                type="button"
                onClick={() => setShowSnippetsBar((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
              >
                <Bookmark className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                Snippets ({snippets.length})
              </button>
              <button
                type="button"
                disabled={!queryText.trim()}
                onClick={() => {
                  setSnippetName('');
                  setSnippetModalOpen(true);
                }}
                title="Simpan query ini ke daftar snippet"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-40"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Simpan
              </button>
            </>
          )}

          <button
            type="button"
            disabled={running || !queryText.trim()}
            onClick={() => void runSqlText(queryText, false, true)}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Menjalankan...' : 'Jalankan SQL'}
          </button>
        </div>
      </div>

      {/* Multi-Tab Query Bar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--color-border)] pb-2">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                isActive
                  ? 'border-[var(--color-accent)] bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                  : 'border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
              }`}
            >
              {renamingTabId === tab.id ? (
                <input
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = renameDraft.trim();
                    if (trimmed) {
                      setTabs((prev) =>
                        prev.map((item) => (item.id === tab.id ? { ...item, title: trimmed } : item)),
                      );
                    }
                    setRenamingTabId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenamingTabId(null);
                  }}
                  className="w-24 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-1 py-0.5 text-xs"
                />
              ) : (
                <button
                  type="button"
                  title="Klik 2x untuk ubah nama tab"
                  onDoubleClick={() => {
                    setRenamingTabId(tab.id);
                    setRenameDraft(tab.title);
                  }}
                  onClick={() => setActiveTabId(tab.id)}
                >
                  {tab.title}
                </button>
              )}
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={`Tutup ${tab.title}`}
                  onClick={() => handleCloseTab(tab.id)}
                  className="rounded p-0.5 hover:bg-[var(--color-background)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={handleAddTab}
          className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--color-border)] px-2.5 py-1 text-xs text-[var(--color-muted-foreground)] hover:border-[var(--color-accent)] hover:text-[var(--color-foreground)]"
        >
          <Plus className="h-3 w-3" />
          Tab Baru
        </button>
      </div>

      {showSnippetsBar && (
        <div className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--color-foreground)]">
              Query Tersimpan (Snippets)
            </span>
            <button
              type="button"
              onClick={() => setShowSnippetsBar(false)}
              className="text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              Tutup
            </button>
          </div>
          {snippets.length === 0 ? (
            <p className="text-[var(--color-muted-foreground)]">
              Belum ada snippet tersimpan. Klik tombol "Simpan" untuk menyimpan query saat ini.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {snippets.map((sn) => (
                <div
                  key={sn.id}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      updateActiveTab({ sql: sn.sql });
                      setSqlMode('editor');
                    }}
                    title={sn.sql}
                    className="font-medium text-[var(--color-foreground)] hover:text-[var(--color-accent)]"
                  >
                    {sn.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus snippet ${sn.name}`}
                    onClick={() => void handleDeleteSnippet(sn.id)}
                    className="text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sqlMode === 'builder' ? (
        <SqlBlockBuilder
          tableNames={tableNames}
          targetTable={targetTable}
          scope={scope}
          onSqlChange={(compiled) => updateActiveTab({ sql: compiled })}
        />
      ) : (
        <>
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--color-muted-foreground)]">
              <Zap className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              <span>
                Shortcut Query ({scope === 'table' ? `Tabel: ${targetTable}` : `Database: ${database}`})
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleShortcuts.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  title={sc.description}
                  onClick={() => updateActiveTab({ sql: sc.buildSql(targetTable) })}
                  className="rounded border border-[var(--color-border)] bg-[var(--color-muted)]/70 px-2.5 py-1 font-mono text-xs text-[var(--color-foreground)] hover:border-[var(--color-accent)] hover:bg-[var(--color-muted)]"
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]"
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void runSqlText(queryText, false, true);
              }
            }}
          >
            <CodeMirror
              value={queryText}
              height="190px"
              theme="dark"
              extensions={[sql({ dialect, schema: schemaMap })]}
              onChange={(val) => updateActiveTab({ sql: val })}
            />
          </div>
        </>
      )}

      {history.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="inline-flex items-center gap-1 text-[var(--color-muted-foreground)]">
            <History className="h-3.5 w-3.5" />
            Riwayat:
          </span>
          {history.slice(0, 4).map((q, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                updateActiveTab({ sql: q });
                setSqlMode('editor');
              }}
              className="max-w-[220px] truncate rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1 font-mono text-[11px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {result && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-xs text-[var(--color-muted-foreground)]">
              Selesai dalam {result.durationMs} ms ·{' '}
              {result.affectedRows !== undefined
                ? `${result.affectedRows} baris terpengaruh`
                : `${result.rows.length} baris ditampilkan`}
            </p>
            {result.columns.length > 0 && result.rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={exportResultCsv}
                  className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={exportResultJson}
                  className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1 text-xs hover:bg-[var(--color-muted)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON
                </button>
                <div className="flex items-center rounded border border-[var(--color-border)] bg-[var(--color-card)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setResultView('table')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                      resultView === 'table'
                        ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                        : 'text-[var(--color-muted-foreground)]'
                    }`}
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    Tabel
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultView('chart')}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                      resultView === 'chart'
                        ? 'bg-[var(--color-muted)] font-semibold text-[var(--color-foreground)]'
                        : 'text-[var(--color-muted-foreground)]'
                    }`}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    Grafik
                  </button>
                </div>
              </div>
            )}
          </div>
          {result.columns.length > 0 &&
            (resultView === 'chart' ? (
              <QueryChart result={result} />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                    <tr>
                      {result.columns.map((c) => (
                        <th key={c} className="whitespace-nowrap px-3 py-2 font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r, i) => (
                      <tr key={i} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                        {result.columns.map((c) => (
                          <td key={c} className="max-w-[240px] truncate whitespace-nowrap px-3 py-2 font-mono">
                            {r[c] === null ? 'NULL' : String(r[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </div>
      )}

      <Modal
        open={snippetModalOpen}
        title="Simpan Query Snippet"
        onClose={() => setSnippetModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSaveSnippet(e)} className="space-y-4 text-xs">
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Snippet</label>
            <input
              required
              autoFocus
              value={snippetName}
              onChange={(e) => setSnippetName(e.target.value)}
              placeholder="misal: Laporan Penjualan Bulanan"
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-foreground)]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSnippetModalOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              Simpan Snippet
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!riskReport}
        title="Peringatan Safe Guard"
        onClose={() => setRiskReport(null)}
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-2.5 rounded-md border border-[var(--color-destructive)] bg-[#EF4444]/10 p-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-destructive)]" />
            <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--color-foreground)]">
              {riskReport?.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Pastikan Anda sudah memeriksa query dengan benar sebelum melanjutkan.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRiskReport(null)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batalkan
            </button>
            <button
              type="button"
              onClick={() => void runSqlText(pendingExplainSql ?? queryText, true, true)}
              className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-black"
            >
              Tetap Jalankan
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
