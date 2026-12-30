/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — Encrypted Server-Only Credential Vault
 *
 * Encrypts all connected platform API tokens, bot tokens, webhooks, app passwords,
 * and the optional official Adsterra Publisher API key with AES-256-GCM + scrypt KDF
 * before persisting to PostgreSQL `site_settings`.
 *
 * Plaintext secrets are NEVER returned to any frontend endpoint or log.
 */

import crypto from 'crypto';

export interface PromotionEncryptedEnvelope {
  v: 1;
  cipher: 'aes-256-gcm';
  saltHex: string;
  ivHex: string;
  authTagHex: string;
  ciphertextBase64: string;
}

function resolvePromotionVaultMasterSecret(): string {
  const explicit = process.env.PROMOTION_VAULT_KEY?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  const fallbackParts = [
    process.env.SQL_PASSWORD || '',
    process.env.SQL_DB_NAME || '',
    process.env.SQL_USER || '',
    process.env.JWT_SECRET || '',
    'daberha-ai-global-promotion-vault-v1',
  ];
  return fallbackParts.join('|');
}

function deriveKey(salt: Buffer): Buffer {
  const secret = resolvePromotionVaultMasterSecret();
  return crypto.scryptSync(secret, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function encryptPromotionSecretObject<T extends Record<string, unknown>>(
  payload: T
): PromotionEncryptedEnvelope {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    v: 1,
    cipher: 'aes-256-gcm',
    saltHex: salt.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    ciphertextBase64: encrypted.toString('base64'),
  };
}

export function decryptPromotionSecretObject<T extends Record<string, unknown>>(
  envelope: PromotionEncryptedEnvelope
): T {
  const salt = Buffer.from(envelope.saltHex, 'hex');
  const iv = Buffer.from(envelope.ivHex, 'hex');
  const authTag = Buffer.from(envelope.authTagHex, 'hex');
  const ciphertext = Buffer.from(envelope.ciphertextBase64, 'base64');
  const key = deriveKey(salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export function maskSecretHint(secret: string): string {
  const trimmed = String(secret || '').trim();
  if (!trimmed) return '••••';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}
