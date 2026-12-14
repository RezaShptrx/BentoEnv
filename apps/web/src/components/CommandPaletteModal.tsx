import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './Modal.js';

export interface CommandPaletteItem {
  id: string;
  label: string;
  category: string;
  hint?: string;
  keywords?: string;
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
  placeholder?: string;
}

export function CommandPaletteModal({
  open,
  onClose,
  items,
  placeholder = 'Cari tabel, modul, atau aksi cepat...',
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    return items
      .filter((item) => {
        const hay = `${item.label} ${item.category} ${item.hint ?? ''} ${item.keywords ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActiveIdx((idx) => Math.min(idx, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const executeItem = (item: CommandPaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.onSelect();
  };

  return (
    <Modal open={open} title="Command Palette (Ctrl+K)" onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-muted-foreground)]" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Cari perintah atau navigasi cepat"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) =>
                  filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeItem(filtered[activeIdx]);
              }
            }}
            placeholder={placeholder}
            className="w-full rounded-md border border-[var(--color-input-border)] bg-[var(--color-background)] py-2 pl-9 pr-3 text-sm text-[var(--color-foreground)]"
          />
        </div>

        <div className="max-h-72 overflow-y-auto rounded-md border border-[var(--color-border)] bg-[var(--color-background)]">
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--color-muted-foreground)]">
              Tidak ada hasil yang cocok untuk &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <ul role="listbox" aria-label="Hasil pencarian perintah">
              {filtered.map((item, idx) => {
                const selected = idx === activeIdx;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => executeItem(item)}
                      className={`flex w-full items-center justify-between gap-3 border-b border-[var(--color-border)]/50 px-3 py-2 text-left text-xs last:border-b-0 ${
                        selected
                          ? 'bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                          : 'text-[var(--color-foreground)] hover:bg-[var(--color-muted)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-semibold">{item.label}</span>
                        {item.hint && (
                          <span className="ml-2 font-mono text-[11px] text-[var(--color-muted-foreground)]">
                            {item.hint}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-0.5 text-[10px] font-medium uppercase text-[var(--color-muted-foreground)]">
                        {item.category}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="text-[11px] text-[var(--color-muted-foreground)]">
          Navigasi dengan <kbd className="rounded border px-1 font-mono">↑</kbd>{' '}
          <kbd className="rounded border px-1 font-mono">↓</kbd>,{' '}
          <kbd className="rounded border px-1 font-mono">Enter</kbd> untuk membuka,{' '}
          <kbd className="rounded border px-1 font-mono">Esc</kbd> untuk menutup.
        </p>
      </div>
    </Modal>
  );
}
