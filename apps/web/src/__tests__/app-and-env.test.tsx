import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type EnvCatalogResponse, type EnvStatusResponse } from '../api.js';
import { App } from '../App.js';
import { EnvironmentManager } from '../components/EnvironmentManager.js';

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

    // Settings Auto-Start toggle
    const settingsSpy = vi.spyOn(api, 'updateEnvSettings').mockResolvedValue({
      settings: { ...status.settings, autoStartOnLaunch: true },
    });
    fireEvent.click(screen.getByRole('button', { name: /Port, PATH & Auto-Start/i }));
    expect(await screen.findByText(/Auto-Start Service Saat BentoEnv Dibuka/i)).toBeTruthy();
    const toggleButtons = screen.getAllByRole('button', { name: /^Nonaktif$/i });
    fireEvent.click(toggleButtons[toggleButtons.length - 1]);
    await waitFor(() => expect(settingsSpy).toHaveBeenCalledWith({ autoStartOnLaunch: true }));
  });
});
