import type { EnvStackModuleId } from '../../api.js';

export type SidebarSection = 'overview' | 'sites' | 'settings' | EnvStackModuleId;
export type ModuleDetailTab = 'service' | 'versions' | 'config' | 'logs';

export interface DesktopReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  kind: 'setup' | 'portable' | 'checksums' | 'other';
}

export interface DesktopUpdateInfo {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion?: string;
  tagName?: string;
  releaseUrl: string;
  releaseNotes?: string;
  publishedAt?: string;
  recommendedAsset?: DesktopReleaseAssetInfo;
  alternateAsset?: DesktopReleaseAssetInfo;
  checkedAt: string;
  isStartupCheck?: boolean;
  error?: string;
}

export interface DesktopDownloadUpdateInfo {
  ok: boolean;
  filePath?: string;
  fileName?: string;
  size?: number;
  sha256?: string;
  sha256Verified: boolean;
  error?: string;
}

declare global {
  interface Window {
    bentoDesktop?: {
      isDesktopApp: boolean;
      platform: string;
      getAppVersion?: () => Promise<string>;
      getLoginItem?: () => Promise<boolean>;
      setLoginItem?: (enabled: boolean) => Promise<boolean>;
      openPathFolder?: (dirPath: string) => Promise<boolean>;
      openSiteVsCode?: (dirPath: string) => Promise<boolean>;
      openSiteTerminal?: (dirPath: string) => Promise<boolean>;
      pickFolder: () => Promise<string | null>;
      openExternal: (url: string) => Promise<boolean>;
      quitAndStopAll: () => Promise<void>;
      checkForUpdates?: () => Promise<DesktopUpdateInfo>;
      getUpdateStatus?: () => Promise<DesktopUpdateInfo | null>;
      downloadUpdate?: (kind?: 'setup' | 'portable') => Promise<DesktopDownloadUpdateInfo>;
      installDownloadedUpdate?: (filePath: string) => Promise<boolean>;
      onUpdateStatus?: (cb: (status: DesktopUpdateInfo) => void) => () => void;
      onUpdateDownloadProgress?: (
        cb: (progress: { percent: number; downloadedBytes: number; totalBytes: number }) => void,
      ) => () => void;
    };
  }
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function openUrlSafely(url: string): void {
  if (window.bentoDesktop?.openExternal) {
    void window.bentoDesktop.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
