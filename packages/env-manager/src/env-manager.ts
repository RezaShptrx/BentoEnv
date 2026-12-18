import { spawn, execFile, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { createBaseManifest, DEFAULT_MANIFEST_MODULES, detectSystemBinaries, validateBentoManifest } from './catalog.js';
import {
  ensurePhpIniExists,
  ensurePhpMyAdminConfig,
  listPhpExtensionsForDir,
  readModuleConfig,
  togglePhpExtensionInDir,
  writeModuleConfig,
} from './config-editor.js';
import { ensureDbInitialized, findExe } from './db-bootstrapper.js';
import {
  buildBackupFileName,
  listBackupFiles,
  pruneOldBackupFiles,
  resolveBackupFilePath,
} from './db-backup.js';
import {
  createTempDumpFilePath,
  dumpDatabasesToFile,
  listDatabasesFromRunningServer,
  restoreDatabasesFromFile,
} from './db-migrator.js';
import { downloadAndInstallArchive } from './downloader.js';
import { fetchLatestPhpMyAdminRelease, fetchLiveOfficialManifest } from './live-manifest.js';
import { syncWindowsUserPath, writeCommandShims } from './path-manager.js';
import { BentoPaths } from './paths.js';
import {
  assertValidPort,
  detectPortConflict,
  findAvailablePort,
  releasePortConflict,
} from './port-manager.js';
import { samplePidMetrics, type CpuSampleCacheEntry } from './process-metrics.js';
import {
  ensureSiteCertificate,
  getSslCaStatus,
  installRootCaInWindows,
} from './ssl-manager.js';
import type {
  BackupEntry,
  BackupRunResult,
  BentoManifest,
  BentoSettings,
  DbMigrationRequest,
  DbMigrationResult,
  DownloadJobState,
  InstalledVersionRecord,
  ModuleConfigPayload,
  PhpExtensionInfo,
  PhpMyAdminOpenResult,
  ReloadServiceOutcome,
  ServiceStatusInfo,
  SslCaStatus,
  StackModuleId,
  StackPresetDefinition,
  StackStartOutcome,
  StartServiceOptions,
  StartServiceOutcome,
  VHostSiteConfig,
} from './types.js';
import {
  assertValidDomain,
  buildApacheVhostConfig,
  buildNginxVhostConfig,
  NGINX_FASTCGI_PARAMS_LINES,
  syncWindowsHostsFile,
} from './vhost-manager.js';

const execFileAsync = promisify(execFile);

interface RunningServiceHandle {
  moduleId: StackModuleId;
  version: string;
  port: number | null;
  portMode: 'primary' | 'shifted';
  process: ChildProcess;
  pid: number;
  installDir: string;
  dataDir: string | null;
  executablePath: string;
}

interface InstalledStoreFile {
  versions: InstalledVersionRecord[];
  activeVersions: Partial<Record<StackModuleId, string>>;
}

const DEFAULT_SETTINGS: BentoSettings = {
  manifestUrl: '',
  portPolicy: 'confirm_takeover',
  pathPriorityEnabled: false,
  minimizeToTray: true,
  customPorts: {},
  autoStartOnLaunch: false,
  autoStartModules: [],
  autoBackupEnabled: false,
  autoBackupIntervalHours: 24,
  autoBackupRetention: 7,
};

export const STACK_PRESETS: StackPresetDefinition[] = [
  {
    id: 'lemp',
    name: 'LEMP Stack',
    description: 'Nginx + PHP FastCGI + MySQL',
    modules: ['mysql', 'php', 'nginx'],
  },
  {
    id: 'lamp',
    name: 'LAMP Stack',
    description: 'Apache HTTPD + PHP FastCGI + MySQL',
    modules: ['mysql', 'php', 'apache'],
  },
  {
    id: 'node-pg',
    name: 'Node + PostgreSQL',
    description: 'PostgreSQL + Redis untuk aplikasi Node.js',
    modules: ['postgres', 'redis'],
  },
  {
    id: 'full-dev',
    name: 'Full Web Stack',
    description: 'MySQL + Redis + Mailpit + PHP + Nginx',
    modules: ['mysql', 'redis', 'mailpit', 'php', 'nginx'],
  },
];

const MODULE_EXE_MAP: Record<StackModuleId, string[]> = {
  mysql: ['bin/mysqld.exe', 'mysqld.exe'],
  mariadb: ['bin/mariadbd.exe', 'bin/mysqld.exe', 'mariadbd.exe'],
  postgres: ['bin/postgres.exe', 'postgres.exe'],
  redis: ['redis-server.exe', 'bin/redis-server.exe'],
  mailpit: ['mailpit.exe'],
  nodejs: ['node.exe', 'bin/node'],
  php: ['php-cgi.exe', 'php.exe'],
  composer: ['composer.phar', 'composer.bat'],
  nginx: ['nginx.exe', 'sbin/nginx'],
  apache: ['bin/httpd.exe', 'httpd.exe', 'Apache24/bin/httpd.exe'],
};

const MODULE_SHIM_MAP: Record<StackModuleId, Record<string, string[]>> = {
  mysql: {
    mysql: ['bin/mysql.exe', 'mysql.exe'],
    mysqldump: ['bin/mysqldump.exe', 'mysqldump.exe'],
  },
  mariadb: {
    mariadb: ['bin/mariadb.exe', 'bin/mysql.exe'],
    mysql: ['bin/mysql.exe', 'bin/mariadb.exe'],
    'mariadb-dump': ['bin/mariadb-dump.exe', 'bin/mysqldump.exe'],
  },
  postgres: {
    psql: ['bin/psql.exe'],
    pg_dump: ['bin/pg_dump.exe'],
  },
  redis: {
    'redis-cli': ['redis-cli.exe', 'bin/redis-cli.exe'],
    'redis-server': ['redis-server.exe', 'bin/redis-server.exe'],
  },
  mailpit: {
    mailpit: ['mailpit.exe'],
  },
  nodejs: {
    node: ['node.exe'],
    npm: ['npm.cmd'],
    npx: ['npx.cmd'],
  },
  php: {
    php: ['php.exe'],
  },
  composer: {
    composer: ['composer.cmd', 'composer.bat'],
  },
  nginx: {
    nginx: ['nginx.exe'],
  },
  apache: {
    httpd: ['bin/httpd.exe', 'Apache24/bin/httpd.exe'],
  },
};

export class BentoEnvManager {
  readonly paths: BentoPaths;
  private readonly running = new Map<StackModuleId, RunningServiceHandle>();
  private readonly lastErrors = new Map<StackModuleId, string>();
  private readonly downloads = new Map<string, DownloadJobState>();
  private readonly cpuSamples = new Map<number, CpuSampleCacheEntry>();
  private autoBackupTimer: NodeJS.Timeout | null = null;
  private systemDetectedCache: InstalledVersionRecord[] | null = null;
  private readonly skipSystemScan: boolean;

  constructor(homeDir?: string, opts: { skipSystemScan?: boolean } = {}) {
    this.paths = new BentoPaths(homeDir);
    this.paths.ensureBaseDirs();
    this.skipSystemScan = Boolean(opts.skipSystemScan || process.env.BENTOENV_SKIP_SYSTEM_SCAN === '1');
  }

  getSettings(): BentoSettings {
    if (!fs.existsSync(this.paths.settingsFile)) {
      return { ...DEFAULT_SETTINGS, customPorts: {}, autoStartModules: [] };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.paths.settingsFile, 'utf8')) as Partial<BentoSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        customPorts: { ...(parsed.customPorts ?? {}) },
        autoStartModules: Array.isArray(parsed.autoStartModules) ? [...parsed.autoStartModules] : [],
      };
    } catch {
      return { ...DEFAULT_SETTINGS, customPorts: {}, autoStartModules: [] };
    }
  }

  async updateSettings(patch: Partial<BentoSettings>): Promise<BentoSettings> {
    const prev = this.getSettings();
    const next: BentoSettings = {
      ...prev,
      ...patch,
      customPorts: { ...prev.customPorts, ...(patch.customPorts ?? {}) },
      autoStartModules:
        patch.autoStartModules !== undefined ? [...patch.autoStartModules] : [...prev.autoStartModules],
    };
    fs.writeFileSync(this.paths.settingsFile, JSON.stringify(next, null, 2), 'utf8');

    if (patch.pathPriorityEnabled !== undefined && patch.pathPriorityEnabled !== prev.pathPriorityEnabled) {
      await syncWindowsUserPath(
        this.paths.activeBinDir,
        path.join(this.paths.homeDir, 'path-backup.json'),
        next.pathPriorityEnabled,
      );
    }
    if (
      patch.autoBackupEnabled !== undefined ||
      patch.autoBackupIntervalHours !== undefined
    ) {
      this.startAutoBackupScheduler();
    }
    return next;
  }

  private readInstalledStore(): InstalledStoreFile {
    if (!fs.existsSync(this.paths.installedFile)) {
      return { versions: [], activeVersions: {} };
    }
    try {
      return JSON.parse(fs.readFileSync(this.paths.installedFile, 'utf8')) as InstalledStoreFile;
    } catch {
      return { versions: [], activeVersions: {} };
    }
  }

  private writeInstalledStore(store: InstalledStoreFile): void {
    fs.writeFileSync(this.paths.installedFile, JSON.stringify(store, null, 2), 'utf8');
  }

  private findBundledManifestPath(): string | null {
    const candidates = [
      process.env.BENTOENV_BUNDLED_MANIFEST,
      path.resolve(process.cwd(), 'registry/manifest.json'),
      path.resolve(process.cwd(), '../../registry/manifest.json'),
    ].filter((p): p is string => Boolean(p));
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  async getCatalog(forceRefresh = false): Promise<{
    manifest: BentoManifest;
    installed: InstalledVersionRecord[];
    activeVersions: Partial<Record<StackModuleId, string>>;
  }> {
    let manifest = createBaseManifest();

    const bundledPath = this.findBundledManifestPath();
    if (bundledPath) {
      try {
        manifest = validateBentoManifest(JSON.parse(fs.readFileSync(bundledPath, 'utf8')));
      } catch {
        manifest = createBaseManifest();
      }
    }

    if (fs.existsSync(this.paths.manifestCacheFile)) {
      try {
        const cached = validateBentoManifest(
          JSON.parse(fs.readFileSync(this.paths.manifestCacheFile, 'utf8')),
        );
        if (cached.updatedAt >= manifest.updatedAt || manifest.modules.every((m) => m.versions.length === 0)) {
          manifest = cached;
        }
      } catch {
        // Abaikan cache korup
      }
    }

    const settings = this.getSettings();
    if (forceRefresh) {
      if (settings.manifestUrl.trim()) {
        const url = new URL(settings.manifestUrl.trim());
        if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
          throw new Error('URL manifest harus menggunakan HTTPS.');
        }
        const res = await fetch(url.toString());
        if (!res.ok) {
          throw new Error(`Gagal mengunduh manifest (HTTP ${res.status}).`);
        }
        manifest = validateBentoManifest(await res.json());
      } else {
        manifest = await fetchLiveOfficialManifest(manifest);
      }
      fs.writeFileSync(this.paths.manifestCacheFile, JSON.stringify(manifest, null, 2), 'utf8');
    }

    if (this.skipSystemScan) {
      this.systemDetectedCache = [];
    } else if (!this.systemDetectedCache || forceRefresh) {
      this.systemDetectedCache = await detectSystemBinaries();
    }

    const store = this.readInstalledStore();
    const combined = [...store.versions];

    // Pulihkan deteksi folder modul di ~/.bentoenv/bin/<module>/<version> yang sudah terekstrak
    for (const mod of DEFAULT_MANIFEST_MODULES) {
      const modRoot = this.paths.moduleDir(mod.id);
      if (!fs.existsSync(modRoot)) continue;
      for (const entry of fs.readdirSync(modRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const verDir = path.join(modRoot, entry.name);
        if (combined.some((v) => v.moduleId === mod.id && v.version === entry.name)) continue;
        try {
          const exePath = findExe(verDir, MODULE_EXE_MAP[mod.id]);
          const recovered: InstalledVersionRecord = {
            moduleId: mod.id,
            version: entry.name,
            majorMinor: entry.name.split('.').slice(0, 2).join('.') || 'custom',
            installDir: verDir,
            executablePath: exePath,
            installedAt: new Date().toISOString(),
          };
          combined.push(recovered);
          store.versions.push(recovered);
          if (!store.activeVersions[mod.id]) {
            store.activeVersions[mod.id] = recovered.version;
          }
          this.writeInstalledStore(store);
        } catch {
          // Abaikan folder yang tidak memiliki binary valid
        }
      }
    }

    for (const ext of this.systemDetectedCache) {
      if (!combined.some((v) => v.moduleId === ext.moduleId && v.executablePath.toLowerCase() === ext.executablePath.toLowerCase())) {
        combined.push(ext);
      }
    }

    return {
      manifest,
      installed: combined,
      activeVersions: store.activeVersions,
    };
  }

  async registerCustomBinary(
    moduleId: StackModuleId,
    version: string,
    installDir: string,
  ): Promise<InstalledVersionRecord> {
    const cleanDir = path.resolve(installDir.trim());
    if (!fs.existsSync(cleanDir)) {
      throw new Error(`Direktori tidak ditemukan: ${cleanDir}`);
    }
    const exePath = findExe(cleanDir, MODULE_EXE_MAP[moduleId]);
    const majorMinor = version.split('.').slice(0, 2).join('.') || 'custom';
    const record: InstalledVersionRecord = {
      moduleId,
      version: version.trim(),
      majorMinor,
      installDir: cleanDir,
      executablePath: exePath,
      installedAt: new Date().toISOString(),
    };

    const store = this.readInstalledStore();
    store.versions = [
      ...store.versions.filter((v) => !(v.moduleId === moduleId && v.version === record.version)),
      record,
    ];
    if (!store.activeVersions[moduleId]) {
      store.activeVersions[moduleId] = record.version;
    }
    this.writeInstalledStore(store);
    await this.activateModuleVersion(moduleId, store.activeVersions[moduleId]!);
    return record;
  }

  async startInstallFromManifest(moduleId: StackModuleId, version: string): Promise<DownloadJobState> {
    const { manifest } = await this.getCatalog(false);
    const mod = manifest.modules.find((m) => m.id === moduleId);
    const entry = mod?.versions.find((v) => v.version === version && v.platform === 'win-x64');
    if (!entry) {
      throw new Error(`Versi ${moduleId}@${version} untuk win-x64 tidak ditemukan di manifest.`);
    }

    const jobId = crypto.randomUUID();
    const job: DownloadJobState = {
      id: jobId,
      moduleId,
      version,
      status: 'downloading',
      receivedBytes: 0,
      totalBytes: null,
      percent: 0,
      message: 'Memulai download...',
    };
    this.downloads.set(jobId, job);

    const targetDir = this.paths.moduleVersionDir(moduleId, version);
    const ext =
      entry.archiveType === 'zip'
        ? '.zip'
        : entry.archiveType === 'phar'
          ? '.phar'
          : '.tar.gz';

    void downloadAndInstallArchive({
      url: entry.downloadUrl,
      expectedSha256: entry.sha256,
      expectedMd5: entry.md5,
      expectedSizeBytes: entry.sizeBytes,
      archiveType: entry.archiveType,
      downloadsDir: this.paths.downloadsDir,
      targetDir,
      archiveName: `${moduleId}-${version}${ext}`,
      onProgress: (patch) => {
        Object.assign(job, patch);
      },
    })
      .then(async () => {
        const exePath = findExe(targetDir, MODULE_EXE_MAP[moduleId]);
        const record: InstalledVersionRecord = {
          moduleId,
          version,
          majorMinor: entry.majorMinor,
          installDir: targetDir,
          executablePath: exePath,
          installedAt: new Date().toISOString(),
        };
        const store = this.readInstalledStore();
        store.versions = [
          ...store.versions.filter((v) => !(v.moduleId === moduleId && v.version === version)),
          record,
        ];
        store.activeVersions[moduleId] = version;
        this.writeInstalledStore(store);
        await this.activateModuleVersion(moduleId, version);
        job.status = 'completed';
        job.percent = 100;
        job.message = 'Terpasang dan siap digunakan.';
      })
      .catch((err) => {
        job.status = 'failed';
        job.error = err instanceof Error ? err.message : String(err);
        job.message = 'Instalasi gagal.';
      });

    return job;
  }

  getDownloadJobs(): DownloadJobState[] {
    return Array.from(this.downloads.values());
  }

  async activateModuleVersion(moduleId: StackModuleId, version: string): Promise<void> {
    const { installed } = await this.getCatalog(false);
    const rec = installed.find((v) => v.moduleId === moduleId && v.version === version);
    if (!rec) {
      throw new Error(`Versi ${moduleId}@${version} belum terpasang.`);
    }

    const store = this.readInstalledStore();
    store.activeVersions[moduleId] = version;
    this.writeInstalledStore(store);

    const shimSpecs = MODULE_SHIM_MAP[moduleId] ?? {};
    const resolvedExes: Record<string, string> = {};
    for (const [cmdName, rels] of Object.entries(shimSpecs)) {
      for (const rel of rels) {
        const full = path.join(rec.installDir, rel);
        if (fs.existsSync(full)) {
          resolvedExes[cmdName] = full;
          break;
        }
      }
    }
    writeCommandShims(this.paths.activeBinDir, moduleId, resolvedExes);

    if (moduleId === 'composer' || moduleId === 'php') {
      const composerVer = store.activeVersions.composer;
      const composerRec = installed.find((v) => v.moduleId === 'composer' && v.version === composerVer);
      if (composerRec) {
        const pharPath = path.join(composerRec.installDir, 'composer.phar');
        if (fs.existsSync(pharPath)) {
          const phpVer = store.activeVersions.php;
          const phpRec = installed.find((v) => v.moduleId === 'php' && v.version === phpVer);
          const phpExe = phpRec ? path.join(phpRec.installDir, 'php.exe') : '';
          const phpBin = phpExe && fs.existsSync(phpExe) ? `"${phpExe}"` : 'php';
          const shimPath = path.join(this.paths.activeBinDir, 'composer.cmd');
          fs.writeFileSync(shimPath, `@echo off\r\n${phpBin} "${pharPath}" %*\r\n`, 'utf8');
        }
      }
    }
  }

  async uninstallModuleVersion(moduleId: StackModuleId, version: string): Promise<void> {
    const handle = this.running.get(moduleId);
    if (handle && handle.version === version) {
      await this.stopService(moduleId);
    }
    const store = this.readInstalledStore();
    const rec = store.versions.find((v) => v.moduleId === moduleId && v.version === version);
    if (!rec) {
      throw new Error('Hanya versi yang diinstal di BentoEnv yang dapat dihapus.');
    }
    const managedDir = this.paths.moduleVersionDir(moduleId, version);
    if (path.resolve(rec.installDir) === path.resolve(managedDir)) {
      fs.rmSync(managedDir, { recursive: true, force: true });
    }
    store.versions = store.versions.filter((v) => !(v.moduleId === moduleId && v.version === version));
    if (store.activeVersions[moduleId] === version) {
      delete store.activeVersions[moduleId];
    }
    this.writeInstalledStore(store);
  }

  async listServiceStatuses(): Promise<ServiceStatusInfo[]> {
    const { installed, activeVersions } = await this.getCatalog(false);
    const settings = this.getSettings();
    const activePids = Array.from(this.running.values()).map((h) => h.pid);
    const metrics = await samplePidMetrics(activePids, this.cpuSamples);

    return DEFAULT_MANIFEST_MODULES.map((mod) => {
      const versions = installed.filter((v) => v.moduleId === mod.id);
      const activeVersion = activeVersions[mod.id] ?? versions[0]?.version ?? null;
      const activeRec = versions.find((v) => v.version === activeVersion) ?? null;
      const handle = this.running.get(mod.id);
      const defaultPort = settings.customPorts[mod.id] ?? mod.defaultPort;
      const pidMetric = handle ? metrics.get(handle.pid) : undefined;

      return {
        moduleId: mod.id,
        name: mod.name,
        category: mod.category,
        isServiceDaemon: mod.isServiceDaemon,
        defaultPort,
        activeVersion,
        installedVersions: versions,
        running: Boolean(handle),
        pid: handle?.pid ?? null,
        port: handle?.port ?? null,
        portMode: handle ? handle.portMode : 'idle',
        executablePath: handle?.executablePath ?? activeRec?.executablePath ?? null,
        dataDir: handle?.dataDir ?? null,
        lastError: this.lastErrors.get(mod.id) ?? null,
        cpuPercent: pidMetric ? pidMetric.cpuPercent : null,
        memoryMb: pidMetric ? pidMetric.memoryMb : null,
      };
    });
  }

  async startService(
    moduleId: StackModuleId,
    opts: StartServiceOptions = {},
  ): Promise<StartServiceOutcome> {
    if (this.running.has(moduleId)) {
      const statuses = await this.listServiceStatuses();
      return { ok: true, status: statuses.find((s) => s.moduleId === moduleId) };
    }

    this.lastErrors.delete(moduleId);
    const modDef = DEFAULT_MANIFEST_MODULES.find((m) => m.id === moduleId);
    if (!modDef) throw new Error(`Modul tidak dikenal: ${moduleId}`);
    if (!modDef.isServiceDaemon) {
      throw new Error(`${modDef.name} adalah runtime CLI, bukan background daemon.`);
    }

    const { installed, activeVersions } = await this.getCatalog(false);
    const chosenVersion = opts.version ?? activeVersions[moduleId] ?? installed.find((v) => v.moduleId === moduleId)?.version;
    const rec = installed.find((v) => v.moduleId === moduleId && v.version === chosenVersion);
    if (!rec) {
      throw new Error(`Belum ada versi ${modDef.name} yang terpasang atau terdaftar.`);
    }

    const settings = this.getSettings();
    const desiredPort = assertValidPort(
      opts.port ?? settings.customPorts[moduleId] ?? modDef.defaultPort ?? 8080,
    );

    let assignedPort = desiredPort;
    let portMode: 'primary' | 'shifted' = 'primary';

    const conflict = await detectPortConflict(desiredPort);
    if (conflict) {
      const policy = opts.resolution ?? settings.portPolicy;
      if (policy === 'takeover' || policy === 'auto_takeover') {
        await releasePortConflict(conflict);
      } else if (policy === 'shift' || policy === 'auto_shift') {
        assignedPort = await findAvailablePort(desiredPort + 1);
        portMode = 'shifted';
      } else {
        return { ok: false, conflict };
      }
    }

    const logFile = this.paths.serviceLogFile(moduleId);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });

    let dataDir: string | null = null;
    let args: string[] = [];
    let spawnCwd = rec.installDir;

    if (moduleId === 'mysql' || moduleId === 'mariadb' || moduleId === 'postgres') {
      dataDir = this.paths.dbDataDir(moduleId, rec.majorMinor);
      const { configFile } = await ensureDbInitialized({
        engine: moduleId,
        installDir: rec.installDir,
        dataDir,
        port: assignedPort,
        logFile,
      });
      args =
        moduleId === 'postgres'
          ? ['-D', dataDir, '-p', String(assignedPort)]
          : [`--defaults-file=${configFile}`, `--port=${assignedPort}`];
    } else if (moduleId === 'php') {
      const phpIni = ensurePhpIniExists(rec.installDir);
      args = ['-c', phpIni, '-b', `127.0.0.1:${assignedPort}`];
    } else if (moduleId === 'redis') {
      const customRedisConf = path.join(this.paths.sitesDir, 'redis.main.conf');
      args = fs.existsSync(customRedisConf)
        ? [customRedisConf, '--port', String(assignedPort), '--bind', '127.0.0.1']
        : ['--port', String(assignedPort), '--bind', '127.0.0.1'];
    } else if (moduleId === 'mailpit') {
      args = ['--smtp', `127.0.0.1:${assignedPort}`, '--listen', '127.0.0.1:8025'];
    } else if (moduleId === 'nginx') {
      fs.mkdirSync(path.join(rec.installDir, 'logs'), { recursive: true });
      fs.mkdirSync(path.join(rec.installDir, 'temp'), { recursive: true });
      const confPath = this.writeNginxMainConf(assignedPort, rec.installDir);
      args = ['-p', rec.installDir, '-c', confPath, '-g', 'daemon off;'];
    } else if (moduleId === 'apache') {
      const apacheRoot = fs.existsSync(path.join(rec.installDir, 'Apache24', 'conf', 'httpd.conf'))
        ? path.join(rec.installDir, 'Apache24')
        : rec.installDir;
      spawnCwd = apacheRoot;
      const confPath = this.writeApacheMainConf(assignedPort, apacheRoot, logFile);
      args = ['-d', apacheRoot, '-f', confPath, '-D', 'FOREGROUND'];
    }

    const logFd = fs.openSync(logFile, 'a');
    const child = spawn(rec.executablePath, args, {
      cwd: spawnCwd,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
    fs.closeSync(logFd);

    if (!child.pid) {
      throw new Error(`Gagal menjalankan proses ${modDef.name}.`);
    }

    const handle: RunningServiceHandle = {
      moduleId,
      version: rec.version,
      port: assignedPort,
      portMode,
      process: child,
      pid: child.pid,
      installDir: rec.installDir,
      dataDir,
      executablePath: rec.executablePath,
    };
    this.running.set(moduleId, handle);

    child.once('exit', (code, signal) => {
      if (this.running.get(moduleId)?.pid === child.pid) {
        this.running.delete(moduleId);
      }
      if (code && code !== 0) {
        this.lastErrors.set(
          moduleId,
          `Proses ${modDef.name} berhenti dengan exit code ${code}${signal ? ` (${signal})` : ''}. Periksa log.`,
        );
      }
    });

    await new Promise((r) => setTimeout(r, 450));
    if (!this.running.has(moduleId)) {
      const errMsg = this.lastErrors.get(moduleId) || `${modDef.name} langsung keluar setelah dijalankan.`;
      throw new Error(errMsg);
    }

    const statuses = await this.listServiceStatuses();
    const status = statuses.find((s) => s.moduleId === moduleId);
    const autoConnectProfile =
      moduleId === 'mysql' || moduleId === 'mariadb' || moduleId === 'postgres' || moduleId === 'redis'
        ? {
            name: `BentoEnv ${modDef.name} (${rec.version})`,
            engine:
              moduleId === 'mariadb'
                ? ('mysql' as const)
                : moduleId === 'redis'
                  ? ('redis' as const)
                  : moduleId,
            host: '127.0.0.1',
            port: assignedPort,
            user: moduleId === 'postgres' ? 'postgres' : moduleId === 'redis' ? '' : 'root',
            password: '',
          }
        : undefined;

    return { ok: true, status, autoConnectProfile };
  }

  async stopService(moduleId: StackModuleId): Promise<void> {
    const handle = this.running.get(moduleId);
    if (!handle) return;

    this.running.delete(moduleId);
    try {
      if (process.platform === 'win32') {
        await execFileAsync('taskkill.exe', ['/PID', String(handle.pid), '/T', '/F'], {
          timeout: 8000,
        }).catch(() => {
          handle.process.kill();
        });
      } else {
        handle.process.kill('SIGTERM');
      }
    } catch {
      // Abaikan jika proses sudah mati
    }
  }

  async stopAll(): Promise<void> {
    this.stopAutoBackupScheduler();
    const ids = Array.from(this.running.keys());
    await Promise.all(ids.map((id) => this.stopService(id)));
  }

  /** Reload Nginx/Apache in-place if possible, otherwise clean restart. */
  async reloadOrRestartService(moduleId: StackModuleId): Promise<ReloadServiceOutcome> {
    const handle = this.running.get(moduleId);
    if (!handle) {
      return {
        ok: true,
        mode: 'not_running',
        message: 'Service sedang berhenti; perubahan konfigurasi telah disimpan.',
      };
    }

    if (moduleId === 'nginx' && handle.port) {
      try {
        const confPath = this.writeNginxMainConf(handle.port, handle.installDir);
        await execFileAsync(
          handle.executablePath,
          ['-p', handle.installDir, '-c', confPath, '-s', 'reload'],
          { timeout: 6000, windowsHide: true },
        );
        const statuses = await this.listServiceStatuses();
        return {
          ok: true,
          mode: 'graceful_reload',
          status: statuses.find((s) => s.moduleId === moduleId),
          message: 'Nginx berhasil di-reload tanpa memutus koneksi aktif.',
        };
      } catch {
        // Fallback ke restart penuh jika reload gagal
      }
    } else if (moduleId === 'apache' && handle.port) {
      const apacheRoot = fs.existsSync(path.join(handle.installDir, 'Apache24', 'conf', 'httpd.conf'))
        ? path.join(handle.installDir, 'Apache24')
        : handle.installDir;
      const confPath = this.writeApacheMainConf(
        handle.port,
        apacheRoot,
        this.paths.serviceLogFile('apache'),
      );
      try {
        await execFileAsync(
          handle.executablePath,
          ['-d', apacheRoot, '-f', confPath, '-k', 'graceful'],
          { timeout: 6000, windowsHide: true },
        );
        const statuses = await this.listServiceStatuses();
        return {
          ok: true,
          mode: 'graceful_reload',
          status: statuses.find((s) => s.moduleId === moduleId),
          message: 'Apache berhasil di-reload tanpa memutus koneksi aktif.',
        };
      } catch {
        // Apache foreground di Windows biasanya perlu stop + start ulang
      }
    }

    const prevVersion = handle.version;
    const prevPort = handle.port ?? undefined;
    await this.stopService(moduleId);
    const restarted = await this.startService(moduleId, {
      version: prevVersion,
      port: prevPort,
      resolution: handle.portMode === 'shifted' ? 'shift' : undefined,
    });
    return {
      ok: true,
      mode: 'restarted',
      status: restarted.status,
      message: `${moduleId.toUpperCase()} berhasil di-restart dengan konfigurasi terbaru.`,
    };
  }

  readServiceLogs(moduleId: StackModuleId, tailLines = 120): string {
    const logFile = this.paths.serviceLogFile(moduleId);
    if (!fs.existsSync(logFile)) return '';
    const content = fs.readFileSync(logFile, 'utf8');
    const lines = content.split(/\r?\n/);
    return lines.slice(-Math.max(10, tailLines)).join('\n');
  }

  // ---------- VHost Sites (Fase 3 foundation) ----------

  listSites(): VHostSiteConfig[] {
    if (!fs.existsSync(this.paths.sitesFile)) return [];
    try {
      return JSON.parse(fs.readFileSync(this.paths.sitesFile, 'utf8')) as VHostSiteConfig[];
    } catch {
      return [];
    }
  }

  async saveSite(input: Omit<VHostSiteConfig, 'id' | 'createdAt'> & { id?: string }): Promise<VHostSiteConfig> {
    const domain = assertValidDomain(input.domain);
    const httpPort = assertValidPort(input.httpPort);
    const site: VHostSiteConfig = {
      id: input.id || crypto.randomUUID(),
      domain,
      documentRoot: path.resolve(input.documentRoot.trim()),
      serverType: input.serverType,
      targetType: input.targetType,
      phpVersion: input.phpVersion,
      proxyPort: input.proxyPort ? assertValidPort(input.proxyPort) : undefined,
      httpPort,
      useHostsFile: Boolean(input.useHostsFile),
      sslEnabled: Boolean(input.sslEnabled),
      createdAt: new Date().toISOString(),
    };

    const sites = this.listSites().filter((s) => s.id !== site.id && s.domain !== site.domain);
    sites.push(site);
    fs.writeFileSync(this.paths.sitesFile, JSON.stringify(sites, null, 2), 'utf8');

    const confContent = this.buildSiteConfContent(site);
    fs.writeFileSync(
      path.join(this.paths.sitesDir, `${site.serverType}-${domain}.conf`),
      confContent,
      'utf8',
    );

    if (site.useHostsFile) {
      await syncWindowsHostsFile(sites);
    }
    if (this.running.has(site.serverType)) {
      await this.reloadOrRestartService(site.serverType).catch(() => {});
    }
    return site;
  }

  private buildSiteConfContent(site: VHostSiteConfig): string {
    const sslPaths = site.sslEnabled ? ensureSiteCertificate(this.paths, site.domain) : undefined;
    return site.serverType === 'nginx'
      ? buildNginxVhostConfig(site, this.getSettings().customPorts.php ?? 9000, sslPaths)
      : buildApacheVhostConfig(site, sslPaths);
  }

  async deleteSite(id: string): Promise<void> {
    const existing = this.listSites();
    const target = existing.find((s) => s.id === id);
    const next = existing.filter((s) => s.id !== id);
    fs.writeFileSync(this.paths.sitesFile, JSON.stringify(next, null, 2), 'utf8');
    if (target) {
      fs.rmSync(path.join(this.paths.sitesDir, `${target.serverType}-${target.domain}.conf`), {
        force: true,
      });
      if (target.useHostsFile) {
        await syncWindowsHostsFile(next);
      }
      if (this.running.has(target.serverType)) {
        await this.reloadOrRestartService(target.serverType).catch(() => {});
      }
    }
  }

  private writeNginxMainConf(httpPort: number, installDir: string): string {
    const confPath = path.join(this.paths.sitesDir, 'nginx.main.conf');
    const sitesPattern = path.join(this.paths.sitesDir, 'nginx-*.conf').replace(/\\/g, '/');
    const mimePath = path.join(installDir, 'conf', 'mime.types').replace(/\\/g, '/');
    const srcFastcgi = path.join(installDir, 'conf', 'fastcgi_params');
    const dstFastcgi = path.join(this.paths.sitesDir, 'fastcgi_params');
    if (fs.existsSync(srcFastcgi)) {
      fs.copyFileSync(srcFastcgi, dstFastcgi);
    } else if (!fs.existsSync(dstFastcgi)) {
      fs.writeFileSync(dstFastcgi, `${NGINX_FASTCGI_PARAMS_LINES.join('\n')}\n`, 'utf8');
    }
    const content = [
      'worker_processes 1;',
      'events { worker_connections 1024; }',
      'http {',
      fs.existsSync(mimePath) ? `  include "${mimePath}";` : '',
      '  default_type application/octet-stream;',
      '  sendfile on;',
      '  server {',
      `    listen ${httpPort} default_server;`,
      '    server_name localhost;',
      '    location / {',
      '      return 200 "BentoEnv Nginx aktif.";',
      '    }',
      '  }',
      `  include "${sitesPattern}";`,
      '}',
      '',
    ]
      .filter(Boolean)
      .join('\n');
    fs.writeFileSync(confPath, content, 'utf8');
    return confPath;
  }

  private writeApacheMainConf(httpPort: number, apacheRoot: string, logFile: string): string {
    const confPath = path.join(this.paths.sitesDir, 'httpd.main.conf');
    const sourceConf = path.join(apacheRoot, 'conf', 'httpd.conf');
    const normRoot = apacheRoot.replace(/\\/g, '/');
    const normLog = logFile.replace(/\\/g, '/');
    const sitesPattern = path.join(this.paths.sitesDir, 'apache-*.conf').replace(/\\/g, '/');

    fs.mkdirSync(path.join(apacheRoot, 'logs'), { recursive: true });
    let base = fs.existsSync(sourceConf)
      ? fs.readFileSync(sourceConf, 'utf8')
      : [
          `Define SRVROOT "${normRoot}"`,
          'ServerRoot "${SRVROOT}"',
          `Listen ${httpPort}`,
          'LoadModule authz_core_module modules/mod_authz_core.so',
          'LoadModule dir_module modules/mod_dir.so',
          'LoadModule mime_module modules/mod_mime.so',
        ].join('\n');

    base = base
      .replace(/^Define\s+SRVROOT\s+"[^"]*"/m, `Define SRVROOT "${normRoot}"`)
      .replace(/^Listen\s+.+$/m, `Listen ${httpPort}`)
      .replace(/^#\s*(ServerName\s+).+$/m, `ServerName localhost:${httpPort}`)
      .replace(/^ErrorLog\s+.+$/m, `ErrorLog "${normLog}"`)
      .replace(/^#\s*(LoadModule\s+rewrite_module\s+)/m, '$1')
      .replace(/^#\s*(LoadModule\s+proxy_module\s+)/m, '$1')
      .replace(/^#\s*(LoadModule\s+proxy_http_module\s+)/m, '$1')
      .replace(/^#\s*(LoadModule\s+proxy_fcgi_module\s+)/m, '$1')
      .replace(/^#\s*(LoadModule\s+ssl_module\s+)/m, '$1')
      .replace(/^#\s*(LoadModule\s+socache_shmcb_module\s+)/m, '$1');

    const hasApacheSsl = this.listSites().some((s) => s.serverType === 'apache' && s.sslEnabled);
    if (hasApacheSsl && !/^Listen\s+443\b/m.test(base)) {
      base = base.replace(/^Listen\s+.+$/m, (line) => `${line}\nListen 443`);
    }

    if (!/^IncludeOptional\s+.*apache-\*\.conf/m.test(base)) {
      base += `\n\nIncludeOptional "${sitesPattern}"\n`;
    }

    fs.writeFileSync(confPath, base, 'utf8');
    return confPath;
  }

  // ---------- HTTPS Local Root CA & VHost SSL ----------

  async getSslStatus(): Promise<SslCaStatus> {
    return getSslCaStatus(this.paths);
  }

  async trustRootCa(): Promise<SslCaStatus> {
    return installRootCaInWindows(this.paths);
  }

  async toggleSiteSsl(siteId: string, enable: boolean): Promise<VHostSiteConfig> {
    const existing = this.listSites().find((s) => s.id === siteId);
    if (!existing) {
      throw new Error('Site Virtual Host tidak ditemukan.');
    }
    return this.saveSite({ ...existing, sslEnabled: enable });
  }

  // ---------- Config Editor & PHP Extensions ----------

  private async resolveActiveRecord(moduleId: StackModuleId): Promise<InstalledVersionRecord | null> {
    const { installed, activeVersions } = await this.getCatalog(false);
    const list = installed.filter((v) => v.moduleId === moduleId);
    const activeVer = activeVersions[moduleId] ?? list[0]?.version;
    return list.find((v) => v.version === activeVer) ?? null;
  }

  async getModuleConfig(moduleId: StackModuleId): Promise<ModuleConfigPayload> {
    const activeRecord = await this.resolveActiveRecord(moduleId);
    return readModuleConfig({ moduleId, paths: this.paths, activeRecord });
  }

  async saveModuleConfig(moduleId: StackModuleId, content: string): Promise<ModuleConfigPayload> {
    const activeRecord = await this.resolveActiveRecord(moduleId);
    return writeModuleConfig({ moduleId, paths: this.paths, activeRecord, content });
  }

  async listPhpExtensions(): Promise<PhpExtensionInfo[]> {
    const phpRec = await this.resolveActiveRecord('php');
    if (!phpRec) {
      throw new Error('Belum ada versi PHP yang terpasang.');
    }
    return listPhpExtensionsForDir(phpRec.installDir);
  }

  async setPhpExtension(extensionName: string, enabled: boolean): Promise<PhpExtensionInfo[]> {
    const phpRec = await this.resolveActiveRecord('php');
    if (!phpRec) {
      throw new Error('Belum ada versi PHP yang terpasang.');
    }
    return togglePhpExtensionInDir(phpRec.installDir, extensionName, enabled);
  }

  // ---------- Stack Presets & Auto-Start ----------

  getStackPresets(): StackPresetDefinition[] {
    return STACK_PRESETS;
  }

  async startStack(
    modules: StackModuleId[],
    resolution?: 'takeover' | 'shift',
  ): Promise<StackStartOutcome> {
    const priorityOrder: StackModuleId[] = [
      'mysql',
      'mariadb',
      'postgres',
      'redis',
      'mailpit',
      'php',
      'nginx',
      'apache',
    ];
    const requested = new Set(modules);
    const ordered = priorityOrder.filter((id) => requested.has(id));

    const outcome: StackStartOutcome = {
      started: [],
      skipped: [],
      conflicts: [],
      failed: [],
    };

    const { installed } = await this.getCatalog(false);
    for (const moduleId of ordered) {
      const hasInstalled = installed.some((v) => v.moduleId === moduleId);
      if (!hasInstalled) {
        outcome.skipped.push({ moduleId, reason: 'Belum ada versi terpasang' });
        continue;
      }
      try {
        const res = await this.startService(moduleId, resolution ? { resolution } : {});
        if (res.ok) {
          outcome.started.push(moduleId);
        } else if (res.conflict) {
          outcome.conflicts.push({ moduleId, conflict: res.conflict });
        }
      } catch (err) {
        outcome.failed.push({
          moduleId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return outcome;
  }

  async runAutoStart(): Promise<StackStartOutcome | null> {
    const settings = this.getSettings();
    if (!settings.autoStartOnLaunch || settings.autoStartModules.length === 0) {
      return null;
    }
    return this.startStack(settings.autoStartModules);
  }

  // ---------- Database Version Migration ----------

  async listDatabasesForVersion(
    engine: 'mysql' | 'mariadb' | 'postgres',
    version: string,
  ): Promise<string[]> {
    const { installed } = await this.getCatalog(false);
    const rec = installed.find((v) => v.moduleId === engine && v.version === version);
    if (!rec) {
      throw new Error(`Versi sumber ${engine}@${version} belum terpasang.`);
    }

    const wasRunning = this.running.get(engine);
    if (wasRunning && wasRunning.version === version && wasRunning.port) {
      return listDatabasesFromRunningServer({
        engine,
        installDir: rec.installDir,
        port: wasRunning.port,
      });
    }

    if (wasRunning) {
      await this.stopService(engine);
    }

    const tempPort = await findAvailablePort(33100);
    const startOutcome = await this.startService(engine, {
      version,
      port: tempPort,
      resolution: 'shift',
    });
    if (!startOutcome.ok || !startOutcome.status?.port) {
      throw new Error(`Gagal menyalakan sementara ${engine}@${version} untuk membaca daftar database.`);
    }
    try {
      return await listDatabasesFromRunningServer({
        engine,
        installDir: rec.installDir,
        port: startOutcome.status.port,
      });
    } finally {
      await this.stopService(engine);
    }
  }

  async migrateDatabasesBetweenVersions(req: DbMigrationRequest): Promise<DbMigrationResult> {
    if (req.sourceVersion === req.targetVersion) {
      throw new Error('Versi sumber dan versi tujuan tidak boleh sama.');
    }

    const { installed } = await this.getCatalog(false);
    const sourceRec = installed.find((v) => v.moduleId === req.engine && v.version === req.sourceVersion);
    const targetRec = installed.find((v) => v.moduleId === req.engine && v.version === req.targetVersion);
    if (!sourceRec || !targetRec) {
      throw new Error('Versi sumber dan tujuan harus sudah terpasang di BentoEnv.');
    }

    if (this.running.has(req.engine)) {
      await this.stopService(req.engine);
    }

    const tempDump = createTempDumpFilePath(this.paths.tmpDir, req.engine);
    let sourceDbs: string[] = [];

    try {
      const sourcePort = await findAvailablePort(33110);
      const srcStart = await this.startService(req.engine, {
        version: req.sourceVersion,
        port: sourcePort,
        resolution: 'shift',
      });
      if (!srcStart.ok || !srcStart.status?.port) {
        throw new Error(`Gagal menyalakan versi sumber ${req.engine}@${req.sourceVersion}.`);
      }

      try {
        const availableDbs = await listDatabasesFromRunningServer({
          engine: req.engine,
          installDir: sourceRec.installDir,
          port: srcStart.status.port,
        });
        sourceDbs =
          req.databases && req.databases.length > 0
            ? availableDbs.filter((d) => req.databases!.includes(d))
            : availableDbs;

        if (sourceDbs.length === 0) {
          return {
            ok: true,
            engine: req.engine,
            sourceVersion: req.sourceVersion,
            targetVersion: req.targetVersion,
            migratedDatabases: [],
            skippedDatabases: availableDbs,
            message: 'Tidak ada database pengguna untuk dimigrasikan.',
          };
        }

        await dumpDatabasesToFile({
          engine: req.engine,
          installDir: sourceRec.installDir,
          port: srcStart.status.port,
          databases: sourceDbs,
          dumpFilePath: tempDump,
        });
      } finally {
        await this.stopService(req.engine);
      }

      const targetStart = await this.startService(req.engine, {
        version: req.targetVersion,
        resolution: 'shift',
      });
      if (!targetStart.ok || !targetStart.status?.port) {
        throw new Error(`Gagal menyalakan versi tujuan ${req.engine}@${req.targetVersion}.`);
      }

      await restoreDatabasesFromFile({
        engine: req.engine,
        installDir: targetRec.installDir,
        port: targetStart.status.port,
        dumpFilePath: tempDump,
      });

      const targetDbsAfter = await listDatabasesFromRunningServer({
        engine: req.engine,
        installDir: targetRec.installDir,
        port: targetStart.status.port,
      });
      const migrated = sourceDbs.filter((d) => targetDbsAfter.includes(d));
      const skipped = sourceDbs.filter((d) => !targetDbsAfter.includes(d));

      await this.activateModuleVersion(req.engine, req.targetVersion);
      return {
        ok: true,
        engine: req.engine,
        sourceVersion: req.sourceVersion,
        targetVersion: req.targetVersion,
        migratedDatabases: migrated,
        skippedDatabases: skipped,
        message: `Berhasil migrasi ${migrated.length} database dari ${req.engine}@${req.sourceVersion} ke @${req.targetVersion}.`,
      };
    } finally {
      fs.rmSync(tempDump, { force: true });
    }
  }

  // ---------- Scheduled Local Database Auto-Backup ----------

  listBackups(): BackupEntry[] {
    return listBackupFiles(this.paths.backupsDir);
  }

  getBackupFilePath(fileName: string): string {
    const target = resolveBackupFilePath(this.paths.backupsDir, fileName);
    if (!fs.existsSync(target)) {
      throw new Error('File backup tidak ditemukan.');
    }
    return target;
  }

  deleteBackup(fileName: string): void {
    const target = resolveBackupFilePath(this.paths.backupsDir, fileName);
    fs.rmSync(target, { force: true });
  }

  async runBackupNow(
    engines?: Array<'mysql' | 'mariadb' | 'postgres'>,
  ): Promise<BackupRunResult> {
    const targetEngines: Array<'mysql' | 'mariadb' | 'postgres'> =
      engines && engines.length > 0 ? engines : ['mysql', 'mariadb', 'postgres'];
    const runningDbs = targetEngines.filter((engine) => this.running.has(engine));
    if (runningDbs.length === 0) {
      return {
        created: [],
        prunedFiles: [],
        skippedReason:
          'Tidak ada service database (MySQL, MariaDB, atau PostgreSQL) yang sedang berjalan.',
      };
    }

    const created: BackupEntry[] = [];
    for (const engine of runningDbs) {
      const handle = this.running.get(engine);
      if (!handle || !handle.port) continue;
      const dbs = await listDatabasesFromRunningServer({
        engine,
        installDir: handle.installDir,
        port: handle.port,
      });
      if (dbs.length === 0) continue;

      const fileName = buildBackupFileName(engine, handle.version);
      const dumpFilePath = path.join(this.paths.backupsDir, fileName);
      await dumpDatabasesToFile({
        engine,
        installDir: handle.installDir,
        port: handle.port,
        databases: dbs,
        dumpFilePath,
      });
      const stat = fs.statSync(dumpFilePath);
      created.push({
        fileName,
        engine,
        version: handle.version,
        databases: dbs,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      });
    }

    const settings = this.getSettings();
    const prunedFiles = pruneOldBackupFiles(
      this.paths.backupsDir,
      settings.autoBackupRetention ?? 7,
    );
    return {
      created,
      prunedFiles,
      skippedReason:
        created.length === 0
          ? 'Database berjalan tidak memiliki database pengguna untuk di-backup.'
          : undefined,
    };
  }

  startAutoBackupScheduler(): void {
    this.stopAutoBackupScheduler();
    const settings = this.getSettings();
    if (!settings.autoBackupEnabled) return;

    const hours = Math.max(1, Math.min(168, settings.autoBackupIntervalHours ?? 24));
    const intervalMs = hours * 3600_000;
    this.autoBackupTimer = setInterval(() => {
      void this.runBackupNow().catch((err) => {
        console.warn('Scheduled DB backup gagal:', err);
      });
    }, intervalMs);
    this.autoBackupTimer.unref();
  }

  stopAutoBackupScheduler(): void {
    if (this.autoBackupTimer) {
      clearInterval(this.autoBackupTimer);
      this.autoBackupTimer = null;
    }
  }

  /** FlyEnv-style integrated phpMyAdmin launcher via active PHP + Nginx/Apache VHost (phpmyadmin.test). */
  async openPhpMyAdminForDb(opts?: {
    engine?: 'mysql' | 'mariadb';
    dbPort?: number;
  }): Promise<PhpMyAdminOpenResult> {
    const phpHandle = this.running.get('php');
    const nginxHandle = this.running.get('nginx');
    const apacheHandle = this.running.get('apache');
    if (!phpHandle || (!nginxHandle && !apacheHandle)) {
      throw new Error(
        'Nyalakan PHP (FastCGI) dan web server Nginx atau Apache terlebih dahulu sebelum membuka phpMyAdmin.',
      );
    }

    const pmaDir = this.paths.phpmyadminDir;
    let downloaded = false;
    if (!fs.existsSync(path.join(pmaDir, 'index.php'))) {
      const release = await fetchLatestPhpMyAdminRelease();
      await downloadAndInstallArchive({
        url: release.downloadUrl,
        expectedSha256: release.sha256,
        expectedMd5: release.md5,
        expectedSizeBytes: release.sizeBytes,
        archiveType: release.archiveType,
        downloadsDir: this.paths.downloadsDir,
        targetDir: pmaDir,
        archiveName: `phpmyadmin-${release.version}.zip`,
      });
      downloaded = true;
    }

    const phpIniPath = ensurePhpIniExists(phpHandle.installDir);
    const beforeIni = fs.readFileSync(phpIniPath, 'utf8');
    for (const reqExt of ['mysqli', 'mbstring', 'openssl', 'pdo_mysql']) {
      try {
        togglePhpExtensionInDir(phpHandle.installDir, reqExt, true);
      } catch {
        // Ekstensi mungkin sudah built-in atau tidak tersedia pada paket PHP aktif
      }
    }
    const afterIni = fs.readFileSync(phpIniPath, 'utf8');
    if (afterIni !== beforeIni) {
      await this.reloadOrRestartService('php');
    }

    const settings = this.getSettings();
    const mysqlPort =
      opts?.engine === 'mysql' && opts.dbPort
        ? opts.dbPort
        : (this.running.get('mysql')?.port ?? settings.customPorts.mysql ?? 3306);
    const mariadbPort =
      opts?.engine === 'mariadb' && opts.dbPort
        ? opts.dbPort
        : (this.running.get('mariadb')?.port ?? settings.customPorts.mariadb ?? 3306);
    ensurePhpMyAdminConfig(pmaDir, {
      mysqlPort,
      mariadbPort,
      forceSyncPorts: true,
    });

    const serverType: 'nginx' | 'apache' = nginxHandle ? 'nginx' : 'apache';
    const httpPort = (nginxHandle ?? apacheHandle)!.port ?? 80;
    const existingSite = this.listSites().find((s) => s.domain === 'phpmyadmin.test');

    await this.saveSite({
      id: existingSite?.id,
      domain: 'phpmyadmin.test',
      documentRoot: pmaDir,
      serverType,
      targetType: 'php',
      httpPort,
      useHostsFile: true,
      sslEnabled: existingSite?.sslEnabled ?? false,
    });

    const proto = existingSite?.sslEnabled ? 'https' : 'http';
    const portPart = !existingSite?.sslEnabled && httpPort !== 80 ? `:${httpPort}` : '';
    return {
      ok: true,
      url: `${proto}://phpmyadmin.test${portPart}`,
      serverType,
      port: httpPort,
      pmaDir,
      downloaded,
    };
  }
}
