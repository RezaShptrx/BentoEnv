import type { DbObjectsSummary, FriendlyError } from '@simpledb/core';
import { CalendarClock, Code2, Eye, Layers, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface DatabaseObjectsProps {
  connId: string;
  database: string;
  tableNames?: string[];
}

export function DatabaseObjects({ connId, database, tableNames = [] }: DatabaseObjectsProps) {
  const [objects, setObjects] = useState<DbObjectsSummary>({
    views: [],
    triggers: [],
    routines: [],
    events: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewSql, setPreviewSql] = useState<{ title: string; sql: string } | null>(null);

  // Create View
  const [createViewOpen, setCreateViewOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [viewSelectSql, setViewSelectSql] = useState('SELECT * FROM nama_tabel LIMIT 50');

  // Create Trigger
  const [createTriggerOpen, setCreateTriggerOpen] = useState(false);
  const [trigName, setTrigName] = useState('');
  const [trigTable, setTrigTable] = useState(tableNames[0] ?? '');
  const [trigTiming, setTrigTiming] = useState<'BEFORE' | 'AFTER'>('AFTER');
  const [trigEvent, setTrigEvent] = useState<'INSERT' | 'UPDATE' | 'DELETE'>('INSERT');
  const [trigBody, setTrigBody] = useState('BEGIN\n  -- isi perintah SQL\nEND');

  // Create Routine
  const [createRoutineOpen, setCreateRoutineOpen] = useState(false);
  const [routName, setRoutName] = useState('');
  const [routType, setRoutType] = useState<'PROCEDURE' | 'FUNCTION'>('PROCEDURE');
  const [routParams, setRoutParams] = useState('');
  const [routReturns, setRoutReturns] = useState('VARCHAR(255)');
  const [routBody, setRoutBody] = useState('BEGIN\n  SELECT 1;\nEND');

  // Create Event
  const [createEventOpen, setCreateEventOpen] = useState(false);
  const [evName, setEvName] = useState('');
  const [evInterval, setEvInterval] = useState('1 DAY');
  const [evStatus, setEvStatus] = useState<'ENABLE' | 'DISABLE'>('ENABLE');
  const [evBody, setEvBody] = useState('DELETE FROM logs WHERE created_at < NOW() - INTERVAL 30 DAY;');

  const loadObjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listDatabaseObjects(connId, database);
      setObjects(res.objects);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal memuat daftar objek database.',
      );
    } finally {
      setLoading(false);
    }
  }, [connId, database]);

  useEffect(() => {
    void loadObjects();
  }, [loadObjects]);

  useEffect(() => {
    if (!trigTable && tableNames.length > 0) {
      setTrigTable(tableNames[0]);
    }
  }, [tableNames, trigTable]);

  const handleCreateView = async (e: FormEvent) => {
    e.preventDefault();
    if (!viewName.trim() || !viewSelectSql.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.createView(connId, database, viewName.trim(), viewSelectSql);
      setCreateViewOpen(false);
      setViewName('');
      await loadObjects();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat view.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTrigger = async (e: FormEvent) => {
    e.preventDefault();
    if (!trigName.trim() || !trigTable) return;
    setSaving(true);
    setError(null);
    try {
      await api.createTrigger(connId, database, {
        name: trigName.trim(),
        table: trigTable,
        timing: trigTiming,
        event: trigEvent,
        body: trigBody,
      });
      setCreateTriggerOpen(false);
      setTrigName('');
      await loadObjects();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat trigger.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRoutine = async (e: FormEvent) => {
    e.preventDefault();
    if (!routName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.createRoutine(connId, database, {
        name: routName.trim(),
        type: routType,
        params: routParams,
        returns: routType === 'FUNCTION' ? routReturns : undefined,
        body: routBody,
      });
      setCreateRoutineOpen(false);
      setRoutName('');
      await loadObjects();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat routine.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!evName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.createEvent(connId, database, {
        name: evName.trim(),
        interval: evInterval,
        status: evStatus,
        body: evBody,
      });
      setCreateEventOpen(false);
      setEvName('');
      await loadObjects();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat event.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-foreground)]">
            Objek Database: <span className="font-mono text-[var(--color-accent)]">{database}</span>
          </h2>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Kelola Views, Triggers, Stored Procedures/Functions, serta Events Scheduler.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadObjects()}
            disabled={loading}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium hover:bg-[var(--color-muted)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          <button
            type="button"
            onClick={() => setCreateViewOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-on-accent)]"
          >
            <Plus className="h-3.5 w-3.5" />
            View
          </button>
          <button
            type="button"
            onClick={() => setCreateTriggerOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium hover:bg-[var(--color-muted)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Trigger
          </button>
          <button
            type="button"
            onClick={() => setCreateRoutineOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium hover:bg-[var(--color-muted)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Routine
          </button>
          <button
            type="button"
            onClick={() => setCreateEventOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium hover:bg-[var(--color-muted)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Event
          </button>
        </div>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {/* Views */}
      <section className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
          <Eye className="h-4 w-4 text-[var(--color-accent)]" />
          <span>Views ({objects.views.length})</span>
        </div>
        {objects.views.length === 0 ? (
          <p className="text-[var(--color-muted-foreground)]">Belum ada view di database ini.</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]/60">
            {objects.views.map((v) => (
              <li key={v.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-mono font-semibold text-[var(--color-foreground)]">{v.name}</span>
                <div className="flex items-center gap-1.5">
                  {v.definition && (
                    <button
                      type="button"
                      onClick={() => setPreviewSql({ title: `View: ${v.name}`, sql: v.definition! })}
                      className="rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                    >
                      Lihat SQL
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.dropView(connId, database, v.name);
                      await loadObjects();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    Drop
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Triggers */}
      <section className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
          <Zap className="h-4 w-4 text-[var(--color-accent)]" />
          <span>Triggers ({objects.triggers.length})</span>
        </div>
        {objects.triggers.length === 0 ? (
          <p className="text-[var(--color-muted-foreground)]">Belum ada trigger di database ini.</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]/60">
            {objects.triggers.map((t) => (
              <li key={t.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-mono font-semibold text-[var(--color-foreground)]">{t.name}</span>
                  <span className="ml-2 rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                    {t.timing} {t.event} ON {t.table}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {t.statement && (
                    <button
                      type="button"
                      onClick={() => setPreviewSql({ title: `Trigger: ${t.name}`, sql: t.statement! })}
                      className="rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                    >
                      Lihat SQL
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.dropTrigger(connId, database, t.name, t.table);
                      await loadObjects();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    Drop
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Routines */}
      <section className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
          <Code2 className="h-4 w-4 text-[var(--color-accent)]" />
          <span>Stored Procedures & Functions ({objects.routines.length})</span>
        </div>
        {objects.routines.length === 0 ? (
          <p className="text-[var(--color-muted-foreground)]">Belum ada procedure/function.</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]/60">
            {objects.routines.map((r) => (
              <li
                key={`${r.type}-${r.name}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div>
                  <span className="font-mono font-semibold text-[var(--color-foreground)]">{r.name}</span>
                  <span className="ml-2 rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                    {r.type}
                    {r.dataType ? ` -> ${r.dataType}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {r.definition && (
                    <button
                      type="button"
                      onClick={() => setPreviewSql({ title: `${r.type}: ${r.name}`, sql: r.definition! })}
                      className="rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                    >
                      Lihat SQL
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.dropRoutine(connId, database, r.type, r.name);
                      await loadObjects();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    Drop
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Events Scheduler */}
      <section className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--color-foreground)]">
          <CalendarClock className="h-4 w-4 text-[var(--color-accent)]" />
          <span>Events Scheduler ({objects.events.length})</span>
        </div>
        {objects.events.length === 0 ? (
          <p className="text-[var(--color-muted-foreground)]">
            Belum ada event terjadwal di database ini (khusus MySQL/MariaDB).
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)]/60">
            {objects.events.map((ev) => (
              <li key={ev.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-mono font-semibold text-[var(--color-foreground)]">{ev.name}</span>
                  <span className="ml-2 rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px]">
                    {ev.schedule} · {ev.status}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {ev.definition && (
                    <button
                      type="button"
                      onClick={() => setPreviewSql({ title: `Event: ${ev.name}`, sql: ev.definition! })}
                      className="rounded border border-[var(--color-border)] px-2 py-1 hover:bg-[var(--color-muted)]"
                    >
                      Lihat SQL
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.dropEvent(connId, database, ev.name);
                      await loadObjects();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                  >
                    <Trash2 className="h-3 w-3" />
                    Drop
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Create View */}
      <Modal open={createViewOpen} title="Buat View Baru" onClose={() => setCreateViewOpen(false)}>
        <form onSubmit={(e) => void handleCreateView(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama View</label>
            <input
              required
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="misal: v_ringkasan_order"
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Query SELECT</label>
            <textarea
              required
              rows={5}
              value={viewSelectSql}
              onChange={(e) => setViewSelectSql(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateViewOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
            >
              <Layers className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Buat View'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Trigger */}
      <Modal open={createTriggerOpen} title="Buat Trigger Baru" onClose={() => setCreateTriggerOpen(false)}>
        <form onSubmit={(e) => void handleCreateTrigger(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Trigger</label>
            <input
              required
              value={trigName}
              onChange={(e) => setTrigName(e.target.value)}
              placeholder="misal: trg_audit_insert"
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Tabel</label>
              <select
                required
                value={trigTable}
                onChange={(e) => setTrigTable(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2 font-mono"
              >
                {tableNames.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Waktu</label>
              <select
                value={trigTiming}
                onChange={(e) => setTrigTiming(e.target.value as 'BEFORE' | 'AFTER')}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2"
              >
                <option value="BEFORE">BEFORE</option>
                <option value="AFTER">AFTER</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Event</label>
              <select
                value={trigEvent}
                onChange={(e) => setTrigEvent(e.target.value as 'INSERT' | 'UPDATE' | 'DELETE')}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-2"
              >
                <option value="INSERT">INSERT</option>
                <option value="UPDATE">UPDATE</option>
                <option value="DELETE">DELETE</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Definisi SQL (BEGIN ... END)</label>
            <textarea
              required
              rows={5}
              value={trigBody}
              onChange={(e) => setTrigBody(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateTriggerOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !trigTable}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Buat Trigger'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Routine */}
      <Modal open={createRoutineOpen} title="Buat Stored Procedure / Function" onClose={() => setCreateRoutineOpen(false)}>
        <form onSubmit={(e) => void handleCreateRoutine(e)} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Routine</label>
              <input
                required
                value={routName}
                onChange={(e) => setRoutName(e.target.value)}
                placeholder="sp_hitung_total"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Tipe</label>
              <select
                value={routType}
                onChange={(e) => setRoutType(e.target.value as 'PROCEDURE' | 'FUNCTION')}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2"
              >
                <option value="PROCEDURE">PROCEDURE</option>
                <option value="FUNCTION">FUNCTION</option>
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Parameter (opsional)</label>
              <input
                value={routParams}
                onChange={(e) => setRoutParams(e.target.value)}
                placeholder="IN p_id INT"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
            {routType === 'FUNCTION' && (
              <div>
                <label className="mb-1 block text-[var(--color-muted-foreground)]">Tipe Return</label>
                <input
                  value={routReturns}
                  onChange={(e) => setRoutReturns(e.target.value)}
                  className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
                />
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Definisi SQL</label>
            <textarea
              required
              rows={5}
              value={routBody}
              onChange={(e) => setRoutBody(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateRoutineOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Buat Routine'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Event */}
      <Modal open={createEventOpen} title="Buat Event Terjadwal (MySQL)" onClose={() => setCreateEventOpen(false)}>
        <form onSubmit={(e) => void handleCreateEvent(e)} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Nama Event</label>
            <input
              required
              value={evName}
              onChange={(e) => setEvName(e.target.value)}
              placeholder="ev_bersihkan_log"
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Interval (EVERY ...)</label>
              <input
                required
                value={evInterval}
                onChange={(e) => setEvInterval(e.target.value)}
                placeholder="1 DAY atau 1 HOUR"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">Status</label>
              <select
                value={evStatus}
                onChange={(e) => setEvStatus(e.target.value as 'ENABLE' | 'DISABLE')}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2"
              >
                <option value="ENABLE">ENABLE</option>
                <option value="DISABLE">DISABLE</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Perintah SQL (DO ...)</label>
            <textarea
              required
              rows={4}
              value={evBody}
              onChange={(e) => setEvBody(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateEventOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Buat Event'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!previewSql}
        title={previewSql?.title ?? ''}
        onClose={() => setPreviewSql(null)}
        maxWidthClass="max-w-2xl"
      >
        {previewSql && (
          <pre className="max-h-80 overflow-auto rounded bg-[var(--color-background)] p-3 font-mono text-xs text-[var(--color-foreground)]">
            {previewSql.sql}
          </pre>
        )}
      </Modal>
    </div>
  );
}
