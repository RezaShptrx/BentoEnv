import { BentoEnvManager } from '@simpledb/env-manager';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerApp } from './app.js';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) {
    try {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch {
      // Ignore Windows handle release lag in tmp cleanup
    }
  }
});

describe('BentoEnv /api/env routes', () => {
  it('returns status, catalog, persists settings, and manages virtual host sites safely', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bentoenv-api-test-'));
    dirs.push(tmpDir);

    const app = createServerApp({
      dataDir: path.join(tmpDir, 'db'),
      envManager: new BentoEnvManager(path.join(tmpDir, 'env'), { skipSystemScan: true }),
    });

    const stRes = await app.request('/api/env/status');
    expect(stRes.status).toBe(200);
    const stJson = (await stRes.json()) as {
      services: Array<{ moduleId: string }>;
      homeDir: string;
      stackPresets: unknown[];
      sslStatus: { caCertPath: string };
    };
    expect(stJson.services.length).toBe(10);
    expect(stJson.services.some((s) => s.moduleId === 'phpmyadmin')).toBe(false);
    expect(stJson.homeDir).toBe(path.join(tmpDir, 'env'));
    expect(stJson.stackPresets.length).toBeGreaterThanOrEqual(3);
    expect(stJson.sslStatus.caCertPath).toContain('bentoenv-root-ca.crt');

    const patchRes = await app.request('/api/env/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portPolicy: 'auto_shift' }),
    });
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as { settings: { portPolicy: string } };
    expect(patchJson.settings.portPolicy).toBe('auto_shift');

    const siteRes = await app.request('/api/env/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'proyek.test',
        documentRoot: tmpDir,
        serverType: 'nginx',
        targetType: 'php',
        httpPort: 80,
        useHostsFile: false,
        sslEnabled: false,
      }),
    });
    expect(siteRes.status).toBe(201);
    const siteJson = (await siteRes.json()) as { site: { id: string; domain: string } };
    expect(siteJson.site.domain).toBe('proyek.test');

    const badDomainRes = await app.request('/api/env/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'bad domain; rm -rf /',
        documentRoot: tmpDir,
        serverType: 'nginx',
        targetType: 'php',
        httpPort: 80,
        useHostsFile: false,
        sslEnabled: false,
      }),
    });
    expect(badDomainRes.status).toBe(400);

    const sslToggleRes = await app.request(`/api/env/sites/${siteJson.site.id}/ssl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    expect(sslToggleRes.status).toBe(200);
    const sslJson = (await sslToggleRes.json()) as {
      site: { sslEnabled: boolean };
      sslStatus: { exists: boolean };
    };
    expect(sslJson.site.sslEnabled).toBe(true);
    expect(sslJson.sslStatus.exists).toBe(true);

    const stackRes = await app.request('/api/env/stack/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modules: ['mysql', 'redis'] }),
    });
    expect(stackRes.status).toBe(200);
    const stackJson = (await stackRes.json()) as { skipped: Array<{ moduleId: string }> };
    expect(stackJson.skipped.map((s) => s.moduleId)).toEqual(['mysql', 'redis']);

    const badEngineRes = await app.request('/api/env/db/databases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine: 'sqlite', version: '1.0' }),
    });
    expect(badEngineRes.status).toBe(400);

    const delSiteRes = await app.request(`/api/env/sites/${siteJson.site.id}`, {
      method: 'DELETE',
    });
    expect(delSiteRes.status).toBe(200);

    const reloadIdle = await app.request('/api/env/services/nginx/reload', { method: 'POST' });
    expect(reloadIdle.status).toBe(200);
    expect(((await reloadIdle.json()) as { mode: string }).mode).toBe('not_running');

    const backupsRes = await app.request('/api/env/backups');
    expect(backupsRes.status).toBe(200);
    const runBackupRes = await app.request('/api/env/backups/run', { method: 'POST' });
    expect(runBackupRes.status).toBe(200);
    expect(((await runBackupRes.json()) as { created: unknown[] }).created).toEqual([]);

    const badBackupDel = await app.request('/api/env/backups/..%2Fsecret.sql', {
      method: 'DELETE',
    });
    expect(badBackupDel.status).toBe(400);

    const pmaOpenErr = await app.request('/api/env/db/phpmyadmin/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine: 'mysql', dbPort: 3306 }),
    });
    expect(pmaOpenErr.status).toBe(400);
    const pmaErrJson = (await pmaOpenErr.json()) as { error: { code: string } };
    expect(pmaErrJson.error.code).toBe('ENV_PHPMYADMIN_OPEN_ERROR');
  });
});
