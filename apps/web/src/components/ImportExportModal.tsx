import type { FriendlyError } from '@simpledb/core';
import { Download, FileCode2, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface ImportExportModalProps {
  open: boolean;
  connId: string;
  database: string;
  table: string;
  onClose: () => void;
  onImported: () => void;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && inQuotes && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export function ImportExportModal({
  open,
  connId,
  database,
  table,
  onClose,
  onImported,
}: ImportExportModalProps) {
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [sqlPreview, setSqlPreview] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const exportUrl = (format: 'csv' | 'json' | 'sql' | 'xml' | 'yaml' | 'php' | 'markdown') =>
    `/api/db/${connId}/${encodeURIComponent(database)}/tables/${encodeURIComponent(table)}/export?format=${format}`;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setPreviewRows([]);
    setSqlPreview(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.sql')) {
      const text = await file.text();
      setSqlPreview(text);
      return;
    }

    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const buf = await file.arrayBuffer();
      const XLSX = await import('xlsx');
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setError('File Excel tidak memiliki sheet.');
        return;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
        defval: null,
      });
      if (rows.length === 0) {
        setError('Sheet Excel kosong.');
        return;
      }
      setPreviewRows(rows);
      return;
    }

    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      setError('File CSV minimal harus memiliki 1 baris header dan 1 baris data.');
      return;
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.trim());
    const rows = lines.slice(1).map((line) => {
      const cols = parseCsvLine(line);
      const obj: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] ?? null;
      });
      return obj;
    });
    setPreviewRows(rows);
  };

  const handleImport = async () => {
    setImporting(true);
    setError(null);
    try {
      if (sqlPreview !== null) {
        await api.importSql(connId, database, sqlPreview);
        setSqlPreview(null);
      } else {
        await api.importRows(connId, database, table, previewRows);
        setPreviewRows([]);
      }
      onImported();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError && err.friendly ? err.friendly : 'Gagal mengimpor file.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal open={open} title={`Import & Export — ${table}`} onClose={onClose} maxWidthClass="max-w-xl">
      <div className="space-y-6">
        {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            Export Data Tabel
          </h3>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { fmt: 'csv', label: '.csv' },
                { fmt: 'json', label: '.json' },
                { fmt: 'sql', label: '.sql' },
                { fmt: 'xml', label: '.xml' },
                { fmt: 'yaml', label: '.yaml' },
                { fmt: 'php', label: '.php' },
                { fmt: 'markdown', label: '.md' },
              ] as const
            ).map(({ fmt, label }) => (
              <a
                key={fmt}
                href={exportUrl(fmt)}
                download
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-muted)] px-3.5 text-xs font-semibold uppercase text-[var(--color-foreground)] hover:brightness-110"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh {label}
              </a>
            ))}
          </div>
        </section>

        <section className="space-y-3 border-t border-[var(--color-border)] pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            Import dari CSV, Excel (.xlsx), atau SQL Dump (.sql)
          </h3>
          <input
            type="file"
            accept=".csv,.xlsx,.xls,.sql,text/csv"
            onChange={(e) => void handleFileChange(e)}
            className="block w-full text-xs text-[var(--color-muted-foreground)] file:mr-3 file:rounded-md file:border file:border-[var(--color-border)] file:bg-[var(--color-muted)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--color-foreground)]"
          />

          {previewRows.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--color-foreground)]">
                Siap mengimpor <strong>{previewRows.length}</strong> baris. Preview 3 baris pertama:
              </p>
              <pre className="max-h-36 overflow-auto rounded bg-[var(--color-background)] p-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                {JSON.stringify(previewRows.slice(0, 3), null, 2)}
              </pre>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleImport()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importing ? 'Mengimpor...' : `Import ${previewRows.length} Baris`}
                </button>
              </div>
            </div>
          )}

          {sqlPreview !== null && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs text-[var(--color-foreground)]">
                <FileCode2 className="h-4 w-4 text-[var(--color-accent)]" />
                <span>File SQL siap dijalankan ke database {database}:</span>
              </div>
              <pre className="max-h-36 overflow-auto rounded bg-[var(--color-background)] p-2.5 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                {sqlPreview.slice(0, 800)}
              </pre>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleImport()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 text-xs font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importing ? 'Menjalankan SQL...' : 'Jalankan Import SQL'}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
