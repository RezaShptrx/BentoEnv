import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getMysqlIniPath } from './db-bootstrapper.js';
import type { BentoPaths } from './paths.js';
import type {
  InstalledVersionRecord,
  ModuleConfigPayload,
  PhpExtensionInfo,
  StackModuleId,
} from './types.js';

const MAX_CONFIG_BYTES = 512 * 1024;

function resolveApacheRoot(installDir: string): string {
  return fs.existsSync(path.join(installDir, 'Apache24', 'conf', 'httpd.conf'))
    ? path.join(installDir, 'Apache24')
    : installDir;
}

export function resolveModuleConfigTarget(opts: {
  moduleId: StackModuleId;
  paths: BentoPaths;
  activeRecord: InstalledVersionRecord | null;
}): { filePath: string; editable: boolean; note?: string } {
  const { moduleId, paths, activeRecord } = opts;

  if (moduleId === 'nodejs' || moduleId === 'composer') {
    return {
      filePath: activeRecord?.installDir ?? paths.moduleDir(moduleId),
      editable: false,
      note: 'Modul CLI ini tidak memakai file konfigurasi daemon.',
    };
  }

  if (!activeRecord) {
    throw new Error(`Belum ada versi ${moduleId} yang terpasang untuk diedit konfigurasinya.`);
  }

  if (moduleId === 'mysql' || moduleId === 'mariadb') {
    const dataDir = paths.dbDataDir(moduleId, activeRecord.majorMinor);
    const iniPath = getMysqlIniPath(dataDir);
    if (!fs.existsSync(iniPath)) {
      return {
        filePath: iniPath,
        editable: true,
        note: 'File konfigurasi akan dibuat otomatis saat service pertama kali dijalankan, atau simpan template di bawah.',
      };
    }
    return { filePath: iniPath, editable: true };
  }

  if (moduleId === 'postgres') {
    const pgConf = path.join(paths.dbDataDir('postgres', activeRecord.majorMinor), 'postgresql.conf');
    return { filePath: pgConf, editable: true };
  }

  if (moduleId === 'nginx') {
    return { filePath: path.join(paths.sitesDir, 'nginx.main.conf'), editable: true };
  }

  if (moduleId === 'apache') {
    const apacheRoot = resolveApacheRoot(activeRecord.installDir);
    const managedConf = path.join(paths.sitesDir, 'httpd.main.conf');
    const fallbackConf = path.join(apacheRoot, 'conf', 'httpd.conf');
    return {
      filePath: fs.existsSync(managedConf) ? managedConf : fallbackConf,
      editable: true,
    };
  }

  if (moduleId === 'redis') {
    const managedConf = path.join(paths.sitesDir, 'redis.main.conf');
    const bundledConf = path.join(activeRecord.installDir, 'redis.windows.conf');
    return {
      filePath: fs.existsSync(managedConf) ? managedConf : bundledConf,
      editable: true,
    };
  }

  if (moduleId === 'mailpit') {
    return {
      filePath: paths.serviceLogFile('mailpit'),
      editable: false,
      note: 'Mailpit dikonfigurasi lewat port SMTP (:1025) & Web UI (:8025).',
    };
  }

  if (moduleId === 'phpmyadmin') {
    const configFile = ensurePhpMyAdminConfig(activeRecord.installDir);
    return { filePath: configFile, editable: true };
  }

  // PHP: ensure php.ini exists from php.ini-development when missing
  const phpIni = ensurePhpIniExists(activeRecord.installDir);
  return { filePath: phpIni, editable: true };
}

export function ensurePhpIniExists(phpDir: string): string {
  const iniPath = path.join(phpDir, 'php.ini');
  if (fs.existsSync(iniPath)) return iniPath;

  const devTemplate = path.join(phpDir, 'php.ini-development');
  const prodTemplate = path.join(phpDir, 'php.ini-production');
  let raw = '';
  if (fs.existsSync(devTemplate)) {
    raw = fs.readFileSync(devTemplate, 'utf8');
  } else if (fs.existsSync(prodTemplate)) {
    raw = fs.readFileSync(prodTemplate, 'utf8');
  } else {
    raw = '; BentoEnv PHP configuration\n';
  }

  if (/^;?\s*extension_dir\s*=\s*"ext"/m.test(raw)) {
    raw = raw.replace(/^;?\s*extension_dir\s*=\s*"ext"/m, 'extension_dir = "ext"');
  } else {
    raw = `${raw.trimEnd()}\nextension_dir = "ext"\n`;
  }
  fs.writeFileSync(iniPath, raw, 'utf8');
  return iniPath;
}

export function buildPhpMyAdminConfigContent(opts: {
  mysqlPort?: number;
  mariadbPort?: number;
  blowfishSecret?: string;
}): string {
  const secret = opts.blowfishSecret || crypto.randomBytes(16).toString('hex');
  const mysqlPort = opts.mysqlPort ?? 3306;
  const lines = [
    '<?php',
    '// BentoEnv Managed phpMyAdmin Configuration',
    `$cfg['blowfish_secret'] = '${secret}';`,
    '$i = 0;',
    '',
    '$i++;',
    "$cfg['Servers'][$i]['verbose'] = 'MySQL (BentoEnv)';",
    "$cfg['Servers'][$i]['auth_type'] = 'cookie';",
    "$cfg['Servers'][$i]['host'] = '127.0.0.1';",
    `$cfg['Servers'][$i]['port'] = '${mysqlPort}';`,
    "$cfg['Servers'][$i]['AllowNoPassword'] = true;",
  ];
  if (opts.mariadbPort && opts.mariadbPort !== mysqlPort) {
    lines.push(
      '',
      '$i++;',
      "$cfg['Servers'][$i]['verbose'] = 'MariaDB (BentoEnv)';",
      "$cfg['Servers'][$i]['auth_type'] = 'cookie';",
      "$cfg['Servers'][$i]['host'] = '127.0.0.1';",
      `$cfg['Servers'][$i]['port'] = '${opts.mariadbPort}';`,
      "$cfg['Servers'][$i]['AllowNoPassword'] = true;",
    );
  }
  lines.push('', "$cfg['TempDir'] = __DIR__ . '/tmp';", '');
  return lines.join('\n');
}

export function ensurePhpMyAdminConfig(
  pmaDir: string,
  opts: { mysqlPort?: number; mariadbPort?: number; forceSyncPorts?: boolean } = {},
): string {
  const confPath = path.join(pmaDir, 'config.inc.php');
  fs.mkdirSync(path.join(pmaDir, 'tmp'), { recursive: true });
  if (!fs.existsSync(confPath)) {
    fs.writeFileSync(
      confPath,
      buildPhpMyAdminConfigContent({
        mysqlPort: opts.mysqlPort,
        mariadbPort: opts.mariadbPort,
      }),
      'utf8',
    );
    return confPath;
  }

  if (opts.forceSyncPorts) {
    const raw = fs.readFileSync(confPath, 'utf8');
    if (raw.includes('BentoEnv Managed phpMyAdmin Configuration')) {
      const secretMatch = /\$cfg\['blowfish_secret'\]\s*=\s*'([^']+)'/.exec(raw);
      fs.writeFileSync(
        confPath,
        buildPhpMyAdminConfigContent({
          mysqlPort: opts.mysqlPort,
          mariadbPort: opts.mariadbPort,
          blowfishSecret: secretMatch?.[1],
        }),
        'utf8',
      );
    }
  }
  return confPath;
}

export function readModuleConfig(opts: {
  moduleId: StackModuleId;
  paths: BentoPaths;
  activeRecord: InstalledVersionRecord | null;
}): ModuleConfigPayload {
  const target = resolveModuleConfigTarget(opts);
  const content =
    target.editable && fs.existsSync(target.filePath)
      ? fs.readFileSync(target.filePath, 'utf8')
      : '';
  return {
    moduleId: opts.moduleId,
    filePath: target.filePath,
    fileName: path.basename(target.filePath),
    content,
    editable: target.editable,
    note: target.note,
  };
}

export function writeModuleConfig(opts: {
  moduleId: StackModuleId;
  paths: BentoPaths;
  activeRecord: InstalledVersionRecord | null;
  content: string;
}): ModuleConfigPayload {
  if (Buffer.byteLength(opts.content, 'utf8') > MAX_CONFIG_BYTES) {
    throw new Error('Ukuran file konfigurasi melebihi batas 512 KB.');
  }
  if (opts.content.includes('\0')) {
    throw new Error('Konten konfigurasi tidak valid.');
  }
  const target = resolveModuleConfigTarget(opts);
  if (!target.editable) {
    throw new Error(target.note ?? `Konfigurasi ${opts.moduleId} tidak dapat diedit.`);
  }
  fs.mkdirSync(path.dirname(target.filePath), { recursive: true });
  fs.writeFileSync(target.filePath, opts.content, 'utf8');
  return readModuleConfig(opts);
}

const ZEND_EXTENSIONS = new Set(['opcache', 'xdebug']);

export function parsePhpExtensions(iniContent: string, extDllNames: string[]): PhpExtensionInfo[] {
  const discovered = new Map<string, string>();
  for (const dll of extDllNames) {
    const match = /^php_([A-Za-z0-9_]+)\.dll$/i.exec(dll.trim());
    if (!match) continue;
    const extName = match[1].toLowerCase();
    discovered.set(extName, dll);
  }

  for (const line of iniContent.split(/\r?\n/)) {
    const match = /^\s*;?\s*(?:zend_)?extension\s*=\s*"?(?:php_)?([A-Za-z0-9_]+)(?:\.dll)?"?\s*(?:;.*)?$/i.exec(
      line,
    );
    if (match) {
      const extName = match[1].toLowerCase();
      if (!discovered.has(extName)) {
        discovered.set(extName, `php_${extName}.dll`);
      }
    }
  }

  const enabledSet = new Set<string>();
  for (const line of iniContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith(';')) continue;
    const activeMatch = /^(?:zend_)?extension\s*=\s*"?(?:php_)?([A-Za-z0-9_]+)(?:\.dll)?"?\s*(?:;.*)?$/i.exec(
      trimmed,
    );
    if (activeMatch) {
      enabledSet.add(activeMatch[1].toLowerCase());
    }
  }

  return Array.from(discovered.entries())
    .map(([name, dllName]) => ({
      name,
      dllName,
      enabled: enabledSet.has(name),
      isZend: ZEND_EXTENSIONS.has(name),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function setPhpExtensionEnabled(
  iniContent: string,
  extensionName: string,
  enable: boolean,
): string {
  const cleanName = extensionName.trim().toLowerCase();
  if (!/^[a-z0-9_]+$/.test(cleanName)) {
    throw new Error(`Nama ekstensi PHP tidak valid: ${extensionName}`);
  }

  const isZend = ZEND_EXTENSIONS.has(cleanName);
  const directiveKey = isZend ? 'zend_extension' : 'extension';
  const lineRe = new RegExp(
    `^(\\s*);?\\s*((?:zend_)?extension\\s*=\\s*"?(?:php_)?${cleanName}(?:\\.dll)?"?\\s*(?:;.*)?)$`,
    'i',
  );

  const lines = iniContent.split(/\r?\n/);
  let found = false;
  const updated = lines.map((line) => {
    const match = lineRe.exec(line);
    if (!match) return line;
    found = true;
    const body = match[2].trim();
    return enable ? `${match[1]}${body}` : `${match[1]};${body}`;
  });

  if (!found && enable) {
    updated.push(`${directiveKey}=${cleanName}`);
  }

  return `${updated.join('\n').replace(/\n+$/, '')}\n`;
}

export function listPhpExtensionsForDir(phpDir: string): PhpExtensionInfo[] {
  const iniPath = ensurePhpIniExists(phpDir);
  const iniContent = fs.readFileSync(iniPath, 'utf8');
  const extDir = path.join(phpDir, 'ext');
  const dlls = fs.existsSync(extDir)
    ? fs.readdirSync(extDir).filter((f) => f.toLowerCase().endsWith('.dll'))
    : [];
  return parsePhpExtensions(iniContent, dlls);
}

export function togglePhpExtensionInDir(
  phpDir: string,
  extensionName: string,
  enable: boolean,
): PhpExtensionInfo[] {
  const iniPath = ensurePhpIniExists(phpDir);
  const current = fs.readFileSync(iniPath, 'utf8');
  const next = setPhpExtensionEnabled(current, extensionName, enable);
  fs.writeFileSync(iniPath, next, 'utf8');
  return listPhpExtensionsForDir(phpDir);
}
