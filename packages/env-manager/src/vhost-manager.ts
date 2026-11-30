import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { assertValidPort } from './port-manager.js';
import type { VHostSiteConfig } from './types.js';

const execFileAsync = promisify(execFile);

const DOMAIN_RE =
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function assertValidDomain(domain: string): string {
  const cleaned = domain.trim().toLowerCase();
  if (!DOMAIN_RE.test(cleaned)) {
    throw new Error(`Nama domain "${domain}" tidak valid. Gunakan format seperti proyek.test.`);
  }
  return cleaned;
}

export function buildNginxVhostConfig(site: VHostSiteConfig, phpFastCgiPort = 9000): string {
  const domain = assertValidDomain(site.domain);
  const httpPort = assertValidPort(site.httpPort);
  const root = site.documentRoot.replace(/\\/g, '/');

  if (site.targetType === 'node_proxy') {
    const proxyPort = assertValidPort(site.proxyPort ?? 3000);
    return [
      'server {',
      `  listen ${httpPort};`,
      `  server_name ${domain};`,
      '  location / {',
      `    proxy_pass http://127.0.0.1:${proxyPort};`,
      '    proxy_http_version 1.1;',
      '    proxy_set_header Host $host;',
      '    proxy_set_header Upgrade $http_upgrade;',
      '    proxy_set_header Connection "upgrade";',
      '  }',
      '}',
      '',
    ].join('\n');
  }

  return [
    'server {',
    `  listen ${httpPort};`,
    `  server_name ${domain};`,
    `  root "${root}";`,
    '  index index.php index.html index.htm;',
    '  location / {',
    '    try_files $uri $uri/ /index.php?$query_string;',
    '  }',
    ...(site.targetType === 'php'
      ? [
          '  location ~ \\.php$ {',
          `    fastcgi_pass 127.0.0.1:${assertValidPort(phpFastCgiPort)};`,
          '    fastcgi_index index.php;',
          '    include fastcgi_params;',
          '    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;',
          '  }',
        ]
      : []),
    '}',
    '',
  ].join('\n');
}

export function buildApacheVhostConfig(site: VHostSiteConfig): string {
  const domain = assertValidDomain(site.domain);
  const httpPort = assertValidPort(site.httpPort);
  const root = site.documentRoot.replace(/\\/g, '/');

  if (site.targetType === 'node_proxy') {
    const proxyPort = assertValidPort(site.proxyPort ?? 3000);
    return [
      `<VirtualHost *:${httpPort}>`,
      `  ServerName ${domain}`,
      '  ProxyPreserveHost On',
      `  ProxyPass / http://127.0.0.1:${proxyPort}/`,
      `  ProxyPassReverse / http://127.0.0.1:${proxyPort}/`,
      '</VirtualHost>',
      '',
    ].join('\n');
  }

  return [
    `<VirtualHost *:${httpPort}>`,
    `  ServerName ${domain}`,
    `  DocumentRoot "${root}"`,
    `  <Directory "${root}">`,
    '    Options Indexes FollowSymLinks',
    '    AllowOverride All',
    '    Require all granted',
    '  </Directory>',
    '</VirtualHost>',
    '',
  ].join('\n');
}

export function mergeManagedHostsBlock(existingHostsContent: string, domains: string[]): string {
  const startMarker = '# BEGIN BENTOENV MANAGED HOSTS';
  const endMarker = '# END BENTOENV MANAGED HOSTS';
  const stripped = existingHostsContent
    .replace(/\r\n/g, '\n')
    .replace(new RegExp(`${startMarker}[\\s\\S]*?${endMarker}\\n?`, 'g'), '')
    .trimEnd();

  const validDomains = Array.from(new Set(domains.map(assertValidDomain)));
  if (validDomains.length === 0) {
    return `${stripped}\n`;
  }

  const lines = validDomains.map((d) => `127.0.0.1 ${d}`);
  const block = [startMarker, ...lines, endMarker].join('\n');
  return stripped ? `${stripped}\n\n${block}\n` : `${block}\n`;
}

export async function syncWindowsHostsFile(sites: VHostSiteConfig[]): Promise<void> {
  if (process.platform !== 'win32') return;
  const hostsPath = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'drivers',
    'etc',
    'hosts',
  );
  const existing = fs.existsSync(hostsPath) ? fs.readFileSync(hostsPath, 'utf8') : '';
  const targetDomains = sites.filter((s) => s.useHostsFile).map((s) => s.domain);
  const updated = mergeManagedHostsBlock(existing, targetDomains).replace(/\n/g, '\r\n');

  if (existing.replace(/\r\n/g, '\n').trim() === updated.replace(/\r\n/g, '\n').trim()) {
    return;
  }

  try {
    fs.writeFileSync(hostsPath, updated, 'utf8');
  } catch {
    const tempFile = path.join(process.env.TEMP || osTempFallback(), `bento-hosts-${Date.now()}.txt`);
    fs.writeFileSync(tempFile, updated, 'utf8');
    const psCmd = `Start-Process powershell -ArgumentList '-NoProfile','-Command',"Copy-Item -Force '${tempFile.replace(/'/g, "''")}' '${hostsPath}'" -Verb RunAs -Wait`;
    try {
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], {
        timeout: 30000,
      });
    } finally {
      fs.rmSync(tempFile, { force: true });
    }
  }
}

function osTempFallback(): string {
  return process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp') : '.';
}
