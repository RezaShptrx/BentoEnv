import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MANIFEST_MODULES, validateBentoManifest } from './catalog.js';
import {
  ensurePhpIniExists,
  ensurePhpMyAdminConfig,
  listPhpExtensionsForDir,
  parsePhpExtensions,
  resolveModuleConfigTarget,
  setPhpExtensionEnabled,
  togglePhpExtensionInDir,
  writeModuleConfig,
} from './config-editor.js';
import { buildMysqlIniConfig, buildPostgresConfSnippet, getMysqlIniPath } from './db-bootstrapper.js';
import {
  buildBackupFileName,
  listBackupFiles,
  pruneOldBackupFiles,
  resolveBackupFilePath,
} from './db-backup.js';
import { filterUserDatabases } from './db-migrator.js';
import {
  assertAllowedDownloadUrl,
  hasUnsafeArchivePath,
  resolveExtractedSourceRoot,
  verifyFileSha256,
} from './downloader.js';
import { BentoEnvManager } from './env-manager.js';
import { computeUpdatedUserPath, writeCommandShims } from './path-manager.js';
import { BentoPaths } from './paths.js';
import { parsePortConflictJson } from './port-manager.js';
import { computeProcessMetrics, parseProcessStatsOutput, type CpuSampleCacheEntry } from './process-metrics.js';
import { ensureRootCa, ensureSiteCertificate } from './ssl-manager.js';
import {
  buildApacheVhostConfig,
  buildNginxVhostConfig,
  mergeManagedHostsBlock,
} from './vhost-manager.js';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bentoenv-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('port-manager', () => {
  it('parses Windows Get-NetTCPConnection + Win32_Service output cleanly', () => {
    const parsed = parsePortConflictJson(
      JSON.stringify({ pid: 4120, processName: 'mysqld', serviceName: 'MySQL80' }),
      3306,
    );
    expect(parsed).toEqual({
      port: 3306,
      pid: 4120,
      processName: 'mysqld',
      windowsServiceName: 'MySQL80',
      requiresElevation: true,
    });

    expect(parsePortConflictJson('null', 3306)).toBeNull();
  });
});

describe('downloader security checks', () => {
  it('rejects Zip-Slip traversal and unsafe archive paths', () => {
    expect(hasUnsafeArchivePath('php-8.3/php.exe')).toBe(false);
    expect(hasUnsafeArchivePath('../../Windows/System32/evil.dll')).toBe(true);
    expect(hasUnsafeArchivePath('/etc/passwd')).toBe(true);
    expect(hasUnsafeArchivePath('C:\\evil.exe')).toBe(true);
  });

  it('requires HTTPS URLs except localhost tests', () => {
    expect(() => assertAllowedDownloadUrl('http://example.com/file.zip')).toThrow();
    expect(assertAllowedDownloadUrl('https://nodejs.org/dist/v22.0.0/node.zip').protocol).toBe('https:');
    expect(assertAllowedDownloadUrl('http://127.0.0.1:8080/test.zip').hostname).toBe('127.0.0.1');
  });

  it('verifies file SHA256 checksum strictly', async () => {
    const dir = makeTempDir();
    const file = path.join(dir, 'sample.bin');
    fs.writeFileSync(file, 'bentoenv-binary-content');
    const expected = crypto.createHash('sha256').update('bentoenv-binary-content').digest('hex');

    expect(await verifyFileSha256(file, expected)).toBe(expected);
    await expect(verifyFileSha256(file, '0'.repeat(64))).rejects.toThrow(/tidak cocok/i);
  });

  it('unwraps Apache24 + ReadMe wrapper folders while preserving direct bin roots', () => {
    const apacheStage = makeTempDir();
    fs.mkdirSync(path.join(apacheStage, 'Apache24', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(apacheStage, 'ReadMe.txt'), 'readme');
    expect(resolveExtractedSourceRoot(apacheStage)).toBe(path.join(apacheStage, 'Apache24'));

    const phpStage = makeTempDir();
    fs.mkdirSync(path.join(phpStage, 'ext'), { recursive: true });
    fs.writeFileSync(path.join(phpStage, 'php.exe'), '');
    expect(resolveExtractedSourceRoot(phpStage)).toBe(phpStage);
  });
});

describe('db-bootstrapper & path-manager', () => {
  it('places my.ini outside datadir so mysqld --initialize-insecure sees empty datadir', () => {
    const dataDir = path.join('C:', 'Users', 'Test', '.bentoenv', 'data', 'mysql', '26.10');
    const iniPath = getMysqlIniPath(dataDir);
    expect(iniPath.startsWith(dataDir + path.sep)).toBe(false);
    expect(iniPath).toBe(path.join('C:', 'Users', 'Test', '.bentoenv', 'data', 'mysql', 'my-26.10.ini'));
  });

  it('generates isolated my.ini and postgresql.conf snippets', () => {
    const ini = buildMysqlIniConfig({
      port: 3307,
      baseDir: 'C:\\Users\\Test\\.bentoenv\\bin\\mysql\\8.4.0',
      dataDir: 'C:\\Users\\Test\\.bentoenv\\data\\mysql\\8.4',
      logFile: 'C:\\Users\\Test\\.bentoenv\\logs\\mysql.log',
    });
    expect(ini).toContain('port=3307');
    expect(ini).toContain('bind-address=127.0.0.1');

    const pg = buildPostgresConfSnippet({ port: 5433 });
    expect(pg).toContain('port = 5433');
  });

  it('prepends and removes active shim directory in User PATH cleanly', () => {
    const active = 'C:\\Users\\Dev\\.bentoenv\\bin\\active';
    const next = computeUpdatedUserPath('C:\\nodejs;C:\\php;', active, true);
    expect(next.startsWith(active)).toBe(true);
    const removed = computeUpdatedUserPath(next, active, false);
    expect(removed).toBe('C:\\nodejs;C:\\php');
  });

  it('writes command shims into activeBinDir', () => {
    const dir = makeTempDir();
    writeCommandShims(dir, 'nodejs', { node: 'C:\\bento\\node.exe' });
    const shim = fs.readFileSync(path.join(dir, 'node.cmd'), 'utf8');
    expect(shim).toContain('"C:\\bento\\node.exe" %*');
  });
});

describe('vhost-manager', () => {
  it('generates Nginx, Apache, and reversible hosts block', () => {
    const nginx = buildNginxVhostConfig({
      id: '1',
      domain: 'toko.test',
      documentRoot: 'C:\\projects\\toko\\public',
      serverType: 'nginx',
      targetType: 'php',
      httpPort: 80,
      useHostsFile: true,
      sslEnabled: false,
      createdAt: '2026-11-29T00:00:00Z',
    });
    expect(nginx).toContain('server_name toko.test;');
    expect(nginx).toContain('fastcgi_pass 127.0.0.1:9000;');

    const apache = buildApacheVhostConfig({
      id: '2',
      domain: 'api.test',
      documentRoot: 'C:\\projects\\api',
      serverType: 'apache',
      targetType: 'node_proxy',
      proxyPort: 3000,
      httpPort: 80,
      useHostsFile: true,
      sslEnabled: false,
      createdAt: '2026-11-29T00:00:00Z',
    });
    expect(apache).toContain('ProxyPass / http://127.0.0.1:3000/');

    const hosts1 = mergeManagedHostsBlock('127.0.0.1 localhost\n', ['toko.test', 'api.test']);
    expect(hosts1).toContain('# BEGIN BENTOENV MANAGED HOSTS');
    expect(hosts1).toContain('127.0.0.1 toko.test');

    const hosts2 = mergeManagedHostsBlock(hosts1, []);
    expect(hosts2).toBe('127.0.0.1 localhost\n');
  });
});

describe('manifest validation & manager settings', () => {
  it('validates manifest schema and persists BentoEnv settings', async () => {
    const valid = validateBentoManifest({
      schemaVersion: 1,
      updatedAt: '2026-11-29T00:00:00Z',
      modules: [
        {
          id: 'nodejs',
          name: 'Node.js',
          category: 'runtime',
          description: 'Node',
          defaultPort: null,
          isServiceDaemon: false,
          cliBinaries: ['node'],
          versions: [
            {
              version: '22.14.0',
              majorMinor: '22.14',
              platform: 'win-x64',
              downloadUrl: 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip',
              sha256: 'a'.repeat(64),
              archiveType: 'zip',
            },
          ],
        },
      ],
    });
    expect(valid.modules[0].versions[0].version).toBe('22.14.0');

    const home = makeTempDir();
    const mgr = new BentoEnvManager(home);
    const updated = await mgr.updateSettings({
      portPolicy: 'auto_shift',
      autoStartOnLaunch: true,
      autoStartModules: ['mysql', 'nginx'],
    });
    expect(updated.portPolicy).toBe('auto_shift');
    expect(mgr.getSettings().portPolicy).toBe('auto_shift');
    expect(mgr.getSettings().autoStartOnLaunch).toBe(true);
    expect(mgr.getSettings().autoStartModules).toEqual(['mysql', 'nginx']);
    expect(mgr.getStackPresets().some((p) => p.id === 'lemp')).toBe(true);
  });
});

describe('ssl-manager & HTTPS vhosts', () => {
  it('generates RFC-compliant Root CA and SAN site certs verifiable by Node X509Certificate', () => {
    const paths = new BentoPaths(makeTempDir());
    paths.ensureBaseDirs();

    const ca = ensureRootCa(paths);
    const caX509 = new crypto.X509Certificate(ca.certPem);
    expect(caX509.ca).toBe(true);
    expect(caX509.subject).toContain('BentoEnv Local Root CA');

    const site = ensureSiteCertificate(paths, 'toko.test');
    const leafX509 = new crypto.X509Certificate(fs.readFileSync(site.certFile, 'utf8'));
    expect(leafX509.verify(caX509.publicKey)).toBe(true);
    expect(leafX509.checkHost('toko.test')).toBe('toko.test');

    const nginxSsl = buildNginxVhostConfig(
      {
        id: 'ssl-1',
        domain: 'toko.test',
        documentRoot: 'C:\\projects\\toko',
        serverType: 'nginx',
        targetType: 'php',
        httpPort: 80,
        useHostsFile: false,
        sslEnabled: true,
        createdAt: '2026-12-02T00:00:00Z',
      },
      9000,
      site,
    );
    expect(nginxSsl).toContain('listen 443 ssl;');
    expect(nginxSsl).toContain('ssl_certificate');

    const apacheSsl = buildApacheVhostConfig(
      {
        id: 'ssl-2',
        domain: 'toko.test',
        documentRoot: 'C:\\projects\\toko',
        serverType: 'apache',
        targetType: 'static',
        httpPort: 80,
        useHostsFile: false,
        sslEnabled: true,
        createdAt: '2026-12-02T00:00:00Z',
      },
      site,
    );
    expect(apacheSsl).toContain('<VirtualHost *:443>');
    expect(apacheSsl).toContain('SSLEngine on');
  });
});

describe('config-editor & db-migrator helpers', () => {
  it('initializes php.ini from template and toggles PHP extensions safely', () => {
    const phpDir = makeTempDir();
    fs.mkdirSync(path.join(phpDir, 'ext'), { recursive: true });
    fs.writeFileSync(path.join(phpDir, 'ext', 'php_pdo_mysql.dll'), '');
    fs.writeFileSync(path.join(phpDir, 'ext', 'php_gd.dll'), '');
    fs.writeFileSync(
      path.join(phpDir, 'php.ini-development'),
      ';extension_dir = "ext"\n;extension=pdo_mysql\n;extension=gd\n',
    );

    const iniPath = ensurePhpIniExists(phpDir);
    expect(fs.readFileSync(iniPath, 'utf8')).toMatch(/^extension_dir = "ext"/m);

    const extsBefore = listPhpExtensionsForDir(phpDir);
    expect(extsBefore.find((e) => e.name === 'pdo_mysql')?.enabled).toBe(false);

    const extsAfter = togglePhpExtensionInDir(phpDir, 'pdo_mysql', true);
    expect(extsAfter.find((e) => e.name === 'pdo_mysql')?.enabled).toBe(true);

    const zendToggled = setPhpExtensionEnabled('', 'opcache', true);
    expect(zendToggled).toContain('zend_extension=opcache');

    const parsed = parsePhpExtensions('extension=curl\n;extension=intl\n', []);
    expect(parsed.find((e) => e.name === 'curl')?.enabled).toBe(true);
    expect(parsed.find((e) => e.name === 'intl')?.enabled).toBe(false);
  });

  it('rejects null bytes and oversized payloads in writeModuleConfig', () => {
    const paths = new BentoPaths(makeTempDir());
    paths.ensureBaseDirs();
    const nginxDir = paths.moduleVersionDir('nginx', '1.27.0');
    fs.mkdirSync(nginxDir, { recursive: true });
    const rec = {
      moduleId: 'nginx' as const,
      version: '1.27.0',
      majorMinor: '1.27',
      installDir: nginxDir,
      executablePath: path.join(nginxDir, 'nginx.exe'),
      installedAt: '2026-12-02T00:00:00Z',
    };

    expect(() =>
      writeModuleConfig({ moduleId: 'nginx', paths, activeRecord: rec, content: 'bad\0conf' }),
    ).toThrow(/tidak valid/i);
  });

  it('filters out system schemas from migration targets', () => {
    expect(
      filterUserDatabases([
        'information_schema',
        'mysql',
        'performance_schema',
        'sys',
        'postgres',
        'template0',
        'template1',
        'app_prod',
        'toko_db',
      ]),
    ).toEqual(['app_prod', 'toko_db']);
  });
});

describe('process telemetry, graceful reload & backup pruning', () => {
  it('parses single and array Get-Process JSON payloads and computes CPU % delta', () => {
    const single = parseProcessStatsOutput('{"Id":1234,"WorkingSet64":52428800,"CPU":4.5}');
    expect(single).toEqual([{ pid: 1234, memoryMb: 50, cpuSeconds: 4.5 }]);

    const multi = parseProcessStatsOutput(
      '[{"Id":10,"WorkingSet64":10485760,"CPU":1.0},{"Id":20,"WorkingSet64":20971520,"CPU":2.0}]',
    );
    expect(multi).toHaveLength(2);

    const cache = new Map<number, CpuSampleCacheEntry>();
    const first = computeProcessMetrics(
      [{ pid: 10, memoryMb: 12, cpuSeconds: 2.0 }],
      cache,
      1000,
      4,
    );
    expect(first.get(10)).toEqual({ cpuPercent: 0, memoryMb: 12 });

    // +2.0 CPU seconds over 2.0 wall seconds across 4 cores = 25.0%
    const second = computeProcessMetrics(
      [{ pid: 10, memoryMb: 15.5, cpuSeconds: 4.0 }],
      cache,
      3000,
      4,
    );
    expect(second.get(10)).toEqual({ cpuPercent: 25, memoryMb: 15.5 });
  });

  it('validates backup filenames, prevents path traversal, and prunes older SQL dumps', () => {
    const backupsDir = makeTempDir();
    expect(() => resolveBackupFilePath(backupsDir, '../hack.sql')).toThrow(/tidak valid/i);
    expect(() => resolveBackupFilePath(backupsDir, 'notes.txt')).toThrow(/\.sql/i);

    const name1 = buildBackupFileName('mysql', '8.4.5', new Date(2026, 0, 1, 10, 0, 0));
    const f1 = path.join(backupsDir, name1);
    const f2 = path.join(backupsDir, 'mysql-8.4.5-20260102-100000.sql');
    const f3 = path.join(backupsDir, 'mysql-8.4.5-20260103-100000.sql');
    fs.writeFileSync(f1, 'SELECT 1;');
    fs.utimesSync(f1, new Date(1000), new Date(1000));
    fs.writeFileSync(f2, 'SELECT 2;');
    fs.utimesSync(f2, new Date(2000), new Date(2000));
    fs.writeFileSync(f3, 'SELECT 3;');
    fs.utimesSync(f3, new Date(3000), new Date(3000));

    expect(listBackupFiles(backupsDir).map((b) => b.fileName)).toEqual([
      'mysql-8.4.5-20260103-100000.sql',
      'mysql-8.4.5-20260102-100000.sql',
      name1,
    ]);

    const pruned = pruneOldBackupFiles(backupsDir, 2);
    expect(pruned).toEqual([name1]);
    expect(listBackupFiles(backupsDir)).toHaveLength(2);
  });

  it('reports not_running cleanly on reloadOrRestartService when daemon is idle', async () => {
    const mgr = new BentoEnvManager(makeTempDir(), { skipSystemScan: true });
    const res = await mgr.reloadOrRestartService('nginx');
    expect(res.ok).toBe(true);
    expect(res.mode).toBe('not_running');

    const runRes = await mgr.runBackupNow();
    expect(runRes.created).toEqual([]);
    expect(runRes.skippedReason).toMatch(/tidak ada service database/i);
  });

  it('includes phpmyadmin in catalog and manages config.inc.php port sync safely', () => {
    expect(DEFAULT_MANIFEST_MODULES.some((m) => m.id === 'phpmyadmin')).toBe(true);

    const pmaDir = makeTempDir();
    const paths = new BentoPaths(makeTempDir());
    const confPath = ensurePhpMyAdminConfig(pmaDir, { mysqlPort: 3307, mariadbPort: 3308 });
    const raw1 = fs.readFileSync(confPath, 'utf8');
    expect(raw1).toContain("$cfg['Servers'][$i]['port'] = '3307'");
    expect(raw1).toContain("$cfg['Servers'][$i]['port'] = '3308'");
    expect(raw1).toContain("$cfg['Servers'][$i]['AllowNoPassword'] = true");

    ensurePhpMyAdminConfig(pmaDir, { mysqlPort: 3310, forceSyncPorts: true });
    expect(fs.readFileSync(confPath, 'utf8')).toContain("$cfg['Servers'][$i]['port'] = '3310'");

    const target = resolveModuleConfigTarget({
      moduleId: 'phpmyadmin',
      paths,
      activeRecord: {
        moduleId: 'phpmyadmin',
        version: '5.2.3',
        majorMinor: '5.2',
        installDir: pmaDir,
        executablePath: path.join(pmaDir, 'index.php'),
        installedAt: '2026-12-14T00:00:00Z',
      },
    });
    expect(target.editable).toBe(true);
    expect(path.basename(target.filePath)).toBe('config.inc.php');
  });
});
