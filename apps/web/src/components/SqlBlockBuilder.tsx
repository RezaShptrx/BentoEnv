import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  GripVertical,
  Lightbulb,
  Plus,
  Puzzle,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useState, type DragEvent } from 'react';

import { CATEGORY_STYLE, checkPuzzleStatus, compileBlocksToSql, createBlock, describeBlocksAsStory, PALETTE_ITEMS, QUEST_PRESETS, type SqlBlock, type SqlBlockCategory, type SqlBlockKind } from './sql-builder/typesAndPresets.js';
export { compileBlocksToSql, type SqlBlock, type SqlBlockCategory, type SqlBlockKind } from './sql-builder/typesAndPresets.js';


interface SqlBlockBuilderProps {
  tableNames: string[];
  targetTable: string;
  scope?: 'database' | 'table';
  onSqlChange: (sql: string) => void;
}

export function SqlBlockBuilder({
  tableNames,
  targetTable,
  scope = 'database',
  onSqlChange,
}: SqlBlockBuilderProps) {
  const [blocks, setBlocks] = useState<SqlBlock[]>(() => [
    createBlock('SELECT', targetTable),
    createBlock('FROM', targetTable),
    createBlock('LIMIT', targetTable),
  ]);
  const [catFilter, setCatFilter] = useState<'all' | SqlBlockCategory>('all');
  const [activeQuestId, setActiveQuestId] = useState<string>('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const commitBlocks = (next: SqlBlock[]) => {
    setBlocks(next);
    onSqlChange(compileBlocksToSql(next));
  };

  const addBlock = (kind: SqlBlockKind, atIndex?: number) => {
    const newBlock = createBlock(kind, targetTable);
    const next = [...blocks];
    if (atIndex === undefined || atIndex < 0 || atIndex > next.length) {
      next.push(newBlock);
    } else {
      next.splice(atIndex, 0, newBlock);
    }
    commitBlocks(next);
  };

  const moveBlock = (from: number, to: number) => {
    if (from === to || to < 0 || to >= blocks.length) return;
    const next = [...blocks];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    commitBlocks(next);
  };

  const updateBlock = (idx: number, patch: Partial<SqlBlock>) => {
    commitBlocks(blocks.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  };

  const handleCanvasDrop = (e: DragEvent, targetIdx?: number) => {
    e.preventDefault();
    e.stopPropagation();
    const paletteKind = e.dataTransfer.getData('application/x-sql-palette') as SqlBlockKind;
    const fromIdxStr = e.dataTransfer.getData('application/x-sql-block-index');

    if (paletteKind) {
      addBlock(paletteKind, targetIdx);
    } else if (fromIdxStr !== '') {
      const fromIdx = Number(fromIdxStr);
      const destIdx = targetIdx === undefined ? blocks.length - 1 : targetIdx;
      moveBlock(fromIdx, destIdx);
    }
    setDragIndex(null);
    setDropTargetIndex(null);
  };

  const visiblePalette = PALETTE_ITEMS.filter((p) => {
    if (scope === 'table' && (p.kind === 'JOIN' || p.kind === 'ALTER ADD')) return false;
    return catFilter === 'all' || p.category === catFilter;
  });
  const availableQuests = QUEST_PRESETS.filter((q) => !(scope === 'table' && q.id === 'join'));
  const status = checkPuzzleStatus(blocks);
  const storyLines = describeBlocksAsStory(blocks);
  const activeQuest = availableQuests.find((q) => q.id === activeQuestId);

  return (
    <div className="space-y-4">
      {/* Header Game Status + Misi Belajar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-md ${
              status.ok ? 'bg-[#22C55E]/20 text-[var(--color-accent)]' : 'bg-amber-400/20 text-amber-300'
            }`}
          >
            {status.ok ? <CheckCircle2 className="h-4 w-4" /> : <Lightbulb className="h-4 w-4" />}
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--color-foreground)]">
              Status Puzzle: {status.ok ? 'Lengkap' : 'Perlu Dilengkapi'}
            </p>
            <p className="text-[11px] text-[var(--color-muted-foreground)]">{status.hint}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Pilih misi latihan SQL"
            value={activeQuestId}
            onChange={(e) => {
              const id = e.target.value;
              setActiveQuestId(id);
              const q = QUEST_PRESETS.find((item) => item.id === id);
              if (q) commitBlocks(q.build(targetTable));
            }}
            className="min-h-[34px] rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-xs text-[var(--color-foreground)]"
          >
            <option value="">Mode Bebas (Pilih Misi Latihan...)</option>
            {availableQuests.map((q) => (
              <option key={q.id} value={q.id}>
                {q.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setActiveQuestId('');
              commitBlocks([
                createBlock('SELECT', targetTable),
                createBlock('FROM', targetTable),
                createBlock('LIMIT', targetTable),
              ]);
            }}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--color-border)] px-2.5 text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {activeQuest && (
        <div className="flex items-center gap-2 rounded-md border border-sky-400/40 bg-sky-400/10 px-3 py-2 text-xs text-sky-200">
          <Puzzle className="h-4 w-4 shrink-0" />
          <span>
            <strong>{activeQuest.title}:</strong> {activeQuest.goal}
          </span>
        </div>
      )}

      {/* Palet Kepingan Puzzle */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--color-foreground)]">
            Kepingan Puzzle Syntax (Tarik ke papan atau klik)
          </span>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'dql', label: 'Baca Data' },
                { id: 'filter', label: 'Filter & Urut' },
                { id: 'dml', label: 'Ubah Data' },
                { id: 'ddl', label: 'Struktur' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCatFilter(tab.id)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                  catFilter === tab.id
                    ? 'bg-[var(--color-muted)] text-[var(--color-foreground)]'
                    : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5">
          {visiblePalette.map((item) => {
            const style = CATEGORY_STYLE[item.category];
            return (
              <button
                key={item.kind}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-sql-palette', item.kind);
                }}
                onClick={() => addBlock(item.kind)}
                title={item.hint}
                className={`flex flex-col items-start rounded-md border border-[var(--color-border)] border-l-4 ${style.border} bg-[var(--color-background)] p-2 text-left hover:bg-[var(--color-muted)]/60`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className={`font-mono text-xs font-bold ${style.badgeText}`}>{item.kind}</span>
                  <Plus className="h-3.5 w-3.5 text-[var(--color-muted-foreground)]" />
                </div>
                <span className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                  {item.humanLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Papan Rangkaian Puzzle */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleCanvasDrop(e)}
        className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3.5"
      >
        {blocks.length === 0 ? (
          <div className="flex h-36 items-center justify-center rounded-md border border-dashed border-[var(--color-border)] text-xs text-[var(--color-muted-foreground)]">
            Tarik atau klik kepingan puzzle di atas untuk menyusun query.
          </div>
        ) : (
          blocks.map((block, idx) => {
            const meta = PALETTE_ITEMS.find((p) => p.kind === block.kind) ?? PALETTE_ITEMS[0];
            const style = CATEGORY_STYLE[meta.category];

            return (
              <div
                key={block.id}
                draggable
                onDragStart={(e) => {
                  setDragIndex(idx);
                  e.dataTransfer.setData('application/x-sql-block-index', String(idx));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetIndex(idx);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDropTargetIndex(null);
                }}
                onDrop={(e) => handleCanvasDrop(e, idx)}
                className={`rounded-md border border-[var(--color-border)] border-l-4 ${style.border} bg-[var(--color-card)] p-3 transition-opacity ${
                  dragIndex === idx ? 'opacity-40' : ''
                } ${dropTargetIndex === idx ? 'ring-2 ring-[var(--color-accent)]' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span title="Tarik untuk memindahkan kepingan" className="cursor-grab text-[var(--color-muted-foreground)]">
                      <GripVertical className="h-4 w-4" />
                    </span>
                    <span className="rounded bg-[var(--color-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)]">
                      #{idx + 1}
                    </span>
                    <span className={`rounded px-2 py-0.5 font-mono text-xs font-bold ${style.badgeBg} ${style.badgeText}`}>
                      {block.kind}
                    </span>
                    <span className="text-xs text-[var(--color-muted-foreground)]">{meta.hint}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveBlock(idx, idx - 1)}
                      aria-label="Geser blok ke atas"
                      className="rounded border border-[var(--color-border)] p-1 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === blocks.length - 1}
                      onClick={() => moveBlock(idx, idx + 1)}
                      aria-label="Geser blok ke bawah"
                      className="rounded border border-[var(--color-border)] p-1 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => commitBlocks(blocks.filter((_, i) => i !== idx))}
                      aria-label="Hapus blok"
                      className="rounded border border-[var(--color-border)] p-1 text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-6 text-xs">
                  {block.kind === 'SELECT' && (
                    <>
                      <label className="inline-flex items-center gap-1 text-[11px] text-[var(--color-muted-foreground)]">
                        <input
                          type="checkbox"
                          checked={!!block.distinct}
                          onChange={(e) => updateBlock(idx, { distinct: e.target.checked })}
                        />
                        DISTINCT (Unik)
                      </label>
                      <input
                        value={block.columns ?? ''}
                        onChange={(e) => updateBlock(idx, { columns: e.target.value })}
                        placeholder="* atau id, nama"
                        className="min-w-[200px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs"
                      />
                      <div className="flex flex-wrap gap-1">
                        {['*', 'COUNT(*) AS total', 'SUM(kolom)', 'AVG(kolom)'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => updateBlock(idx, { columns: preset })}
                            className="rounded border border-[var(--color-border)] bg-[var(--color-muted)]/60 px-2 py-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {(block.kind === 'FROM' || block.kind === 'DELETE FROM') && (
                    <select
                      disabled={scope === 'table'}
                      value={scope === 'table' ? targetTable : (block.table ?? '')}
                      onChange={(e) => updateBlock(idx, { table: e.target.value })}
                      className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-70"
                    >
                      {scope === 'table' ? (
                        <option value={targetTable}>{targetTable}</option>
                      ) : tableNames.length === 0 ? (
                        <option value={block.table || 'nama_tabel'}>
                          {block.table || 'nama_tabel'}
                        </option>
                      ) : (
                        tableNames.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))
                      )}
                    </select>
                  )}

                  {block.kind === 'JOIN' && (
                    <>
                      <select
                        value={block.joinType ?? 'INNER JOIN'}
                        onChange={(e) =>
                          updateBlock(idx, { joinType: e.target.value as SqlBlock['joinType'] })
                        }
                        className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      >
                        <option value="INNER JOIN">INNER JOIN</option>
                        <option value="LEFT JOIN">LEFT JOIN</option>
                        <option value="RIGHT JOIN">RIGHT JOIN</option>
                      </select>
                      <select
                        value={block.table ?? ''}
                        onChange={(e) => updateBlock(idx, { table: e.target.value })}
                        className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      >
                        <option value="tabel_lain">tabel_lain</option>
                        {tableNames.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <span className="font-mono text-[11px] text-[var(--color-muted-foreground)]">ON</span>
                      <input
                        value={block.joinOn ?? ''}
                        onChange={(e) => updateBlock(idx, { joinOn: e.target.value })}
                        placeholder="a.id = b.a_id"
                        className="min-w-[200px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                    </>
                  )}

                  {(block.kind === 'WHERE' || block.kind === 'AND_OR') && (
                    <>
                      {block.kind === 'AND_OR' && (
                        <select
                          value={block.logicOp ?? 'AND'}
                          onChange={(e) =>
                            updateBlock(idx, { logicOp: e.target.value as 'AND' | 'OR' })
                          }
                          className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs font-bold"
                        >
                          <option value="AND">AND (Dan)</option>
                          <option value="OR">OR (Atau)</option>
                        </select>
                      )}
                      <input
                        value={block.whereCol ?? ''}
                        onChange={(e) => updateBlock(idx, { whereCol: e.target.value })}
                        placeholder="kolom"
                        className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                      <select
                        value={block.whereOp ?? '='}
                        onChange={(e) =>
                          updateBlock(idx, { whereOp: e.target.value as SqlBlock['whereOp'] })
                        }
                        className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      >
                        <option value="=">=</option>
                        <option value="!=">!=</option>
                        <option value="LIKE">LIKE</option>
                        <option value=">">&gt;</option>
                        <option value="<">&lt;</option>
                        <option value="IN">IN</option>
                        <option value="BETWEEN">BETWEEN</option>
                        <option value="IS NULL">IS NULL</option>
                        <option value="IS NOT NULL">IS NOT NULL</option>
                      </select>
                      {block.whereOp !== 'IS NULL' && block.whereOp !== 'IS NOT NULL' && (
                        <input
                          value={block.whereVal ?? ''}
                          onChange={(e) => updateBlock(idx, { whereVal: e.target.value })}
                          placeholder={block.whereOp === 'IN' ? "'a', 'b'" : 'nilai'}
                          className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                        />
                      )}
                      {block.whereOp === 'BETWEEN' && (
                        <>
                          <span className="text-[11px] text-[var(--color-muted-foreground)]">s/d</span>
                          <input
                            value={block.whereVal2 ?? ''}
                            onChange={(e) => updateBlock(idx, { whereVal2: e.target.value })}
                            placeholder="nilai 2"
                            className="w-28 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                          />
                        </>
                      )}
                    </>
                  )}

                  {block.kind === 'GROUP BY' && (
                    <input
                      value={block.columns ?? ''}
                      onChange={(e) => updateBlock(idx, { columns: e.target.value })}
                      placeholder="kolom1, kolom2"
                      className="min-w-[200px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  )}

                  {block.kind === 'HAVING' && (
                    <input
                      value={block.havingExpr ?? ''}
                      onChange={(e) => updateBlock(idx, { havingExpr: e.target.value })}
                      placeholder="COUNT(*) > 1"
                      className="min-w-[200px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  )}

                  {block.kind === 'ORDER BY' && (
                    <>
                      <input
                        value={block.columns ?? ''}
                        onChange={(e) => updateBlock(idx, { columns: e.target.value })}
                        placeholder="kolom"
                        className="w-40 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs"
                      />
                      <select
                        value={block.orderDir ?? 'ASC'}
                        onChange={(e) =>
                          updateBlock(idx, { orderDir: e.target.value as 'ASC' | 'DESC' })
                        }
                        className="rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      >
                        <option value="ASC">ASC (Kecil → Besar)</option>
                        <option value="DESC">DESC (Besar → Kecil)</option>
                      </select>
                    </>
                  )}

                  {block.kind === 'LIMIT' && (
                    <input
                      type="number"
                      min={1}
                      value={block.limitCount ?? '25'}
                      onChange={(e) => updateBlock(idx, { limitCount: e.target.value })}
                      className="w-24 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  )}

                  {block.kind === 'OFFSET' && (
                    <input
                      type="number"
                      min={0}
                      value={block.offsetCount ?? '0'}
                      onChange={(e) => updateBlock(idx, { offsetCount: e.target.value })}
                      className="w-24 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  )}

                  {block.kind === 'INSERT INTO' && (
                    <>
                      <input
                        value={block.table ?? ''}
                        onChange={(e) => updateBlock(idx, { table: e.target.value })}
                        placeholder="tabel"
                        className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                      <input
                        value={block.columns ?? ''}
                        onChange={(e) => updateBlock(idx, { columns: e.target.value })}
                        placeholder="kolom1, kolom2"
                        className="w-40 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                      <span className="font-mono text-[11px] text-[var(--color-muted-foreground)]">VALUES</span>
                      <input
                        value={block.valuesList ?? ''}
                        onChange={(e) => updateBlock(idx, { valuesList: e.target.value })}
                        placeholder="'nilai1', 'nilai2'"
                        className="min-w-[160px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                    </>
                  )}

                  {block.kind === 'UPDATE' && (
                    <>
                      <input
                        value={block.table ?? ''}
                        onChange={(e) => updateBlock(idx, { table: e.target.value })}
                        placeholder="tabel"
                        className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                      <span className="font-mono text-[11px] text-[var(--color-muted-foreground)]">SET</span>
                      <input
                        value={block.setExpr ?? ''}
                        onChange={(e) => updateBlock(idx, { setExpr: e.target.value })}
                        placeholder="`nama` = 'Baru'"
                        className="min-w-[200px] flex-1 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                    </>
                  )}

                  {block.kind === 'ALTER ADD' && (
                    <>
                      <input
                        value={block.table ?? ''}
                        onChange={(e) => updateBlock(idx, { table: e.target.value })}
                        placeholder="tabel"
                        className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                      <input
                        value={block.alterColName ?? ''}
                        onChange={(e) => updateBlock(idx, { alterColName: e.target.value })}
                        placeholder="nama_kolom_baru"
                        className="w-36 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                      <input
                        value={block.alterColType ?? ''}
                        onChange={(e) => updateBlock(idx, { alterColType: e.target.value })}
                        placeholder="VARCHAR(255)"
                        className="w-32 rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 font-mono text-xs"
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Dua Panel: Baca Sebagai Cerita + Hasil SQL */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            <BookOpen className="h-3.5 w-3.5 text-sky-400" />
            <span>Terjemahan Bahasa Manusia</span>
          </div>
          {storyLines.length === 0 ? (
            <p className="text-xs text-[var(--color-muted-foreground)]">Belum ada langkah.</p>
          ) : (
            <ul className="space-y-1 text-xs text-[var(--color-foreground)]">
              {storyLines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
            Hasil SQL Otomatis
          </p>
          <pre className="overflow-x-auto font-mono text-xs text-[var(--color-accent)]">
            {compileBlocksToSql(blocks) || '-- Kosong'}
          </pre>
        </div>
      </div>
    </div>
  );
}
