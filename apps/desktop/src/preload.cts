import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('bentoDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('bento:get-app-version'),
  getLoginItem: (): Promise<boolean> => ipcRenderer.invoke('bento:get-login-item'),
  setLoginItem: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke('bento:set-login-item', enabled),
  openPathFolder: (dirPath: string): Promise<boolean> =>
    ipcRenderer.invoke('bento:open-path-folder', dirPath),
  openSiteVsCode: (dirPath: string): Promise<boolean> =>
    ipcRenderer.invoke('bento:open-site-vscode', dirPath),
  openSiteTerminal: (dirPath: string): Promise<boolean> =>
    ipcRenderer.invoke('bento:open-site-terminal', dirPath),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('bento:pick-folder'),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('bento:open-external', url),
  quitAndStopAll: (): Promise<void> => ipcRenderer.invoke('bento:quit-all'),
  checkForUpdates: (): Promise<unknown> => ipcRenderer.invoke('bento:check-for-updates'),
  getUpdateStatus: (): Promise<unknown> => ipcRenderer.invoke('bento:get-update-status'),
  downloadUpdate: (kind?: 'setup' | 'portable'): Promise<unknown> =>
    ipcRenderer.invoke('bento:download-update', kind),
  installDownloadedUpdate: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke('bento:install-downloaded-update', filePath),
  onUpdateStatus: (cb: (status: unknown) => void): (() => void) => {
    const listener = (_ev: unknown, status: unknown) => cb(status);
    ipcRenderer.on('bento:update-status', listener);
    return () => ipcRenderer.removeListener('bento:update-status', listener);
  },
  onUpdateDownloadProgress: (
    cb: (progress: { percent: number; downloadedBytes: number; totalBytes: number }) => void,
  ): (() => void) => {
    const listener = (
      _ev: unknown,
      progress: { percent: number; downloadedBytes: number; totalBytes: number },
    ) => cb(progress);
    ipcRenderer.on('bento:update-download-progress', listener);
    return () => ipcRenderer.removeListener('bento:update-download-progress', listener);
  },
});
