import { DEFAULT_MANIFEST_MODULES } from './catalog.js';
import type { BentoManifest, ManifestVersionEntry, StackModuleId } from './types.js';

const UA_HEADER = { 'User-Agent': 'Mozilla/5.0 BentoEnv-Catalog/1.0' };

function compareVersionsDesc(a: string, b: string): number {
  return b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' });
}

function dedupeAndSort(entries: ManifestVersionEntry[]): ManifestVersionEntry[] {
  const map = new Map<string, ManifestVersionEntry>();
  for (const entry of entries) {
    const existing = map.get(entry.version);
    if (!existing || (!existing.sha256 && entry.sha256)) {
      map.set(entry.version, entry);
    }
  }
  return Array.from(map.values()).sort((a, b) => compareVersionsDesc(a.version, b.version));
}

async function fetchJson<T>(url: string, timeoutMs = 12000): Promise<T> {
  const res = await fetch(url, {
    headers: UA_HEADER,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

async function fetchText(url: string, timeoutMs = 12000): Promise<string> {
  const res = await fetch(url, {
    headers: UA_HEADER,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function headFileInfo(url: string): Promise<{ ok: boolean; sizeBytes?: number }> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: UA_HEADER,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false };
    const len = res.headers.get('content-length');
    return { ok: true, sizeBytes: len ? Number(len) : undefined };
  } catch {
    return { ok: false };
  }
}

interface ScoopManifestJson {
  version?: string;
  url?: string | string[];
  hash?: string | string[];
  architecture?: {
    '64bit'?: {
      url?: string | string[];
      hash?: string | string[];
    };
  };
}

function parseScoopEntry(
  raw: ScoopManifestJson,
  opts?: { isLts?: boolean },
): ManifestVersionEntry | null {
  const version = raw.version?.trim();
  const rawUrl = raw.architecture?.['64bit']?.url ?? raw.url;
  const rawHash = raw.architecture?.['64bit']?.hash ?? raw.hash;
  const url = Array.isArray(rawUrl) ? rawUrl[0] : rawUrl;
  const hash = Array.isArray(rawHash) ? rawHash[0] : rawHash;
  if (!version || !url || !hash) return null;
  if (!url.toLowerCase().endsWith('.zip')) return null;

  const cleanVer = version.split('-')[0];
  const majorMinor = cleanVer.split('.').slice(0, 2).join('.');
  const isMd5 = hash.startsWith('md5:');
  return {
    version,
    majorMinor,
    platform: 'win-x64',
    downloadUrl: url,
    sha256: !isMd5 && /^[a-fA-F0-9]{64}$/.test(hash) ? hash : undefined,
    md5: isMd5 ? hash.slice(4) : undefined,
    archiveType: 'zip',
    isLts: opts?.isLts,
  };
}

// 1. Node.js (Official index.json + SHASUMS256.txt across active + LTS majors)
async function fetchNodejsVersions(): Promise<ManifestVersionEntry[]> {
  const index = await fetchJson<
    { version: string; files?: string[]; lts?: string | boolean; date?: string }[]
  >('https://nodejs.org/dist/index.json');

  const countPerMajor = new Map<string, number>();
  const picks: { version: string; isLts: boolean; date?: string }[] = [];

  for (const item of index) {
    const clean = item.version.replace(/^v/, '');
    if (clean.includes('-')) continue;
    const major = clean.split('.')[0];
    const majorNum = Number(major);
    if (!Number.isFinite(majorNum) || majorNum < 16) break;
    if (!item.files?.includes('win-x64-zip')) continue;

    const currentCount = countPerMajor.get(major) ?? 0;
    const maxForMajor = majorNum >= 20 ? 2 : 1;
    if (currentCount >= maxForMajor) continue;

    countPerMajor.set(major, currentCount + 1);
    picks.push({ version: clean, isLts: Boolean(item.lts), date: item.date });
    if (picks.length >= 24) break;
  }

  const results = await Promise.all(
    picks.map(async (pick): Promise<ManifestVersionEntry | null> => {
      try {
        const fileName = `node-v${pick.version}-win-x64.zip`;
        const shaTxt = await fetchText(`https://nodejs.org/dist/v${pick.version}/SHASUMS256.txt`);
        const line = shaTxt.split(/\r?\n/).find((l) => l.endsWith(fileName));
        if (!line) return null;
        return {
          version: pick.version,
          majorMinor: pick.version.split('.').slice(0, 2).join('.'),
          platform: 'win-x64',
          downloadUrl: `https://nodejs.org/dist/v${pick.version}/${fileName}`,
          sha256: line.trim().split(/\s+/)[0],
          archiveType: 'zip',
          isLts: pick.isLts,
          releasedAt: pick.date,
        };
      } catch {
        return null;
      }
    }),
  );

  return dedupeAndSort(results.filter((x): x is ManifestVersionEntry => Boolean(x)));
}

// 2. PHP (Official releases.json with SHA256 + windows.php.net archives for historical patches)
async function fetchPhpVersions(): Promise<ManifestVersionEntry[]> {
  const out: ManifestVersionEntry[] = [];

  try {
    const data = await fetchJson<Record<string, Record<string, unknown>>>(
      'https://windows.php.net/downloads/releases/releases.json',
    );
    for (const [, release] of Object.entries(data)) {
      const ver = typeof release?.version === 'string' ? release.version : '';
      const build = (release?.['nts-vs17-x64'] ??
        release?.['nts-vs16-x64'] ??
        release?.['nts-vc15-x64']) as { zip?: { path?: string; sha256?: string } } | undefined;
      const zipInfo = build?.zip;
      if (!ver || !zipInfo?.path || !zipInfo?.sha256) continue;
      out.push({
        version: ver,
        majorMinor: ver.split('.').slice(0, 2).join('.'),
        platform: 'win-x64',
        downloadUrl: `https://windows.php.net/downloads/releases/${zipInfo.path}`,
        sha256: zipInfo.sha256,
        archiveType: 'zip',
      });
    }
  } catch {
    // Lanjut ke archives
  }

  try {
    const html = await fetchText('https://windows.php.net/downloads/releases/archives/', 15000);
    const matches = [
      ...html.matchAll(/href="(?:[^"]*\/)?(php-([0-9]+\.[0-9]+\.[0-9]+)-nts-Win32-[^"<]+-x64\.zip)"/gi),
    ];
    const perMinor = new Map<string, { file: string; version: string }[]>();
    for (const m of matches) {
      const file = m[1];
      const version = m[2];
      const majorMinor = version.split('.').slice(0, 2).join('.');
      const [maj, min] = majorMinor.split('.').map(Number);
      if (maj < 7 || (maj === 7 && min < 2)) continue;
      const list = perMinor.get(majorMinor) ?? [];
      list.push({ file, version });
      perMinor.set(majorMinor, list);
    }

    const candidates: { file: string; version: string; majorMinor: string }[] = [];
    for (const [majorMinor, list] of perMinor.entries()) {
      list.sort((a, b) => compareVersionsDesc(a.version, b.version));
      for (const item of list.slice(0, 2)) {
        if (!out.some((o) => o.version === item.version)) {
          candidates.push({ ...item, majorMinor });
        }
      }
    }

    const checked = await Promise.all(
      candidates.slice(0, 18).map(async (c): Promise<ManifestVersionEntry | null> => {
        const downloadUrl = `https://windows.php.net/downloads/releases/archives/${c.file}`;
        const head = await headFileInfo(downloadUrl);
        if (!head.ok || !head.sizeBytes) return null;
        return {
          version: c.version,
          majorMinor: c.majorMinor,
          platform: 'win-x64',
          downloadUrl,
          sizeBytes: head.sizeBytes,
          archiveType: 'zip',
        };
      }),
    );
    for (const item of checked) {
      if (item) out.push(item);
    }
  } catch {
    // Abaikan jika archives gagal
  }

  return dedupeAndSort(out);
}

// 3. MariaDB (Official REST API across active branches + point releases with SHA256)
async function fetchMariaDbVersions(): Promise<ManifestVersionEntry[]> {
  const index = await fetchJson<{
    major_releases?: { release_id: string; release_status: string }[];
  }>('https://downloads.mariadb.org/rest-api/mariadb/');

  const majors = (index.major_releases ?? []).slice(0, 7);
  const out: ManifestVersionEntry[] = [];

  await Promise.all(
    majors.map(async (maj) => {
      try {
        const detail = await fetchJson<{
          releases?: Record<
            string,
            {
              release_id?: string;
              date_of_release?: string;
              files?: {
                file_name?: string;
                os?: string;
                cpu?: string;
                package_type?: string;
                file_download_url?: string;
                checksum?: { sha256sum?: string };
              }[];
            }
          >;
        }>(`https://downloads.mariadb.org/rest-api/mariadb/${maj.release_id}/`);

        const releases = Object.values(detail.releases ?? {}).slice(0, 3);
        for (const rel of releases) {
          const winZip = (rel?.files ?? []).find(
            (f) =>
              f.os === 'Windows' &&
              f.cpu === 'x86_64' &&
              f.package_type === 'ZIP file' &&
              !String(f.file_name).includes('debug'),
          );
          if (!winZip?.file_download_url || !winZip.checksum?.sha256sum || !rel?.release_id) {
            continue;
          }
          out.push({
            version: rel.release_id,
            majorMinor: maj.release_id,
            platform: 'win-x64',
            downloadUrl: winZip.file_download_url.replace(/^http:\/\//i, 'https://'),
            sha256: winZip.checksum.sha256sum,
            archiveType: 'zip',
            isLts: maj.release_id === '11.4' || maj.release_id === '10.11',
            releasedAt: rel.date_of_release,
          });
        }
      } catch {
        // Lewati branch
      }
    }),
  );

  return dedupeAndSort(out);
}

// 4. PostgreSQL (Scoop Main history + Scoop Versions branches 10..17 with EnterpriseDB ZIP + SHA256)
async function fetchPostgresVersions(): Promise<ManifestVersionEntry[]> {
  const urls: { url: string; isLts?: boolean }[] = [
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/postgresql.json',
      isLts: false,
    },
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/postgresql17.json',
      isLts: true,
    },
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/postgresql16.json',
    },
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/postgresql15.json',
    },
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/postgresql14.json',
    },
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/postgresql13.json',
    },
    {
      url: 'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/postgresql12.json',
    },
  ];

  // Tambahkan rilis terbaru dari riwayat commit bucket/postgresql.json
  try {
    const commits = await fetchJson<{ sha: string }[]>(
      'https://api.github.com/repos/ScoopInstaller/Main/commits?path=bucket/postgresql.json&per_page=8',
    );
    for (const c of commits.slice(1)) {
      urls.push({
        url: `https://raw.githubusercontent.com/ScoopInstaller/Main/${c.sha}/bucket/postgresql.json`,
      });
    }
  } catch {
    // Abaikan jika rate-limit GitHub
  }

  const results = await Promise.all(
    urls.map(async (item): Promise<ManifestVersionEntry | null> => {
      try {
        const json = await fetchJson<ScoopManifestJson>(item.url);
        return parseScoopEntry(json, { isLts: item.isLts });
      } catch {
        return null;
      }
    }),
  );

  return dedupeAndSort(results.filter((x): x is ManifestVersionEntry => Boolean(x)));
}

// 5. MySQL (Dynamic latest branches from dev.mysql.com + CDN archives + MySQL 5.7)
async function fetchMysqlVersions(): Promise<ManifestVersionEntry[]> {
  const out: ManifestVersionEntry[] = [];

  try {
    const verHtml = await fetchText('https://dev.mysql.com/downloads/mysql/?tpl=version&os=3');
    const branches = Array.from(
      new Set(
        [...verHtml.matchAll(/<option[^>]*value="([0-9]+\.[0-9]+)"[^>]*>([^<]+)</g)].map(
          (m) => ({ branch: m[1], label: m[2].trim() }),
        ),
      ),
    );

    await Promise.all(
      branches.map(async ({ branch, label }) => {
        try {
          const filesHtml = await fetchText(
            `https://dev.mysql.com/downloads/mysql/?tpl=files&os=3&version=${encodeURIComponent(branch)}`,
          );
          const fileMatch = filesHtml.match(/(mysql-([0-9.]+)-winx64\.zip)/);
          if (!fileMatch) return;
          const fileName = fileMatch[1];
          const version = fileMatch[2];
          const md5Match = filesHtml
            .slice(fileMatch.index ?? 0, (fileMatch.index ?? 0) + 1200)
            .match(/class="md5">([a-f0-9]{32})</i);
          const downloadUrl = `https://cdn.mysql.com/Downloads/MySQL-${branch}/${fileName}`;
          const head = await headFileInfo(downloadUrl);
          if (!head.ok) return;
          out.push({
            version,
            majorMinor: branch,
            platform: 'win-x64',
            downloadUrl,
            md5: md5Match?.[1],
            sizeBytes: head.sizeBytes,
            archiveType: 'zip',
            isLts: label.toUpperCase().includes('LTS') || branch === '8.4',
          });
        } catch {
          // Lewati branch
        }
      }),
    );
  } catch {
    // Abaikan jika dev.mysql.com gagal
  }

  // Ambil juga versi terdahulu yang masih tersedia langsung di CDN MySQL dari daftar archive
  try {
    const archHtml = await fetchText('https://downloads.mysql.com/archives/community/?tpl=version&os=3');
    const archVers = Array.from(
      new Set([...archHtml.matchAll(/<option[^>]*value="([0-9]+\.[0-9]+\.[0-9]+(?:\.[0-9]+)?)"/g)].map((m) => m[1])),
    ).slice(0, 18);

    await Promise.all(
      archVers.map(async (v) => {
        if (out.some((o) => o.version === v)) return;
        const branch = v.split('.').slice(0, 2).join('.');
        const downloadUrl = `https://cdn.mysql.com/Downloads/MySQL-${branch}/mysql-${v}-winx64.zip`;
        const head = await headFileInfo(downloadUrl);
        if (head.ok && head.sizeBytes) {
          out.push({
            version: v,
            majorMinor: branch,
            platform: 'win-x64',
            downloadUrl,
            sizeBytes: head.sizeBytes,
            archiveType: 'zip',
            isLts: branch === '8.4',
          });
        }
      }),
    );
  } catch {
    // Abaikan
  }

  try {
    const my57 = await fetchJson<ScoopManifestJson>(
      'https://raw.githubusercontent.com/ScoopInstaller/Versions/master/bucket/mysql57.json',
    );
    const parsed57 = parseScoopEntry(my57);
    if (parsed57) out.push(parsed57);
  } catch {
    // Abaikan
  }

  return dedupeAndSort(out);
}

// 6. Nginx (Scoop latest SHA256 + official nginx.org/download/ archive list)
async function fetchNginxVersions(): Promise<ManifestVersionEntry[]> {
  const out: ManifestVersionEntry[] = [];

  try {
    const scoopJson = await fetchJson<ScoopManifestJson>(
      'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/nginx.json',
    );
    const scoopLatest = parseScoopEntry(scoopJson);
    if (scoopLatest) out.push(scoopLatest);
  } catch {
    // Abaikan
  }

  try {
    const html = await fetchText('https://nginx.org/download/', 15000);
    const allVers = Array.from(
      new Set([...html.matchAll(/nginx-([0-9]+\.[0-9]+\.[0-9]+)\.zip"/g)].map((m) => m[1])),
    )
      .sort(compareVersionsDesc)
      .slice(0, 18);

    const checked = await Promise.all(
      allVers.map(async (ver): Promise<ManifestVersionEntry | null> => {
        if (out.some((o) => o.version === ver)) return null;
        const downloadUrl = `https://nginx.org/download/nginx-${ver}.zip`;
        const head = await headFileInfo(downloadUrl);
        if (!head.ok || !head.sizeBytes) return null;
        const minor = Number(ver.split('.')[1] ?? 0);
        return {
          version: ver,
          majorMinor: ver.split('.').slice(0, 2).join('.'),
          platform: 'win-x64',
          downloadUrl,
          sizeBytes: head.sizeBytes,
          archiveType: 'zip',
          isLts: minor % 2 === 0,
        };
      }),
    );

    for (const item of checked) {
      if (item) out.push(item);
    }
  } catch {
    // Abaikan
  }

  return dedupeAndSort(out);
}

// 7. Apache HTTPD (Scoop Main commit history for verified multi-version Win64 ZIPs + SHA256)
async function fetchApacheVersions(): Promise<ManifestVersionEntry[]> {
  const urls: string[] = [
    'https://raw.githubusercontent.com/ScoopInstaller/Main/master/bucket/apache.json',
  ];

  try {
    const commits = await fetchJson<{ sha: string }[]>(
      'https://api.github.com/repos/ScoopInstaller/Main/commits?path=bucket/apache.json&per_page=10',
    );
    for (const c of commits.slice(1)) {
      urls.push(`https://raw.githubusercontent.com/ScoopInstaller/Main/${c.sha}/bucket/apache.json`);
    }
  } catch {
    // Abaikan jika rate-limit GitHub
  }

  const results = await Promise.all(
    urls.map(async (url): Promise<ManifestVersionEntry | null> => {
      try {
        const json = await fetchJson<ScoopManifestJson>(url);
        const parsed = parseScoopEntry(json);
        if (!parsed) return null;
        const head = await headFileInfo(parsed.downloadUrl);
        if (!head.ok) return null;
        return { ...parsed, sizeBytes: head.sizeBytes };
      } catch {
        return null;
      }
    }),
  );

  // Tambahkan rilis langsung dari Apache Lounge (VS18 / VS17)
  const alPages = [
    { page: 'https://www.apachelounge.com/download/', prefix: 'https://www.apachelounge.com/download/VS18/binaries/' },
    { page: 'https://www.apachelounge.com/download/VS17/', prefix: 'https://www.apachelounge.com/download/VS17/binaries/' },
  ];
  const alEntries: ManifestVersionEntry[] = [];
  for (const src of alPages) {
    try {
      const html = await fetchText(src.page);
      const hrefs = [
        ...html.matchAll(/href="([^"]*httpd-([0-9.]+)-[0-9]+-Win64[^"<]*\.zip)"/gi),
      ];
      for (const m of hrefs) {
        const rawHref = m[1];
        const ver = m[2];
        const downloadUrl = rawHref.startsWith('http')
          ? rawHref
          : rawHref.startsWith('/')
            ? `https://www.apachelounge.com${rawHref}`
            : `${src.prefix}${rawHref.replace(/^.*\//, '')}`;
        const head = await headFileInfo(downloadUrl);
        if (head.ok && head.sizeBytes) {
          alEntries.push({
            version: ver,
            majorMinor: ver.split('.').slice(0, 2).join('.'),
            platform: 'win-x64',
            downloadUrl,
            sizeBytes: head.sizeBytes,
            archiveType: 'zip',
          });
          break;
        }
      }
    } catch {
      // Abaikan
    }
  }

  return dedupeAndSort([
    ...results.filter((x): x is ManifestVersionEntry => Boolean(x)),
    ...alEntries,
  ]);
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubReleaseItem {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

async function fetchRedisVersions(): Promise<ManifestVersionEntry[]> {
  const releases = await fetchJson<GitHubReleaseItem[]>(
    'https://api.github.com/repos/redis-windows/redis-windows/releases?per_page=8',
  );
  const entries: ManifestVersionEntry[] = [];
  for (const rel of releases) {
    if (rel.draft || rel.prerelease || !rel.tag_name) continue;
    const version = rel.tag_name.replace(/^v/i, '').trim();
    const asset = (rel.assets ?? []).find((a) =>
      /Redis-.*-Windows-x64.*\.zip$/i.test(a.name ?? ''),
    );
    if (!asset?.browser_download_url || !asset.size) continue;
    entries.push({
      version,
      majorMinor: version.split('.').slice(0, 2).join('.'),
      platform: 'win-x64',
      downloadUrl: asset.browser_download_url,
      sizeBytes: asset.size,
      archiveType: 'zip',
      releasedAt: rel.published_at,
    });
  }
  return dedupeAndSort(entries);
}

async function fetchMailpitVersions(): Promise<ManifestVersionEntry[]> {
  const releases = await fetchJson<GitHubReleaseItem[]>(
    'https://api.github.com/repos/axllent/mailpit/releases?per_page=8',
  );
  const entries: ManifestVersionEntry[] = [];
  for (const rel of releases) {
    if (rel.draft || rel.prerelease || !rel.tag_name) continue;
    const version = rel.tag_name.replace(/^v/i, '').trim();
    const asset = (rel.assets ?? []).find((a) =>
      /mailpit-windows-amd64\.zip$/i.test(a.name ?? ''),
    );
    if (!asset?.browser_download_url || !asset.size) continue;
    entries.push({
      version,
      majorMinor: version.split('.').slice(0, 2).join('.'),
      platform: 'win-x64',
      downloadUrl: asset.browser_download_url,
      sizeBytes: asset.size,
      archiveType: 'zip',
      releasedAt: rel.published_at,
    });
  }
  return dedupeAndSort(entries);
}

interface ComposerVersionsJson {
  stable?: Array<{ path?: string; version?: string; min_php?: number }>;
  lts?: Array<{ path?: string; version?: string; min_php?: number }>;
}

async function fetchComposerVersions(): Promise<ManifestVersionEntry[]> {
  const data = await fetchJson<ComposerVersionsJson>('https://getcomposer.org/versions');
  const rawList = [...(data.stable ?? []), ...(data.lts ?? [])];
  const entries: ManifestVersionEntry[] = [];
  for (const item of rawList.slice(0, 6)) {
    if (!item.version || !item.path) continue;
    const downloadUrl = item.path.startsWith('http')
      ? item.path
      : `https://getcomposer.org${item.path.startsWith('/') ? '' : '/'}${item.path}`;
    let sha256: string | undefined;
    try {
      const shaText = await fetchText(`${downloadUrl}.sha256`, 8000);
      const match = /^([a-fA-F0-9]{64})/.exec(shaText.trim());
      if (match) sha256 = match[1].toLowerCase();
    } catch {
      // Fall back to Content-Length check
    }
    const head = await headFileInfo(downloadUrl);
    if (!sha256 && (!head.ok || !head.sizeBytes)) continue;
    entries.push({
      version: item.version,
      majorMinor: item.version.split('.').slice(0, 2).join('.'),
      platform: 'win-x64',
      downloadUrl,
      sha256,
      sizeBytes: head.sizeBytes,
      archiveType: 'phar',
      isLts: Boolean(data.lts?.some((l) => l.version === item.version)),
    });
  }
  return dedupeAndSort(entries);
}

const FALLBACK_PHPMYADMIN: ManifestVersionEntry = {
  version: '5.2.3',
  majorMinor: '5.2',
  platform: 'win-x64',
  downloadUrl: 'https://files.phpmyadmin.net/phpMyAdmin/5.2.3/phpMyAdmin-5.2.3-all-languages.zip',
  sha256: '2d2e13c735366d318425c78e4ee2cc8fc648d77faba3ddea2cd516e43885733f',
  archiveType: 'zip',
};

export async function fetchLatestPhpMyAdminRelease(): Promise<ManifestVersionEntry> {
  try {
    const data = await fetchJson<{
      version?: string;
      releases?: Array<{ version?: string; date?: string }>;
    }>('https://www.phpmyadmin.net/home_page/version.json', 8000);
    const ver = (data.releases?.[0]?.version ?? data.version)?.trim();
    if (!ver) return FALLBACK_PHPMYADMIN;
    const downloadUrl = `https://files.phpmyadmin.net/phpMyAdmin/${ver}/phpMyAdmin-${ver}-all-languages.zip`;
    let sha256: string | undefined;
    try {
      const shaText = await fetchText(`${downloadUrl}.sha256`, 8000);
      const match = /^([a-fA-F0-9]{64})/.exec(shaText.trim());
      if (match) sha256 = match[1].toLowerCase();
    } catch {
      // Gunakan fallback jika sha256 gagal diambil
    }
    if (!sha256) return FALLBACK_PHPMYADMIN;
    return {
      version: ver,
      majorMinor: ver.split('.').slice(0, 2).join('.'),
      platform: 'win-x64',
      downloadUrl,
      sha256,
      archiveType: 'zip',
      releasedAt: data.releases?.[0]?.date,
    };
  } catch {
    return FALLBACK_PHPMYADMIN;
  }
}

export async function fetchLiveOfficialManifest(
  fallbackManifest?: BentoManifest,
): Promise<BentoManifest> {
  const prevById = new Map<StackModuleId, ManifestVersionEntry[]>();
  for (const mod of fallbackManifest?.modules ?? []) {
    prevById.set(mod.id, mod.versions);
  }

  const [mysql, mariadb, postgres, redis, mailpit, nodejs, php, composer, nginx, apache] =
    await Promise.all([
      fetchMysqlVersions().catch(() => []),
      fetchMariaDbVersions().catch(() => []),
      fetchPostgresVersions().catch(() => []),
      fetchRedisVersions().catch(() => []),
      fetchMailpitVersions().catch(() => []),
      fetchNodejsVersions().catch(() => []),
      fetchPhpVersions().catch(() => []),
      fetchComposerVersions().catch(() => []),
      fetchNginxVersions().catch(() => []),
      fetchApacheVersions().catch(() => []),
    ]);

  const fetchedMap: Record<StackModuleId, ManifestVersionEntry[]> = {
    mysql,
    mariadb,
    postgres,
    redis,
    mailpit,
    nodejs,
    php,
    composer,
    nginx,
    apache,
  };

  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    sourceNote: `Disinkronkan otomatis dari rilis resmi & arsip vendor untuk semua ${DEFAULT_MANIFEST_MODULES.length} module BentoEnv.`,
    modules: DEFAULT_MANIFEST_MODULES.map((mod) => {
      const fresh = fetchedMap[mod.id];
      const versions = fresh.length > 0 ? fresh : prevById.get(mod.id) ?? [];
      return {
        ...mod,
        versions,
      };
    }),
  };
}
