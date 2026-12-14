import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type EnvCatalogResponse, type EnvStatusResponse } from '../api.js';
import { App } from '../App.js';
import { EnvironmentManager } from '../components/EnvironmentManager.js';
import { RedisWorkspace } from '../components/RedisWorkspace.js';
import { compileBlocksToSql } from '../components/SqlBlockBuilder.js';
import { CreateTablePage } from '../components/TableBuilder.js';
import type { DesktopUpdateInfo } from '../components/env/types.js';

function createSampleStatus(): EnvStatusResponse {
  return {
    homeDir: 'C:\\Users\\Dev\\.bentoenv',
    activeBinDir: 'C:\\Users\\Dev\\.bentoenv\\bin\\active',
    settings: {
      manifestUrl: '',
      portPolicy: 'confirm_takeover',
      pathPriorityEnabled: false,
      minimizeToTray: true,
      customPorts: {},
      autoStartOnLaunch: false,
      autoStartModules: [],
    },
    services: [
      {
        moduleId: 'mysql',
        name: 'MySQL',
        category: 'database',
        isServiceDaemon: true,
        defaultPort: 3306,
        activeVersion: '8.4.5',
        installedVersions: [
          {
            moduleId: 'mysql',
            version: '8.4.5',
            majorMinor: '8.4',
            installDir: 'C:\\Users\\Dev\\.bentoenv\\bin\\mysql\\8.4.5',
            executablePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\mysql\\8.4.5\\bin\\mysqld.exe',
            installedAt: '2026-12-01T00:00:00Z',
          },
        ],
        running: false,
        pid: null,
        port: null,
        portMode: 'idle',
        executablePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\mysql\\8.4.5\\bin\\mysqld.exe',
        dataDir: null,
        lastError: null,
      },
      {
        moduleId: 'redis',
        name: 'Redis',
        category: 'cache',
        isServiceDaemon: true,
        defaultPort: 6379,
        activeVersion: null,
        installedVersions: [],
        running: false,
        pid: null,
        port: null,
        portMode: 'idle',
        executablePath: null,
        dataDir: null,
        lastError: null,
      },
      {
        moduleId: 'php',
        name: 'PHP (FastCGI)',
        category: 'runtime',
        isServiceDaemon: true,
        defaultPort: 9000,
        activeVersion: '8.4.2',
        installedVersions: [
          {
            moduleId: 'php',
            version: '8.4.2',
            majorMinor: '8.4',
            installDir: 'C:\\Users\\Dev\\.bentoenv\\bin\\php\\8.4.2',
            executablePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\php\\8.4.2\\php-cgi.exe',
            installedAt: '2026-12-01T00:00:00Z',
          },
        ],
        running: false,
        pid: null,
        port: null,
        portMode: 'idle',
        executablePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\php\\8.4.2\\php-cgi.exe',
        dataDir: null,
        lastError: null,
      },
    ],
    downloads: [],
    sites: [
      {
        id: 'site-1',
        domain: 'toko.test',
        documentRoot: 'C:\\projects\\toko',
        serverType: 'nginx',
        targetType: 'php',
        httpPort: 80,
        useHostsFile: true,
        sslEnabled: true,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    sslStatus: {
      exists: true,
      trustedInWindows: false,
      caCertPath: 'C:\\Users\\Dev\\.bentoenv\\certs\\bentoenv-root-ca.crt',
      subject: 'CN=BentoEnv Local Root CA',
    },
    stackPresets: [
      {
        id: 'lemp',
        name: 'LEMP Stack',
        description: 'Nginx + PHP FastCGI + MySQL',
        modules: ['mysql', 'php', 'nginx'],
      },
    ],
  };
}

function createSampleCatalog(): EnvCatalogResponse {
  return {
    manifest: {
      schemaVersion: 1,
      updatedAt: '2026-12-02T00:00:00Z',
      modules: [
        {
          id: 'mysql',
          name: 'MySQL',
          category: 'database',
          description: 'Database relasional populer.',
          defaultPort: 3306,
          isServiceDaemon: true,
          cliBinaries: ['mysql'],
          versions: [
            {
              version: '8.4.5',
              majorMinor: '8.4',
              platform: 'win-x64',
              downloadUrl: 'https://cdn.mysql.com/mysql-8.4.5.zip',
              sizeBytes: 1000,
              archiveType: 'zip',
            },
          ],
        },
        {
          id: 'redis',
          name: 'Redis',
          category: 'cache',
          description: 'Cache in-memory.',
          defaultPort: 6379,
          isServiceDaemon: true,
          cliBinaries: ['redis-cli'],
          versions: [
            {
              version: '7.4.0',
              majorMinor: '7.4',
              platform: 'win-x64',
              downloadUrl: 'https://github.com/redis-windows/redis-windows/releases/download/7.4.0/redis.zip',
              sizeBytes: 5000,
              archiveType: 'zip',
            },
          ],
        },
        {
          id: 'php',
          name: 'PHP (FastCGI)',
          category: 'runtime',
          description: 'Runtime PHP.',
          defaultPort: 9000,
          isServiceDaemon: true,
          cliBinaries: ['php'],
          versions: [],
        },
      ],
    },
    installed: createSampleStatus().services.flatMap((s) => s.installedVersions),
    activeVersions: { mysql: '8.4.5', php: '8.4.2' },
  };
}

describe('BentoEnv Frontend', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    delete window.bentoDesktop;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders ConnectionPage in browser mode and EnvironmentManager when ?mode=env', async () => {
    vi.spyOn(api, 'listConnections').mockResolvedValue({ connections: [] });
    vi.spyOn(api, 'getEnvStatus').mockResolvedValue(createSampleStatus());
    vi.spyOn(api, 'getEnvCatalog').mockResolvedValue(createSampleCatalog());

    render(<App />);
    expect(await screen.findByText(/Buat Koneksi Baru/i)).toBeTruthy();

    cleanup();
    window.history.replaceState({}, '', '/?mode=env');
    render(<App />);
    expect(await screen.findByText(/Ringkasan Stack & Layanan Lokal/i)).toBeTruthy();
    expect(screen.getByText(/LEMP Stack/i)).toBeTruthy();
  });

  it('switches to smart default sub-tab, runs stack preset, manages SSL sites, and toggles PHP extensions', async () => {
    const status = createSampleStatus();
    vi.spyOn(api, 'getEnvStatus').mockResolvedValue(status);
    vi.spyOn(api, 'getEnvCatalog').mockResolvedValue(createSampleCatalog());
    const stackSpy = vi.spyOn(api, 'startEnvStack').mockResolvedValue({
      started: ['mysql', 'php'],
      skipped: [{ moduleId: 'nginx', reason: 'Belum terpasang' }],
      conflicts: [],
      failed: [],
    });
    const trustSpy = vi.spyOn(api, 'trustEnvRootCa').mockResolvedValue({
      sslStatus: { ...status.sslStatus!, trustedInWindows: true },
    });
    vi.spyOn(api, 'getEnvModuleConfig').mockResolvedValue({
      config: {
        moduleId: 'php',
        filePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\php\\8.4.2\\php.ini',
        fileName: 'php.ini',
        content: ';extension=pdo_mysql\nextension=curl\n',
        editable: true,
      },
    });
    vi.spyOn(api, 'getEnvPhpExtensions').mockResolvedValue({
      extensions: [
        { name: 'curl', dllName: 'php_curl.dll', enabled: true, isZend: false },
        { name: 'pdo_mysql', dllName: 'php_pdo_mysql.dll', enabled: false, isZend: false },
      ],
    });
    const extSpy = vi.spyOn(api, 'toggleEnvPhpExtension').mockResolvedValue({
      extensions: [
        { name: 'curl', dllName: 'php_curl.dll', enabled: true, isZend: false },
        { name: 'pdo_mysql', dllName: 'php_pdo_mysql.dll', enabled: true, isZend: false },
      ],
    });

    render(<EnvironmentManager theme="dark" onToggleTheme={() => {}} />);

    // Overview KPI + Preset Stack click
    expect(await screen.findByText(/LEMP Stack/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Start Stack/i }));
    await waitFor(() => expect(stackSpy).toHaveBeenCalledWith(['mysql', 'php', 'nginx']));

    // Smart sub-tab: MySQL has installed version -> opens Service tab
    fireEvent.click(screen.getAllByRole('button', { name: /MySQL/i })[0]);
    expect(await screen.findByLabelText(/Versi Aktif/i)).toBeTruthy();

    // Smart sub-tab: Redis has no installed version -> opens Versi tab
    fireEvent.click(screen.getAllByRole('button', { name: /Redis/i })[0]);
    expect(await screen.findByText('7.4.0')).toBeTruthy();

    // Sites & Local Root CA panel
    fireEvent.click(screen.getByRole('button', { name: /Host \/ Sites/i }));
    expect(await screen.findByText('toko.test')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Pasang Root CA ke Windows/i }));
    await waitFor(() => expect(trustSpy).toHaveBeenCalledTimes(1));

    // PHP Config Editor & Extension Toggle
    fireEvent.click(screen.getAllByRole('button', { name: /PHP \(FastCGI\)/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Konfigurasi & Port/i }));
    const pdoCheckbox = await screen.findByLabelText(/pdo_mysql/i);
    fireEvent.click(pdoCheckbox);
    await waitFor(() => expect(extSpy).toHaveBeenCalledWith('pdo_mysql', true));

    // Port Conflict Modal trigger on MySQL start
    const conflictSpy = vi.spyOn(api, 'startEnvService').mockResolvedValue({
      ok: false,
      requiresResolution: true,
      conflict: {
        port: 3306,
        pid: 4242,
        processName: 'mysqld',
        windowsServiceName: 'MySQL80',
        requiresElevation: true,
      },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /MySQL/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Start Service/i }));
    expect(await screen.findByText(/Port :3306 Sedang Dipakai/i)).toBeTruthy();
    expect(conflictSpy).toHaveBeenCalledWith('mysql', { resolution: undefined });

    // Settings Auto-Start toggle + Auto-Backup controls
    const settingsSpy = vi.spyOn(api, 'updateEnvSettings').mockResolvedValue({
      settings: { ...status.settings, autoStartOnLaunch: true },
    });
    vi.spyOn(api, 'listEnvBackups').mockResolvedValue({
      backups: [],
      backupsDir: 'C:\\Users\\Dev\\.bentoenv\\backups',
    });
    fireEvent.click(screen.getByRole('button', { name: /Port, PATH & Auto-Start/i }));
    expect(await screen.findByText(/Auto-Start Service Saat BentoEnv Dibuka/i)).toBeTruthy();
    const toggleButtons = screen.getAllByRole('button', { name: /^Nonaktif$/i });
    fireEvent.click(toggleButtons[1]);
    await waitFor(() => expect(settingsSpy).toHaveBeenCalledWith({ autoStartOnLaunch: true }));
  });

  it('opens startup GitHub update popup, triggers Ctrl+K palette, site desktop tools, and Redis browser', async () => {
    const status = createSampleStatus();
    vi.spyOn(api, 'getEnvStatus').mockResolvedValue(status);
    vi.spyOn(api, 'getEnvCatalog').mockResolvedValue(createSampleCatalog());

    const openExternalSpy = vi.fn().mockResolvedValue(true);
    const openFolderSpy = vi.fn().mockResolvedValue(true);
    const openVsCodeSpy = vi.fn().mockResolvedValue(true);
    const openTerminalSpy = vi.fn().mockResolvedValue(true);

    const startupUpdate: DesktopUpdateInfo = {
      status: 'update-available',
      currentVersion: '0.2.1',
      latestVersion: '0.3.0',
      tagName: 'v0.3.0',
      releaseUrl: 'https://github.com/RezaShptrx/BentoEnv/releases/tag/v0.3.0',
      releaseNotes: '- Fitur v0.3.0 baru',
      checkedAt: '2026-12-14T12:00:00Z',
      isStartupCheck: true,
    };

    window.bentoDesktop = {
      isDesktopApp: true,
      platform: 'win32',
      pickFolder: vi.fn().mockResolvedValue(null),
      openExternal: openExternalSpy,
      quitAndStopAll: vi.fn().mockResolvedValue(undefined),
      getAppVersion: vi.fn().mockResolvedValue('0.2.1'),
      getUpdateStatus: vi.fn().mockResolvedValue(startupUpdate),
      openPathFolder: openFolderSpy,
      openSiteVsCode: openVsCodeSpy,
      openSiteTerminal: openTerminalSpy,
    };

    render(<EnvironmentManager theme="dark" onToggleTheme={() => {}} />);

    // Startup GitHub update pop-up appears automatically
    expect(await screen.findByRole('button', { name: /Buka Halaman GitHub Update/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Buka Halaman GitHub Update/i }));
    expect(openExternalSpy).toHaveBeenCalledWith(startupUpdate.releaseUrl);

    fireEvent.click(screen.getByRole('button', { name: /Nanti Saja/i }));

    // Ctrl+K Command Palette navigates cleanly to Sites
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const paletteInput = await screen.findByLabelText(/Cari perintah atau navigasi cepat/i);
    fireEvent.change(paletteInput, { target: { value: 'Virtual Host' } });
    fireEvent.keyDown(paletteInput, { key: 'Enter' });

    // Sites quick desktop actions call IPC bridges
    expect(await screen.findByText('toko.test')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Buka Folder Proyek'));
    fireEvent.click(screen.getByTitle('Buka di VS Code'));
    fireEvent.click(screen.getByTitle('Buka di Terminal (PATH BentoEnv aktif)'));
    await waitFor(() => {
      expect(openFolderSpy).toHaveBeenCalledWith('C:\\projects\\toko');
      expect(openVsCodeSpy).toHaveBeenCalledWith('C:\\projects\\toko');
      expect(openTerminalSpy).toHaveBeenCalledWith('C:\\projects\\toko');
    });

    cleanup();
    // Refactored modules preserve exports
    expect(
      compileBlocksToSql([
        { id: '1', kind: 'SELECT', columns: '*' },
        { id: '2', kind: 'FROM', table: 'users' },
      ]),
    ).toContain('FROM `users`');

    render(
      <CreateTablePage
        connId="c1"
        database="app_db"
        existingTables={[]}
        onCancel={() => {}}
        onCreated={() => {}}
      />,
    );
    expect(await screen.findByText(/Buat Tabel Baru/i)).toBeTruthy();

    cleanup();
    vi.spyOn(api, 'scanRedisKeys').mockResolvedValue({
      nextCursor: '0',
      keys: [{ key: 'user:1', type: 'string', ttl: 120 }],
    });
    vi.spyOn(api, 'getRedisInfo').mockResolvedValue({
      version: '7.4.0',
      usedMemoryHuman: '1.2M',
      connectedClients: '1',
      dbSize: 1,
    });
    vi.spyOn(api, 'getRedisKey').mockResolvedValue({
      key: 'user:1',
      type: 'string',
      ttl: 120,
      value: 'halo redis',
    });

    render(
      <RedisWorkspace
        connection={{
          id: 'r1',
          name: 'Redis Test',
          engine: 'redis',
          host: '127.0.0.1',
          port: 6379,
          user: '',
          database: '0',
        }}
        theme="dark"
        onToggleTheme={() => {}}
        onDisconnect={() => {}}
      />,
    );
    const keyBtn = await screen.findByText('user:1');
    fireEvent.click(keyBtn);
    expect(await screen.findByDisplayValue('halo redis')).toBeTruthy();
  });

  it('offers Buka di phpMyAdmin option for running MySQL and launches phpMyAdmin service', async () => {
    const status = createSampleStatus();
    status.services[0] = {
      ...status.services[0],
      running: true,
      pid: 9999,
      port: 3306,
      portMode: 'primary',
    };
    status.services.push({
      moduleId: 'phpmyadmin',
      name: 'phpMyAdmin',
      category: 'devtools',
      isServiceDaemon: true,
      defaultPort: 8090,
      activeVersion: '5.2.3',
      installedVersions: [
        {
          moduleId: 'phpmyadmin',
          version: '5.2.3',
          majorMinor: '5.2',
          installDir: 'C:\\Users\\Dev\\.bentoenv\\bin\\phpmyadmin\\5.2.3',
          executablePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\phpmyadmin\\5.2.3\\index.php',
          installedAt: '2026-12-14T00:00:00Z',
        },
      ],
      running: false,
      pid: null,
      port: null,
      portMode: 'idle',
      executablePath: 'C:\\Users\\Dev\\.bentoenv\\bin\\phpmyadmin\\5.2.3\\index.php',
      dataDir: null,
      lastError: null,
    });

    const cat = createSampleCatalog();
    cat.manifest.modules.push({
      id: 'phpmyadmin',
      name: 'phpMyAdmin',
      category: 'devtools',
      description: 'phpMyAdmin klasik',
      defaultPort: 8090,
      isServiceDaemon: true,
      cliBinaries: [],
      versions: [],
    });

    vi.spyOn(api, 'getEnvStatus').mockResolvedValue(status);
    vi.spyOn(api, 'getEnvCatalog').mockResolvedValue(cat);
    const startSpy = vi.spyOn(api, 'startEnvService').mockResolvedValue({
      ok: true,
      status: { ...status.services[status.services.length - 1], running: true, port: 8090 },
    });
    const openExternalSpy = vi.fn().mockResolvedValue(true);
    window.bentoDesktop = {
      isDesktopApp: true,
      platform: 'win32',
      pickFolder: vi.fn().mockResolvedValue(null),
      openExternal: openExternalSpy,
      quitAndStopAll: vi.fn().mockResolvedValue(undefined),
    };

    render(<EnvironmentManager theme="dark" onToggleTheme={() => {}} />);
    const mysqlBtns = await screen.findAllByRole('button', { name: /MySQL/i });
    fireEvent.click(mysqlBtns[0]);
    const pmaBtn = await screen.findByRole('button', { name: /Buka di phpMyAdmin/i });
    expect(screen.getByRole('button', { name: /Buka DB di Browser/i })).toBeTruthy();

    fireEvent.click(pmaBtn);
    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith('phpmyadmin');
      expect(openExternalSpy).toHaveBeenCalledWith('http://127.0.0.1:8090');
    });
  });
});
