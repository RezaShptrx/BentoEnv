import type {
  BentoEnvManager,
  BentoSettings,
  StackModuleId,
  StartServiceOptions,
  VHostSiteConfig,
} from '@simpledb/env-manager';
import type { Hono } from 'hono';
import type { ConnectionManager } from './connection-manager.js';

const ALLOWED_MODULES = new Set<StackModuleId>([
  'mysql',
  'mariadb',
  'postgres',
  'nodejs',
  'php',
  'nginx',
  'apache',
]);

function assertModuleId(raw: string): StackModuleId {
  if (!ALLOWED_MODULES.has(raw as StackModuleId)) {
    throw new Error(`Modul BentoEnv "${raw}" tidak valid.`);
  }
  return raw as StackModuleId;
}

export function registerEnvRoutes(
  app: Hono,
  envManager: BentoEnvManager,
  connectionManager: ConnectionManager,
): void {
  app.get('/api/env/status', async (c) => {
    const services = await envManager.listServiceStatuses();
    return c.json({
      homeDir: envManager.paths.homeDir,
      activeBinDir: envManager.paths.activeBinDir,
      settings: envManager.getSettings(),
      services,
      downloads: envManager.getDownloadJobs(),
      sites: envManager.listSites(),
    });
  });

  app.get('/api/env/catalog', async (c) => {
    try {
      const refresh = c.req.query('refresh') === '1';
      const catalog = await envManager.getCatalog(refresh);
      return c.json(catalog);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_CATALOG_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa koneksi internet atau URL manifest BentoEnv.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.patch('/api/env/settings', async (c) => {
    try {
      const patch = (await c.req.json()) as Partial<BentoSettings>;
      const settings = await envManager.updateSettings(patch);
      return c.json({ settings });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_SETTINGS_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan format pengaturan valid.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/modules/:id/register', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const { version, installDir } = (await c.req.json()) as {
        version: string;
        installDir: string;
      };
      const installed = await envManager.registerCustomBinary(moduleId, version, installDir);
      return c.json({ installed }, 201);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_REGISTER_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan folder berisi executable modul yang sesuai.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/modules/:id/install', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const { version } = (await c.req.json()) as { version: string };
      const job = await envManager.startInstallFromManifest(moduleId, version);
      return c.json({ job }, 202);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_INSTALL_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Sinkronkan manifest katalog terlebih dahulu.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/modules/:id/activate', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const { version } = (await c.req.json()) as { version: string };
      await envManager.activateModuleVersion(moduleId, version);
      return c.json({ ok: true });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_ACTIVATE_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan versi modul sudah terpasang.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.delete('/api/env/modules/:id/versions/:version', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      await envManager.uninstallModuleVersion(moduleId, c.req.param('version'));
      return c.json({ ok: true });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_UNINSTALL_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Hentikan service terlebih dahulu jika sedang berjalan.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/services/:id/start', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const body = (await c.req.json().catch(() => ({}))) as StartServiceOptions;
      const outcome = await envManager.startService(moduleId, body);
      if (!outcome.ok && outcome.conflict) {
        return c.json(
          { requiresResolution: true, conflict: outcome.conflict },
          409,
        );
      }

      let syncedConnectionId: string | undefined;
      if (outcome.autoConnectProfile) {
        const existing = connectionManager
          .listConnections()
          .find((item) => item.name === outcome.autoConnectProfile!.name);
        const saved = connectionManager.saveConnection({
          id: existing?.id,
          ...outcome.autoConnectProfile,
        });
        syncedConnectionId = saved.id;
      }

      return c.json({ ...outcome, syncedConnectionId });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_START_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa log service atau pastikan binary modul sudah tersedia.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/services/:id/stop', async (c) => {
    const moduleId = assertModuleId(c.req.param('id'));
    await envManager.stopService(moduleId);
    return c.json({ ok: true });
  });

  app.post('/api/env/services/stop-all', async (c) => {
    await envManager.stopAll();
    return c.json({ ok: true });
  });

  app.get('/api/env/services/:id/logs', (c) => {
    const moduleId = assertModuleId(c.req.param('id'));
    const logs = envManager.readServiceLogs(moduleId);
    return c.json({ logs });
  });

  app.get('/api/env/sites', (c) => {
    return c.json({ sites: envManager.listSites() });
  });

  app.post('/api/env/sites', async (c) => {
    try {
      const body = (await c.req.json()) as Omit<VHostSiteConfig, 'id' | 'createdAt'> & {
        id?: string;
      };
      const site = await envManager.saveSite(body);
      return c.json({ site }, 201);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_SITE_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa nama domain (.test) dan direktori proyek.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.delete('/api/env/sites/:id', async (c) => {
    await envManager.deleteSite(c.req.param('id'));
    return c.json({ ok: true });
  });
}
