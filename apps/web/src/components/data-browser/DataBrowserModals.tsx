import {
  describeDummyStrategy,
  isPasswordColumnName,
  type FindReplaceResult,
  type TableSchema,
} from '@simpledb/core';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api.js';
import { Modal } from '../Modal.js';

interface SeedModalProps {
  open: boolean;
  connId: string;
  database: string;
  table: string;
  schema: TableSchema | null;
  onClose: () => void;
  onSuccess: () => Promise<void>;
  onError: (err: unknown) => void;
}

export function DataBrowserSeedModal({
  open,
  connId,
  database,
  table,
  schema,
  onClose,
  onSuccess,
  onError,
}: SeedModalProps) {
  const [seedCount, setSeedCount] = useState(10);
  const [seedHashPasswords, setSeedHashPasswords] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const handleSeed = async (e: FormEvent) => {
    e.preventDefault();
    setSeeding(true);
    try {
      await api.seedTable(connId, database, table, seedCount, seedHashPasswords);
      onClose();
      await onSuccess();
    } catch (err) {
      onError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengisi data contoh.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <Modal open={open} title={`Isi Data Contoh (Seeder) — ${table}`} onClose={onClose}>
      <form onSubmit={(e) => void handleSeed(e)} className="space-y-4 text-xs">
        <p className="text-[var(--color-foreground)]">
          Sistem otomatis mengenali kolom seperti umur, jenis kelamin, email, telepon, alamat,
          tanggal lahir, ENUM, dan password.
        </p>
        {schema && (
          <div className="max-h-36 space-y-1 overflow-y-auto rounded border border-[var(--color-border)] bg-[var(--color-background)] p-2.5">
            {schema.columns.map((col) => (
              <div key={col.name} className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-[var(--color-foreground)]">
                  {col.name}
                </span>
                <span className="truncate text-[11px] text-[var(--color-muted-foreground)]">
                  {describeDummyStrategy(col)}
                </span>
              </div>
            ))}
          </div>
        )}
        <div>
          <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
            Jumlah Baris Contoh
          </label>
          <select
            value={seedCount}
            onChange={(e) => setSeedCount(Number(e.target.value))}
            className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono text-sm"
          >
            <option value={5}>5 baris</option>
            <option value={10}>10 baris</option>
            <option value={20}>20 baris</option>
            <option value={50}>50 baris</option>
          </select>
        </div>
        {schema?.columns.some((c) => isPasswordColumnName(c.name)) && (
          <label className="inline-flex items-center gap-2 font-medium text-[var(--color-foreground)]">
            <input
              type="checkbox"
              checked={seedHashPasswords}
              onChange={(e) => setSeedHashPasswords(e.target.checked)}
            />
            Auto Hash kolom password dengan bcrypt
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={seeding}
            className="min-h-[38px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
          >
            {seeding ? 'Mengisi data...' : `Buat ${seedCount} Baris`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface FindReplaceModalProps {
  open: boolean;
  connId: string;
  database: string;
  table: string;
  schema: TableSchema | null;
  onClose: () => void;
  onReplaced: () => Promise<void>;
}

export function DataBrowserFindReplaceModal({
  open,
  connId,
  database,
  table,
  schema,
  onClose,
  onReplaced,
}: FindReplaceModalProps) {
  const [frCol, setFrCol] = useState('');
  const [frFind, setFrFind] = useState('');
  const [frReplace, setFrReplace] = useState('');
  const [frResult, setFrResult] = useState<FindReplaceResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setFrCol(schema?.columns[0]?.name ?? '');
    setFrFind('');
    setFrReplace('');
    setFrResult(null);
  }, [open, schema]);

  return (
    <Modal
      open={open}
      title={`Cari & Ganti Massal — ${table}`}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-3.5 text-xs">
        <div>
          <label className="mb-1 block text-[var(--color-muted-foreground)]">Kolom Target</label>
          <select
            value={frCol}
            onChange={(e) => setFrCol(e.target.value)}
            className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
          >
            {schema?.columns.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Cari Teks</label>
            <input
              value={frFind}
              onChange={(e) => setFrFind(e.target.value)}
              placeholder="teks lama..."
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-muted-foreground)]">Ganti Dengan</label>
            <input
              value={frReplace}
              onChange={(e) => setFrReplace(e.target.value)}
              placeholder="teks baru..."
              className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-mono"
            />
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={!frCol || !frFind}
            onClick={async () => {
              const res = await api.findAndReplace(connId, database, table, {
                column: frCol,
                find: frFind,
                replace: frReplace,
                previewOnly: true,
              });
              setFrResult(res.result);
            }}
            className="min-h-[36px] rounded-md border border-[var(--color-border)] px-3.5 font-medium hover:bg-[var(--color-muted)] disabled:opacity-40"
          >
            Pratinjau Cocok
          </button>
          <button
            type="button"
            disabled={!frCol || !frFind}
            onClick={async () => {
              const res = await api.findAndReplace(connId, database, table, {
                column: frCol,
                find: frFind,
                replace: frReplace,
                previewOnly: false,
              });
              setFrResult(res.result);
              await onReplaced();
            }}
            className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
          >
            Ganti Massal
          </button>
        </div>
        {frResult && (
          <div className="space-y-2 rounded border border-[var(--color-border)] bg-[var(--color-background)] p-3">
            <p className="font-semibold text-[var(--color-foreground)]">
              Cocok: {frResult.matched} baris · Diperbarui: {frResult.updated} baris
            </p>
            {frResult.previews.length > 0 && (
              <pre className="max-h-36 overflow-auto font-mono text-[11px] text-[var(--color-muted-foreground)]">
                {JSON.stringify(frResult.previews.slice(0, 5), null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

interface DeleteModalProps {
  open: boolean;
  selectedCount: number;
  table: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function DataBrowserDeleteModal({
  open,
  selectedCount,
  table,
  onClose,
  onConfirm,
}: DeleteModalProps) {
  return (
    <Modal open={open} title="Konfirmasi Hapus Data (Safe Guard)" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-[var(--color-foreground)]">
          Anda akan menghapus <strong>{selectedCount}</strong> baris dari tabel{' '}
          <code className="rounded bg-[var(--color-muted)] px-1.5 py-0.5">{table}</code>. Aksi ini
          tidak dapat dibatalkan.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4 text-xs font-medium"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 text-xs font-semibold text-black"
          >
            Ya, Hapus Permanen
          </button>
        </div>
      </div>
    </Modal>
  );
}
