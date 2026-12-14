import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';
import {
  checkForDesktopUpdate,
  downloadVerifiedReleaseAsset,
  type DesktopUpdateCheckResult,
} from './updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverProcess: ChildProcess | null = null;
let serverPort = 3001;
let isQuitting = false;
let trayStartUrl = '';
let latestUpdateInfo: DesktopUpdateCheckResult | null = null;
let verifiedDownloadedUpdatePath: string | null = null;
let updateCheckTimer: NodeJS.Timeout | null = null;

function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(process.resourcesPath, 'build', 'icon.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const image = nativeImage.createFromPath(candidate);
      if (!image.isEmpty()) {
        return image;
      }
    }
  }
  return nativeImage.createFromDataURL(TRAY_PNG_DATA_URL);
}

const TRAY_PNG_DATA_URL =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="7" fill="#0F172A"/>' +
      '<rect x="5" y="6" width="10" height="9" rx="2" fill="#22C55E"/>' +
      '<rect x="17" y="6" width="10" height="9" rx="2" fill="#38BDF8"/>' +
      '<rect x="5" y="17" width="22" height="9" rx="2" fill="#22C55E" opacity="0.85"/>' +
      '</svg>',
  ).toString('base64');

function findFreePort(preferred = 3001): Promise<number> {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      const randomSrv = net.createServer();
      randomSrv.listen(0, '127.0.0.1', () => {
        const addr = randomSrv.address();
        const chosen = typeof addr === 'object' && addr ? addr.port : 33001;
        randomSrv.close(() => resolve(chosen));
      });
    });
    tester.listen(preferred, '127.0.0.1', () => {
      tester.close(() => resolve(preferred));
    });
  });
}

async function waitForServerHealth(port: number): Promise<boolean> {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return true;
    } catch {
      // Belum siap
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function stopAllManagedServices(): Promise<void> {
  try {
    await fetch(`http://127.0.0.1:${serverPort}/api/env/services/stop-all`, {
      method: 'POST',
    });
  } catch {
    // Abaikan jika backend sudah berhenti
  }
}

function resolveBundledPaths(): {
  serverEntry: string;
  staticDir: string;
  manifestFile: string;
} {
  if (app.isPackaged) {
    return {
      serverEntry: path.join(process.resourcesPath, 'server', 'index.cjs'),
      staticDir: path.join(process.resourcesPath, 'web'),
      manifestFile: path.join(process.resourcesPath, 'registry', 'manifest.json'),
    };
  }
  const monorepoRoot = path.resolve(__dirname, '..', '..', '..');
  return {
    serverEntry: path.join(monorepoRoot, 'apps', 'server', 'dist', 'index.js'),
    staticDir: path.join(monorepoRoot, 'apps', 'web', 'dist'),
    manifestFile: path.join(monorepoRoot, 'registry', 'manifest.json'),
  };
}

async function ensureBackendServer(): Promise<string> {
  const devUrl = process.env.BENTO_DEV_URL;
  if (devUrl) {
    return devUrl;
  }

  serverPort = await findFreePort(3001);
  const { serverEntry, staticDir, manifestFile } = resolveBundledPaths();
  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Build server tidak ditemukan di ${serverEntry}. Jalankan "pnpm build" dulu.`);
  }

  const userDataDir = path.join(app.getPath('userData'), 'simpledb-data');
  fs.mkdirSync(userDataDir, { recursive: true });

  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(serverPort),
      SIMPLEDB_DATA_DIR: userDataDir,
      SIMPLEDB_STATIC_DIR: fs.existsSync(staticDir) ? staticDir : '',
      BENTOENV_BUNDLED_MANIFEST: fs.existsSync(manifestFile) ? manifestFile : '',
    },
    stdio: 'pipe',
    windowsHide: true,
  });

  const healthy = await waitForServerHealth(serverPort);
  if (!healthy) {
    throw new Error(`Server backend BentoEnv gagal menyala pada port ${serverPort}.`);
  }
  return `http://127.0.0.1:${serverPort}`;
}

async function createMainWindow(startUrl: string): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    title: 'BentoEnv — Environment & Stack Manager',
    icon: resolveAppIcon(),
    backgroundColor: '#0F172A',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Abaikan URL tidak valid
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  const envUrl = new URL(startUrl);
  envUrl.searchParams.set('mode', 'env');
  await mainWindow.loadURL(envUrl.toString());
}

async function runUpdateCheck(options: { silent?: boolean } = {}): Promise<DesktopUpdateCheckResult> {
  const result = await checkForDesktopUpdate({
    currentVersion: app.getVersion(),
    preferPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  });
  const enriched: DesktopUpdateCheckResult = {
    ...result,
    isStartupCheck: Boolean(options.silent),
  };
  if (enriched.status !== 'error' || !latestUpdateInfo || !options.silent) {
    latestUpdateInfo = enriched;
  }
  refreshTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bento:update-status', latestUpdateInfo);
  }
  if (enriched.status === 'update-available' && enriched.latestVersion) {
    tray?.setToolTip(`BentoEnv — Tersedia v${enriched.latestVersion}`);
    if (options.silent && process.platform === 'win32' && tray) {
      try {
        tray.displayBalloon({
          title: `Update BentoEnv v${enriched.latestVersion} Tersedia`,
          content: 'Klik notifikasi ini untuk membuka halaman rilis GitHub.',
        });
        tray.once('balloon-click', () => {
          void shell.openExternal(enriched.releaseUrl);
        });
      } catch {
        // Abaikan jika balon notifikasi OS tidak tersedia
      }
    }
  }
  return enriched;
}

function buildTrayMenu(startUrl: string): Electron.Menu {
  const updateMenuItem: Electron.MenuItemConstructorOptions =
    latestUpdateInfo?.status === 'update-available' && latestUpdateInfo.latestVersion
      ? {
          label: `Update Tersedia (v${latestUpdateInfo.latestVersion})`,
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.focus();
              mainWindow.webContents.send('bento:update-status', latestUpdateInfo);
            }
          },
        }
      : {
          label: 'Cek Update Aplikasi',
          click: () => {
            void runUpdateCheck({ silent: false }).then(() => {
              if (mainWindow) {
                mainWindow.show();
                mainWindow.focus();
              }
            });
          },
        };

  return Menu.buildFromTemplate([
    {
      label: 'Buka Environment Manager',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Buka Database Client (Browser)',
      click: () => {
        void shell.openExternal(startUrl);
      },
    },
    updateMenuItem,
    {
      label: 'Hentikan Semua Service',
      click: () => {
        void stopAllManagedServices();
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar & Hentikan Semua Service',
      click: () => {
        isQuitting = true;
        void stopAllManagedServices().finally(() => {
          serverProcess?.kill();
          app.quit();
        });
      },
    },
  ]);
}

function refreshTrayMenu(): void {
  if (!tray || !trayStartUrl) return;
  tray.setContextMenu(buildTrayMenu(trayStartUrl));
}

function createSystemTray(startUrl: string): void {
  trayStartUrl = startUrl;
  const icon = resolveAppIcon();
  tray = new Tray(icon);
  tray.setToolTip(`BentoEnv v${app.getVersion()} — Environment & Stack Manager`);
  refreshTrayMenu();
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

function isSafeExistingDirectory(dirPath: string): string | null {
  if (typeof dirPath !== 'string' || !dirPath.trim()) return null;
  const resolved = path.resolve(dirPath.trim());
  if (/[&|<>^"`!\0]/.test(resolved)) return null;
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      return resolved;
    }
  } catch {
    return null;
  }
  return null;
}

function getBentoActiveBinDir(): string {
  const homeDir = process.env.BENTOENV_HOME || path.join(os.homedir(), '.bentoenv');
  return path.join(path.resolve(homeDir), 'bin', 'active');
}

function registerIpcHandlers(): void {
  ipcMain.handle('bento:get-app-version', () => app.getVersion());

  ipcMain.handle('bento:get-login-item', () => {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  });

  ipcMain.handle('bento:set-login-item', (_ev, enabled: boolean) => {
    const openAtLogin = Boolean(enabled);
    app.setLoginItemSettings({ openAtLogin, args: [] });
    return Boolean(app.getLoginItemSettings().openAtLogin);
  });

  ipcMain.handle('bento:open-path-folder', async (_ev, dirPath: string) => {
    const safeDir = isSafeExistingDirectory(dirPath);
    if (!safeDir) return false;
    const errText = await shell.openPath(safeDir);
    return errText === '';
  });

  ipcMain.handle('bento:open-site-vscode', async (_ev, dirPath: string) => {
    const safeDir = isSafeExistingDirectory(dirPath);
    if (!safeDir) return false;
    const child = spawn('cmd.exe', ['/c', 'code', safeDir], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return true;
  });

  ipcMain.handle('bento:open-site-terminal', async (_ev, dirPath: string) => {
    const safeDir = isSafeExistingDirectory(dirPath);
    if (!safeDir) return false;
    const activeBin = getBentoActiveBinDir();
    const envWithBin = {
      ...process.env,
      PATH: `${activeBin}${path.delimiter}${process.env.PATH ?? ''}`,
    };
    const wtChild = spawn('wt.exe', ['-d', safeDir], {
      cwd: safeDir,
      env: envWithBin,
      detached: true,
      stdio: 'ignore',
    });
    wtChild.once('error', () => {
      const cmdChild = spawn(
        'cmd.exe',
        ['/c', 'start', 'BentoEnv Terminal', '/D', safeDir, 'cmd.exe'],
        {
          cwd: safeDir,
          env: envWithBin,
          detached: true,
          stdio: 'ignore',
        },
      );
      cmdChild.unref();
    });
    wtChild.unref();
    return true;
  });

  ipcMain.handle('bento:pick-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('bento:open-external', async (_ev, rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        await shell.openExternal(parsed.toString());
        return true;
      }
    } catch {
      // Abaikan URL tidak valid
    }
    return false;
  });

  ipcMain.handle('bento:check-for-updates', () => runUpdateCheck({ silent: false }));

  ipcMain.handle('bento:get-update-status', () => latestUpdateInfo);

  ipcMain.handle('bento:download-update', async (_ev, kind?: 'setup' | 'portable') => {
    const info =
      latestUpdateInfo?.status === 'update-available'
        ? latestUpdateInfo
        : await runUpdateCheck({ silent: false });
    if (info.status !== 'update-available') {
      return {
        ok: false,
        sha256Verified: false,
        error: info.error ?? 'Belum ada rilis baru yang tersedia.',
      };
    }

    const candidates = [info.recommendedAsset, info.alternateAsset].filter(Boolean);
    const selectedAsset =
      (kind ? candidates.find((a) => a?.kind === kind) : undefined) ?? info.recommendedAsset;

    if (!selectedAsset) {
      return {
        ok: false,
        sha256Verified: false,
        error: 'Asset installer .exe tidak ditemukan pada rilis ini.',
      };
    }

    const result = await downloadVerifiedReleaseAsset({
      asset: selectedAsset,
      checksumAsset: info.checksumAsset,
      destDir: app.getPath('downloads'),
      userAgent: `BentoEnv/${app.getVersion()}`,
      onProgress: (percent, downloadedBytes, totalBytes) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('bento:update-download-progress', {
            percent,
            downloadedBytes,
            totalBytes,
          });
        }
      },
    });

    if (result.ok && result.filePath) {
      verifiedDownloadedUpdatePath = result.filePath;
    }
    return result;
  });

  ipcMain.handle('bento:install-downloaded-update', async (_ev, filePath: string) => {
    if (
      typeof filePath !== 'string' ||
      !verifiedDownloadedUpdatePath ||
      filePath !== verifiedDownloadedUpdatePath ||
      !fs.existsSync(verifiedDownloadedUpdatePath)
    ) {
      return false;
    }

    await stopAllManagedServices();
    serverProcess?.kill();
    const openErr = await shell.openPath(verifiedDownloadedUpdatePath);
    if (openErr) {
      return false;
    }
    isQuitting = true;
    app.quit();
    return true;
  });

  ipcMain.handle('bento:quit-all', async () => {
    isQuitting = true;
    await stopAllManagedServices();
    serverProcess?.kill();
    app.quit();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    registerIpcHandlers();
    try {
      const startUrl = await ensureBackendServer();
      createSystemTray(startUrl);
      await createMainWindow(startUrl);
      updateCheckTimer = setTimeout(() => {
        void runUpdateCheck({ silent: true });
      }, 3000);
    } catch (err) {
      dialog.showErrorBox(
        'BentoEnv Gagal Memulai',
        err instanceof Error ? err.message : String(err),
      );
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (updateCheckTimer) {
      clearTimeout(updateCheckTimer);
      updateCheckTimer = null;
    }
  });

  app.on('will-quit', () => {
    serverProcess?.kill();
  });
}
