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

export type SqlBlockCategory = 'dql' | 'filter' | 'dml' | 'ddl';

export type SqlBlockKind =
  | 'SELECT'
  | 'FROM'
  | 'JOIN'
  | 'WHERE'
  | 'AND_OR'
  | 'GROUP BY'
  | 'HAVING'
  | 'ORDER BY'
  | 'LIMIT'
  | 'OFFSET'
  | 'INSERT INTO'
  | 'UPDATE'
  | 'DELETE FROM'
  | 'ALTER ADD';

export interface SqlBlock {
  id: string;
  kind: SqlBlockKind;
  distinct?: boolean;
  columns?: string;
  table?: string;
  joinType?: 'INNER JOIN' | 'LEFT JOIN' | 'RIGHT JOIN';
  joinOn?: string;
  logicOp?: 'AND' | 'OR';
  whereCol?: string;
  whereOp?: '=' | '!=' | 'LIKE' | '>' | '<' | 'IN' | 'BETWEEN' | 'IS NULL' | 'IS NOT NULL';
  whereVal?: string;
  whereVal2?: string;
  havingExpr?: string;
  orderDir?: 'ASC' | 'DESC';
  limitCount?: string;
  offsetCount?: string;
  valuesList?: string;
  setExpr?: string;
  alterColName?: string;
  alterColType?: string;
}

interface PaletteMeta {
  kind: SqlBlockKind;
  category: SqlBlockCategory;
  humanLabel: string;
  hint: string;
}

const CATEGORY_STYLE: Record<
  SqlBlockCategory,
  { label: string; border: string; badgeBg: string; badgeText: string }
> = {
  dql: {
    label: 'Baca Data',
    border: 'border-l-emerald-500',
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-300',
  },
  filter: {
    label: 'Filter & Urut',
    border: 'border-l-amber-400',
    badgeBg: 'bg-amber-400/15',
    badgeText: 'text-amber-300',
  },
  dml: {
    label: 'Ubah Data',
    border: 'border-l-rose-400',
    badgeBg: 'bg-rose-400/15',
    badgeText: 'text-rose-300',
  },
  ddl: {
    label: 'Struktur',
    border: 'border-l-sky-400',
    badgeBg: 'bg-sky-400/15',
    badgeText: 'text-sky-300',
  },
};

const PALETTE_ITEMS: PaletteMeta[] = [
  { kind: 'SELECT', category: 'dql', humanLabel: 'Ambil Kolom', hint: 'Pilih kolom yang ditampilkan' },
  { kind: 'FROM', category: 'dql', humanLabel: 'Dari Tabel', hint: 'Tentukan tabel sumber data' },
  { kind: 'JOIN', category: 'dql', humanLabel: 'Gabung Tabel', hint: 'Hubungkan dua tabel berelasi' },
  { kind: 'WHERE', category: 'filter', humanLabel: 'Syarat Filter', hint: 'Saring baris sesuai kondisi' },
  { kind: 'AND_OR', category: 'filter', humanLabel: 'Syarat Tambahan', hint: 'Tambah kondisi AND / OR' },
  { kind: 'GROUP BY', category: 'filter', humanLabel: 'Kelompokkan', hint: 'Gabung baris berdasarkan kolom' },
  { kind: 'HAVING', category: 'filter', humanLabel: 'Filter Grup', hint: 'Saring hasil GROUP BY' },
  { kind: 'ORDER BY', category: 'filter', humanLabel: 'Urutkan', hint: 'Urutkan naik (ASC) atau turun (DESC)' },
  { kind: 'LIMIT', category: 'filter', humanLabel: 'Batas Jumlah', hint: 'Batasi jumlah baris hasil' },
  { kind: 'OFFSET', category: 'filter', humanLabel: 'Lewati Baris', hint: 'Mulai tampilkan dari baris ke-N' },
  { kind: 'INSERT INTO', category: 'dml', humanLabel: 'Tambah Data', hint: 'Masukkan baris baru ke tabel' },
  { kind: 'UPDATE', category: 'dml', humanLabel: 'Ubah Data', hint: 'Perbarui isi kolom di tabel' },
  { kind: 'DELETE FROM', category: 'dml', humanLabel: 'Hapus Data', hint: 'Hapus baris dari tabel' },
  { kind: 'ALTER ADD', category: 'ddl', humanLabel: 'Tambah Kolom', hint: 'Tambahkan kolom baru ke tabel' },
];

const QUEST_PRESETS: {
  id: string;
  title: string;
  goal: string;
  build: (table: string) => SqlBlock[];
}[] = [
  {
    id: 'latest10',
    title: 'Misi 1: Ambil 10 data terbaru',
    goal: 'Susun SELECT → FROM → ORDER BY DESC → LIMIT 10.',
    build: (t) => [
      { id: 'q1-1', kind: 'SELECT', columns: '*' },
      { id: 'q1-2', kind: 'FROM', table: t },
      { id: 'q1-3', kind: 'ORDER BY', columns: 'id', orderDir: 'DESC' },
      { id: 'q1-4', kind: 'LIMIT', limitCount: '10' },
    ],
  },
  {
    id: 'search',
    title: 'Misi 2: Cari teks dengan LIKE',
    goal: 'Gunakan WHERE dengan operator LIKE untuk mencari sebagian kata.',
    build: (t) => [
      { id: 'q2-1', kind: 'SELECT', columns: '*' },
      { id: 'q2-2', kind: 'FROM', table: t },
      { id: 'q2-3', kind: 'WHERE', whereCol: 'nama', whereOp: 'LIKE', whereVal: '%contoh%' },
      { id: 'q2-4', kind: 'LIMIT', limitCount: '25' },
    ],
  },
  {
    id: 'aggregate',
    title: 'Misi 3: Hitung jumlah per grup',
    goal: 'Pakai COUNT(*) di SELECT lalu kelompokkan dengan GROUP BY.',
    build: (t) => [
      { id: 'q3-1', kind: 'SELECT', columns: 'status, COUNT(*) AS total' },
      { id: 'q3-2', kind: 'FROM', table: t },
      { id: 'q3-3', kind: 'GROUP BY', columns: 'status' },
      { id: 'q3-4', kind: 'HAVING', havingExpr: 'COUNT(*) >= 1' },
    ],
  },
  {
    id: 'join',
    title: 'Misi 4: Gabung 2 tabel (JOIN)',
    goal: 'Sambungkan tabel utama dengan tabel relasinya memakai INNER JOIN.',
    build: (t) => [
      { id: 'q4-1', kind: 'SELECT', columns: 'a.*, b.*' },
      { id: 'q4-2', kind: 'FROM', table: `${t}` },
      {
        id: 'q4-3',
        kind: 'JOIN',
        joinType: 'INNER JOIN',
        table: 'tabel_lain',
        joinOn: `\`${t}\`.\`id\` = \`tabel_lain\`.\`${t}_id\``,
      },
      { id: 'q4-4', kind: 'LIMIT', limitCount: '25' },
    ],
  },
];

function createBlock(kind: SqlBlockKind, defaultTable: string): SqlBlock {
  const id = `${kind}-${Math.random().toString(36).slice(2, 8)}`;
  switch (kind) {
    case 'SELECT':
      return { id, kind, distinct: false, columns: '*' };
    case 'FROM':
      return { id, kind, table: defaultTable };
    case 'JOIN':
      return {
        id,
        kind,
        joinType: 'INNER JOIN',
        table: 'tabel_lain',
        joinOn: `\`${defaultTable}\`.\`id\` = \`tabel_lain\`.\`${defaultTable}_id\``,
      };
    case 'WHERE':
      return { id, kind, whereCol: 'id', whereOp: '=', whereVal: '1', whereVal2: '10' };
    case 'AND_OR':
      return { id, kind, logicOp: 'AND', whereCol: 'status', whereOp: '=', whereVal: 'aktif' };
    case 'GROUP BY':
      return { id, kind, columns: 'kolom' };
    case 'HAVING':
      return { id, kind, havingExpr: 'COUNT(*) > 1' };
    case 'ORDER BY':
      return { id, kind, columns: 'id', orderDir: 'DESC' };
    case 'LIMIT':
      return { id, kind, limitCount: '25' };
    case 'OFFSET':
      return { id, kind, offsetCount: '0' };
    case 'INSERT INTO':
      return { id, kind, table: defaultTable, columns: 'kolom1, kolom2', valuesList: "'nilai1', 'nilai2'" };
    case 'UPDATE':
      return { id, kind, table: defaultTable, setExpr: "`kolom` = 'nilai_baru'" };
    case 'DELETE FROM':
      return { id, kind, table: defaultTable };
    case 'ALTER ADD':
      return { id, kind, table: defaultTable, alterColName: 'kolom_baru', alterColType: 'VARCHAR(255)' };
  }
}

function formatWhereCondition(b: SqlBlock): string {
  const col = `\`${b.whereCol?.trim() || 'id'}\``;
  const op = b.whereOp || '=';
  if (op === 'IS NULL' || op === 'IS NOT NULL') return `${col} ${op}`;
  if (op === 'IN') {
    return `${col} IN (${b.whereVal?.trim() || "'a', 'b'"})`;
  }
  const formatVal = (v: string) =>
    /^-?\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : `'${v.replace(/'/g, "''")}'`;
  if (op === 'BETWEEN') {
    return `${col} BETWEEN ${formatVal(b.whereVal ?? '1')} AND ${formatVal(b.whereVal2 ?? '10')}`;
  }
  return `${col} ${op} ${formatVal(b.whereVal ?? '')}`;
}

export function compileBlocksToSql(blocks: SqlBlock[]): string {
  if (blocks.length === 0) return '';
  const lines: string[] = [];
  for (const b of blocks) {
    switch (b.kind) {
      case 'SELECT':
        lines.push(`SELECT ${b.distinct ? 'DISTINCT ' : ''}${b.columns?.trim() || '*'}`);
        break;
      case 'FROM':
        lines.push(`FROM \`${b.table?.trim() || 'nama_tabel'}\``);
        break;
      case 'JOIN':
        lines.push(
          `${b.joinType || 'INNER JOIN'} \`${b.table?.trim() || 'tabel_lain'}\` ON ${b.joinOn?.trim() || '1=1'}`,
        );
        break;
      case 'WHERE':
        lines.push(`WHERE ${formatWhereCondition(b)}`);
        break;
      case 'AND_OR':
        lines.push(`${b.logicOp || 'AND'} ${formatWhereCondition(b)}`);
        break;
      case 'GROUP BY':
        lines.push(`GROUP BY ${b.columns?.trim() || 'id'}`);
        break;
      case 'HAVING':
        lines.push(`HAVING ${b.havingExpr?.trim() || 'COUNT(*) > 1'}`);
        break;
      case 'ORDER BY':
        lines.push(`ORDER BY ${b.columns?.trim() || 'id'} ${b.orderDir || 'ASC'}`);
        break;
      case 'LIMIT':
        lines.push(`LIMIT ${Math.max(1, Number(b.limitCount || 25))}`);
        break;
      case 'OFFSET':
        lines.push(`OFFSET ${Math.max(0, Number(b.offsetCount || 0))}`);
        break;
      case 'INSERT INTO':
        lines.push(
          `INSERT INTO \`${b.table?.trim() || 'nama_tabel'}\` (${b.columns?.trim() || 'kolom1'}) VALUES (${b.valuesList?.trim() || "'nilai'"})`,
        );
        break;
      case 'UPDATE':
        lines.push(`UPDATE \`${b.table?.trim() || 'nama_tabel'}\` SET ${b.setExpr?.trim() || "`kolom` = 'baru'"}`);
        break;
      case 'DELETE FROM':
        lines.push(`DELETE FROM \`${b.table?.trim() || 'nama_tabel'}\``);
        break;
      case 'ALTER ADD':
        lines.push(
          `ALTER TABLE \`${b.table?.trim() || 'nama_tabel'}\` ADD COLUMN \`${b.alterColName?.trim() || 'kolom_baru'}\` ${b.alterColType?.trim() || 'VARCHAR(255)'}`,
        );
        break;
    }
  }
  return `${lines.join('\n')};`;
}

function describeBlocksAsStory(blocks: SqlBlock[]): string[] {
  return blocks.map((b, i) => {
    const step = `${i + 1}.`;
    switch (b.kind) {
      case 'SELECT':
        return `${step} Ambil ${b.distinct ? 'nilai unik dari ' : ''}kolom (${b.columns || '*'}).`;
      case 'FROM':
        return `${step} Dari tabel \`${b.table || '...'}\`.`;
      case 'JOIN':
        return `${step} Gabungkan (${b.joinType}) dengan tabel \`${b.table}\` jika ${b.joinOn}.`;
      case 'WHERE':
        return `${step} Saring baris yang memenuhi ${b.whereCol} ${b.whereOp} ${b.whereVal ?? ''}.`;
      case 'AND_OR':
        return `${step} Ditambah syarat ${b.logicOp}: ${b.whereCol} ${b.whereOp} ${b.whereVal ?? ''}.`;
      case 'GROUP BY':
        return `${step} Kelompokkan data berdasarkan kolom (${b.columns}).`;
      case 'HAVING':
        return `${step} Saring kelompok yang memenuhi ${b.havingExpr}.`;
      case 'ORDER BY':
        return `${step} Urutkan berdasarkan (${b.columns}) secara ${b.orderDir === 'DESC' ? 'menurun' : 'menaik'}.`;
      case 'LIMIT':
        return `${step} Batasi hasil maksimal ${b.limitCount || 25} baris.`;
      case 'OFFSET':
        return `${step} Lewati ${b.offsetCount || 0} baris pertama.`;
      case 'INSERT INTO':
        return `${step} Tambahkan data baru ke tabel \`${b.table}\`.`;
      case 'UPDATE':
        return `${step} Ubah data di tabel \`${b.table}\` menjadi (${b.setExpr}).`;
      case 'DELETE FROM':
        return `${step} Hapus baris dari tabel \`${b.table}\`.`;
      case 'ALTER ADD':
        return `${step} Tambah kolom baru \`${b.alterColName}\` ke tabel \`${b.table}\`.`;
    }
  });
}

function checkPuzzleStatus(blocks: SqlBlock[]): { ok: boolean; hint: string } {
  if (blocks.length === 0) return { ok: false, hint: 'Kanvas masih kosong. Tarik kepingan puzzle untuk mulai.' };
  const kinds = blocks.map((b) => b.kind);
  if (kinds.includes('SELECT') && !kinds.includes('FROM')) {
    return { ok: false, hint: 'Pasang kepingan FROM agar SELECT tahu tabel mana yang dibaca.' };
  }
  if ((kinds.includes('UPDATE') || kinds.includes('DELETE FROM')) && !kinds.includes('WHERE')) {
    return {
      ok: false,
      hint: 'Disarankan pasang kepingan WHERE agar tidak mengubah/menghapus semua baris!',
    };
  }
  if (kinds.includes('AND_OR') && !kinds.includes('WHERE')) {
    return { ok: false, hint: 'Kepingan AND/OR harus diletakkan setelah WHERE.' };
  }
  return { ok: true, hint: 'Rangkaian puzzle valid dan siap dijalankan!' };
}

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
