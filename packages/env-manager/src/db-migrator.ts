import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { findExe } from './db-bootstrapper.js';

const execFileAsync = promisify(execFile);

const SYSTEM_DATABASES = new Set([
  'information_schema',
  'performance_schema',
  'mysql',
  'sys',
  'postgres',
  'template0',
  'template1',
]);

const DB_NAME_RE = /^[A-Za-z0-9_$-]{1,64}$/;

export function filterUserDatabases(names: string[]): string[] {
  return names
    .map((n) => n.trim())
    .filter((n) => n.length > 0 && !SYSTEM_DATABASES.has(n.toLowerCase()) && DB_NAME_RE.test(n));
}

export async function listDatabasesFromRunningServer(opts: {
  engine: 'mysql' | 'mariadb' | 'postgres';
  installDir: string;
  port: number;
}): Promise<string[]> {
  if (opts.engine === 'postgres') {
    const psql = findExe(opts.installDir, ['bin/psql.exe', 'psql.exe']);
    const { stdout } = await execFileAsync(
      psql,
      [
        '-h',
        '127.0.0.1',
        '-p',
        String(opts.port),
        '-U',
        'postgres',
        '-t',
        '-A',
        '-c',
        'SELECT datname FROM pg_database WHERE datistemplate = false;',
      ],
      { timeout: 15000 },
    );
    return filterUserDatabases(stdout.split(/\r?\n/));
  }

  const clientExe =
    opts.engine === 'mariadb'
      ? findExe(opts.installDir, ['bin/mariadb.exe', 'bin/mysql.exe', 'mysql.exe'])
      : findExe(opts.installDir, ['bin/mysql.exe', 'mysql.exe']);
  const { stdout } = await execFileAsync(
    clientExe,
    ['-h', '127.0.0.1', '-P', String(opts.port), '-u', 'root', '-N', '-B', '-e', 'SHOW DATABASES;'],
    { timeout: 15000 },
  );
  return filterUserDatabases(stdout.split(/\r?\n/));
}

export async function dumpDatabasesToFile(opts: {
  engine: 'mysql' | 'mariadb' | 'postgres';
  installDir: string;
  port: number;
  databases: string[];
  dumpFilePath: string;
}): Promise<void> {
  const safeDbs = filterUserDatabases(opts.databases);
  if (safeDbs.length === 0) {
    throw new Error('Tidak ada database pengguna yang dipilih untuk dimigrasikan.');
  }
  fs.mkdirSync(path.dirname(opts.dumpFilePath), { recursive: true });

  if (opts.engine === 'postgres') {
    const pgDump = findExe(opts.installDir, ['bin/pg_dumpall.exe', 'bin/pg_dump.exe']);
    if (pgDump.toLowerCase().endsWith('pg_dumpall.exe')) {
      const { stdout } = await execFileAsync(
        pgDump,
        ['-h', '127.0.0.1', '-p', String(opts.port), '-U', 'postgres', '--clean', '--if-exists'],
        { timeout: 180000, maxBuffer: 64 * 1024 * 1024 },
      );
      fs.writeFileSync(opts.dumpFilePath, stdout, 'utf8');
      return;
    }

    const chunks: string[] = [];
    for (const db of safeDbs) {
      const { stdout } = await execFileAsync(
        pgDump,
        ['-h', '127.0.0.1', '-p', String(opts.port), '-U', 'postgres', '--create', db],
        { timeout: 120000, maxBuffer: 64 * 1024 * 1024 },
      );
      chunks.push(stdout);
    }
    fs.writeFileSync(opts.dumpFilePath, chunks.join('\n'), 'utf8');
    return;
  }

  const dumpExe =
    opts.engine === 'mariadb'
      ? findExe(opts.installDir, ['bin/mariadb-dump.exe', 'bin/mysqldump.exe', 'mysqldump.exe'])
      : findExe(opts.installDir, ['bin/mysqldump.exe', 'mysqldump.exe']);
  const { stdout } = await execFileAsync(
    dumpExe,
    [
      '-h',
      '127.0.0.1',
      '-P',
      String(opts.port),
      '-u',
      'root',
      '--single-transaction',
      '--routines',
      '--triggers',
      '--databases',
      ...safeDbs,
    ],
    { timeout: 180000, maxBuffer: 64 * 1024 * 1024 },
  );
  fs.writeFileSync(opts.dumpFilePath, stdout, 'utf8');
}

export async function restoreDatabasesFromFile(opts: {
  engine: 'mysql' | 'mariadb' | 'postgres';
  installDir: string;
  port: number;
  dumpFilePath: string;
}): Promise<void> {
  if (!fs.existsSync(opts.dumpFilePath)) {
    throw new Error('File dump SQL migrasi tidak ditemukan.');
  }

  if (opts.engine === 'postgres') {
    const psql = findExe(opts.installDir, ['bin/psql.exe', 'psql.exe']);
    await execFileAsync(
      psql,
      ['-h', '127.0.0.1', '-p', String(opts.port), '-U', 'postgres', '-v', 'ON_ERROR_STOP=0', '-f', opts.dumpFilePath],
      { timeout: 180000, maxBuffer: 32 * 1024 * 1024 },
    );
    return;
  }

  const clientExe =
    opts.engine === 'mariadb'
      ? findExe(opts.installDir, ['bin/mariadb.exe', 'bin/mysql.exe', 'mysql.exe'])
      : findExe(opts.installDir, ['bin/mysql.exe', 'mysql.exe']);
  const sql = fs.readFileSync(opts.dumpFilePath, 'utf8');
  await new Promise<void>((resolve, reject) => {
    const child = execFile(
      clientExe,
      ['-h', '127.0.0.1', '-P', String(opts.port), '-u', 'root'],
      { timeout: 180000, maxBuffer: 32 * 1024 * 1024 },
      (err) => {
        if (err) reject(err);
        else resolve();
      },
    );
    child.stdin?.end(sql, 'utf8');
  });
}

export function createTempDumpFilePath(tmpDir: string, engine: string): string {
  fs.mkdirSync(tmpDir, { recursive: true });
  return path.join(tmpDir, `migrate-${engine}-${crypto.randomUUID()}.sql`);
}
