export function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export function extractBinaryBytes(val: unknown): Uint8Array | null {
  if (!val) return null;
  if (val instanceof Uint8Array) return val;
  if (
    typeof val === 'object' &&
    'type' in val &&
    'data' in val &&
    (val as { type?: unknown }).type === 'Buffer' &&
    Array.isArray((val as { data?: unknown }).data)
  ) {
    return new Uint8Array((val as { data: number[] }).data);
  }
  return null;
}

export function detectImageDataUrl(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  let mime: string | null = null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    mime = 'image/png';
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    mime = 'image/jpeg';
  } else if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    mime = 'image/gif';
  } else if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45
  ) {
    mime = 'image/webp';
  }
  if (!mime) return null;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

export function toHexDump(bytes: Uint8Array): string {
  return Array.from(bytes.slice(0, 512))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
}
