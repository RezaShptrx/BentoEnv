import { isPasswordColumnName } from './type-mapper.js';
import type { TableColumn, TableSchema } from './types.js';

const FIRST_NAMES = ['Budi', 'Siti', 'Andi', 'Dewi', 'Rizky', 'Putri', 'Agus', 'Nadia', 'Fajar', 'Rina'];
const LAST_NAMES = ['Santoso', 'Wijaya', 'Pratama', 'Kusuma', 'Saputra', 'Lestari', 'Hidayat', 'Permata'];
const CITIES = ['Jakarta', 'Bandung', 'Surabaya', 'Yogyakarta', 'Semarang', 'Medan', 'Makassar'];
const PROVINCES = ['DKI Jakarta', 'Jawa Barat', 'Jawa Tengah', 'Jawa Timur', 'DI Yogyakarta', 'Bali'];
const STREETS = ['Jl. Merdeka', 'Jl. Sudirman', 'Jl. Diponegoro', 'Jl. Ahmad Yani', 'Jl. Gatot Subroto'];
const CATEGORIES = ['Elektronik', 'Makanan & Minuman', 'Fashion', 'Kesehatan', 'Pendidikan', 'Olahraga'];
const JOBS = ['Staff Operasional', 'Software Engineer', 'Desainer UI', 'Analis Data', 'Supervisor'];

function pick<T>(arr: T[], idx: number): T {
  return arr[idx % arr.length];
}

function parseEnumValues(rawType: string): string[] | null {
  const match = rawType.match(/^(?:enum|set)\s*\((.+)\)$/i);
  if (!match) return null;
  const items = match[1]
    .split(',')
    .map((s) => s.trim().replace(/^'(.*)'$/, '$1').replace(/''/g, "'"))
    .filter(Boolean);
  return items.length > 0 ? items : null;
}

function parseMaxLength(rawType: string): number | null {
  const match = rawType.match(/^(?:var)?char\s*\((\d+)\)$/i);
  return match ? Number(match[1]) : null;
}

function clampText(value: string, maxLen: number | null): string {
  if (!maxLen || maxLen <= 0) return value;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function describeDummyStrategy(col: TableColumn): string {
  if (col.isAutoIncrement) return 'Otomatis (Auto Increment)';
  if (col.foreignKey) return `Relasi acak dari ${col.foreignKey.referencedTable}.${col.foreignKey.referencedColumn}`;
  if (parseEnumValues(col.rawType)) return `Pilihan ENUM (${parseEnumValues(col.rawType)!.join(', ')})`;
  if (isPasswordColumnName(col.name)) return 'Password contoh (bisa auto-hash)';

  const lower = col.name.toLowerCase();
  if (lower.includes('kelamin') || lower.includes('gender') || lower === 'sex') return 'Jenis kelamin (Laki-laki / Perempuan)';
  if (lower.includes('umur') || lower.includes('usia') || lower === 'age') return 'Umur acak (18–55 tahun)';
  if (lower.includes('email') || lower.includes('surel')) return 'Alamat email unik';
  if (lower.includes('phone') || lower.includes('telp') || lower.includes('hp') || lower.includes('wa')) return 'Nomor telepon Indonesia';
  if (lower.includes('lahir') || lower.includes('birth')) return 'Tanggal lahir (1985–2004)';
  if (lower.includes('alamat') || lower.includes('address')) return 'Alamat jalan & kota';
  if (lower.includes('harga') || lower.includes('price') || lower.includes('gaji') || lower.includes('saldo')) return 'Nominal harga/uang';
  if (lower.includes('nama') || lower.includes('name')) return 'Nama lengkap acak';

  return col.abstractType;
}

function generateColumnValue(
  col: TableColumn,
  rowIndex: number,
  seedOffset: number,
  fkOptions?: Record<string, unknown[]>,
): unknown {
  const uniqueNum = seedOffset + rowIndex + 1;
  const fkList = fkOptions?.[col.name];
  if (fkList && fkList.length > 0) {
    return pick(fkList, rowIndex);
  }

  const enumValues = parseEnumValues(col.rawType);
  if (enumValues) {
    return pick(enumValues, rowIndex);
  }

  const maxLen = parseMaxLength(col.rawType);
  const lower = col.name.toLowerCase();

  if (isPasswordColumnName(col.name)) {
    return clampText(`SandiDemo#${uniqueNum}`, maxLen);
  }
  if (lower.includes('kelamin') || lower.includes('gender') || lower === 'sex') {
    if (maxLen === 1) return rowIndex % 2 === 0 ? 'L' : 'P';
    return clampText(rowIndex % 2 === 0 ? 'Laki-laki' : 'Perempuan', maxLen);
  }
  if (lower.includes('umur') || lower.includes('usia') || lower === 'age') {
    const age = 18 + ((rowIndex * 7 + seedOffset) % 38);
    return col.abstractType === 'short_text' ? String(age) : age;
  }
  if (lower.includes('email') || lower.includes('surel')) {
    const first = pick(FIRST_NAMES, rowIndex).toLowerCase();
    return clampText(`${first}.${uniqueNum}@contoh.id`, maxLen);
  }
  if (lower.includes('username') || lower === 'user_name') {
    const first = pick(FIRST_NAMES, rowIndex).toLowerCase();
    return clampText(`${first}_${uniqueNum}`, maxLen);
  }
  if (lower.includes('phone') || lower.includes('telp') || lower.includes('telepon') || lower.includes('hp') || lower.includes('wa')) {
    return clampText(`0812${String(10000000 + uniqueNum * 137).slice(-8)}`, maxLen);
  }
  if (lower.includes('nik') || lower.includes('ktp')) {
    return clampText(`317401${String(1000000000 + uniqueNum * 97).slice(-10)}`, maxLen);
  }
  if (lower.includes('kode_pos') || lower.includes('postal') || lower === 'zip') {
    return clampText(String(12110 + (uniqueNum % 500)), maxLen);
  }
  if (lower.includes('uuid') || lower.includes('guid')) {
    return clampText(`550e8400-e29b-41d4-a716-${String(100000000000 + uniqueNum).slice(-12)}`, maxLen);
  }
  if (lower.includes('slug')) {
    return clampText(`item-contoh-${uniqueNum}`, maxLen);
  }
  if (lower.includes('avatar') || lower.includes('foto') || lower.includes('photo') || lower.includes('gambar') || lower.includes('image')) {
    return clampText(`https://picsum.photos/seed/${uniqueNum}/200/200`, maxLen);
  }
  if (lower.includes('url') || lower.includes('website') || lower.includes('link')) {
    return clampText(`https://contoh.id/item/${uniqueNum}`, maxLen);
  }
  if (lower.includes('provinsi') || lower.includes('province')) {
    return clampText(pick(PROVINCES, rowIndex), maxLen);
  }
  if (lower.includes('kota') || lower.includes('city')) {
    return clampText(pick(CITIES, rowIndex), maxLen);
  }
  if (lower.includes('alamat') || lower.includes('address')) {
    return clampText(`${pick(STREETS, rowIndex)} No. ${(uniqueNum % 90) + 1}, ${pick(CITIES, rowIndex)}`, maxLen);
  }
  if (lower.includes('kategori') || lower.includes('category')) {
    return clampText(pick(CATEGORIES, rowIndex), maxLen);
  }
  if (lower.includes('jabatan') || lower.includes('pekerjaan') || lower.includes('job')) {
    return clampText(pick(JOBS, rowIndex), maxLen);
  }
  if (lower.includes('role') || lower.includes('peran')) {
    return clampText(pick(['user', 'editor', 'admin'], rowIndex), maxLen);
  }
  if (lower.includes('status')) {
    return clampText(pick(['aktif', 'pending', 'selesai'], rowIndex), maxLen);
  }
  if (lower.includes('sku') || lower.includes('kode') || lower.includes('code')) {
    return clampText(`KD-${uniqueNum}`, maxLen);
  }
  if (lower.includes('lahir') || lower.includes('birth')) {
    const year = 1986 + (rowIndex % 18);
    const month = String((rowIndex % 12) + 1).padStart(2, '0');
    const day = String((rowIndex % 28) + 1).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (lower.includes('harga') || lower.includes('price') || lower.includes('gaji') || lower.includes('salary') || lower.includes('saldo') || lower.includes('nominal')) {
    const amount = ((rowIndex % 10) + 1) * 25000;
    return col.abstractType === 'decimal' ? Number(amount.toFixed(2)) : amount;
  }
  if (lower.includes('stok') || lower.includes('stock') || lower.includes('qty') || lower.includes('jumlah')) {
    return 5 + ((rowIndex * 5) % 95);
  }
  if (lower.includes('rating') || lower.includes('skor')) {
    return col.abstractType === 'decimal' ? Number((3.5 + (rowIndex % 15) * 0.1).toFixed(1)) : 4 + (rowIndex % 2);
  }
  if (lower.includes('nama') || lower.includes('name') || lower.includes('judul') || lower.includes('title')) {
    return clampText(`${pick(FIRST_NAMES, rowIndex)} ${pick(LAST_NAMES, rowIndex + 2)}`, maxLen);
  }

  switch (col.abstractType) {
    case 'number':
      return uniqueNum * 10;
    case 'decimal':
      return Number(((rowIndex + 1) * 15000.5).toFixed(2));
    case 'boolean':
      return rowIndex % 2 === 0 ? 1 : 0;
    case 'date': {
      const day = String((rowIndex % 28) + 1).padStart(2, '0');
      return `2026-11-${day}`;
    }
    case 'datetime': {
      const day = String((rowIndex % 28) + 1).padStart(2, '0');
      return `2026-11-${day} 10:30:00`;
    }
    case 'json':
      return JSON.stringify({ sample: true, ref: uniqueNum });
    case 'long_text':
      return `Catatan contoh otomatis untuk data ke-${uniqueNum}.`;
    case 'short_text':
    default:
      return clampText(`${col.name}_${uniqueNum}`, maxLen);
  }
}

export function generateDummyRows(
  schema: TableSchema,
  count: number,
  fkOptions?: Record<string, unknown[]>,
  seedOffset = Math.floor(Math.random() * 8000) + 100,
): Record<string, unknown>[] {
  const safeCount = Math.min(200, Math.max(1, count));
  const rows: Record<string, unknown>[] = [];

  for (let i = 0; i < safeCount; i++) {
    const row: Record<string, unknown> = {};
    for (const col of schema.columns) {
      if (col.isAutoIncrement) continue;
      row[col.name] = generateColumnValue(col, i, seedOffset, fkOptions);
    }
    rows.push(row);
  }

  return rows;
}
