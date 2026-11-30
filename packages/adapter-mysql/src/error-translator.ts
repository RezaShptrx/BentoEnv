import type { FriendlyError } from '@simpledb/core';

interface MysqlLikeError {
  code?: string;
  errno?: number;
  message?: string;
}

const ERROR_MAP: Record<string, { message: string; suggestion: string }> = {
  ER_ACCESS_DENIED_ERROR: {
    message: 'Username atau password database salah.',
    suggestion: 'Periksa kembali username, password, dan hak akses user MySQL.',
  },
  ECONNREFUSED: {
    message: 'Tidak bisa terhubung ke server MySQL.',
    suggestion: 'Pastikan layanan MySQL/MariaDB sudah berjalan dan port benar (default 3306).',
  },
  ENOTFOUND: {
    message: 'Alamat host server database tidak ditemukan.',
    suggestion: 'Periksa penulisan host, misal gunakan 127.0.0.1 atau localhost.',
  },
  ETIMEDOUT: {
    message: 'Koneksi ke server database timeout.',
    suggestion: 'Pastikan server aktif dan tidak terblokir firewall.',
  },
  ER_DUP_ENTRY: {
    message: 'Data duplikat pada kolom unik atau Primary Key.',
    suggestion: 'Ubah nilai agar tidak sama dengan baris yang sudah ada.',
  },
  ER_ROW_IS_REFERENCED_2: {
    message: 'Data tidak bisa dihapus karena masih dipakai tabel lain.',
    suggestion: 'Hapus atau ubah data terkait di tabel anak terlebih dahulu.',
  },
  ER_NO_REFERENCED_ROW_2: {
    message: 'Nilai relasi (Foreign Key) tidak ditemukan di tabel induk.',
    suggestion: 'Pilih ID yang valid dari tabel referensi.',
  },
  ER_PARSE_ERROR: {
    message: 'Penulisan perintah SQL ada yang keliru.',
    suggestion: 'Periksa tanda kutip, koma, dan nama kolom pada query.',
  },
  ER_NO_SUCH_TABLE: {
    message: 'Tabel yang diminta tidak ditemukan.',
    suggestion: 'Muat ulang daftar tabel atau periksa nama tabel.',
  },
  ER_TABLE_EXISTS_ERROR: {
    message: 'Tabel dengan nama tersebut sudah ada.',
    suggestion: 'Gunakan nama tabel lain yang belum dipakai.',
  },
  ER_DB_CREATE_EXISTS: {
    message: 'Database dengan nama tersebut sudah ada.',
    suggestion: 'Pilih nama database lain yang belum dipakai.',
  },
  ER_BAD_DB_ERROR: {
    message: 'Database yang diminta tidak ditemukan.',
    suggestion: 'Muat ulang daftar database atau periksa nama database.',
  },
  ER_DB_DROP_EXISTS: {
    message: 'Database tidak dapat dihapus karena tidak ditemukan.',
    suggestion: 'Muat ulang daftar database terlebih dahulu.',
  },
};

export function translateMysqlError(err: unknown): FriendlyError {
  const e = (err ?? {}) as MysqlLikeError;
  const code = e.code ?? (e.errno ? String(e.errno) : 'UNKNOWN');
  const rawMessage = e.message ?? String(err);

  const mapped = ERROR_MAP[code];
  if (mapped) {
    return {
      code,
      message: mapped.message,
      suggestion: mapped.suggestion,
      rawMessage,
    };
  }

  return {
    code,
    message: 'Terjadi kesalahan saat memproses permintaan database.',
    suggestion: 'Lihat detail teknis di bawah untuk informasi lengkap.',
    rawMessage,
  };
}
