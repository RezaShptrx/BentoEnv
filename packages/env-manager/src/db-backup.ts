import fs from 'node:fs';
import path from 'node:path';
import { assertSafeSegment } from './paths.js';
import type { BackupEntry } from './types.js';

const BACKUP_FILE_RE = /^(mysql|mariadb|postgres)-([A-Za-z0-9._-]+)-(\d{8}-\d{6})\.sql$/;

export function formatBackupTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

export function buildBackupFileName(
  engine: 'mysql' | 'mariadb' | 'postgres',
  version: string,
  date = new Date(),
): string {
  const safeVer = assertSafeSegment(version, 'Versi');
  return `${engine}-${safeVer}-${formatBackupTimestamp(date)}.sql`;
}

export function resolveBackupFilePath(backupsDir: string, fileName: string): string {
  const safeName = assertSafeSegment(fileName, 'Nama file backup');
  if (!safeName.toLowerCase().endsWith('.sql')) {
    throw new Error('File backup harus berekstensi .sql.');
  }
  return path.join(backupsDir, safeName);
}

export function listBackupFiles(backupsDir: string): BackupEntry[] {
  if (!fs.existsSync(backupsDir)) return [];
  const entries: BackupEntry[] = [];
  for (const name of fs.readdirSync(backupsDir)) {
    if (!name.toLowerCase().endsWith('.sql')) continue;
    const fullPath = path.join(backupsDir, name);
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) continue;

    const match = BACKUP_FILE_RE.exec(name);
    entries.push({
      fileName: name,
      engine: (match?.[1] as BackupEntry['engine'] | undefined) ?? 'mysql',
      version: match?.[2] ?? 'unknown',
      databases: [],
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    });
  }
  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function pruneOldBackupFiles(backupsDir: string, maxKeep = 7): string[] {
  const keep = Math.max(1, Math.min(100, Math.floor(maxKeep)));
  const all = listBackupFiles(backupsDir);
  if (all.length <= keep) return [];

  const toDelete = all.slice(keep);
  const pruned: string[] = [];
  for (const item of toDelete) {
    try {
      fs.rmSync(resolveBackupFilePath(backupsDir, item.fileName), { force: true });
      pruned.push(item.fileName);
    } catch {
      // Abaikan jika file sedang terkunci
    }
  }
  return pruned;
}
