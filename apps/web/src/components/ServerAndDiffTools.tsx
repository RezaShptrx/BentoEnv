import type {
  FriendlyError,
  SchemaDiffResult,
  ServerStatusInfo,
  ServerVariableInfo,
  TrackingLogEntry,
} from '@simpledb/core';
import {
  Activity,
  CheckCircle2,
  GitCompare,
  History,
  Play,
  RefreshCw,
  Skull,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';

interface ServerAndDiffToolsProps {
  connId: string;
  databases: string[];
  currentDb: string;
  onSchemaMigrated: (targetDb: string) => void;
}

function formatDuration(seconds?: number): string {
  if (seconds === undefined) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}j ${m}m ${s}d`;
}

export function ServerAndDiffTools({
  connId,
  databases,
  currentDb,
  onSchemaMigrated,
}: ServerAndDiffToolsProps) {
  const [subTab, setSubTab] = useState<'monitor' | 'variables' | 'tracking' | 'diff'>('monitor');
  const [status, setStatus] = useState<ServerStatusInfo | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [variables, setVariables] = useState<ServerVariableInfo[]>([]);
  const [varFilter, setVarFilter] = useState('');
  const [editingVar, setEditingVar] = useState<{ name: string; value: string } | null>(null);

  const [trackingLogs, setTrackingLogs] = useState<TrackingLogEntry[]>([]);
  const [trackingDbOnly, setTrackingDbOnly] = useState(false);

  const [sourceDb, setSourceDb] = useState(currentDb);
  const [targetDb, setTargetDb] = useState(
    databases.find((d) => d !== currentDb) ?? currentDb,
  );
  const [diff, setDiff] = useState<SchemaDiffResult | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [applyingMigration, setApplyingMigration] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setError(null);
    try {
      const res = await api.getServerStatus(connId);
      setStatus(res.status);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal mengambil status server.',
      );
    } finally {
      setLoadingStatus(false);
    }
  }, [connId]);

  const loadVariables = useCallback(async () => {
    setLoadingStatus(true);
    setError(null);
    try {
      const res = await api.getServerVariables(connId);
      setVariables(res.variables);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal mengambil variabel server.',
      );
    } finally {
      setLoadingStatus(false);
    }
  }, [connId]);

  const loadTracking = useCallback(async () => {
    setLoadingStatus(true);
    setError(null);
    try {
      const res = await api.getTrackingLogs(connId, trackingDbOnly ? currentDb : undefined);
      setTrackingLogs(res.logs);
    } catch {
      setTrackingLogs([]);
    } finally {
      setLoadingStatus(false);
    }
  }, [connId, currentDb, trackingDbOnly]);

  useEffect(() => {
    if (subTab === 'monitor') void loadStatus();
    if (subTab === 'variables') void loadVariables();
    if (subTab === 'tracking') void loadTracking();
  }, [subTab, loadStatus, loadVariables, loadTracking]);

  const filteredVariables = useMemo(() => {
    const q = varFilter.trim().toLowerCase();
    if (!q) return variables.slice(0, 150);
    return variables
      .filter((v) => v.name.toLowerCase().includes(q) || v.value.toLowerCase().includes(q))
      .slice(0, 150);
  }, [variables, varFilter]);

  const handleSaveVariable = async () => {
    if (!editingVar) return;
    setError(null);
    setNotice(null);
    try {
      await api.setServerVariable(connId, editingVar.name, editingVar.value);
      setNotice(`Variabel ${editingVar.name} diubah menjadi "${editingVar.value}".`);
      setEditingVar(null);
      await loadVariables();
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal mengubah variabel server.',
      );
    }
  };

  const handleCompare = async () => {
    if (!sourceDb || !targetDb) return;
    setLoadingDiff(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.getSchemaDiff(connId, sourceDb, targetDb);
      setDiff(res.diff);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal membandingkan skema database.',
      );
    } finally {
      setLoadingDiff(false);
    }
  };

  const handleApplyMigration = async () => {
    if (!diff || !diff.migrationSql.trim()) return;
    setApplyingMigration(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.importSql(connId, diff.targetDatabase, diff.migrationSql, {
        disableForeignKeyChecks: true,
        continueOnError: false,
      });
      setNotice(
        `Migrasi ke "${diff.targetDatabase}" selesai (${res.executed} perintah dijalankan).`,
      );
      onSchemaMigrated(diff.targetDatabase);
      await handleCompare();
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal menjalankan SQL migrasi.',
      );
    } finally {
      setApplyingMigration(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-foreground)]">
            Alat Server, Tracking & Migrasi
          </h2>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Pantau proses & variabel server, lihat riwayat perubahan (Tracking), atau bandingkan skema antar database.
          </p>
        </div>

        <div className="flex flex-wrap items-center rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-0.5 text-xs">
          {(
            [
              { id: 'monitor', label: 'Monitor & Status', icon: Activity },
              { id: 'variables', label: 'Variabel', icon: SlidersHorizontal },
              { id: 'tracking', label: 'Tracking', icon: History },
              { id: 'diff', label: 'Schema Diff', icon: GitCompare },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded px-3 font-medium ${
                subTab === id
                  ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                  : 'text-[var(--color-muted-foreground)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-[var(--color-accent)]/50 bg-[#22C55E]/10 p-3 text-xs text-[var(--color-foreground)]">
          <CheckCircle2 className="h-4 w-4 text-[var(--color-accent)]" />
          {notice}
        </div>
      )}

      {subTab === 'monitor' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded bg-[var(--color-muted)] px-2.5 py-1 font-mono">
                Versi: <strong>{status?.version ?? '—'}</strong>
              </span>
              <span className="rounded bg-[var(--color-muted)] px-2.5 py-1 font-mono">
                Uptime: <strong>{formatDuration(status?.uptimeSeconds)}</strong>
              </span>
              <span className="rounded bg-[var(--color-muted)] px-2.5 py-1 font-mono">
                Koneksi Aktif: <strong>{status?.activeConnections ?? '—'}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loadingStatus}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-medium hover:bg-[var(--color-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
              Segarkan Proses
            </button>
          </div>

          {status?.metrics && status.metrics.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {status.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs"
                >
                  <p className="truncate text-[11px] text-[var(--color-muted-foreground)]">
                    {m.label}
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[var(--color-foreground)]">
                    {Number(m.value).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                <tr>
                  <th className="px-3 py-2">PID / ID</th>
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2">Database</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Durasi</th>
                  <th className="px-3 py-2">Query</th>
                  <th className="px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {!status || status.processes.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-6 text-center text-[var(--color-muted-foreground)]"
                    >
                      Tidak ada proses aktif lain yang dilaporkan engine ini.
                    </td>
                  </tr>
                ) : (
                  status.processes.map((proc) => (
                    <tr
                      key={String(proc.id)}
                      className="border-b border-[var(--color-border)]/60 last:border-b-0"
                    >
                      <td className="px-3 py-2 font-mono font-semibold">{proc.id}</td>
                      <td className="px-3 py-2 font-mono">{proc.user}</td>
                      <td className="px-3 py-2 font-mono">{proc.database ?? '—'}</td>
                      <td className="px-3 py-2">{proc.state || proc.command}</td>
                      <td className="px-3 py-2 font-mono">{proc.timeSeconds}s</td>
                      <td className="max-w-[260px] truncate px-3 py-2 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                        {proc.query ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.killProcess(connId, proc.id);
                            await loadStatus();
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[var(--color-destructive)]/60 px-2 py-0.5 text-[11px] text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                        >
                          <Skull className="h-3 w-3" />
                          Kill
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {status?.engines && status.engines.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
                <h3 className="mb-2 text-sm font-semibold text-[var(--color-foreground)]">
                  Storage Engines
                </h3>
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {status.engines.map((eng) => (
                    <div
                      key={eng.name}
                      className="flex items-center justify-between border-b border-[var(--color-border)]/50 pb-1 last:border-b-0"
                    >
                      <span className="font-mono font-semibold">{eng.name}</span>
                      <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                        {eng.support}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              {status.charsets && status.charsets.length > 0 && (
                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
                  <h3 className="mb-2 text-sm font-semibold text-[var(--color-foreground)]">
                    Character Sets ({status.charsets.length})
                  </h3>
                  <div className="max-h-52 space-y-1.5 overflow-y-auto">
                    {status.charsets.map((cs) => (
                      <div
                        key={cs.name}
                        className="flex items-center justify-between border-b border-[var(--color-border)]/50 pb-1 last:border-b-0"
                      >
                        <span className="font-mono font-semibold">{cs.name}</span>
                        <span className="font-mono text-[11px] text-[var(--color-muted-foreground)]">
                          {cs.defaultCollation}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : subTab === 'variables' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
            <input
              value={varFilter}
              onChange={(e) => setVarFilter(e.target.value)}
              placeholder="Cari nama variabel (misal: max_connections, timeout)..."
              className="min-w-[240px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-1.5 font-mono"
            />
            <button
              type="button"
              onClick={() => void loadVariables()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-border)] px-3 hover:bg-[var(--color-muted)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Muat Ulang
            </button>
          </div>

          <div className="max-h-[480px] overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                <tr>
                  <th className="px-3 py-2">Nama Variabel</th>
                  <th className="px-3 py-2">Nilai</th>
                  <th className="px-3 py-2 text-right">Ubah</th>
                </tr>
              </thead>
              <tbody>
                {filteredVariables.map((v) => {
                  const isEditing = editingVar?.name === v.name;
                  return (
                    <tr key={v.name} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                      <td className="px-3 py-1.5 font-mono font-semibold">{v.name}</td>
                      <td className="max-w-[320px] truncate px-3 py-1.5 font-mono">
                        {isEditing ? (
                          <input
                            value={editingVar.value}
                            onChange={(e) =>
                              setEditingVar({ name: v.name, value: e.target.value })
                            }
                            className="w-full rounded border border-[var(--color-accent)] bg-[var(--color-background)] px-2 py-1"
                          />
                        ) : (
                          v.value || '—'
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        {isEditing ? (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => void handleSaveVariable()}
                              className="rounded bg-[var(--color-accent)] px-2 py-0.5 font-semibold text-[var(--color-on-accent)]"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingVar(null)}
                              className="rounded border border-[var(--color-border)] px-2 py-0.5"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          !v.name.startsWith('PRAGMA') && (
                            <button
                              type="button"
                              onClick={() => setEditingVar({ name: v.name, value: v.value })}
                              className="rounded border border-[var(--color-border)] px-2 py-0.5 hover:border-[var(--color-accent)]"
                            >
                              Edit
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'tracking' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={trackingDbOnly}
                onChange={(e) => setTrackingDbOnly(e.target.checked)}
              />
              Hanya tampilkan aktivitas untuk database <strong>{currentDb}</strong>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void loadTracking()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[var(--color-border)] px-2.5 hover:bg-[var(--color-muted)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Segarkan
              </button>
              <button
                type="button"
                onClick={async () => {
                  await api.clearTrackingLogs(connId);
                  setTrackingLogs([]);
                }}
                className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[var(--color-destructive)]/60 px-2.5 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Bersihkan Log
              </button>
            </div>
          </div>

          <div className="max-h-[480px] overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
            {trackingLogs.length === 0 ? (
              <p className="p-8 text-center text-xs text-[var(--color-muted-foreground)]">
                Belum ada riwayat perubahan DDL/DML yang tercatat untuk koneksi ini.
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                  <tr>
                    <th className="px-3 py-2">Waktu</th>
                    <th className="px-3 py-2">Aksi</th>
                    <th className="px-3 py-2">Target</th>
                    <th className="px-3 py-2">Ringkasan</th>
                  </tr>
                </thead>
                <tbody>
                  {trackingLogs.map((log) => (
                    <tr key={log.id} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {[log.database, log.table].filter(Boolean).join('.') || '—'}
                      </td>
                      <td className="px-3 py-2">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-[var(--color-muted-foreground)]">
                Database Sumber (Acuan)
              </label>
              <select
                value={sourceDb}
                onChange={(e) => setSourceDb(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                {databases.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[180px] flex-1">
              <label className="mb-1 block text-[var(--color-muted-foreground)]">
                Database Target (Yang Disamakan)
              </label>
              <select
                value={targetDb}
                onChange={(e) => setTargetDb(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                {databases.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={loadingDiff || !sourceDb || !targetDb}
              onClick={() => void handleCompare()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
            >
              <GitCompare className="h-3.5 w-3.5" />
              {loadingDiff ? 'Membandingkan...' : 'Bandingkan Skema'}
            </button>
          </div>

          {diff && (
            <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--color-foreground)]">
                  Hasil Perbandingan: {diff.sourceDatabase} → {diff.targetDatabase} ({diff.items.length} perbedaan)
                </h3>
                {diff.migrationSql.trim() && (
                  <button
                    type="button"
                    disabled={applyingMigration}
                    onClick={() => void handleApplyMigration()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {applyingMigration ? 'Menerapkan...' : `Terapkan ke ${diff.targetDatabase}`}
                  </button>
                )}
              </div>

              {diff.items.length === 0 ? (
                <p className="text-[var(--color-accent)]">
                  Skema kedua database sudah identik (tabel dan kolom sama).
                </p>
              ) : (
                <>
                  <ul className="space-y-1.5">
                    {diff.items.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5"
                      >
                        <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                          {item.kind}
                        </span>
                        <span className="text-[var(--color-foreground)]">{item.detail}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--color-muted-foreground)]">
                        SQL Migrasi Dihasilkan:
                      </span>
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard?.writeText(diff.migrationSql)}
                        className="rounded border border-[var(--color-border)] px-2.5 py-1 hover:bg-[var(--color-muted)]"
                      >
                        Salin SQL
                      </button>
                    </div>
                    <pre className="max-h-60 overflow-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-[11px] text-[var(--color-foreground)]">
                      {diff.migrationSql}
                    </pre>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
