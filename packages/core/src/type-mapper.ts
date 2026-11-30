import type { AbstractColumnType } from './types.js';

export interface AbstractTypeMeta {
  type: AbstractColumnType;
  label: string;
  example: string;
  description: string;
}

export const ABSTRACT_TYPES: AbstractTypeMeta[] = [
  {
    type: 'short_text',
    label: 'String (VARCHAR)',
    example: 'Budi Santoso',
    description: 'Teks pendek hingga 255 karakter (nama, email, kode)',
  },
  {
    type: 'long_text',
    label: 'Text (TEXT)',
    example: 'Deskripsi produk...',
    description: 'Teks panjang atau paragraf (artikel, alamat, catatan)',
  },
  {
    type: 'number',
    label: 'Integer (INT)',
    example: '42',
    description: 'Bilangan bulat (ID, umur, stok, jumlah)',
  },
  {
    type: 'decimal',
    label: 'Decimal (DECIMAL)',
    example: '15000.50',
    description: 'Angka desimal presisi (harga, berat, persentase)',
  },
  {
    type: 'boolean',
    label: 'Boolean (TRUE/FALSE)',
    example: 'True (1)',
    description: 'Nilai logika benar atau salah (aktif, terverifikasi)',
  },
  {
    type: 'date',
    label: 'Date (DATE)',
    example: '2026-11-26',
    description: 'Tanggal tanpa jam (YYYY-MM-DD)',
  },
  {
    type: 'datetime',
    label: 'DateTime (DATETIME)',
    example: '2026-11-26 14:30:00',
    description: 'Tanggal dan waktu lengkap (created_at, log)',
  },
  {
    type: 'json',
    label: 'JSON',
    example: '{"role":"admin"}',
    description: 'Data objek atau array berformat JSON',
  },
];

export function getAbstractTypeLabel(type: AbstractColumnType): string {
  return ABSTRACT_TYPES.find((item) => item.type === type)?.label ?? type;
}

const PASSWORD_COL_RE = /^(pass|password|passwd|pwd|kata_sandi|sandi|pin|secret)(_hash)?$/i;
const PASSWORD_CONTAINS_RE = /(password|passwd|kata_sandi)/i;

export function isPasswordColumnName(columnName: string): boolean {
  const trimmed = columnName.trim();
  return PASSWORD_COL_RE.test(trimmed) || PASSWORD_CONTAINS_RE.test(trimmed);
}
