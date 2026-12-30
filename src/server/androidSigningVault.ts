/**
 * DABERHA AI — Durable Encrypted Android Release Signing Vault (Server-Only)
 *
 * Security boundaries:
 * - NEVER exposed via any public or admin HTTP endpoint.
 * - Blocked in publicRoutes.ts and adminRoutes.ts.
 * - Encrypts the 4096-bit RSA PKCS12/JKS keystore and its randomly generated passwords
 *   with AES-256-GCM (scrypt-derived 256-bit key) before persisting to:
 *     1. Managed PostgreSQL (`site_settings`, key `android_signing_vault_v1`)
 *     2. Git-ignored encrypted backup (`storage/android-signing/daberha-release-vault.enc.json`)
 * - Public non-secret certificate metadata (SHA-256 fingerprint, alias, subject DN, package ID)
 *   is stored separately under `android_signing_cert_meta_v1` so `/.well-known/assetlinks.json`
 *   can serve verified Digital Asset Links without ever touching the encrypted vault.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import { normalizeSha256CertFingerprint } from '../utils/mobileAuthCallbackLogic.ts';

export const ANDROID_SIGNING_VAULT_SETTING_KEY = 'android_signing_vault_v1';
export const ANDROID_SIGNING_CERT_META_SETTING_KEY = 'android_signing_cert_meta_v1';
export const ANDROID_SIGNING_BACKUP_REL_PATH = 'storage/android-signing/daberha-release-vault.enc.json';

export interface AndroidSigningVaultPayload {
  packageName: string;
  keyAlias: string;
  keystorePassword: string;
  keyPassword: string;
  keystoreBase64: string;
  certSha256: string;
  subjectDn: string;
  keyAlgorithm: string;
  keySizeBits: number;
  validityDays: number;
  createdAtIso: string;
}

export interface AndroidSigningPublicMeta {
  packageName: string;
  keyAlias: string;
  certSha256: string;
  subjectDn: string;
  keyAlgorithm: string;
  keySizeBits: number;
  validityDays: number;
  createdAtIso: string;
  vaultStorage: 'postgresql_and_encrypted_backup';
}

export interface EncryptedVaultEnvelope {
  version: 1;
  cipher: 'aes-256-gcm';
  kdf: 'scrypt';
  saltHex: string;
  ivHex: string;
  authTagHex: string;
  ciphertextBase64: string;
  publicMeta: AndroidSigningPublicMeta;
}

function resolveVaultMasterSecret(): string {
  const explicit = process.env.ANDROID_SIGNING_VAULT_KEY?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  const dbSecret = [
    process.env.SQL_PASSWORD || '',
    process.env.SQL_DB_NAME || '',
    process.env.SQL_USER || '',
    'daberha-ai-android-signing-vault-v1',
  ].join('|');
  if (!process.env.SQL_PASSWORD && !process.env.SQL_DB_NAME) {
    throw new Error('Cannot derive persistent vault wrapping key: server environment secret is unavailable.');
  }
  return dbSecret;
}

function deriveAesKey(salt: Buffer): Buffer {
  const secret = resolveVaultMasterSecret();
  return crypto.scryptSync(secret, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function encryptSigningVault(payload: AndroidSigningVaultPayload): EncryptedVaultEnvelope {
  const normalizedCert = normalizeSha256CertFingerprint(payload.certSha256);
  if (!normalizedCert) {
    throw new Error('Invalid SHA-256 certificate fingerprint.');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveAesKey(salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify({ ...payload, certSha256: normalizedCert }), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const publicMeta: AndroidSigningPublicMeta = {
    packageName: payload.packageName,
    keyAlias: payload.keyAlias,
    certSha256: normalizedCert,
    subjectDn: payload.subjectDn,
    keyAlgorithm: payload.keyAlgorithm,
    keySizeBits: payload.keySizeBits,
    validityDays: payload.validityDays,
    createdAtIso: payload.createdAtIso,
    vaultStorage: 'postgresql_and_encrypted_backup',
  };

  return {
    version: 1,
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    saltHex: salt.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    ciphertextBase64: encrypted.toString('base64'),
    publicMeta,
  };
}

export function decryptSigningVault(envelope: EncryptedVaultEnvelope): AndroidSigningVaultPayload {
  if (envelope.version !== 1 || envelope.cipher !== 'aes-256-gcm') {
    throw new Error('Unsupported signing vault envelope format.');
  }
  const salt = Buffer.from(envelope.saltHex, 'hex');
  const iv = Buffer.from(envelope.ivHex, 'hex');
  const authTag = Buffer.from(envelope.authTagHex, 'hex');
  const ciphertext = Buffer.from(envelope.ciphertextBase64, 'base64');
  const key = deriveAesKey(salt);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as AndroidSigningVaultPayload;
}

export async function saveSigningVaultDurably(
  payload: AndroidSigningVaultPayload
): Promise<{ backupPath: string; publicMeta: AndroidSigningPublicMeta }> {
  const envelope = encryptSigningVault(payload);
  const serializedEnvelope = JSON.stringify(envelope);
  const serializedMeta = JSON.stringify(envelope.publicMeta);

  // 1. Primary durable storage: Managed Cloud SQL PostgreSQL
  await db
    .insert(siteSettings)
    .values({
      key: ANDROID_SIGNING_VAULT_SETTING_KEY,
      value: serializedEnvelope,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: serializedEnvelope,
        updatedAt: new Date(),
      },
    });

  await db
    .insert(siteSettings)
    .values({
      key: ANDROID_SIGNING_CERT_META_SETTING_KEY,
      value: serializedMeta,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: serializedMeta,
        updatedAt: new Date(),
      },
    });

  // 2. Encrypted secondary backup in git-ignored storage/ directory (mode 0600)
  const backupPath = path.resolve(process.cwd(), ANDROID_SIGNING_BACKUP_REL_PATH);
  await fs.mkdir(path.dirname(backupPath), { recursive: true, mode: 0o700 });
  await fs.writeFile(backupPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(backupPath, 0o600).catch(() => {});

  return { backupPath, publicMeta: envelope.publicMeta };
}

export async function loadSigningVaultFromDatabase(): Promise<AndroidSigningVaultPayload | null> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, ANDROID_SIGNING_VAULT_SETTING_KEY))
    .limit(1);

  if (!row?.value) return null;
  const envelope = JSON.parse(row.value) as EncryptedVaultEnvelope;
  return decryptSigningVault(envelope);
}

export async function loadSigningVaultFromBackupFile(): Promise<AndroidSigningVaultPayload | null> {
  try {
    const backupPath = path.resolve(process.cwd(), ANDROID_SIGNING_BACKUP_REL_PATH);
    const raw = await fs.readFile(backupPath, 'utf8');
    const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;
    return decryptSigningVault(envelope);
  } catch {
    return null;
  }
}

let cachedCertMeta: { meta: AndroidSigningPublicMeta | null; loadedAtMs: number } | null = null;
const CERT_META_CACHE_TTL_MS = 60_000;

export async function loadPublicSigningCertMeta(): Promise<AndroidSigningPublicMeta | null> {
  if (cachedCertMeta && Date.now() - cachedCertMeta.loadedAtMs < CERT_META_CACHE_TTL_MS) {
    return cachedCertMeta.meta;
  }
  try {
    const [row] = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, ANDROID_SIGNING_CERT_META_SETTING_KEY))
      .limit(1);

    if (row?.value) {
      const parsed = JSON.parse(row.value) as AndroidSigningPublicMeta;
      const validSha = normalizeSha256CertFingerprint(parsed?.certSha256);
      if (validSha) {
        const clean: AndroidSigningPublicMeta = { ...parsed, certSha256: validSha };
        cachedCertMeta = { meta: clean, loadedAtMs: Date.now() };
        return clean;
      }
    }
  } catch {
    // Fallback below
  }

  try {
    const manifestPath = path.resolve(process.cwd(), 'server-releases', 'release-manifest.json');
    const raw = await fs.readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(raw) as { signingCertSha256?: string; packageName?: string };
    const validSha = normalizeSha256CertFingerprint(parsed?.signingCertSha256);
    if (validSha) {
      const fallbackMeta: AndroidSigningPublicMeta = {
        packageName: parsed.packageName || 'ai.daberha.android',
        keyAlias: 'daberha-release',
        certSha256: validSha,
        subjectDn: 'CN=DABERHA AI, OU=Mobile, O=DABERHA AI, L=Baghdad, C=IQ',
        keyAlgorithm: 'RSA',
        keySizeBits: 4096,
        validityDays: 10000,
        createdAtIso: new Date().toISOString(),
        vaultStorage: 'postgresql_and_encrypted_backup',
      };
      cachedCertMeta = { meta: fallbackMeta, loadedAtMs: Date.now() };
      return fallbackMeta;
    }
  } catch {
    // Ignore
  }

  cachedCertMeta = { meta: null, loadedAtMs: Date.now() };
  return null;
}

export function invalidateSigningCertMetaCache(): void {
  cachedCertMeta = null;
}
