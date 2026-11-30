import type { HashAlgorithm, SqlFieldFunction } from '@simpledb/core';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ALGORITHM = 'aes-256-gcm';

export function getOrCreateKey(dataDir: string): Buffer {
  fs.mkdirSync(dataDir, { recursive: true });
  const keyPath = path.join(dataDir, '.key');
  if (fs.existsSync(keyPath)) {
    const hex = fs.readFileSync(keyPath, 'utf8').trim();
    const buf = Buffer.from(hex, 'hex');
    if (buf.length === 32) return buf;
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, key.toString('hex'), { mode: 0o600 });
  return key;
}

export function encryptSecret(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string, key: Buffer): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Format enkripsi tidak valid.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || dataHex === undefined) {
    throw new Error('Format enkripsi tidak valid.');
  }
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export async function hashFieldValue(plain: string, algorithm: HashAlgorithm): Promise<string> {
  switch (algorithm) {
    case 'bcrypt':
      return bcrypt.hash(plain, 10);
    case 'sha256':
      return crypto.createHash('sha256').update(plain, 'utf8').digest('hex');
    case 'md5':
      return crypto.createHash('md5').update(plain, 'utf8').digest('hex');
  }
}

export async function applyFieldHashes(
  data: Record<string, unknown>,
  hashFields?: Record<string, HashAlgorithm>,
): Promise<Record<string, unknown>> {
  if (!hashFields) return data;
  const next: Record<string, unknown> = { ...data };
  for (const [col, algo] of Object.entries(hashFields)) {
    const val = next[col];
    if (typeof val === 'string' && val.length > 0) {
      next[col] = await hashFieldValue(val, algo);
    }
  }
  return next;
}

export function applySqlFunctions(
  data: Record<string, unknown>,
  sqlFunctions?: Record<string, SqlFieldFunction>,
): Record<string, unknown> {
  if (!sqlFunctions) return data;
  const next: Record<string, unknown> = { ...data };
  const now = new Date();
  for (const [col, fn] of Object.entries(sqlFunctions)) {
    if (!fn || fn === 'NONE') continue;
    const raw = next[col];
    const str = raw === null || raw === undefined ? '' : String(raw);
    switch (fn) {
      case 'NOW':
        next[col] = `${now.toISOString().slice(0, 10)} ${now.toISOString().slice(11, 19)}`;
        break;
      case 'CURRENT_DATE':
        next[col] = now.toISOString().slice(0, 10);
        break;
      case 'UUID':
        next[col] = crypto.randomUUID();
        break;
      case 'UPPER':
        next[col] = str.toUpperCase();
        break;
      case 'LOWER':
        next[col] = str.toLowerCase();
        break;
      case 'TRIM':
        next[col] = str.trim();
        break;
      case 'MD5':
        next[col] = crypto.createHash('md5').update(str, 'utf8').digest('hex');
        break;
      case 'SHA256':
        next[col] = crypto.createHash('sha256').update(str, 'utf8').digest('hex');
        break;
    }
  }
  return next;
}
