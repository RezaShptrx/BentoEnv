import { spawn, execFile, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { createBaseManifest, DEFAULT_MANIFEST_MODULES, detectSystemBinaries, validateBentoManifest } from './catalog.js';
import { ensureDbInitialized, findExe } from './db-bootstrapper.js';
import { downloadAndInstallArchive } from './downloader.js';
import { fetchLiveOfficialManifest } from './live-manifest.js';
import { syncWindowsUserPath, writeCommandShims } from './path-manager.js';
import { BentoPaths } from './paths.js';
import {
  assertValidPort,
  detectPortConflict,
  findAvailablePort,
  releasePortConflict,
} from './port-manager.js';
import type {
  BentoManifest,
  BentoSettings,
  DownloadJobState,
  InstalledVersionRecord,
  ServiceStatusInfo,
  StackModuleId,
  StartServiceOptions,
  StartServiceOutcome,
  VHostSiteConfig,
} from './types.js';
import {
  assertValidDomain,
  buildApacheVhostConfig,
  buildNginxVhostConfig,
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
};

const MODULE_EXE_MAP: Record<StackModuleId, string[]> = {
  mysql: ['bin/mysqld.exe', 'mysqld.exe'],
  mariadb: ['bin/mariadbd.exe', 'bin/mysqld.exe', 'mariadbd.exe'],
  postgres: ['bin/postgres.exe', 'postgres.exe'],
  nodejs: ['node.exe', 'bin/node'],
  php: ['php-cgi.exe', 'php.exe'],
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
  nodejs: {
    node: ['node.exe'],
    npm: ['npm.cmd'],
    npx: ['npx.cmd'],
  },
  php: {
    php: ['php.exe'],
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
  private systemDetectedCache: InstalledVersionRecord[] | null = null;

  constructor(homeDir?: string) {
    this.paths = new BentoPaths(homeDir);
    this.paths.ensureBaseDirs();
  }

  getSettings(): BentoSettings {
    if (!fs.existsSync(this.paths.settingsFile)) {
      return { ...DEFAULT_SETTINGS, customPorts: {} };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.paths.settingsFile, 'utf8')) as Partial<BentoSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        customPorts: { ...(parsed.customPorts ?? {}) },
      };
    } catch {
      return { ...DEFAULT_SETTINGS, customPorts: {} };
    }
  }

  async updateSettings(patch: Partial<BentoSettings>): Promise<BentoSettings> {
    const prev = this.getSettings();
    const next: BentoSettings = {
      ...prev,
      ...patch,
      customPorts: { ...prev.customPorts, ...(patch.customPorts ?? {}) },
    };
    fs.writeFileSync(this.paths.settingsFile, JSON.stringify(next, null, 2), 'utf8');

    if (patch.pathPriorityEnabled !== undefined && patch.pathPriorityEnabled !== prev.pathPriorityEnabled) {
      await syncWindowsUserPath(
        this.paths.activeBinDir,
        path.join(this.paths.homeDir, 'path-backup.json'),
        next.pathPriorityEnabled,
      );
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

    if (!this.systemDetectedCache || forceRefresh) {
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
    const ext = entry.archiveType === 'zip' ? '.zip' : '.tar.gz';

    void downloadAndInstallArchive({
      url: entry.downloadUrl,
      expectedSha256: entry.sha256,
      expectedMd5: entry.md5,
      expectedSizeBytes: entry.sizeBytes,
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

    return DEFAULT_MANIFEST_MODULES.map((mod) => {
      const versions = installed.filter((v) => v.moduleId === mod.id);
      const activeVersion = activeVersions[mod.id] ?? versions[0]?.version ?? null;
      const activeRec = versions.find((v) => v.version === activeVersion) ?? null;
      const handle = this.running.get(mod.id);
      const defaultPort = settings.customPorts[mod.id] ?? mod.defaultPort;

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
    const logFd = fs.openSync(logFile, 'a');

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
      args = ['-b', `127.0.0.1:${assignedPort}`];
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
      moduleId === 'mysql' || moduleId === 'mariadb' || moduleId === 'postgres'
        ? {
            name: `BentoEnv ${modDef.name} (${rec.version})`,
            engine: moduleId === 'mariadb' ? ('mysql' as const) : moduleId,
            host: '127.0.0.1',
            port: assignedPort,
            user: moduleId === 'postgres' ? 'postgres' : 'root',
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
    const ids = Array.from(this.running.keys());
    await Promise.all(ids.map((id) => this.stopService(id)));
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

    const confContent =
      site.serverType === 'nginx' ? buildNginxVhostConfig(site) : buildApacheVhostConfig(site);
    fs.writeFileSync(
      path.join(this.paths.sitesDir, `${site.serverType}-${domain}.conf`),
      confContent,
      'utf8',
    );

    if (site.useHostsFile) {
      await syncWindowsHostsFile(sites);
    }
    return site;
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
    }
  }

  private writeNginxMainConf(httpPort: number, installDir: string): string {
    const confPath = path.join(this.paths.sitesDir, 'nginx.main.conf');
    const sitesPattern = path.join(this.paths.sitesDir, 'nginx-*.conf').replace(/\\/g, '/');
    const mimePath = path.join(installDir, 'conf', 'mime.types').replace(/\\/g, '/');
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
      .replace(/^#\s*(LoadModule\s+proxy_fcgi_module\s+)/m, '$1');

    if (!/^IncludeOptional\s+.*apache-\*\.conf/m.test(base)) {
      base += `\n\nIncludeOptional "${sitesPattern}"\n`;
    }

    fs.writeFileSync(confPath, base, 'utf8');
    return confPath;
  }
}
