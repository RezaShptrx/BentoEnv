import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerApp } from './app.js';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('BentoEnv /api/env routes', () => {
  it('returns status, catalog, persists settings, and manages virtual host sites safely', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bentoenv-api-test-'));
    dirs.push(tmpDir);

    const app = createServerApp({
      dataDir: path.join(tmpDir, 'db'),
      envHomeDir: path.join(tmpDir, 'env'),
    });

    const stRes = await app.request('/api/env/status');
    expect(stRes.status).toBe(200);
    const stJson = (await stRes.json()) as { services: unknown[]; homeDir: string };
    expect(stJson.services.length).toBe(7);
    expect(stJson.homeDir).toBe(path.join(tmpDir, 'env'));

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

    const delSiteRes = await app.request(`/api/env/sites/${siteJson.site.id}`, {
      method: 'DELETE',
    });
    expect(delSiteRes.status).toBe(200);
  });
});
