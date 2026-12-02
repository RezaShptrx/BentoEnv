import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkForDesktopUpdate,
  compareSemver,
  downloadVerifiedReleaseAsset,
  isAllowedGitHubDownloadUrl,
  parseSha256Sums,
  pickReleaseAssets,
} from './updater.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('desktop updater helpers', () => {
  it('compares semantic versions including v-prefix and prereleases', () => {
    expect(compareSemver('v0.2.0', '0.1.0')).toBe(1);
    expect(compareSemver('0.1.0', 'v0.1.0')).toBe(0);
    expect(compareSemver('0.1.0', '0.1.1')).toBe(-1);
    expect(compareSemver('0.2.0-beta.2', '0.2.0-beta.1')).toBe(1);
    expect(compareSemver('0.2.0', '0.2.0-beta.1')).toBe(1);
  });

  it('rejects non-https or non-GitHub download URLs', () => {
    expect(
      isAllowedGitHubDownloadUrl('https://github.com/RezaShptrx/BentoEnv/releases/download/v0.1.0/BentoEnv.Setup.0.1.0.exe'),
    ).toBe(true);
    expect(
      isAllowedGitHubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/foo.exe'),
    ).toBe(true);
    expect(isAllowedGitHubDownloadUrl('http://github.com/RezaShptrx/BentoEnv/releases')).toBe(false);
    expect(isAllowedGitHubDownloadUrl('https://evil.example.com/BentoEnv.exe')).toBe(false);
  });

  it('picks Setup vs Portable executable and SHA256SUMS.txt accurately', () => {
    const assets = [
      {
        name: 'BentoEnv.0.2.0.exe',
        browser_download_url: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/BentoEnv.0.2.0.exe',
        size: 100,
      },
      {
        name: 'BentoEnv.Setup.0.2.0.exe',
        browser_download_url: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/BentoEnv.Setup.0.2.0.exe',
        size: 120,
      },
      {
        name: 'SHA256SUMS.txt',
        browser_download_url: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/SHA256SUMS.txt',
        size: 80,
      },
    ];

    const installerFirst = pickReleaseAssets(assets, false);
    expect(installerFirst.recommendedAsset?.name).toBe('BentoEnv.Setup.0.2.0.exe');
    expect(installerFirst.alternateAsset?.name).toBe('BentoEnv.0.2.0.exe');
    expect(installerFirst.checksumAsset?.name).toBe('SHA256SUMS.txt');

    const portableFirst = pickReleaseAssets(assets, true);
    expect(portableFirst.recommendedAsset?.name).toBe('BentoEnv.0.2.0.exe');
    expect(portableFirst.alternateAsset?.name).toBe('BentoEnv.Setup.0.2.0.exe');
  });

  it('parses SHA256SUMS.txt with spaces, BOM, and asterisk markers', () => {
    const sums = parseSha256Sums(
      '\uFEFF' +
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA  BentoEnv Setup 0.2.0.exe\r\n' +
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb *BentoEnv 0.2.0.exe\n',
    );
    expect(sums.get('bentoenv.setup.0.2.0.exe')).toBe('a'.repeat(64));
    expect(sums.get('bentoenv setup 0.2.0.exe')).toBe('a'.repeat(64));
    expect(sums.get('bentoenv.0.2.0.exe')).toBe('b'.repeat(64));
  });

  it('reports update-available from GitHub latest release response', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          tag_name: 'v0.2.0',
          html_url: 'https://github.com/RezaShptrx/BentoEnv/releases/tag/v0.2.0',
          body: 'Auto-update support',
          published_at: '2026-12-01T10:00:00Z',
          draft: false,
          assets: [
            {
              name: 'BentoEnv.Setup.0.2.0.exe',
              browser_download_url: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/BentoEnv.Setup.0.2.0.exe',
              size: 1234,
            },
          ],
        }),
        { status: 200 },
      );

    const res = await checkForDesktopUpdate({
      currentVersion: '0.1.0',
      fetchImpl: mockFetch,
    });
    expect(res.status).toBe('update-available');
    expect(res.latestVersion).toBe('0.2.0');
    expect(res.recommendedAsset?.name).toBe('BentoEnv.Setup.0.2.0.exe');
  });

  it('downloads and verifies asset against SHA256SUMS.txt and rejects mismatch', async () => {
    const payload = Buffer.from('MZ-fake-bentoenv-installer');
    const validHash = crypto.createHash('sha256').update(payload).digest('hex');

    const destDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bento-upd-'));
    tempDirs.push(destDir);

    const okFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('SHA256SUMS.txt')) {
        return new Response(`${validHash}  BentoEnv.Setup.0.2.0.exe\n`, { status: 200 });
      }
      return new Response(payload, {
        status: 200,
        headers: { 'content-length': String(payload.length) },
      });
    };

    const okResult = await downloadVerifiedReleaseAsset({
      asset: {
        name: 'BentoEnv.Setup.0.2.0.exe',
        downloadUrl: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/BentoEnv.Setup.0.2.0.exe',
        size: payload.length,
        kind: 'setup',
      },
      checksumAsset: {
        name: 'SHA256SUMS.txt',
        downloadUrl: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/SHA256SUMS.txt',
        size: 90,
        kind: 'checksums',
      },
      destDir,
      fetchImpl: okFetch,
    });

    expect(okResult.ok).toBe(true);
    expect(okResult.sha256Verified).toBe(true);
    expect(okResult.sha256).toBe(validHash);

    const badFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('SHA256SUMS.txt')) {
        return new Response(`${'0'.repeat(64)}  BentoEnv.Setup.0.2.0.exe\n`, { status: 200 });
      }
      return new Response(payload, { status: 200 });
    };

    const badResult = await downloadVerifiedReleaseAsset({
      asset: {
        name: 'BentoEnv.Setup.0.2.0.exe',
        downloadUrl: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/BentoEnv.Setup.0.2.0.exe',
        size: payload.length,
        kind: 'setup',
      },
      checksumAsset: {
        name: 'SHA256SUMS.txt',
        downloadUrl: 'https://github.com/RezaShptrx/BentoEnv/releases/download/v0.2.0/SHA256SUMS.txt',
        size: 90,
        kind: 'checksums',
      },
      destDir,
      fetchImpl: badFetch,
    });

    expect(badResult.ok).toBe(false);
    expect(badResult.error).toContain('SHA-256');
  });
});
