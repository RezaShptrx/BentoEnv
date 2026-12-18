import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { StackModuleId } from './types.js';

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

export function assertSafeSegment(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || !SAFE_SEGMENT_RE.test(trimmed)) {
    throw new Error(`${label} "${value}" tidak valid.`);
  }
  return trimmed;
}

export class BentoPaths {
  readonly homeDir: string;

  constructor(homeDir = process.env.BENTOENV_HOME || path.join(os.homedir(), '.bentoenv')) {
    this.homeDir = path.resolve(homeDir);
  }

  get binRoot(): string {
    return path.join(this.homeDir, 'bin');
  }

  get activeBinDir(): string {
    return path.join(this.binRoot, 'active');
  }

  get dataRoot(): string {
    return path.join(this.homeDir, 'data');
  }

  get logsDir(): string {
    return path.join(this.homeDir, 'logs');
  }

  get pidsDir(): string {
    return path.join(this.homeDir, 'pids');
  }

  get backupsDir(): string {
    return path.join(this.homeDir, 'backups');
  }

  get sitesDir(): string {
    return path.join(this.homeDir, 'sites');
  }

  get certsDir(): string {
    return path.join(this.homeDir, 'certs');
  }

  get sslSitesDir(): string {
    return path.join(this.certsDir, 'sites');
  }

  get rootCaCertFile(): string {
    return path.join(this.certsDir, 'bentoenv-root-ca.crt');
  }

  get rootCaKeyFile(): string {
    return path.join(this.certsDir, 'bentoenv-root-ca.key');
  }

  siteCertFiles(domain: string): { certFile: string; keyFile: string } {
    const safe = assertSafeSegment(domain.toLowerCase(), 'Domain');
    return {
      certFile: path.join(this.sslSitesDir, `${safe}.crt`),
      keyFile: path.join(this.sslSitesDir, `${safe}.key`),
    };
  }

  get tmpDir(): string {
    return path.join(this.homeDir, 'tmp');
  }

  get cacheDir(): string {
    return path.join(this.homeDir, 'cache');
  }

  get downloadsDir(): string {
    return path.join(this.cacheDir, 'downloads');
  }

  get toolsDir(): string {
    return path.join(this.homeDir, 'tools');
  }

  get phpmyadminDir(): string {
    return path.join(this.toolsDir, 'phpmyadmin');
  }

  get settingsFile(): string {
    return path.join(this.homeDir, 'settings.json');
  }

  get installedFile(): string {
    return path.join(this.homeDir, 'installed.json');
  }

  get manifestCacheFile(): string {
    return path.join(this.cacheDir, 'manifest.json');
  }

  get sitesFile(): string {
    return path.join(this.sitesDir, 'sites.json');
  }

  moduleDir(moduleId: StackModuleId): string {
    return path.join(this.binRoot, assertSafeSegment(moduleId, 'Module'));
  }

  moduleVersionDir(moduleId: StackModuleId, version: string): string {
    return path.join(this.moduleDir(moduleId), assertSafeSegment(version, 'Versi'));
  }

  dbDataDir(engine: 'mysql' | 'mariadb' | 'postgres', majorMinor: string): string {
    return path.join(
      this.dataRoot,
      assertSafeSegment(engine, 'Engine'),
      assertSafeSegment(majorMinor, 'MajorMinor'),
    );
  }

  serviceLogFile(moduleId: StackModuleId): string {
    return path.join(this.logsDir, `${assertSafeSegment(moduleId, 'Module')}.log`);
  }

  ensureBaseDirs(): void {
    for (const dir of [
      this.homeDir,
      this.binRoot,
      this.activeBinDir,
      this.dataRoot,
      this.logsDir,
      this.pidsDir,
      this.backupsDir,
      this.sitesDir,
      this.certsDir,
      this.sslSitesDir,
      this.tmpDir,
      this.cacheDir,
      this.downloadsDir,
      this.toolsDir,
    ]) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}
