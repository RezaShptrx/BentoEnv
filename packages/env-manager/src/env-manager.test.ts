import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateBentoManifest } from './catalog.js';
import { buildMysqlIniConfig, buildPostgresConfSnippet, getMysqlIniPath } from './db-bootstrapper.js';
import {
  assertAllowedDownloadUrl,
  hasUnsafeArchivePath,
  resolveExtractedSourceRoot,
  verifyFileSha256,
} from './downloader.js';
import { BentoEnvManager } from './env-manager.js';
import { computeUpdatedUserPath, writeCommandShims } from './path-manager.js';
import { parsePortConflictJson } from './port-manager.js';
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
    const updated = await mgr.updateSettings({ portPolicy: 'auto_shift' });
    expect(updated.portPolicy).toBe('auto_shift');
    expect(mgr.getSettings().portPolicy).toBe('auto_shift');
  });
});
