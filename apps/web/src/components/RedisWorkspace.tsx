import type { FriendlyError, PublicConnection } from '@simpledb/core';
import {
  Clock,
  Database,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sun,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  type RedisKeyDetail,
  type RedisKeySummary,
  type RedisServerSummary,
} from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface RedisWorkspaceProps {
  connection: PublicConnection;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onDisconnect: () => void;
}

export function RedisWorkspace({
  connection,
  theme,
  onToggleTheme,
  onDisconnect,
}: RedisWorkspaceProps) {
  const [dbIndex, setDbIndex] = useState(connection.database || '0');
  const [pattern, setPattern] = useState('*');
  const [keys, setKeys] = useState<RedisKeySummary[]>([]);
  const [nextCursor, setNextCursor] = useState('0');
  const [summary, setSummary] = useState<RedisServerSummary | null>(null);
  const [selectedKey, setSelectedKey] = useState<RedisKeyDetail | null>(null);

  const [editValue, setEditValue] = useState('');
  const [editTtl, setEditTtl] = useState('-1');
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newKeyOpen, setNewKeyOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [newKeyTtl, setNewKeyTtl] = useState('');

  const [flushOpen, setFlushOpen] = useState(false);

  const loadKeys = useCallback(
    async (cursor = '0', append = false) => {
      setLoadingList(true);
      setError(null);
      try {
        const [scanRes, infoRes] = await Promise.all([
          api.scanRedisKeys(connection.id, { pattern, cursor, count: 100, db: dbIndex }),
          api.getRedisInfo(connection.id, dbIndex),
        ]);
        setSummary(infoRes);
        setNextCursor(scanRes.nextCursor);
        setKeys((prev) => (append ? [...prev, ...scanRes.keys] : scanRes.keys));
      } catch (err) {
        setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
      } finally {
        setLoadingList(false);
      }
    },
    [connection.id, dbIndex, pattern],
  );

  useEffect(() => {
    void loadKeys('0', false);
  }, [loadKeys]);

  const handleOpenKey = async (keyName: string) => {
    setLoadingDetail(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await api.getRedisKey(connection.id, keyName, dbIndex);
      setSelectedKey(detail);
      setEditValue(
        typeof detail.value === 'string'
          ? detail.value
          : JSON.stringify(detail.value ?? '', null, 2),
      );
      setEditTtl(String(detail.ttl));
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveKey = async () => {
    if (!selectedKey) return;
    setError(null);
    setNotice(null);
    try {
      const ttlNum = Number(editTtl);
      const updated = await api.setRedisKey(connection.id, {
        key: selectedKey.key,
        value: editValue,
        ttlSeconds: Number.isFinite(ttlNum) && ttlNum > 0 ? ttlNum : undefined,
        db: dbIndex,
      });
      if (ttlNum <= 0 && selectedKey.ttl > 0) {
        await api.setRedisKeyTtl(connection.id, {
          key: selectedKey.key,
          ttlSeconds: -1,
          db: dbIndex,
        });
      }
      setSelectedKey(updated);
      setNotice(`Key "${selectedKey.key}" berhasil diperbarui.`);
      await loadKeys('0', false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    }
  };

  const handleCreateKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setError(null);
    try {
      const ttlSeconds = Number(newKeyTtl);
      const detail = await api.setRedisKey(connection.id, {
        key: newKeyName.trim(),
        value: newKeyValue,
        ttlSeconds: Number.isFinite(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds : undefined,
        db: dbIndex,
      });
      setNewKeyOpen(false);
      setNewKeyName('');
      setNewKeyValue('');
      setNewKeyTtl('');
      setSelectedKey(detail);
      setEditValue(typeof detail.value === 'string' ? detail.value : '');
      setEditTtl(String(detail.ttl));
      await loadKeys('0', false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    }
  };

  const handleDeleteKey = async (keyName: string) => {
    setError(null);
    try {
      await api.deleteRedisKey(connection.id, keyName, dbIndex);
      if (selectedKey?.key === keyName) setSelectedKey(null);
      setNotice(`Key "${keyName}" dihapus.`);
      await loadKeys('0', false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    }
  };

  const handleFlushDb = async () => {
    setError(null);
    try {
      await api.flushRedisDb(connection.id, dbIndex);
      setFlushOpen(false);
      setSelectedKey(null);
      setNotice(`Database Redis DB #${dbIndex} dikosongkan.`);
      await loadKeys('0', false);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : String(err));
    }
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[var(--color-background)] text-[var(--color-foreground)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-card)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--color-accent)]">
            Redis
          </span>
          <span className="font-semibold text-[var(--color-foreground)]">{connection.name}</span>
          <span className="font-mono text-[var(--color-muted-foreground)]">
            {connection.host}:{connection.port}
          </span>
          {summary && (
            <span className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-0.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
              v{summary.version} • {summary.dbSize} keys • RAM {summary.usedMemoryHuman}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5">
            <span className="text-[var(--color-muted-foreground)]">DB:</span>
            <select
              aria-label="Pilih indeks DB Redis"
              value={dbIndex}
              onChange={(e) => {
                setSelectedKey(null);
                setDbIndex(e.target.value);
              }}
              className="rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2 py-1 font-mono"
            >
              {Array.from({ length: 16 }, (_, i) => (
                <option key={i} value={String(i)}>
                  db{i}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setNewKeyOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded bg-[var(--color-accent)] px-3 font-semibold text-[var(--color-on-accent)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Key Baru
          </button>
          <button
            type="button"
            onClick={() => setFlushOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-destructive)]/60 px-2.5 font-semibold text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
          >
            Flush DB
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Ganti tema"
            className="flex h-[34px] w-[34px] items-center justify-center rounded border border-[var(--color-input-border)] bg-[var(--color-background)]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-input-border)] px-2.5 hover:bg-[var(--color-muted)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Putuskan
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
        {/* Keys Sidebar */}
        <aside className="flex min-h-0 flex-col border-b border-[var(--color-border)] bg-[var(--color-card)] md:col-span-4 md:border-b-0 md:border-r lg:col-span-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadKeys('0', false);
            }}
            className="flex gap-1.5 border-b border-[var(--color-border)] p-2.5"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--color-muted-foreground)]" />
              <input
                aria-label="Filter pattern key Redis"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="Pattern (misal session:*)"
                className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] py-1.5 pl-8 pr-2 font-mono text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={loadingList}
              aria-label="Scan key Redis"
              className="rounded border border-[var(--color-input-border)] px-2.5 hover:bg-[var(--color-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </form>

          <div className="min-h-0 flex-1 overflow-y-auto p-2 text-xs">
            {keys.length === 0 ? (
              <p className="py-8 text-center text-[var(--color-muted-foreground)]">
                {loadingList ? 'Memindai key...' : 'Tidak ada key yang cocok.'}
              </p>
            ) : (
              <ul className="space-y-1">
                {keys.map((k) => {
                  const active = selectedKey?.key === k.key;
                  return (
                    <li key={k.key}>
                      <button
                        type="button"
                        onClick={() => void handleOpenKey(k.key)}
                        className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left ${
                          active
                            ? 'bg-[var(--color-accent)]/15 font-semibold text-[var(--color-foreground)]'
                            : 'hover:bg-[var(--color-muted)]'
                        }`}
                      >
                        <span className="truncate font-mono">{k.key}</span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="rounded bg-[var(--color-background)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--color-accent)]">
                            {k.type}
                          </span>
                          {k.ttl >= 0 && (
                            <span className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                              {k.ttl}s
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {nextCursor !== '0' && (
              <button
                type="button"
                disabled={loadingList}
                onClick={() => void loadKeys(nextCursor, true)}
                className="mt-2 w-full rounded border border-dashed border-[var(--color-input-border)] py-1.5 text-center text-xs hover:bg-[var(--color-muted)]"
              >
                Muat Key Berikutnya (SCAN)
              </button>
            )}
          </div>
        </aside>

        {/* Key Inspector / Editor */}
        <main className="min-h-0 overflow-y-auto p-4 md:col-span-8 lg:col-span-9">
          <div className="space-y-3">
            {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}
            {notice && (
              <div className="rounded border border-[var(--color-accent)]/50 bg-[var(--color-accent)]/10 px-3 py-2 text-xs">
                {notice}
              </div>
            )}

            {loadingDetail ? (
              <p className="py-12 text-center text-xs text-[var(--color-muted-foreground)]">
                Memuat detail key...
              </p>
            ) : !selectedKey ? (
              <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center text-xs text-[var(--color-muted-foreground)]">
                <Database className="mx-auto mb-2 h-6 w-6 opacity-60" />
                Pilih key di sebelah kiri untuk melihat nilai, mengatur TTL, atau menyunting string,
                atau klik <strong className="text-[var(--color-foreground)]">Key Baru</strong>.
              </div>
            ) : (
              <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--color-accent)]">
                        {selectedKey.type}
                      </span>
                      <h2 className="font-mono text-sm font-bold text-[var(--color-foreground)]">
                        {selectedKey.key}
                      </h2>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[var(--color-muted-foreground)]" />
                      <span>TTL (detik, -1 permanen):</span>
                      <input
                        type="number"
                        value={editTtl}
                        onChange={(e) => setEditTtl(e.target.value)}
                        className="w-24 rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2 py-1 font-mono"
                      />
                    </label>
                    {selectedKey.type === 'string' && (
                      <button
                        type="button"
                        onClick={() => void handleSaveKey()}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded bg-[var(--color-accent)] px-3 font-semibold text-[var(--color-on-accent)]"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Simpan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteKey(selectedKey.key)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[var(--color-destructive)]/60 px-2.5 text-[var(--color-destructive)] hover:bg-[#EF4444]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </button>
                  </div>
                </div>

                {selectedKey.type === 'string' ? (
                  <textarea
                    aria-label="Nilai key Redis"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    rows={14}
                    className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] p-3 font-mono text-xs"
                  />
                ) : (
                  <pre className="max-h-[60vh] overflow-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono text-xs">
                    {editValue}
                  </pre>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      <Modal open={newKeyOpen} title="Tambah Key String Redis Baru" onClose={() => setNewKeyOpen(false)}>
        <form onSubmit={(e) => void handleCreateKey(e)} className="space-y-3 text-xs">
          <div>
            <label htmlFor="redis-new-key" className="mb-1 block text-[var(--color-muted-foreground)]">
              Nama Key
            </label>
            <input
              id="redis-new-key"
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="session:user:101"
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
          </div>
          <div>
            <label htmlFor="redis-new-val" className="mb-1 block text-[var(--color-muted-foreground)]">
              Value
            </label>
            <textarea
              id="redis-new-val"
              value={newKeyValue}
              onChange={(e) => setNewKeyValue(e.target.value)}
              rows={5}
              placeholder='{"name": "Reza"}'
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] p-2.5 font-mono"
            />
          </div>
          <div>
            <label htmlFor="redis-new-ttl" className="mb-1 block text-[var(--color-muted-foreground)]">
              TTL Detik (opsional, kosongkan agar permanen)
            </label>
            <input
              id="redis-new-ttl"
              type="number"
              min={1}
              value={newKeyTtl}
              onChange={(e) => setNewKeyTtl(e.target.value)}
              placeholder="3600"
              className="w-full rounded border border-[var(--color-input-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewKeyOpen(false)}
              className="min-h-[34px] rounded border border-[var(--color-input-border)] px-3"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[34px] rounded bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)]"
            >
              Simpan Key
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={flushOpen} title={`Flush Redis DB #${dbIndex}`} onClose={() => setFlushOpen(false)}>
        <div className="space-y-4 text-xs">
          <p className="text-[var(--color-muted-foreground)]">
            Semua key pada <strong className="font-mono text-[var(--color-foreground)]">db{dbIndex}</strong> akan dihapus permanen.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFlushOpen(false)}
              className="min-h-[34px] rounded border border-[var(--color-input-border)] px-3"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleFlushDb()}
              className="min-h-[34px] rounded bg-[var(--color-destructive)] px-4 font-semibold text-white"
            >
              Kosongkan DB
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
