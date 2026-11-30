import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function computeUpdatedUserPath(
  currentPath: string,
  activeDir: string,
  enable: boolean,
): string {
  const normTarget = activeDir.replace(/\/+$/, '').toLowerCase();
  const segments = currentPath
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.replace(/\/+$/, '').toLowerCase() !== normTarget);

  if (!enable) {
    return segments.join(';');
  }
  return [activeDir, ...segments].join(';');
}

export function writeCommandShims(
  activeBinDir: string,
  moduleId: string,
  executables: Record<string, string>,
): void {
  fs.mkdirSync(activeBinDir, { recursive: true });
  const markerFile = path.join(activeBinDir, `.bento-${moduleId}.json`);
  if (fs.existsSync(markerFile)) {
    const oldNames = JSON.parse(fs.readFileSync(markerFile, 'utf8')) as string[];
    for (const cmdName of oldNames) {
      fs.rmSync(path.join(activeBinDir, `${cmdName}.cmd`), { force: true });
    }
  }

  const createdNames: string[] = [];
  for (const [cmdName, targetExe] of Object.entries(executables)) {
    if (!/^[A-Za-z0-9._-]+$/.test(cmdName)) continue;
    const escapedTarget = targetExe.replace(/"/g, '');
    const shimBody = `@echo off\r\n"${escapedTarget}" %*\r\n`;
    fs.writeFileSync(path.join(activeBinDir, `${cmdName}.cmd`), shimBody, 'utf8');
    createdNames.push(cmdName);
  }
  fs.writeFileSync(markerFile, JSON.stringify(createdNames), 'utf8');
}

export async function syncWindowsUserPath(
  activeBinDir: string,
  backupFile: string,
  enable: boolean,
): Promise<void> {
  if (process.platform !== 'win32') return;

  const psRead = `[Environment]::GetEnvironmentVariable('Path', 'User')`;
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psRead],
    { timeout: 6000 },
  );
  const current = stdout.trim();

  if (enable && !fs.existsSync(backupFile)) {
    fs.mkdirSync(path.dirname(backupFile), { recursive: true });
    fs.writeFileSync(
      backupFile,
      JSON.stringify({ savedAt: new Date().toISOString(), originalUserPath: current }, null, 2),
      'utf8',
    );
  }

  const next = computeUpdatedUserPath(current, activeBinDir, enable);
  const psWrite = `[Environment]::SetEnvironmentVariable('Path', $env:BENTO_NEXT_PATH, 'User')`;
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psWrite], {
    timeout: 8000,
    env: { ...process.env, BENTO_NEXT_PATH: next },
  });
}
