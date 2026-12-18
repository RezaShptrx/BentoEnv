import fs from 'node:fs';
import type {
  BentoEnvManager,
  BentoSettings,
  DbMigrationRequest,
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
  'redis',
  'mailpit',
  'nodejs',
  'php',
  'composer',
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
    const [services, sslStatus] = await Promise.all([
      envManager.listServiceStatuses(),
      envManager.getSslStatus(),
    ]);
    return c.json({
      homeDir: envManager.paths.homeDir,
      activeBinDir: envManager.paths.activeBinDir,
      settings: envManager.getSettings(),
      services,
      downloads: envManager.getDownloadJobs(),
      sites: envManager.listSites(),
      sslStatus,
      stackPresets: envManager.getStackPresets(),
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

  app.post('/api/env/services/:id/reload', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const outcome = await envManager.reloadOrRestartService(moduleId);
      return c.json(outcome);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_SERVICE_RELOAD_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa log service terkait dan validitas file konfigurasi.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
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

  app.post('/api/env/sites/:id/ssl', async (c) => {
    try {
      const { enabled } = (await c.req.json()) as { enabled: boolean };
      const site = await envManager.toggleSiteSsl(c.req.param('id'), Boolean(enabled));
      const sslStatus = await envManager.getSslStatus();
      return c.json({ site, sslStatus });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_SSL_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan site valid.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.get('/api/env/ssl/status', async (c) => {
    return c.json({ sslStatus: await envManager.getSslStatus() });
  });

  app.post('/api/env/ssl/trust-ca', async (c) => {
    try {
      const sslStatus = await envManager.trustRootCa();
      return c.json({ sslStatus });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_CA_TRUST_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa izin penyimpanan sertifikat Windows CurrentUser.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.get('/api/env/modules/:id/config', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const config = await envManager.getModuleConfig(moduleId);
      return c.json({ config });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_CONFIG_READ_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan modul sudah terpasang.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.put('/api/env/modules/:id/config', async (c) => {
    try {
      const moduleId = assertModuleId(c.req.param('id'));
      const { content } = (await c.req.json()) as { content: string };
      const config = await envManager.saveModuleConfig(moduleId, content);
      return c.json({ config });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_CONFIG_WRITE_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa format file konfigurasi.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.get('/api/env/php/extensions', async (c) => {
    try {
      const extensions = await envManager.listPhpExtensions();
      return c.json({ extensions });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_PHP_EXT_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan PHP sudah terpasang.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/php/extensions', async (c) => {
    try {
      const { name, enabled } = (await c.req.json()) as { name: string; enabled: boolean };
      const extensions = await envManager.setPhpExtension(name, Boolean(enabled));
      return c.json({ extensions });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_PHP_EXT_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan nama ekstensi valid dan PHP sudah terpasang.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/stack/start', async (c) => {
    try {
      const { modules, resolution } = (await c.req.json()) as {
        modules: StackModuleId[];
        resolution?: 'takeover' | 'shift';
      };
      const validModules = Array.isArray(modules) ? modules.map((m) => assertModuleId(m)) : [];
      const outcome = await envManager.startStack(validModules, resolution);
      return c.json(outcome);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_STACK_START_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa daftar modul stack yang dipilih.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/db/databases', async (c) => {
    try {
      const { engine, version } = (await c.req.json()) as {
        engine: 'mysql' | 'mariadb' | 'postgres';
        version: string;
      };
      if (!['mysql', 'mariadb', 'postgres'].includes(engine)) {
        throw new Error(`Engine tidak mendukung migrasi: ${String(engine)}`);
      }
      const databases = await envManager.listDatabasesForVersion(engine, version);
      return c.json({ databases });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_DB_LIST_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan versi database sumber terpasang dan dapat dijalankan.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/db/migrate', async (c) => {
    try {
      const body = (await c.req.json()) as DbMigrationRequest;
      if (!['mysql', 'mariadb', 'postgres'].includes(body.engine)) {
        throw new Error(`Engine tidak mendukung migrasi: ${String(body.engine)}`);
      }
      const result = await envManager.migrateDatabasesBetweenVersions(body);
      return c.json(result);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_DB_MIGRATE_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Periksa log masing-masing versi database.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.get('/api/env/backups', (c) => {
    return c.json({
      backups: envManager.listBackups(),
      backupsDir: envManager.paths.backupsDir,
    });
  });

  app.post('/api/env/backups/run', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as {
        engines?: Array<'mysql' | 'mariadb' | 'postgres'>;
      };
      const result = await envManager.runBackupNow(body.engines);
      return c.json(result);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_BACKUP_RUN_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan service database aktif sebelum menjalankan backup.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.get('/api/env/backups/:fileName/download', (c) => {
    try {
      const fileName = c.req.param('fileName');
      const fullPath = envManager.getBackupFilePath(fileName);
      const sql = fs.readFileSync(fullPath);
      return new Response(sql, {
        headers: {
          'Content-Type': 'application/sql; charset=utf-8',
          'Content-Disposition': `attachment; filename="${fileName.replace(/["\r\n]/g, '')}"`,
        },
      });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_BACKUP_DOWNLOAD_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan file backup masih tersedia.',
            rawMessage: String(err),
          },
        },
        404,
      );
    }
  });

  app.delete('/api/env/backups/:fileName', (c) => {
    try {
      const fileName = c.req.param('fileName');
      envManager.deleteBackup(fileName);
      return c.json({ ok: true });
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_BACKUP_DELETE_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion: 'Pastikan nama file backup valid.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });

  app.post('/api/env/db/phpmyadmin/open', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as {
        engine?: 'mysql' | 'mariadb';
        dbPort?: number;
      };
      const result = await envManager.openPhpMyAdminForDb(body);
      return c.json(result);
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'ENV_PHPMYADMIN_OPEN_ERROR',
            message: err instanceof Error ? err.message : String(err),
            suggestion:
              'Pastikan PHP (FastCGI) dan Nginx atau Apache sedang berjalan sebelum membuka phpMyAdmin.',
            rawMessage: String(err),
          },
        },
        400,
      );
    }
  });
}
