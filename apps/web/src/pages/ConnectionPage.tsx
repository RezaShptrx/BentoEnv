import type { EngineType, FriendlyError, PublicConnection } from '@simpledb/core';
import { BookOpen, CheckCircle2, Moon, Pencil, Plug, Plus, Server, Shield, Sun, Trash2, Zap } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from '../components/FriendlyErrorAlert.js';

interface ConnectionPageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onConnected: (connection: PublicConnection) => void;
  onOpenGuide?: () => void;
  onOpenEnvManager?: () => void;
}

const EMPTY_FORM = {
  name: 'MySQL Lokal',
  engine: 'mysql' as EngineType,
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: '',
  filePath: '',
  ssl: false,
  sslRejectUnauthorized: false,
};

export function ConnectionPage({
  theme,
  onToggleTheme,
  onConnected,
  onOpenGuide,
  onOpenEnvManager,
}: ConnectionPageProps) {
  const [connections, setConnections] = useState<PublicConnection[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [testSuccess, setTestSuccess] = useState<string | null>(null);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const loadConnections = async () => {
    setLoadingList(true);
    try {
      const res = await api.listConnections();
      setConnections(res.connections);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memuat daftar koneksi.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadConnections();
  }, []);

  const handleEngineChange = (engine: EngineType) => {
    if (engine === 'postgres') {
      setForm({ ...form, engine, port: 5432, host: '127.0.0.1', user: 'postgres', name: 'PostgreSQL Lokal' });
    } else if (engine === 'sqlite') {
      setForm({ ...form, engine, port: 0, host: '', user: '', filePath: './data.sqlite', name: 'SQLite Lokal' });
    } else if (engine === 'redis') {
      setForm({ ...form, engine, port: 6379, host: '127.0.0.1', user: '', database: '0', name: 'Redis Lokal' });
    } else {
      setForm({ ...form, engine, port: 3306, host: '127.0.0.1', user: 'root', name: 'MySQL Lokal' });
    }
  };

  const handleTest = async () => {
    setError(null);
    setTestSuccess(null);
    setTesting(true);
    try {
      const res = await api.testConnection({
        ...form,
        id: editingId ?? undefined,
        keepExistingPassword: Boolean(editingId && !form.password),
        port: Number(form.port),
      });
      if (res.ok) {
        setTestSuccess(`Koneksi berhasil (${res.version ?? form.engine}).`);
      } else if (res.error) {
        setError(res.error);
      }
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Koneksi gagal diuji.');
    } finally {
      setTesting(false);
    }
  };

  const handleSaveAndConnect = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const { connection } = await api.saveConnection({
        ...form,
        id: editingId ?? undefined,
        keepExistingPassword: Boolean(editingId && !form.password),
        port: Number(form.port),
      });
      setEditingId(null);
      await api.connect(connection.id);
      onConnected(connection);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menghubungkan ke database.');
    } finally {
      setSaving(false);
    }
  };

  const startEditConnection = (conn: PublicConnection) => {
    setError(null);
    setTestSuccess(null);
    setEditingId(conn.id);
    setForm({
      name: conn.name,
      engine: conn.engine,
      host: conn.host,
      port: conn.port,
      user: conn.user,
      password: '',
      database: conn.database ?? '',
      filePath: conn.filePath ?? '',
      ssl: Boolean(conn.ssl),
      sslRejectUnauthorized: Boolean(conn.sslRejectUnauthorized),
    });
  };

  const handleConnectExisting = async (id: string) => {
    setError(null);
    setConnectingId(id);
    try {
      const { connection } = await api.connect(id);
      onConnected(connection);
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal terhubung ke profil ini.');
    } finally {
      setConnectingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteConnection(id);
    await loadConnections();
  };

  return (
    <div className="min-h-screen bg-[var(--color-background)] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
          <div className="flex items-center gap-3">
            <img
              src="/favicon.svg"
              alt="BentoEnv"
              className="h-10 w-10 rounded-lg shadow-sm"
            />
            <div>
              <h1 className="text-xl font-bold text-[var(--color-foreground)]">BentoEnv</h1>
              <p className="text-sm text-[var(--color-muted-foreground)]">
                Database Client (MySQL, PostgreSQL, SQLite, Redis) &amp; Local Environment Stack Manager
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenEnvManager && (
              <button
                type="button"
                onClick={onOpenEnvManager}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110"
              >
                <Server className="h-4 w-4" />
                Environment &amp; Stack
              </button>
            )}
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)] hover:bg-[var(--color-muted)]"
              >
                <BookOpen className="h-4 w-4 text-[var(--color-accent)]" />
                Panduan & Fitur
              </button>
            )}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Ganti tema terang atau gelap"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-xs font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
            </button>
          </div>
        </header>

        {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-5 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--color-foreground)]">
                Koneksi Tersimpan
              </h2>
              <span className="font-mono text-xs text-[var(--color-muted-foreground)]">
                {connections.length} profil
              </span>
            </div>

            {loadingList ? (
              <p className="py-8 text-center text-sm text-[var(--color-muted-foreground)]">
                Memuat profil koneksi...
              </p>
            ) : connections.length === 0 ? (
              <div className="rounded-md border border-dashed border-[var(--color-border)] p-6 text-center">
                <Server className="mx-auto mb-2 h-6 w-6 text-[var(--color-muted-foreground)]" />
                <p className="text-sm font-medium text-[var(--color-foreground)]">
                  Belum ada koneksi tersimpan
                </p>
                <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
                  Isi form di sebelah untuk menyimpan koneksi pertama Anda.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {connections.map((conn) => (
                  <li
                    key={conn.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-muted)]/60 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-[var(--color-card)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--color-accent)]">
                          {conn.engine}
                        </span>
                        <p className="truncate text-sm font-semibold text-[var(--color-foreground)]">
                          {conn.name}
                        </p>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-[var(--color-muted-foreground)]">
                        {conn.engine === 'sqlite'
                          ? conn.filePath || conn.database || ':memory:'
                          : conn.engine === 'redis'
                            ? `${conn.host}:${conn.port}/db${conn.database || '0'}`
                            : `${conn.user}@${conn.host}:${conn.port}${conn.database ? `/${conn.database}` : ''}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={connectingId === conn.id}
                        onClick={() => void handleConnectExisting(conn.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-60"
                      >
                        <Plug className="h-3.5 w-3.5" />
                        {connectingId === conn.id ? 'Menghubungkan...' : 'Buka'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditConnection(conn)}
                        aria-label={`Edit koneksi ${conn.name}`}
                        title="Edit profil koneksi"
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:border-[var(--color-accent)] hover:text-[var(--color-foreground)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(conn.id)}
                        aria-label={`Hapus koneksi ${conn.name}`}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-5 lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--color-foreground)]">
                {editingId ? 'Edit Profil Koneksi' : 'Buat Koneksi Baru'}
              </h2>
              <div className="flex items-center gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setForm(EMPTY_FORM);
                    }}
                    className="rounded-md border border-[var(--color-border)] px-2.5 py-1 text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                  >
                    Batal Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm(EMPTY_FORM);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] px-2.5 py-1 text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Preset Laragon / XAMPP
                </button>
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveAndConnect(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                    Nama Profil
                  </label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="MySQL Lokal"
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-foreground)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                    Jenis Database
                  </label>
                  <select
                    value={form.engine}
                    onChange={(e) => handleEngineChange(e.target.value as EngineType)}
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-foreground)]"
                  >
                    <option value="mysql">MySQL / MariaDB</option>
                    <option value="postgres">PostgreSQL</option>
                    <option value="sqlite">SQLite (File Lokal)</option>
                    <option value="redis">Redis (Key-Value)</option>
                  </select>
                </div>
              </div>

              {form.engine === 'sqlite' ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                    Path File SQLite (atau ketik :memory: untuk coba cepat)
                  </label>
                  <input
                    required
                    value={form.filePath}
                    onChange={(e) => setForm({ ...form, filePath: e.target.value })}
                    placeholder="./database.sqlite atau :memory:"
                    className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                  />
                </div>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                        Host / Alamat Server
                      </label>
                      <input
                        required
                        value={form.host}
                        onChange={(e) => setForm({ ...form, host: e.target.value })}
                        placeholder="127.0.0.1"
                        className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                        Port
                      </label>
                      <input
                        required
                        type="number"
                        value={form.port}
                        onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                        className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {form.engine !== 'redis' && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                          Username
                        </label>
                        <input
                          required
                          value={form.user}
                          onChange={(e) => setForm({ ...form, user: e.target.value })}
                          placeholder="root"
                          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                        />
                      </div>
                    )}
                    <div className={form.engine === 'redis' ? 'sm:col-span-2' : ''}>
                      <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                        Password
                      </label>
                      <input
                        type="password"
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        placeholder={
                          editingId
                            ? 'Pakai password tersimpan'
                            : 'Opsional (kosongkan jika tanpa password)'
                        }
                        className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--color-muted-foreground)]">
                      {form.engine === 'redis'
                        ? 'Indeks Database Redis Default (0-15)'
                        : 'Database Default (Opsional)'}
                    </label>
                    <input
                      value={form.database}
                      onChange={(e) => setForm({ ...form, database: e.target.value })}
                      placeholder={
                        form.engine === 'redis'
                          ? '0'
                          : 'Biarkan kosong untuk melihat semua database'
                      }
                      className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm text-[var(--color-foreground)]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-4 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2.5 text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-[var(--color-foreground)]">
                      <input
                        type="checkbox"
                        checked={form.ssl}
                        onChange={(e) => setForm({ ...form, ssl: e.target.checked })}
                      />
                      <Shield className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                      Gunakan SSL/TLS
                    </label>
                    {form.ssl && (
                      <label className="inline-flex items-center gap-1.5 text-[var(--color-muted-foreground)]">
                        <input
                          type="checkbox"
                          checked={form.sslRejectUnauthorized}
                          onChange={(e) =>
                            setForm({ ...form, sslRejectUnauthorized: e.target.checked })
                          }
                        />
                        Verifikasi sertifikat CA secara ketat
                      </label>
                    )}
                  </div>
                </>
              )}

              {testSuccess && (
                <div className="flex items-center gap-2 rounded-md border border-[var(--color-accent)] bg-[#22C55E]/10 px-3 py-2 text-sm text-[var(--color-foreground)]">
                  <CheckCircle2 className="h-4 w-4 text-[var(--color-accent)]" />
                  {testSuccess}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="min-h-[40px] rounded-md border border-[var(--color-border)] px-4 py-2 text-sm font-medium text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-60"
                >
                  {testing ? 'Menguji...' : 'Test Koneksi'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-sm font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  {saving ? 'Menyimpan...' : 'Simpan & Hubungkan'}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
