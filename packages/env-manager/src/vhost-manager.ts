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

export interface VhostSslPaths {
  certFile: string;
  keyFile: string;
}

export const NGINX_FASTCGI_PARAMS_LINES = [
  'fastcgi_param  QUERY_STRING       $query_string;',
  'fastcgi_param  REQUEST_METHOD     $request_method;',
  'fastcgi_param  CONTENT_TYPE       $content_type;',
  'fastcgi_param  CONTENT_LENGTH     $content_length;',
  'fastcgi_param  SCRIPT_NAME        $fastcgi_script_name;',
  'fastcgi_param  REQUEST_URI        $request_uri;',
  'fastcgi_param  DOCUMENT_URI       $document_uri;',
  'fastcgi_param  DOCUMENT_ROOT      $document_root;',
  'fastcgi_param  SERVER_PROTOCOL    $server_protocol;',
  'fastcgi_param  REQUEST_SCHEME     $scheme;',
  'fastcgi_param  HTTPS              $https if_not_empty;',
  'fastcgi_param  GATEWAY_INTERFACE  CGI/1.1;',
  'fastcgi_param  SERVER_SOFTWARE    nginx/$nginx_version;',
  'fastcgi_param  REMOTE_ADDR        $remote_addr;',
  'fastcgi_param  REMOTE_PORT        $remote_port;',
  'fastcgi_param  SERVER_ADDR        $server_addr;',
  'fastcgi_param  SERVER_PORT        $server_port;',
  'fastcgi_param  SERVER_NAME        $server_name;',
  'fastcgi_param  REDIRECT_STATUS    200;',
];

function buildNginxServerBlock(opts: {
  domain: string;
  listenLine: string;
  root: string;
  site: VHostSiteConfig;
  phpFastCgiPort: number;
  sslLines?: string[];
}): string {
  const { domain, listenLine, root, site, phpFastCgiPort, sslLines = [] } = opts;
  if (site.targetType === 'node_proxy') {
    const proxyPort = assertValidPort(site.proxyPort ?? 3000);
    return [
      'server {',
      `  ${listenLine}`,
      `  server_name ${domain};`,
      ...sslLines,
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
    `  ${listenLine}`,
    `  server_name ${domain};`,
    ...sslLines,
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
          ...NGINX_FASTCGI_PARAMS_LINES.map((line) => `    ${line}`),
          '    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;',
          '  }',
        ]
      : []),
    '}',
    '',
  ].join('\n');
}

export function buildNginxVhostConfig(
  site: VHostSiteConfig,
  phpFastCgiPort = 9000,
  sslPaths?: VhostSslPaths,
): string {
  const domain = assertValidDomain(site.domain);
  const httpPort = assertValidPort(site.httpPort);
  const root = site.documentRoot.replace(/\\/g, '/');

  const httpBlock = buildNginxServerBlock({
    domain,
    listenLine: `listen ${httpPort};`,
    root,
    site,
    phpFastCgiPort,
  });

  if (!site.sslEnabled || !sslPaths) {
    return httpBlock;
  }

  const cert = sslPaths.certFile.replace(/\\/g, '/');
  const key = sslPaths.keyFile.replace(/\\/g, '/');
  const sslBlock = buildNginxServerBlock({
    domain,
    listenLine: 'listen 443 ssl;',
    root,
    site,
    phpFastCgiPort,
    sslLines: [`  ssl_certificate "${cert}";`, `  ssl_certificate_key "${key}";`],
  });
  return `${httpBlock}\n${sslBlock}`;
}

function buildApacheVirtualHostBlock(opts: {
  domain: string;
  port: number;
  root: string;
  site: VHostSiteConfig;
  sslLines?: string[];
}): string {
  const { domain, port, root, site, sslLines = [] } = opts;
  if (site.targetType === 'node_proxy') {
    const proxyPort = assertValidPort(site.proxyPort ?? 3000);
    return [
      `<VirtualHost *:${port}>`,
      `  ServerName ${domain}`,
      ...sslLines,
      '  ProxyPreserveHost On',
      `  ProxyPass / http://127.0.0.1:${proxyPort}/`,
      `  ProxyPassReverse / http://127.0.0.1:${proxyPort}/`,
      '</VirtualHost>',
      '',
    ].join('\n');
  }

  return [
    `<VirtualHost *:${port}>`,
    `  ServerName ${domain}`,
    ...sslLines,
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

export function buildApacheVhostConfig(
  site: VHostSiteConfig,
  sslPaths?: VhostSslPaths,
): string {
  const domain = assertValidDomain(site.domain);
  const httpPort = assertValidPort(site.httpPort);
  const root = site.documentRoot.replace(/\\/g, '/');

  const httpBlock = buildApacheVirtualHostBlock({ domain, port: httpPort, root, site });
  if (!site.sslEnabled || !sslPaths) {
    return httpBlock;
  }

  const cert = sslPaths.certFile.replace(/\\/g, '/');
  const key = sslPaths.keyFile.replace(/\\/g, '/');
  const sslBlock = buildApacheVirtualHostBlock({
    domain,
    port: 443,
    root,
    site,
    sslLines: [
      '  SSLEngine on',
      `  SSLCertificateFile "${cert}"`,
      `  SSLCertificateKeyFile "${key}"`,
    ],
  });
  return `${httpBlock}\n${sslBlock}`;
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
