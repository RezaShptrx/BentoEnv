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

export interface PaletteMeta {
  kind: SqlBlockKind;
  category: SqlBlockCategory;
  humanLabel: string;
  hint: string;
}

export const CATEGORY_STYLE: Record<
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

export const PALETTE_ITEMS: PaletteMeta[] = [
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

export const QUEST_PRESETS: {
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

export function createBlock(kind: SqlBlockKind, defaultTable: string): SqlBlock {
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

export function describeBlocksAsStory(blocks: SqlBlock[]): string[] {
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

export function checkPuzzleStatus(blocks: SqlBlock[]): { ok: boolean; hint: string } {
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
