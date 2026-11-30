import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('bentoDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('bento:pick-folder'),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('bento:open-external', url),
  quitAndStopAll: (): Promise<void> => ipcRenderer.invoke('bento:quit-all'),
});
