import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  BentoManifest,
  InstalledVersionRecord,
  ModuleDefinition,
  StackModuleId,
} from './types.js';

const execFileAsync = promisify(execFile);

export const DEFAULT_MANIFEST_MODULES: ModuleDefinition[] = [
  {
    id: 'mysql',
    name: 'MySQL',
    category: 'database',
    description: 'Database relasional populer untuk aplikasi web dan produksi.',
    defaultPort: 3306,
    isServiceDaemon: true,
    cliBinaries: ['mysql', 'mysqldump'],
    versions: [],
  },
  {
    id: 'mariadb',
    name: 'MariaDB',
    category: 'database',
    description: 'Fork open-source MySQL yang cepat dan kompatibel penuh.',
    defaultPort: 3306,
    isServiceDaemon: true,
    cliBinaries: ['mariadb', 'mariadb-dump', 'mysql'],
    versions: [],
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    category: 'database',
    description: 'Database relasional enterprise dengan fitur JSONB dan SQL lengkap.',
    defaultPort: 5432,
    isServiceDaemon: true,
    cliBinaries: ['psql', 'pg_dump'],
    versions: [],
  },
  {
    id: 'nodejs',
    name: 'Node.js',
    category: 'runtime',
    description: 'Runtime JavaScript untuk backend API, Vite, Next.js, dan tooling.',
    defaultPort: null,
    isServiceDaemon: false,
    cliBinaries: ['node', 'npm', 'npx'],
    versions: [],
  },
  {
    id: 'php',
    name: 'PHP (FastCGI)',
    category: 'runtime',
    description: 'Runtime PHP dengan php-cgi untuk Nginx/Apache dan CLI Composer.',
    defaultPort: 9000,
    isServiceDaemon: true,
    cliBinaries: ['php'],
    versions: [],
  },
  {
    id: 'nginx',
    name: 'Nginx',
    category: 'webserver',
    description: 'Web server & reverse proxy cepat untuk PHP FastCGI dan Node.js.',
    defaultPort: 80,
    isServiceDaemon: true,
    cliBinaries: ['nginx'],
    versions: [],
  },
  {
    id: 'apache',
    name: 'Apache HTTPD',
    category: 'webserver',
    description: 'Web server klasik dengan dukungan .htaccess dan mod_rewrite.',
    defaultPort: 80,
    isServiceDaemon: true,
    cliBinaries: ['httpd'],
    versions: [],
  },
];

export function createBaseManifest(): BentoManifest {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    sourceNote: 'Katalog dasar BentoEnv (sinkronkan dengan manifest.json online).',
    modules: DEFAULT_MANIFEST_MODULES.map((m) => ({ ...m, versions: [...m.versions] })),
  };
}

export function validateBentoManifest(raw: unknown): BentoManifest {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Format manifest.json tidak valid.');
  }
  const obj = raw as Partial<BentoManifest>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.modules)) {
    throw new Error('Manifest harus memiliki schemaVersion=1 dan array modules.');
  }
  for (const mod of obj.modules) {
    if (!mod.id || !mod.name || !Array.isArray(mod.versions)) {
      throw new Error(`Definisi modul pada manifest tidak lengkap: ${String(mod?.id)}`);
    }
    for (const v of mod.versions) {
      const hasSha256 = Boolean(v.sha256 && /^[a-fA-F0-9]{64}$/.test(v.sha256));
      const hasMd5 = Boolean(v.md5 && /^[a-fA-F0-9]{32}$/.test(v.md5));
      const hasSize = Boolean(v.sizeBytes && v.sizeBytes > 0);
      if (!v.version || !v.downloadUrl || (!hasSha256 && !hasMd5 && !hasSize)) {
        throw new Error(`Entri versi ${mod.id}@${v.version} harus memiliki URL & verifikator integritas valid.`);
      }
    }
  }
  return obj as BentoManifest;
}

const WINDOWS_DETECT_CANDIDATES: Record<StackModuleId, { exeNames: string[]; extraDirs: string[] }> = {
  mysql: {
    exeNames: ['mysqld.exe'],
    extraDirs: [
      'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin',
      'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin',
      'C:\\xampp\\mysql\\bin',
      'C:\\laragon\\bin\\mysql',
    ],
  },
  mariadb: {
    exeNames: ['mariadbd.exe'],
    extraDirs: [
      'C:\\Program Files\\MariaDB 11.4\\bin',
      'C:\\xampp\\mysql\\bin',
    ],
  },
  postgres: {
    exeNames: ['postgres.exe'],
    extraDirs: [
      'C:\\Program Files\\PostgreSQL\\17\\bin',
      'C:\\Program Files\\PostgreSQL\\16\\bin',
    ],
  },
  nodejs: {
    exeNames: ['node.exe'],
    extraDirs: ['C:\\Program Files\\nodejs'],
  },
  php: {
    exeNames: ['php-cgi.exe', 'php.exe'],
    extraDirs: ['C:\\xampp\\php', 'C:\\laragon\\bin\\php'],
  },
  nginx: {
    exeNames: ['nginx.exe'],
    extraDirs: ['C:\\nginx', 'C:\\laragon\\bin\\nginx'],
  },
  apache: {
    exeNames: ['httpd.exe'],
    extraDirs: ['C:\\Apache24\\bin', 'C:\\xampp\\apache\\bin'],
  },
};

export async function detectSystemBinaries(): Promise<InstalledVersionRecord[]> {
  if (process.platform !== 'win32') return [];
  const found: InstalledVersionRecord[] = [];
  const seenExes = new Set<string>();

  for (const mod of DEFAULT_MANIFEST_MODULES) {
    const spec = WINDOWS_DETECT_CANDIDATES[mod.id];
    const candidates: string[] = [];

    for (const exe of spec.exeNames) {
      try {
        const { stdout } = await execFileAsync('where.exe', [exe], { timeout: 2500 });
        for (const line of stdout.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (trimmed && fs.existsSync(trimmed)) candidates.push(trimmed);
        }
      } catch {
        // Tidak ada di PATH
      }
      for (const dir of spec.extraDirs) {
        const full = path.join(dir, exe);
        if (fs.existsSync(full)) candidates.push(full);
      }
    }

    for (const exePath of candidates) {
      const norm = exePath.toLowerCase();
      if (seenExes.has(norm)) continue;
      seenExes.add(norm);
      const installDir =
        path.basename(path.dirname(exePath)).toLowerCase() === 'bin'
          ? path.dirname(path.dirname(exePath))
          : path.dirname(exePath);
      found.push({
        moduleId: mod.id,
        version: `system-${path.basename(installDir)}`.slice(0, 32),
        majorMinor: 'system',
        installDir,
        executablePath: exePath,
        installedAt: new Date().toISOString(),
        isExternalDetected: true,
      });
    }
  }

  return found;
}
