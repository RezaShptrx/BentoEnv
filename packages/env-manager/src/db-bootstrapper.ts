import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { assertValidPort } from './port-manager.js';

const execFileAsync = promisify(execFile);

export function buildMysqlIniConfig(opts: {
  port: number;
  baseDir: string;
  dataDir: string;
  logFile: string;
}): string {
  const safePort = assertValidPort(opts.port);
  const bDir = opts.baseDir.replace(/\\/g, '/');
  const dDir = opts.dataDir.replace(/\\/g, '/');
  const lFile = opts.logFile.replace(/\\/g, '/');
  return [
    '[mysqld]',
    `port=${safePort}`,
    `basedir="${bDir}"`,
    `datadir="${dDir}"`,
    `log-error="${lFile}"`,
    'bind-address=127.0.0.1',
    'character-set-server=utf8mb4',
    'collation-server=utf8mb4_unicode_ci',
    '',
    '[client]',
    `port=${safePort}`,
    '',
  ].join('\n');
}

export function buildPostgresConfSnippet(opts: { port: number }): string {
  const safePort = assertValidPort(opts.port);
  return [
    `port = ${safePort}`,
    `listen_addresses = '127.0.0.1'`,
    'max_connections = 100',
    '',
  ].join('\n');
}

export function getMysqlIniPath(dataDir: string): string {
  const cleanDir = path.resolve(dataDir);
  return path.join(path.dirname(cleanDir), `my-${path.basename(cleanDir)}.ini`);
}

export async function ensureDbInitialized(opts: {
  engine: 'mysql' | 'mariadb' | 'postgres';
  installDir: string;
  dataDir: string;
  port: number;
  logFile: string;
}): Promise<{ configFile: string | null }> {
  const cleanDataDir = path.resolve(opts.dataDir);
  fs.mkdirSync(cleanDataDir, { recursive: true });

  if (opts.engine === 'mysql' || opts.engine === 'mariadb') {
    const configFile = getMysqlIniPath(cleanDataDir);
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    const hasSystemSchema = fs.existsSync(path.join(cleanDataDir, 'mysql'));
    if (!fs.existsSync(configFile) || !hasSystemSchema) {
      fs.writeFileSync(
        configFile,
        buildMysqlIniConfig({
          port: opts.port,
          baseDir: opts.installDir,
          dataDir: cleanDataDir,
          logFile: opts.logFile,
        }),
        'utf8',
      );
    }

    if (!hasSystemSchema) {
      // Pastikan datadir benar-benar kosong (termasuk sisa inisialisasi gagal/my.ini lama)
      fs.rmSync(cleanDataDir, { recursive: true, force: true });
      fs.mkdirSync(cleanDataDir, { recursive: true });

      if (opts.engine === 'mysql') {
        const mysqld = findExe(opts.installDir, ['bin/mysqld.exe', 'mysqld.exe']);
        await execFileAsync(
          mysqld,
          [`--defaults-file=${configFile}`, '--initialize-insecure', `--datadir=${cleanDataDir}`],
          { timeout: 120000 },
        );
      } else {
        const installDb = findExe(opts.installDir, [
          'bin/mariadb-install-db.exe',
          'bin/mysql_install_db.exe',
        ]);
        await execFileAsync(installDb, [`--datadir=${cleanDataDir}`], { timeout: 120000 });
      }
    }
    return { configFile };
  }

  // PostgreSQL
  const hasPgVersion = fs.existsSync(path.join(cleanDataDir, 'PG_VERSION'));
  if (!hasPgVersion) {
    fs.rmSync(cleanDataDir, { recursive: true, force: true });
    fs.mkdirSync(cleanDataDir, { recursive: true });
    const initdb = findExe(opts.installDir, ['bin/initdb.exe', 'initdb.exe']);
    await execFileAsync(
      initdb,
      ['-D', cleanDataDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8'],
      { timeout: 120000 },
    );
  }
  const pgConfPath = path.join(cleanDataDir, 'postgresql.conf');
  const existing = fs.existsSync(pgConfPath) ? fs.readFileSync(pgConfPath, 'utf8') : '';
  const cleaned = existing.replace(/^# BEGIN BENTOENV[\s\S]*?# END BENTOENV\r?\n?/m, '');
  const snippet = `# BEGIN BENTOENV\n${buildPostgresConfSnippet({ port: opts.port })}# END BENTOENV\n`;
  fs.writeFileSync(pgConfPath, `${cleaned.trimEnd()}\n${snippet}`, 'utf8');
  return { configFile: pgConfPath };
}

export function findExe(installDir: string, relativeCandidates: string[]): string {
  for (const rel of relativeCandidates) {
    const full = path.join(installDir, rel);
    if (fs.existsSync(full)) return full;
  }
  throw new Error(`Executable tidak ditemukan di ${installDir} (${relativeCandidates.join(', ')}).`);
}
