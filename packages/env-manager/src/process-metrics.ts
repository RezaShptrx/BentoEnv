import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface RawProcessSample {
  pid: number;
  cpuSeconds: number;
  memoryMb: number;
}

export interface ProcessMetricSnapshot {
  cpuPercent: number;
  memoryMb: number;
}

export interface CpuSampleCacheEntry {
  cpuSeconds: number;
  timestampMs: number;
}

/** Parse JSON output from PowerShell Get-Process query safely. */
export function parseProcessStatsOutput(stdout: string): RawProcessSample[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const samples: RawProcessSample[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const rec = row as Record<string, unknown>;
      const pid = Number(rec.Id);
      const memBytes = Number(rec.WorkingSet64);
      const cpuSec = Number(rec.CPU ?? 0);
      if (!Number.isInteger(pid) || pid <= 0 || !Number.isFinite(memBytes)) continue;
      samples.push({
        pid,
        cpuSeconds: Number.isFinite(cpuSec) ? Math.max(0, cpuSec) : 0,
        memoryMb: Math.round((Math.max(0, memBytes) / (1024 * 1024)) * 10) / 10,
      });
    }
    return samples;
  } catch {
    return [];
  }
}

/** Convert cumulative CPU-seconds samples into instantaneous % using prior cache. */
export function computeProcessMetrics(
  samples: RawProcessSample[],
  cache: Map<number, CpuSampleCacheEntry>,
  nowMs = Date.now(),
  cpuCount = Math.max(1, os.cpus().length),
): Map<number, ProcessMetricSnapshot> {
  const result = new Map<number, ProcessMetricSnapshot>();
  const activePids = new Set<number>();

  for (const sample of samples) {
    activePids.add(sample.pid);
    const prev = cache.get(sample.pid);
    let cpuPercent = 0;
    if (prev && nowMs > prev.timestampMs) {
      const elapsedSec = (nowMs - prev.timestampMs) / 1000;
      const deltaCpu = Math.max(0, sample.cpuSeconds - prev.cpuSeconds);
      const rawPct = (deltaCpu / elapsedSec / cpuCount) * 100;
      cpuPercent = Math.min(100, Math.round(rawPct * 10) / 10);
    }
    cache.set(sample.pid, { cpuSeconds: sample.cpuSeconds, timestampMs: nowMs });
    result.set(sample.pid, { cpuPercent, memoryMb: sample.memoryMb });
  }

  for (const pid of Array.from(cache.keys())) {
    if (!activePids.has(pid)) {
      cache.delete(pid);
    }
  }
  return result;
}

/** Query live CPU & memory stats for active daemon PIDs in one batched call. */
export async function samplePidMetrics(
  pids: number[],
  cache: Map<number, CpuSampleCacheEntry>,
): Promise<Map<number, ProcessMetricSnapshot>> {
  const validPids = Array.from(new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0)));
  if (validPids.length === 0 || process.platform !== 'win32') {
    return new Map();
  }

  try {
    const idList = validPids.join(',');
    const cmd = `Get-Process -Id ${idList} -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,CPU | ConvertTo-Json -Compress`;
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { timeout: 3000, windowsHide: true },
    );
    const samples = parseProcessStatsOutput(stdout);
    return computeProcessMetrics(samples, cache);
  } catch {
    return new Map();
  }
}
