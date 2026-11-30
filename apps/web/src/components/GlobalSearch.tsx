import type { FriendlyError, GlobalSearchResultItem } from '@simpledb/core';
import { ExternalLink, Search, Table2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';

interface GlobalSearchProps {
  connId: string;
  database: string;
  onOpenTable: (table: string) => void;
}

export function GlobalSearch({ connId, database, onOpenTable }: GlobalSearchProps) {
  const [keyword, setKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchedKeyword, setSearchedKeyword] = useState('');
  const [results, setResults] = useState<GlobalSearchResultItem[]>([]);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = keyword.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    try {
      const res = await api.searchDatabase(connId, database, q);
      setResults(res.results);
      setSearchedKeyword(q);
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mencari data di database.',
      );
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4 text-[var(--color-accent)]" />
          <h2 className="text-base font-semibold text-[var(--color-foreground)]">
            Pencarian Global Database: <span className="font-mono text-[var(--color-accent)]">{database}</span>
          </h2>
        </div>
        <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
          Cari kata kunci atau ID di seluruh tabel dan seluruh kolom secara bersamaan (maksimal 10 baris cocok per tabel).
        </p>

        <form onSubmit={(e) => void handleSearch(e)} className="mt-3 flex gap-2">
          <input
            required
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Ketik kata kunci, email, kode, atau angka..."
            className="flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-foreground)]"
          />
          <button
            type="submit"
            disabled={searching || !keyword.trim()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)] disabled:opacity-40"
          >
            <Search className="h-3.5 w-3.5" />
            {searching ? 'Mencari...' : 'Cari di Semua Tabel'}
          </button>
        </form>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {searchedKeyword && !searching && results.length === 0 && (
        <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-xs text-[var(--color-muted-foreground)]">
          Tidak ditemukan kecocokan untuk "{searchedKeyword}" di database {database}.
        </div>
      )}

      {results.map((item) => {
        const cols = item.rows.length > 0 ? Object.keys(item.rows[0]) : [];
        return (
          <div
            key={item.table}
            className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Table2 className="h-4 w-4 text-[var(--color-accent)]" />
                <span className="font-mono text-sm font-semibold text-[var(--color-foreground)]">
                  {item.table}
                </span>
                <span className="rounded bg-[var(--color-muted)] px-2 py-0.5 font-mono text-[11px]">
                  {item.rows.length} baris cocok
                </span>
                <span className="text-[11px] text-[var(--color-muted-foreground)]">
                  Kolom cocok: {item.matchedColumns.join(', ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenTable(item.table)}
                className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 hover:border-[var(--color-accent)]"
              >
                <ExternalLink className="h-3 w-3" />
                Buka Tabel
              </button>
            </div>

            <div className="overflow-x-auto rounded border border-[var(--color-border)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                  <tr>
                    {cols.map((c) => (
                      <th key={c} className="whitespace-nowrap px-3 py-1.5 font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {item.rows.map((r, idx) => (
                    <tr key={idx} className="border-b border-[var(--color-border)]/60 last:border-b-0">
                      {cols.map((c) => (
                        <td key={c} className="max-w-[200px] truncate whitespace-nowrap px-3 py-1.5 font-mono">
                          {r[c] === null ? 'NULL' : String(r[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
