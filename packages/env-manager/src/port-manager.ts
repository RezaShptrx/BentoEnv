import { execFile } from 'node:child_process';
import net from 'node:net';
import { promisify } from 'node:util';
import type { PortConflictInfo } from './types.js';

const execFileAsync = promisify(execFile);
const SAFE_SERVICE_NAME_RE = /^[A-Za-z0-9._-]+$/;

export function assertValidPort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Nomor port tidak valid: ${port}`);
  }
  return port;
}

export function isPortFree(port: number, host = '127.0.0.1'): Promise<boolean> {
  const safePort = assertValidPort(port);
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(safePort, host, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function findAvailablePort(startPort: number, maxAttempts = 50): Promise<number> {
  const base = assertValidPort(startPort);
  for (let offset = 0; offset < maxAttempts; offset++) {
    const candidate = base + offset;
    if (candidate > 65535) break;
    if (await isPortFree(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Tidak ditemukan port kosong mulai dari ${startPort}.`);
}

export function parsePortConflictJson(rawJson: string, port: number): PortConflictInfo | null {
  const trimmed = rawJson.trim();
  if (!trimmed || trimmed === 'null') return null;
  const parsed = JSON.parse(trimmed) as {
    pid?: number | string;
    processName?: string;
    serviceName?: string | null;
  };
  const pid = Number(parsed.pid ?? 0);
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const processName = String(parsed.processName || 'Unknown Process').trim();
  const serviceName = parsed.serviceName ? String(parsed.serviceName).trim() : undefined;
  return {
    port: assertValidPort(port),
    pid,
    processName,
    windowsServiceName: serviceName && SAFE_SERVICE_NAME_RE.test(serviceName) ? serviceName : undefined,
    requiresElevation: Boolean(serviceName) || processName.toLowerCase() === 'system',
  };
}

export async function detectPortConflict(port: number): Promise<PortConflictInfo | null> {
  const safePort = assertValidPort(port);
  if (await isPortFree(safePort)) {
    return null;
  }
  if (process.platform !== 'win32') {
    return {
      port: safePort,
      pid: 0,
      processName: 'Proses lain pada port',
      requiresElevation: safePort < 1024,
    };
  }

  const psScript = [
    `$c = Get-NetTCPConnection -LocalPort ${safePort} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1;`,
    `if (-not $c) { 'null'; exit 0 }`,
    `$p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue;`,
    `$svc = Get-CimInstance Win32_Service -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue | Select-Object -First 1;`,
    `@{ pid = [int]$c.OwningProcess; processName = if ($p) { $p.ProcessName } else { 'Unknown' }; serviceName = if ($svc) { $svc.Name } else { $null } } | ConvertTo-Json -Compress`,
  ].join(' ');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 6000 },
    );
    const parsed = parsePortConflictJson(stdout, safePort);
    if (parsed) return parsed;
  } catch {
    // Fallback generic conflict if PowerShell query fails
  }

  return {
    port: safePort,
    pid: 0,
    processName: `Port ${safePort} sedang digunakan`,
    requiresElevation: false,
  };
}

export async function releasePortConflict(conflict: PortConflictInfo): Promise<void> {
  if (process.platform !== 'win32') {
    throw new Error('Pengambilalihan port otomatis baru mendukung Windows.');
  }

  if (conflict.windowsServiceName) {
    if (!SAFE_SERVICE_NAME_RE.test(conflict.windowsServiceName)) {
      throw new Error('Nama Windows Service tidak valid.');
    }
    const svc = conflict.windowsServiceName;
    try {
      await execFileAsync('sc.exe', ['stop', svc], { timeout: 10000 });
    } catch {
      // Coba lewat UAC elevation jika akses ditolak user non-admin
      const cmd = `Start-Process sc.exe -ArgumentList 'stop','${svc}' -Verb RunAs -Wait`;
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', cmd],
        { timeout: 30000 },
      );
    }
  } else if (Number.isInteger(conflict.pid) && conflict.pid > 0) {
    try {
      await execFileAsync('taskkill.exe', ['/PID', String(conflict.pid), '/F'], {
        timeout: 8000,
      });
    } catch {
      const cmd = `Start-Process taskkill.exe -ArgumentList '/PID','${conflict.pid}','/F' -Verb RunAs -Wait`;
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', cmd],
        { timeout: 30000 },
      );
    }
  } else {
    throw new Error(`PID proses pada port ${conflict.port} tidak diketahui; tutup aplikasi bentrok secara manual.`);
  }

  // Beri jeda singkat hingga socket dilepas OS
  for (let i = 0; i < 12; i++) {
    if (await isPortFree(conflict.port)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Port ${conflict.port} masih terpakai setelah mencoba menghentikan ${conflict.processName}.`);
}
