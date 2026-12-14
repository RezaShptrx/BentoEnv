import fs from 'node:fs';
import path from 'node:path';
import type {
  BentoManifest,
  InstalledVersionRecord,
  ModuleDefinition,
  StackModuleId,
} from './types.js';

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
    id: 'redis',
    name: 'Redis',
    category: 'cache',
    description: 'In-memory key-value store & cache cepat untuk session dan queue.',
    defaultPort: 6379,
    isServiceDaemon: true,
    cliBinaries: ['redis-cli', 'redis-server'],
    versions: [],
  },
  {
    id: 'mailpit',
    name: 'Mailpit',
    category: 'devtools',
    description: 'SMTP test server & penangkap email lokal dengan Web UI (:8025).',
    defaultPort: 1025,
    isServiceDaemon: true,
    cliBinaries: ['mailpit'],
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
    id: 'composer',
    name: 'Composer',
    category: 'devtools',
    description: 'Dependency manager PHP (composer.phar) terhubung otomatis ke PHP aktif.',
    defaultPort: null,
    isServiceDaemon: false,
    cliBinaries: ['composer'],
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
  {
    id: 'phpmyadmin',
    name: 'phpMyAdmin',
    category: 'devtools',
    description: 'Antarmuka web phpMyAdmin klasik untuk mengakses MySQL & MariaDB (:8090).',
    defaultPort: 8090,
    isServiceDaemon: true,
    cliBinaries: [],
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
  redis: {
    exeNames: ['redis-server.exe'],
    extraDirs: ['C:\\Program Files\\Redis', 'C:\\laragon\\bin\\redis'],
  },
  mailpit: {
    exeNames: ['mailpit.exe'],
    extraDirs: ['C:\\laragon\\bin\\mailpit'],
  },
  nodejs: {
    exeNames: ['node.exe'],
    extraDirs: ['C:\\Program Files\\nodejs'],
  },
  php: {
    exeNames: ['php-cgi.exe', 'php.exe'],
    extraDirs: ['C:\\xampp\\php', 'C:\\laragon\\bin\\php'],
  },
  composer: {
    exeNames: ['composer.phar', 'composer.bat'],
    extraDirs: ['C:\\ProgramData\\ComposerSetup\\bin', 'C:\\laragon\\bin\\composer'],
  },
  nginx: {
    exeNames: ['nginx.exe'],
    extraDirs: ['C:\\nginx', 'C:\\laragon\\bin\\nginx'],
  },
  apache: {
    exeNames: ['httpd.exe'],
    extraDirs: ['C:\\Apache24\\bin', 'C:\\xampp\\apache\\bin'],
  },
  phpmyadmin: {
    exeNames: ['index.php'],
    extraDirs: ['C:\\xampp\\phpMyAdmin', 'C:\\laragon\\etc\\apps\\phpMyAdmin'],
  },
};

export async function detectSystemBinaries(): Promise<InstalledVersionRecord[]> {
  if (process.platform !== 'win32') return [];

  const pathDirs = (process.env.PATH ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const found: InstalledVersionRecord[] = [];
  const seenExes = new Set<string>();

  for (const mod of DEFAULT_MANIFEST_MODULES) {
    const spec = WINDOWS_DETECT_CANDIDATES[mod.id];
    const searchDirs = mod.id === 'phpmyadmin' ? spec.extraDirs : [...pathDirs, ...spec.extraDirs];
    const candidates: string[] = [];

    for (const exe of spec.exeNames) {
      for (const dir of searchDirs) {
        const full = path.join(dir, exe);
        if (fs.existsSync(full)) {
          candidates.push(full);
        }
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
