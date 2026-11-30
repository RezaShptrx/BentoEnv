export type StackModuleId =
  | 'mysql'
  | 'mariadb'
  | 'postgres'
  | 'nodejs'
  | 'php'
  | 'nginx'
  | 'apache';

export type ModuleCategory = 'database' | 'runtime' | 'webserver';

export type PortPriorityPolicy = 'confirm_takeover' | 'auto_takeover' | 'auto_shift';

export interface ManifestVersionEntry {
  version: string;
  majorMinor: string;
  platform: 'win-x64' | 'darwin-arm64' | 'linux-x64';
  downloadUrl: string;
  sha256?: string;
  md5?: string;
  sizeBytes?: number;
  archiveType: 'zip' | 'tar.gz' | '7z';
  binarySubPath?: string;
  isLts?: boolean;
  releasedAt?: string;
}

export interface ModuleDefinition {
  id: StackModuleId;
  name: string;
  category: ModuleCategory;
  description: string;
  defaultPort: number | null;
  isServiceDaemon: boolean;
  cliBinaries: string[];
  versions: ManifestVersionEntry[];
}

export interface BentoManifest {
  schemaVersion: 1;
  updatedAt: string;
  sourceNote?: string;
  modules: ModuleDefinition[];
}

export interface InstalledVersionRecord {
  moduleId: StackModuleId;
  version: string;
  majorMinor: string;
  installDir: string;
  executablePath: string;
  installedAt: string;
  isExternalDetected?: boolean;
}

export interface PortConflictInfo {
  port: number;
  pid: number;
  processName: string;
  windowsServiceName?: string;
  requiresElevation: boolean;
}

export interface ServiceStatusInfo {
  moduleId: StackModuleId;
  name: string;
  category: ModuleCategory;
  isServiceDaemon: boolean;
  defaultPort: number | null;
  activeVersion: string | null;
  installedVersions: InstalledVersionRecord[];
  running: boolean;
  pid: number | null;
  port: number | null;
  portMode: 'primary' | 'shifted' | 'idle';
  executablePath: string | null;
  dataDir: string | null;
  lastError: string | null;
}

export interface DownloadJobState {
  id: string;
  moduleId: StackModuleId;
  version: string;
  status: 'downloading' | 'verifying' | 'extracting' | 'completed' | 'failed';
  receivedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string;
  error?: string;
}

export interface BentoSettings {
  manifestUrl: string;
  portPolicy: PortPriorityPolicy;
  pathPriorityEnabled: boolean;
  minimizeToTray: boolean;
  customPorts: Partial<Record<StackModuleId, number>>;
}

export interface VHostSiteConfig {
  id: string;
  domain: string;
  documentRoot: string;
  serverType: 'nginx' | 'apache';
  targetType: 'php' | 'static' | 'node_proxy';
  phpVersion?: string;
  proxyPort?: number;
  httpPort: number;
  useHostsFile: boolean;
  sslEnabled: boolean;
  createdAt: string;
}

export interface StartServiceOptions {
  version?: string;
  port?: number;
  resolution?: 'takeover' | 'shift';
}

export interface StartServiceOutcome {
  ok: boolean;
  conflict?: PortConflictInfo;
  status?: ServiceStatusInfo;
  autoConnectProfile?: {
    name: string;
    engine: 'mysql' | 'postgres';
    host: string;
    port: number;
    user: string;
    password: string;
  };
}
