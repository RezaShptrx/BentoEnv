import type { DbUserInfo, DbUserRole, FriendlyError } from '@simpledb/core';
import { Lock, Pencil, Plus, Shield, Trash2, Unlock, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface UserManagerProps {
  connId: string;
  database: string;
}

const GRANULAR_PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'ALTER',
  'INDEX',
  'DROP',
  'TRIGGER',
];

export function UserManager({ connId, database }: UserManagerProps) {
  const [supported, setSupported] = useState(true);
  const [users, setUsers] = useState<DbUserInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [host, setHost] = useState('localhost');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<DbUserRole>('EDITOR');
  const [useCustomPrivs, setUseCustomPrivs] = useState(false);
  const [customPrivs, setCustomPrivs] = useState<string[]>(['SELECT', 'INSERT']);
  const [scopeDb, setScopeDb] = useState(database);
  const [scopeTable, setScopeTable] = useState('');
  const [saving, setSaving] = useState(false);

  const [editTarget, setEditTarget] = useState<DbUserInfo | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [editLocked, setEditLocked] = useState(false);
  const [editPrivs, setEditPrivs] = useState<string[]>([]);
  const [editScopeDb, setEditScopeDb] = useState(database);
  const [editScopeTable, setEditScopeTable] = useState('');

  const [dropTarget, setDropTarget] = useState<DbUserInfo | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listUsers(connId);
      setSupported(res.supported);
      setUsers(res.users);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal memuat daftar user database.',
      );
    } finally {
      setLoading(false);
    }
  }, [connId]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.createUser(connId, {
        username: username.trim(),
        host: host.trim() || 'localhost',
        password,
        role,
        database: scopeDb || undefined,
        table: scopeTable.trim() || undefined,
        customPrivileges: useCustomPrivs ? customPrivs : undefined,
      });
      setUsername('');
      setPassword('');
      setScopeTable('');
      setCreateOpen(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat user.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateUser(connId, {
        username: editTarget.username,
        host: editTarget.host,
        newPassword: editPassword || undefined,
        lockAccount: editLocked,
        privileges: editPrivs.length > 0 ? editPrivs : undefined,
        database: editScopeDb.trim() || undefined,
        table: editScopeTable.trim() || undefined,
      });
      setEditTarget(null);
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal memperbarui user.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDrop = async () => {
    if (!dropTarget) return;
    setSaving(true);
    try {
      await api.dropUser(connId, dropTarget.username, dropTarget.host);
      setDropTarget(null);
      await loadUsers();
    } catch (err) {
      setDropTarget(null);
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menghapus user.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-sm text-[var(--color-muted-foreground)]">
        Memuat daftar user database...
      </div>
    );
  }

  if (!supported) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-10 text-center">
        <Users className="mx-auto mb-2 h-6 w-6 text-[var(--color-muted-foreground)]" />
        <p className="text-sm font-medium text-[var(--color-foreground)]">
          Engine ini tidak memiliki sistem User SQL terpisah
        </p>
        <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
          Manajemen hak akses user tersedia untuk koneksi MySQL/MariaDB dan PostgreSQL.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-foreground)]">
            Manajemen User & Hak Akses
          </h2>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Kelola akun akses database, ubah sandi, kunci/buka akun, dan atur hak akses granular per database atau tabel.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setScopeDb(database);
            setCreateOpen(true);
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah User
        </button>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-card)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
            <tr>
              <th className="px-4 py-2.5">Username</th>
              <th className="px-4 py-2.5">Host</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Hak Akses</th>
              <th className="px-4 py-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr
                key={`${u.username}@${u.host}`}
                className="border-b border-[var(--color-border)]/60 last:border-b-0"
              >
                <td className="px-4 py-2.5 font-mono font-semibold text-[var(--color-foreground)]">
                  {u.username}
                </td>
                <td className="px-4 py-2.5 font-mono text-[var(--color-muted-foreground)]">
                  {u.host}
                </td>
                <td className="px-4 py-2.5">
                  {u.accountLocked ? (
                    <span className="inline-flex items-center gap-1 rounded bg-[#EF4444]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-destructive)]">
                      <Lock className="h-2.5 w-2.5" />
                      Terkunci
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-[#22C55E]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-accent)]">
                      <Unlock className="h-2.5 w-2.5" />
                      Aktif
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {u.privileges.length === 0 ? (
                      <span className="text-[var(--color-muted-foreground)]">USAGE / Terbatas</span>
                    ) : (
                      u.privileges.map((p) => (
                        <span
                          key={p}
                          className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-foreground)]"
                        >
                          {p}
                        </span>
                      ))
                    )}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditTarget(u);
                        setEditPassword('');
                        setEditLocked(Boolean(u.accountLocked));
                        setEditPrivs(
                          u.privileges.filter((p) => GRANULAR_PRIVILEGES.includes(p)),
                        );
                        setEditScopeDb(database);
                        setEditScopeTable('');
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] hover:border-[var(--color-accent)]"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={u.username === 'root' || u.username === 'postgres'}
                      onClick={() => setDropTarget(u)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)] disabled:opacity-30"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create User Modal */}
      <Modal open={createOpen} title="Tambah User Database Baru" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3.5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Username *
              </label>
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="aplikasi_web"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Host
              </label>
              <input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="localhost atau %"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
              Password *
            </label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Cakupan Database (kosong = Global)
              </label>
              <input
                value={scopeDb}
                onChange={(e) => setScopeDb(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Tabel Spesifik (opsional)
              </label>
              <input
                value={scopeTable}
                onChange={(e) => setScopeTable(e.target.value)}
                placeholder="* (semua tabel)"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 font-medium text-[var(--color-foreground)]">
            <input
              type="checkbox"
              checked={useCustomPrivs}
              onChange={(e) => setUseCustomPrivs(e.target.checked)}
            />
            Pilih hak akses granular secara manual
          </label>

          {useCustomPrivs ? (
            <div className="flex flex-wrap gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5">
              {GRANULAR_PRIVILEGES.map((priv) => {
                const checked = customPrivs.includes(priv);
                return (
                  <label key={priv} className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setCustomPrivs((prev) =>
                          e.target.checked ? [...prev, priv] : prev.filter((p) => p !== priv),
                        )
                      }
                    />
                    {priv}
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  { id: 'READ_ONLY', title: 'Read Only', desc: 'Hanya SELECT (baca data)' },
                  { id: 'EDITOR', title: 'Editor Data', desc: 'SELECT, INSERT, UPDATE, DELETE' },
                  { id: 'ADMIN', title: 'Admin Penuh', desc: 'Semua hak akses + ubah tabel' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setRole(preset.id)}
                  className={`rounded-md border p-2.5 text-left ${
                    role === preset.id
                      ? 'border-[var(--color-accent)] bg-[#22C55E]/15'
                      : 'border-[var(--color-border)] bg-[var(--color-background)]'
                  }`}
                >
                  <div className="flex items-center gap-1 font-semibold text-[var(--color-foreground)]">
                    <Shield className="h-3 w-3 text-[var(--color-accent)]" />
                    {preset.title}
                  </div>
                  <p className="mt-1 text-[10px] text-[var(--color-muted-foreground)]">{preset.desc}</p>
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
            >
              {saving ? 'Membuat...' : 'Buat User'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={!!editTarget}
        title={editTarget ? `Edit User: ${editTarget.username}@${editTarget.host}` : ''}
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={(e) => void handleUpdate(e)} className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
              Password Baru (kosongkan jika tidak diubah)
            </label>
            <input
              type="password"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
            />
          </div>

          <label className="inline-flex items-center gap-2 font-medium text-[var(--color-foreground)]">
            <input
              type="checkbox"
              checked={editLocked}
              onChange={(e) => setEditLocked(e.target.checked)}
            />
            Kunci akun (Account Lock / NOLOGIN)
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Target Database
              </label>
              <input
                value={editScopeDb}
                onChange={(e) => setEditScopeDb(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Target Tabel (opsional)
              </label>
              <input
                value={editScopeTable}
                onChange={(e) => setEditScopeTable(e.target.value)}
                placeholder="* (semua tabel)"
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
              Perbarui Hak Akses Granular
            </label>
            <div className="flex flex-wrap gap-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5">
              {GRANULAR_PRIVILEGES.map((priv) => {
                const checked = editPrivs.includes(priv);
                return (
                  <label key={priv} className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setEditPrivs((prev) =>
                          e.target.checked ? [...prev, priv] : prev.filter((p) => p !== priv),
                        )
                      }
                    />
                    {priv}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={!!dropTarget} title="Hapus User Database (Safe Guard)" onClose={() => setDropTarget(null)}>
        <div className="space-y-4 text-sm">
          <p className="text-[var(--color-foreground)]">
            Hapus user{' '}
            <code className="rounded bg-[var(--color-muted)] px-1.5 py-0.5">
              {dropTarget?.username}@{dropTarget?.host}
            </code>
            ? Aplikasi yang memakai akun ini tidak akan bisa terhubung lagi.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDropTarget(null)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDrop()}
              className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-black"
            >
              Hapus User
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
