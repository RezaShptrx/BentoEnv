import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  applyFieldHashes,
  applySqlFunctions,
  decryptSecret,
  encryptSecret,
  hashFieldValue,
} from './crypto.js';

describe('AES-256-GCM credential crypto', () => {
  it('encrypts and decrypts secrets round-trip', () => {
    const key = crypto.randomBytes(32);
    const secret = 's3cr3t-db-pass!';
    const encrypted = encryptSecret(secret, key);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted, key)).toBe(secret);
  });

  it('encrypts and decrypts empty string passwords round-trip', () => {
    const key = crypto.randomBytes(32);
    const encrypted = encryptSecret('', key);
    expect(decryptSecret(encrypted, key)).toBe('');
  });

  it('rejects tampered payloads', () => {
    const key = crypto.randomBytes(32);
    const encrypted = encryptSecret('hello', key);
    const tampered = encrypted.slice(0, -2) + 'ff';
    expect(() => decryptSecret(tampered, key)).toThrow();
  });
});

describe('hashFieldValue & applyFieldHashes', () => {
  it('hashes password with bcrypt, sha256, and md5', async () => {
    const bcryptHash = await hashFieldValue('rahasia123', 'bcrypt');
    expect(bcryptHash.startsWith('$2')).toBe(true);
    expect(await bcrypt.compare('rahasia123', bcryptHash)).toBe(true);

    const sha = await hashFieldValue('rahasia123', 'sha256');
    expect(sha).toHaveLength(64);

    const md5 = await hashFieldValue('rahasia123', 'md5');
    expect(md5).toHaveLength(32);
  });

  it('applies hashing only to requested non-empty fields', async () => {
    const hashed = await applyFieldHashes(
      { username: 'andi', password: 'secret', bio: '' },
      { password: 'sha256' },
    );
    expect(hashed.username).toBe('andi');
    expect(hashed.password).not.toBe('secret');
    expect(hashed.password).toHaveLength(64);
  });
});

describe('applySqlFunctions', () => {
  it('evaluates UPPER, TRIM, UUID, NOW, and MD5 safely', () => {
    const out = applySqlFunctions(
      { code: ' abc ', id: '', created_at: '', digest: 'hello' },
      { code: 'UPPER', id: 'UUID', created_at: 'NOW', digest: 'MD5' },
    );
    expect(out.code).toBe(' ABC ');
    expect(String(out.id)).toMatch(/^[0-9a-f-]{36}$/);
    expect(String(out.created_at)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(String(out.digest)).toHaveLength(32);
  });
});
