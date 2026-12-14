import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

export const GITHUB_OWNER = 'RezaShptrx';
export const GITHUB_REPO = 'BentoEnv';
export const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export interface DesktopReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  kind: 'setup' | 'portable' | 'checksums' | 'other';
}

export interface DesktopUpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion?: string;
  tagName?: string;
  releaseUrl: string;
  releaseNotes?: string;
  publishedAt?: string;
  recommendedAsset?: DesktopReleaseAsset;
  alternateAsset?: DesktopReleaseAsset;
  checksumAsset?: DesktopReleaseAsset;
  checkedAt: string;
  isStartupCheck?: boolean;
  error?: string;
}

export interface DesktopDownloadUpdateResult {
  ok: boolean;
  filePath?: string;
  fileName?: string;
  size?: number;
  sha256?: string;
  sha256Verified: boolean;
  error?: string;
}

interface GitHubApiAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
}

interface GitHubApiRelease {
  tag_name?: unknown;
  html_url?: unknown;
  body?: unknown;
  published_at?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] ?? '',
  };
}

/**
 * Returns 1 if `a > b`, -1 if `a < b`, 0 if equal (following SemVer prerelease precedence).
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return a.trim().localeCompare(b.trim());
  }

  for (const key of ['major', 'minor', 'patch'] as const) {
    if (pa[key] !== pb[key]) {
      return pa[key] > pb[key] ? 1 : -1;
    }
  }

  if (pa.prerelease === pb.prerelease) return 0;
  if (!pa.prerelease) return 1;
  if (!pb.prerelease) return -1;

  const partsA = pa.prerelease.split('.');
  const partsB = pb.prerelease.split('.');
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const partA = partsA[i];
    const partB = partsB[i];
    if (partA === undefined) return -1;
    if (partB === undefined) return 1;

    const numA = /^\d+$/.test(partA) ? Number(partA) : null;
    const numB = /^\d+$/.test(partB) ? Number(partB) : null;
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA > numB ? 1 : -1;
    } else if (numA !== null) {
      return -1;
    } else if (numB !== null) {
      return 1;
    } else if (partA !== partB) {
      return partA > partB ? 1 : -1;
    }
  }
  return 0;
}

export function isAllowedGitHubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function sanitizeExecutableFileName(name: string): string {
  const base = path.basename(name.trim());
  if (!/^[A-Za-z0-9._ -]+\.exe$/i.test(base)) {
    throw new Error(`Nama file installer tidak valid: ${name}`);
  }
  return base;
}

function normalizeChecksumAssetName(name: string): string {
  return path.basename(name.trim()).toLowerCase().replace(/[\s_]+/g, '.');
}

export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  const cleaned = content.replace(/^\uFEFF/, '');
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([a-fA-F0-9]{64})\s+[* ]?(.+)$/.exec(line);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const fileName = path.basename(match[2].trim());
    map.set(fileName.toLowerCase(), hash);
    // GitHub Releases normalizes spaces in uploaded filenames to dots.
    map.set(normalizeChecksumAssetName(fileName), hash);
  }
  return map;
}

function classifyAssetKind(name: string): DesktopReleaseAsset['kind'] {
  if (/^SHA256SUMS\.txt$/i.test(name)) return 'checksums';
  if (/^BentoEnv[ .]Setup.*\.exe$/i.test(name)) return 'setup';
  if (/^BentoEnv[ .].*\.exe$/i.test(name)) return 'portable';
  return 'other';
}

export function pickReleaseAssets(
  rawAssets: unknown,
  preferPortable = false,
): {
  recommendedAsset?: DesktopReleaseAsset;
  alternateAsset?: DesktopReleaseAsset;
  checksumAsset?: DesktopReleaseAsset;
} {
  if (!Array.isArray(rawAssets)) return {};

  const parsed: DesktopReleaseAsset[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as GitHubApiAsset;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const downloadUrl =
      typeof raw.browser_download_url === 'string' ? raw.browser_download_url.trim() : '';
    const size = typeof raw.size === 'number' && Number.isFinite(raw.size) ? raw.size : 0;

    if (!name || !isAllowedGitHubDownloadUrl(downloadUrl)) continue;
    const kind = classifyAssetKind(name);
    if (kind === 'other' && !name.toLowerCase().endsWith('.exe')) continue;
    parsed.push({ name, downloadUrl, size, kind });
  }

  const setupAsset = parsed.find((a) => a.kind === 'setup');
  const portableAsset = parsed.find((a) => a.kind === 'portable');
  const checksumAsset = parsed.find((a) => a.kind === 'checksums');

  const recommendedAsset = preferPortable
    ? portableAsset ?? setupAsset ?? parsed.find((a) => a.name.toLowerCase().endsWith('.exe'))
    : setupAsset ?? portableAsset ?? parsed.find((a) => a.name.toLowerCase().endsWith('.exe'));

  const alternateAsset =
    recommendedAsset?.kind === 'setup'
      ? portableAsset
      : recommendedAsset?.kind === 'portable'
        ? setupAsset
        : undefined;

  return { recommendedAsset, alternateAsset, checksumAsset };
}

export async function checkForDesktopUpdate(options: {
  currentVersion: string;
  preferPortable?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<DesktopUpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    const res = await fetchFn(GITHUB_LATEST_RELEASE_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `BentoEnv/${options.currentVersion}`,
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      const rateLimitMsg =
        res.status === 403 || res.status === 429
          ? 'Batas permintaan GitHub API tercapai sementara. Coba lagi beberapa menit lagi.'
          : `GitHub API mengembalikan status ${res.status}.`;
      return {
        status: 'error',
        currentVersion: options.currentVersion,
        releaseUrl: GITHUB_RELEASES_PAGE_URL,
        checkedAt,
        error: rateLimitMsg,
      };
    }

    const data = (await res.json()) as GitHubApiRelease;
    const tagName = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
    const latestVersion = tagName.replace(/^v/i, '');
    const releaseUrl =
      typeof data.html_url === 'string' && isAllowedGitHubDownloadUrl(data.html_url)
        ? data.html_url
        : GITHUB_RELEASES_PAGE_URL;

    if (!tagName || !parseSemver(latestVersion)) {
      return {
        status: 'error',
        currentVersion: options.currentVersion,
        releaseUrl,
        checkedAt,
        error: 'Tag versi rilis GitHub tidak dikenali.',
      };
    }

    const releaseNotes = typeof data.body === 'string' ? data.body.trim() : undefined;
    const publishedAt = typeof data.published_at === 'string' ? data.published_at : undefined;
    const { recommendedAsset, alternateAsset, checksumAsset } = pickReleaseAssets(
      data.assets,
      options.preferPortable,
    );

    const hasNewer = !data.draft && compareSemver(latestVersion, options.currentVersion) > 0;
    return {
      status: hasNewer ? 'update-available' : 'up-to-date',
      currentVersion: options.currentVersion,
      latestVersion,
      tagName,
      releaseUrl,
      releaseNotes,
      publishedAt,
      recommendedAsset,
      alternateAsset,
      checksumAsset,
      checkedAt,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion: options.currentVersion,
      releaseUrl: GITHUB_RELEASES_PAGE_URL,
      checkedAt,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function downloadVerifiedReleaseAsset(options: {
  asset: DesktopReleaseAsset;
  checksumAsset?: DesktopReleaseAsset;
  destDir: string;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  onProgress?: (percent: number, downloadedBytes: number, totalBytes: number) => void;
}): Promise<DesktopDownloadUpdateResult> {
  const fetchFn = options.fetchImpl ?? fetch;

  try {
    if (!isAllowedGitHubDownloadUrl(options.asset.downloadUrl)) {
      return {
        ok: false,
        sha256Verified: false,
        error: 'URL unduhan ditolak karena bukan domain rilis resmi GitHub.',
      };
    }

    const fileName = sanitizeExecutableFileName(options.asset.name);
    await fsp.mkdir(options.destDir, { recursive: true });
    const finalPath = path.join(options.destDir, fileName);
    const partPath = `${finalPath}.part`;

    let expectedSha256: string | undefined;
    if (options.checksumAsset) {
      if (!isAllowedGitHubDownloadUrl(options.checksumAsset.downloadUrl)) {
        return {
          ok: false,
          sha256Verified: false,
          error: 'URL SHA256SUMS.txt tidak valid.',
        };
      }
      const sumRes = await fetchFn(options.checksumAsset.downloadUrl, {
        headers: { 'User-Agent': options.userAgent ?? 'BentoEnv' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!sumRes.ok) {
        return {
          ok: false,
          sha256Verified: false,
          error: `Gagal mengunduh SHA256SUMS.txt (${sumRes.status}).`,
        };
      }
      const sums = parseSha256Sums(await sumRes.text());
      expectedSha256 =
        sums.get(fileName.toLowerCase()) ?? sums.get(normalizeChecksumAssetName(fileName));
      if (!expectedSha256) {
        return {
          ok: false,
          sha256Verified: false,
          error: `Entri checksum untuk ${fileName} tidak ditemukan di SHA256SUMS.txt.`,
        };
      }
    }

    const res = await fetchFn(options.asset.downloadUrl, {
      headers: { 'User-Agent': options.userAgent ?? 'BentoEnv' },
      signal: AbortSignal.timeout(180_000),
    });

    if (!res.ok || !res.body) {
      return {
        ok: false,
        sha256Verified: false,
        error: `Gagal mengunduh installer update (HTTP ${res.status}).`,
      };
    }

    const headerLen = Number.parseInt(res.headers.get('content-length') ?? '0', 10);
    const totalBytes = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : options.asset.size;

    const hash = crypto.createHash('sha256');
    let downloadedBytes = 0;

    const nodeStream = Readable.fromWeb(res.body as unknown as WebReadableStream);
    const writer = fs.createWriteStream(partPath);

    try {
      await new Promise<void>((resolve, reject) => {
        nodeStream.on('data', (chunk: Buffer) => {
          downloadedBytes += chunk.length;
          hash.update(chunk);
          if (options.onProgress && totalBytes > 0) {
            const pct = Math.min(100, Math.round((downloadedBytes / totalBytes) * 100));
            options.onProgress(pct, downloadedBytes, totalBytes);
          }
        });
        nodeStream.on('error', reject);
        writer.on('error', reject);
        writer.on('finish', resolve);
        nodeStream.pipe(writer);
      });
    } catch (streamErr) {
      await fsp.rm(partPath, { force: true });
      throw streamErr;
    }

    if (options.asset.size > 0 && downloadedBytes !== options.asset.size) {
      await fsp.rm(partPath, { force: true });
      return {
        ok: false,
        sha256Verified: false,
        error: `Ukuran file unduhan tidak cocok (${downloadedBytes} vs ${options.asset.size} byte).`,
      };
    }

    const actualSha256 = hash.digest('hex').toLowerCase();
    if (expectedSha256 && actualSha256 !== expectedSha256) {
      await fsp.rm(partPath, { force: true });
      return {
        ok: false,
        sha256Verified: false,
        error: 'Verifikasi SHA-256 gagal. File unduhan dibatalkan demi keamanan.',
      };
    }

    await fsp.rename(partPath, finalPath);
    return {
      ok: true,
      filePath: finalPath,
      fileName,
      size: downloadedBytes,
      sha256: actualSha256,
      sha256Verified: Boolean(expectedSha256),
    };
  } catch (err) {
    return {
      ok: false,
      sha256Verified: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
