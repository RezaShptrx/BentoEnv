export type StackModuleId =
  | 'mysql'
  | 'mariadb'
  | 'postgres'
  | 'redis'
  | 'mailpit'
  | 'nodejs'
  | 'php'
  | 'composer'
  | 'nginx'
  | 'apache';

export type ModuleCategory = 'database' | 'cache' | 'runtime' | 'webserver' | 'devtools';

export type PortPriorityPolicy = 'confirm_takeover' | 'auto_takeover' | 'auto_shift';

export interface ManifestVersionEntry {
  version: string;
  majorMinor: string;
  platform: 'win-x64' | 'darwin-arm64' | 'linux-x64';
  downloadUrl: string;
  sha256?: string;
  md5?: string;
  sizeBytes?: number;
  archiveType: 'zip' | 'tar.gz' | '7z' | 'phar';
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
  cpuPercent?: number | null;
  memoryMb?: number | null;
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
  autoStartOnLaunch: boolean;
  autoStartModules: StackModuleId[];
  autoBackupEnabled?: boolean;
  autoBackupIntervalHours?: number;
  autoBackupRetention?: number;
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

export interface SslCaStatus {
  exists: boolean;
  trustedInWindows: boolean;
  caCertPath: string;
  subject: string;
  expiresAt?: string;
}

export interface ModuleConfigPayload {
  moduleId: StackModuleId;
  filePath: string;
  fileName: string;
  content: string;
  editable: boolean;
  note?: string;
}

export interface PhpExtensionInfo {
  name: string;
  dllName: string;
  enabled: boolean;
  isZend: boolean;
}

export interface StackPresetDefinition {
  id: string;
  name: string;
  description: string;
  modules: StackModuleId[];
}

export interface StackStartOutcome {
  started: StackModuleId[];
  skipped: Array<{ moduleId: StackModuleId; reason: string }>;
  conflicts: Array<{ moduleId: StackModuleId; conflict: PortConflictInfo }>;
  failed: Array<{ moduleId: StackModuleId; error: string }>;
}

export interface DbMigrationRequest {
  engine: 'mysql' | 'mariadb' | 'postgres';
  sourceVersion: string;
  targetVersion: string;
  databases?: string[];
}

export interface DbMigrationResult {
  ok: boolean;
  engine: 'mysql' | 'mariadb' | 'postgres';
  sourceVersion: string;
  targetVersion: string;
  migratedDatabases: string[];
  skippedDatabases: string[];
  message: string;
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
    engine: 'mysql' | 'postgres' | 'redis';
    host: string;
    port: number;
    user: string;
    password: string;
  };
}

export interface ReloadServiceOutcome {
  ok: boolean;
  mode: 'graceful_reload' | 'restarted' | 'not_running';
  status?: ServiceStatusInfo;
  message: string;
}

export interface BackupEntry {
  fileName: string;
  engine: 'mysql' | 'mariadb' | 'postgres';
  version: string;
  databases: string[];
  sizeBytes: number;
  createdAt: string;
}

export interface BackupRunResult {
  created: BackupEntry[];
  prunedFiles: string[];
  skippedReason?: string;
}

export interface PhpMyAdminOpenResult {
  ok: boolean;
  url: string;
  serverType: 'nginx' | 'apache';
  port: number;
  pmaDir: string;
  downloaded: boolean;
}
