import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DownloadJobState } from './types.js';

const execFileAsync = promisify(execFile);
const SHA256_RE = /^[a-fA-F0-9]{64}$/;

export function hasUnsafeArchivePath(entryPath: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/').trim();
  if (!normalized) return false;
  if (normalized.startsWith('/')) return true;
  if (/^[A-Za-z]:/.test(normalized)) return true;
  if (/[\x00-\x1f]/.test(normalized)) return true;
  const parts = normalized.split('/');
  return parts.some((part) => part === '..');
}

export function assertAllowedDownloadUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  const isLocalTest =
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalTest) {
    throw new Error(`URL download harus menggunakan HTTPS: ${rawUrl}`);
  }
  return parsed;
}

export async function verifyFileSha256(filePath: string, expectedSha256: string): Promise<string> {
  if (!SHA256_RE.test(expectedSha256.trim())) {
    throw new Error('Checksum SHA256 pada manifest tidak valid.');
  }
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  const actual = hash.digest('hex').toLowerCase();
  const expected = expectedSha256.trim().toLowerCase();
  if (actual !== expected) {
    throw new Error(`Checksum SHA256 tidak cocok (diharapkan ${expected}, didapat ${actual}).`);
  }
  return actual;
}

export async function verifyFileMd5(filePath: string, expectedMd5: string): Promise<string> {
  if (!/^[a-fA-F0-9]{32}$/.test(expectedMd5.trim())) {
    throw new Error('Checksum MD5 pada manifest tidak valid.');
  }
  const hash = crypto.createHash('md5');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  const actual = hash.digest('hex').toLowerCase();
  const expected = expectedMd5.trim().toLowerCase();
  if (actual !== expected) {
    throw new Error(`Checksum MD5 tidak cocok (diharapkan ${expected}, didapat ${actual}).`);
  }
  return actual;
}

export async function assertSafeArchiveEntries(archivePath: string): Promise<void> {
  const { stdout } = await execFileAsync('tar', ['-tf', archivePath], { timeout: 20000 });
  const entries = stdout.split(/\r?\n/).filter(Boolean);
  if (entries.length === 0) {
    throw new Error('Archive download kosong atau rusak.');
  }
  for (const entry of entries) {
    if (hasUnsafeArchivePath(entry)) {
      throw new Error(`Archive ditolak karena path tidak aman: ${entry}`);
    }
  }
}

const RESERVED_BIN_SUBDIRS = new Set([
  'bin',
  'sbin',
  'conf',
  'lib',
  'ext',
  'include',
  'modules',
  'htdocs',
  'logs',
  'share',
]);

export function resolveExtractedSourceRoot(stagingDir: string): string {
  const topEntries = fs.readdirSync(stagingDir, { withFileTypes: true });
  const dirs = topEntries.filter((e) => e.isDirectory());
  if (topEntries.length === 1 && dirs.length === 1) {
    return path.join(stagingDir, dirs[0].name);
  }
  if (
    dirs.length === 1 &&
    !RESERVED_BIN_SUBDIRS.has(dirs[0].name.toLowerCase()) &&
    topEntries.every((e) => e.isDirectory() || e.isFile())
  ) {
    return path.join(stagingDir, dirs[0].name);
  }
  return stagingDir;
}

export async function downloadAndInstallArchive(opts: {
  url: string;
  expectedSha256?: string;
  expectedMd5?: string;
  expectedSizeBytes?: number;
  archiveType?: 'zip' | 'tar.gz' | '7z' | 'phar';
  downloadsDir: string;
  targetDir: string;
  archiveName: string;
  onProgress?: (patch: Partial<DownloadJobState>) => void;
}): Promise<void> {
  const parsedUrl = assertAllowedDownloadUrl(opts.url);
  fs.mkdirSync(opts.downloadsDir, { recursive: true });

  const archivePath = path.join(opts.downloadsDir, opts.archiveName);
  const stagingDir = path.join(opts.downloadsDir, `stage-${Date.now()}`);

  const response = await fetch(parsedUrl.toString());
  if (!response.ok || !response.body) {
    throw new Error(`Download gagal dengan status HTTP ${response.status}.`);
  }

  const totalHeader = response.headers.get('content-length');
  const totalBytes = totalHeader ? Number(totalHeader) : null;
  let receivedBytes = 0;

  const writeStream = fs.createWriteStream(archivePath);
  const reader = response.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        receivedBytes += value.byteLength;
        writeStream.write(Buffer.from(value));
        opts.onProgress?.({
          status: 'downloading',
          receivedBytes,
          totalBytes,
          percent: totalBytes ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : null,
          message: 'Mengunduh paket binary...',
        });
      }
    }
    await new Promise<void>((resolve, reject) => {
      writeStream.end(() => resolve());
      writeStream.on('error', reject);
    });

    opts.onProgress?.({
      status: 'verifying',
      percent: 100,
      message: 'Memverifikasi integritas file...',
    });
    if (opts.expectedSha256) {
      await verifyFileSha256(archivePath, opts.expectedSha256);
    } else if (opts.expectedMd5) {
      await verifyFileMd5(archivePath, opts.expectedMd5);
    } else if (opts.expectedSizeBytes && opts.expectedSizeBytes > 0) {
      const stat = fs.statSync(archivePath);
      if (stat.size !== opts.expectedSizeBytes) {
        throw new Error(
          `Ukuran file tidak cocok (diharapkan ${opts.expectedSizeBytes} byte, didapat ${stat.size} byte).`,
        );
      }
    } else {
      throw new Error('Entri manifest tidak memiliki verifikator integritas (SHA256/MD5/Size).');
    }

    if (opts.archiveType === 'phar' || opts.archiveName.toLowerCase().endsWith('.phar')) {
      fs.mkdirSync(opts.targetDir, { recursive: true });
      const pharDest = path.join(opts.targetDir, 'composer.phar');
      fs.copyFileSync(archivePath, pharDest);
      fs.writeFileSync(
        path.join(opts.targetDir, 'composer.cmd'),
        '@echo off\r\nphp "%~dp0composer.phar" %*\r\n',
        'utf8',
      );
      return;
    }

    opts.onProgress?.({
      status: 'extracting',
      message: 'Memeriksa keamanan path & mengekstrak archive...',
    });
    await assertSafeArchiveEntries(archivePath);

    fs.mkdirSync(stagingDir, { recursive: true });
    await execFileAsync('tar', ['-xf', archivePath, '-C', stagingDir], { timeout: 120000 });

    // Jika archive membungkus file dalam folder root (mis. Apache24/, mysql-8.4/), ratakan ke targetDir
    const sourceRoot = resolveExtractedSourceRoot(stagingDir);

    fs.mkdirSync(path.dirname(opts.targetDir), { recursive: true });
    if (fs.existsSync(opts.targetDir)) {
      fs.rmSync(opts.targetDir, { recursive: true, force: true });
    }
    fs.renameSync(sourceRoot, opts.targetDir);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.rmSync(archivePath, { force: true });
  }
}
