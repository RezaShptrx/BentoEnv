import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BentoPaths } from './paths.js';
import type { SslCaStatus } from './types.js';
import { assertValidDomain } from './vhost-manager.js';

const execFileAsync = promisify(execFile);

const ROOT_CA_COMMON_NAME = 'BentoEnv Local Root CA';

// DER ASN.1 helpers to issue valid X.509 v3 Root CA and SAN leaf certs with zero external openssl binary.
function encodeLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);
}

function derSeq(items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(bufOrNum: number | Buffer): Buffer {
  const raw = typeof bufOrNum === 'number' ? Buffer.from([bufOrNum]) : bufOrNum;
  const needsZeroPad = (raw[0] & 0x80) !== 0;
  return derTag(0x02, needsZeroPad ? Buffer.concat([Buffer.from([0x00]), raw]) : raw);
}

function derBitString(bytes: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), bytes]));
}

function derOctetString(bytes: Buffer): Buffer {
  return derTag(0x04, bytes);
}

function derOid(oidStr: string): Buffer {
  const parts = oidStr.split('.').map(Number);
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    const encoded: number[] = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      encoded.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...encoded);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8(text: string): Buffer {
  return derTag(0x0c, Buffer.from(text, 'utf8'));
}

function derUtcTime(date: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = pad(date.getUTCFullYear() % 100);
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function buildName(cn: string, org = 'BentoEnv'): Buffer {
  return derSeq([
    derSet([derSeq([derOid('2.5.4.10'), derUtf8(org)])]),
    derSet([derSeq([derOid('2.5.4.3'), derUtf8(cn)])]),
  ]);
}

function derBool(value: boolean): Buffer {
  return derTag(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function wrapPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64').replace(/(.{64})/g, '$1\n').trim();
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

function signTbsCertificate(tbsDer: Buffer, issuerKeyPem: string): string {
  const sha256RsaOid = derSeq([derOid('1.2.840.113549.1.1.11'), derTag(0x05, Buffer.alloc(0))]);
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(tbsDer);
  const signature = signer.sign(issuerKeyPem);
  const certDer = derSeq([tbsDer, sha256RsaOid, derBitString(signature)]);
  return wrapPem('CERTIFICATE', certDer);
}

function generateRandomSerial(): Buffer {
  const bytes = crypto.randomBytes(16);
  bytes[0] &= 0x7f;
  if (bytes[0] === 0) bytes[0] = 1;
  return bytes;
}

function createSelfSignedRootCa(): { certPem: string; keyPem: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const now = new Date();
  const expires = new Date(now.getTime() + 3650 * 86400 * 1000);
  const sha256RsaAlg = derSeq([derOid('1.2.840.113549.1.1.11'), derTag(0x05, Buffer.alloc(0))]);

  // BasicConstraints CA=TRUE, critical=TRUE (OID 2.5.29.19) + KeyUsage keyCertSign|cRLSign (OID 2.5.29.15)
  const basicConstraintsExt = derSeq([
    derOid('2.5.29.19'),
    derBool(true),
    derOctetString(derSeq([derBool(true)])),
  ]);
  const keyUsageExt = derSeq([
    derOid('2.5.29.15'),
    derBool(true),
    derOctetString(derTag(0x03, Buffer.from([0x01, 0x06]))),
  ]);

  const tbs = derSeq([
    derTag(0xa0, derInt(2)), // v3
    derInt(generateRandomSerial()),
    sha256RsaAlg,
    buildName(ROOT_CA_COMMON_NAME),
    derSeq([derUtcTime(now), derUtcTime(expires)]),
    buildName(ROOT_CA_COMMON_NAME),
    publicKey,
    derTag(0xa3, derSeq([basicConstraintsExt, keyUsageExt])),
  ]);

  return {
    certPem: signTbsCertificate(tbs, privateKey),
    keyPem: privateKey,
  };
}

function createSignedLeafCertificate(opts: {
  domain: string;
  caCertPem: string;
  caKeyPem: string;
}): { certPem: string; keyPem: string } {
  const domain = assertValidDomain(opts.domain);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const now = new Date();
  const expires = new Date(now.getTime() + 825 * 86400 * 1000);
  const sha256RsaAlg = derSeq([derOid('1.2.840.113549.1.1.11'), derTag(0x05, Buffer.alloc(0))]);

  const sanNames = [
    derTag(0x82, Buffer.from(domain, 'ascii')),
    derTag(0x82, Buffer.from(`*.${domain}`, 'ascii')),
  ];
  const sanExt = derSeq([derOid('2.5.29.17'), derOctetString(derSeq(sanNames))]);
  const ekuExt = derSeq([
    derOid('2.5.29.37'),
    derOctetString(derSeq([derOid('1.3.6.1.5.5.7.3.1')])), // serverAuth
  ]);

  // Suppress unused warning on caCertPem while ensuring CA cert is parseable before signing
  new crypto.X509Certificate(opts.caCertPem);

  const tbs = derSeq([
    derTag(0xa0, derInt(2)), // v3
    derInt(generateRandomSerial()),
    sha256RsaAlg,
    buildName(ROOT_CA_COMMON_NAME),
    derSeq([derUtcTime(now), derUtcTime(expires)]),
    buildName(domain),
    publicKey,
    derTag(0xa3, derSeq([sanExt, ekuExt])),
  ]);

  return {
    certPem: signTbsCertificate(tbs, opts.caKeyPem),
    keyPem: privateKey,
  };
}

export function ensureRootCa(paths: BentoPaths): { certPem: string; keyPem: string } {
  fs.mkdirSync(paths.certsDir, { recursive: true });
  if (fs.existsSync(paths.rootCaCertFile) && fs.existsSync(paths.rootCaKeyFile)) {
    return {
      certPem: fs.readFileSync(paths.rootCaCertFile, 'utf8'),
      keyPem: fs.readFileSync(paths.rootCaKeyFile, 'utf8'),
    };
  }
  const ca = createSelfSignedRootCa();
  fs.writeFileSync(paths.rootCaCertFile, ca.certPem, 'utf8');
  fs.writeFileSync(paths.rootCaKeyFile, ca.keyPem, 'utf8');
  return ca;
}

export function ensureSiteCertificate(
  paths: BentoPaths,
  domain: string,
): { certFile: string; keyFile: string } {
  const cleanDomain = assertValidDomain(domain);
  const { certFile, keyFile } = paths.siteCertFiles(cleanDomain);
  fs.mkdirSync(path.dirname(certFile), { recursive: true });

  if (fs.existsSync(certFile) && fs.existsSync(keyFile)) {
    try {
      const x509 = new crypto.X509Certificate(fs.readFileSync(certFile, 'utf8'));
      if (x509.checkHost(cleanDomain)) {
        return { certFile, keyFile };
      }
    } catch {
      // Regenerate certificate if existing file is corrupted
    }
  }

  const ca = ensureRootCa(paths);
  const leaf = createSignedLeafCertificate({
    domain: cleanDomain,
    caCertPem: ca.certPem,
    caKeyPem: ca.keyPem,
  });
  fs.writeFileSync(certFile, leaf.certPem, 'utf8');
  fs.writeFileSync(keyFile, leaf.keyPem, 'utf8');
  return { certFile, keyFile };
}

export async function isRootCaTrustedInWindows(caCertPath: string): Promise<boolean> {
  if (process.platform !== 'win32' || !fs.existsSync(caCertPath)) return false;
  try {
    const ca = new crypto.X509Certificate(fs.readFileSync(caCertPath, 'utf8'));
    const fingerprint = ca.fingerprint.replace(/:/g, '').toLowerCase();
    const { stdout } = await execFileAsync('certutil.exe', ['-user', '-verifystore', 'Root', fingerprint], {
      timeout: 4000,
    });
    return stdout.replace(/[\s:]+/g, '').toLowerCase().includes(fingerprint);
  } catch {
    return false;
  }
}

export async function getSslCaStatus(paths: BentoPaths): Promise<SslCaStatus> {
  const exists = fs.existsSync(paths.rootCaCertFile) && fs.existsSync(paths.rootCaKeyFile);
  let expiresAt: string | undefined;
  let subject = `CN=${ROOT_CA_COMMON_NAME}, O=BentoEnv`;

  if (exists) {
    try {
      const ca = new crypto.X509Certificate(fs.readFileSync(paths.rootCaCertFile, 'utf8'));
      expiresAt = new Date(ca.validTo).toISOString();
      subject = ca.subject.replace(/\n/g, ', ');
    } catch {
      // Ignore parse error
    }
  }

  const trustedInWindows = exists ? await isRootCaTrustedInWindows(paths.rootCaCertFile) : false;
  return {
    exists,
    trustedInWindows,
    caCertPath: paths.rootCaCertFile,
    subject,
    expiresAt,
  };
}

export async function installRootCaInWindows(paths: BentoPaths): Promise<SslCaStatus> {
  ensureRootCa(paths);
  if (process.platform === 'win32') {
    await execFileAsync('certutil.exe', ['-user', '-addstore', '-f', 'Root', paths.rootCaCertFile], {
      timeout: 15000,
    });
  }
  return getSslCaStatus(paths);
}
