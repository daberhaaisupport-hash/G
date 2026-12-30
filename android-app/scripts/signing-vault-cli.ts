/**
 * DABERHA AI — Server-Only Android Release Signing Vault CLI
 *
 * Usage (server shell only — NEVER exposed via HTTP):
 *   npx --yes tsx android-app/scripts/signing-vault-cli.ts --init-if-missing
 *   npx --yes tsx android-app/scripts/signing-vault-cli.ts --verify
 *   npx --yes tsx android-app/scripts/signing-vault-cli.ts --sign <unsigned.apk> <signed.apk>
 *
 * Security rules:
 * - Passwords and private keys are NEVER printed to stdout, stderr, or log files.
 * - Temporary decrypted keystores live under /tmp with mode 0600 only for the duration of
 *   the keytool/apksigner call and are immediately overwritten + unlinked in `finally`.
 */

import crypto from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  loadSigningVaultFromBackupFile,
  loadSigningVaultFromDatabase,
  saveSigningVaultDurably,
  type AndroidSigningVaultPayload,
} from '../../src/server/androidSigningVault.ts';

const KEY_ALIAS = 'daberha-release';
const PACKAGE_NAME = 'ai.daberha.android';
const SUBJECT_DN = 'CN=DABERHA AI, OU=Mobile, O=DABERHA AI, L=Baghdad, C=IQ';
const KEY_SIZE_BITS = 4096;
const VALIDITY_DAYS = 10000;

function resolveTool(name: string, fallback: string): string {
  return process.env[`DABERHA_${name.toUpperCase()}_BIN`] || fallback;
}

const KEYTOOL_BIN = resolveTool('keytool', '/tmp/android-toolchain/jdk/bin/keytool');
const APKSIGNER_BIN = resolveTool('apksigner', '/tmp/android-toolchain/android-sdk/build-tools/35.0.0/apksigner');
const AAPT2_BIN = resolveTool('aapt2', '/tmp/android-toolchain/android-sdk/build-tools/35.0.0/aapt2');
const ZIPALIGN_BIN = resolveTool('zipalign', '/tmp/android-toolchain/android-sdk/build-tools/35.0.0/zipalign');

async function secureDelete(filePath: string): Promise<void> {
  try {
    const stat = await fs.stat(filePath);
    if (stat.isFile() && stat.size > 0) {
      await fs.writeFile(filePath, crypto.randomBytes(stat.size));
    }
    await fs.unlink(filePath);
  } catch {
    // Ignore if already removed
  }
}

function extractSha256FromKeytoolOutput(output: string): string {
  const match = output.match(/SHA256:\s*([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){31})/);
  if (!match) {
    throw new Error('Could not extract SHA-256 fingerprint from keytool output.');
  }
  return match[1].toUpperCase();
}

async function initVaultIfMissing(): Promise<void> {
  const existing = await loadSigningVaultFromDatabase();
  if (existing) {
    console.log('VAULT_STATUS=ALREADY_EXISTS');
    console.log('KEY_ALIAS=' + existing.keyAlias);
    console.log('CERT_SHA256=' + existing.certSha256);
    console.log('KEY_SIZE_BITS=' + existing.keySizeBits);
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'daberha-ks-init-'));
  const tmpKs = path.join(tmpDir, 'daberha-release.p12');
  const keystorePassword = crypto.randomBytes(24).toString('base64url');
  const keyPassword = keystorePassword; // PKCS12 standard uses identical store & key password

  try {
    execFileSync(
      KEYTOOL_BIN,
      [
        '-genkeypair',
        '-storetype',
        'PKCS12',
        '-keystore',
        tmpKs,
        '-alias',
        KEY_ALIAS,
        '-keyalg',
        'RSA',
        '-keysize',
        String(KEY_SIZE_BITS),
        '-sigalg',
        'SHA256withRSA',
        '-validity',
        String(VALIDITY_DAYS),
        '-dname',
        SUBJECT_DN,
        '-storepass:env',
        'KS_PASS',
        '-keypass:env',
        'KEY_PASS',
      ],
      {
        env: { ...process.env, KS_PASS: keystorePassword, KEY_PASS: keyPassword },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    const listOut = execFileSync(
      KEYTOOL_BIN,
      ['-list', '-v', '-keystore', tmpKs, '-alias', KEY_ALIAS, '-storepass:env', 'KS_PASS'],
      {
        env: { ...process.env, KS_PASS: keystorePassword },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    const certSha256 = extractSha256FromKeytoolOutput(listOut);
    const ksBytes = await fs.readFile(tmpKs);

    const payload: AndroidSigningVaultPayload = {
      packageName: PACKAGE_NAME,
      keyAlias: KEY_ALIAS,
      keystorePassword,
      keyPassword,
      keystoreBase64: ksBytes.toString('base64'),
      certSha256,
      subjectDn: SUBJECT_DN,
      keyAlgorithm: 'RSA',
      keySizeBits: KEY_SIZE_BITS,
      validityDays: VALIDITY_DAYS,
      createdAtIso: new Date().toISOString(),
    };

    const saved = await saveSigningVaultDurably(payload);
    console.log('VAULT_STATUS=CREATED_AND_SAVED');
    console.log('PACKAGE_NAME=' + saved.publicMeta.packageName);
    console.log('KEY_ALIAS=' + saved.publicMeta.keyAlias);
    console.log('SUBJECT_DN=' + saved.publicMeta.subjectDn);
    console.log('KEY_ALGORITHM=' + saved.publicMeta.keyAlgorithm);
    console.log('KEY_SIZE_BITS=' + saved.publicMeta.keySizeBits);
    console.log('VALIDITY_DAYS=' + saved.publicMeta.validityDays);
    console.log('CERT_SHA256=' + saved.publicMeta.certSha256);
    console.log('BACKUP_PATH=' + saved.backupPath);
  } finally {
    await secureDelete(tmpKs);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function verifyVaultRestore(): Promise<void> {
  const fromDb = await loadSigningVaultFromDatabase();
  const fromFile = await loadSigningVaultFromBackupFile();
  if (!fromDb) {
    throw new Error('Signing vault not found in PostgreSQL.');
  }
  if (!fromFile) {
    throw new Error('Encrypted backup file not found or failed decryption.');
  }
  if (fromDb.certSha256 !== fromFile.certSha256 || fromDb.keystoreBase64 !== fromFile.keystoreBase64) {
    throw new Error('Mismatch between PostgreSQL vault and encrypted backup file.');
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'daberha-ks-verify-'));
  const tmpKs = path.join(tmpDir, 'restored.p12');
  try {
    await fs.writeFile(tmpKs, Buffer.from(fromDb.keystoreBase64, 'base64'), { mode: 0o600 });
    const listOut = execFileSync(
      KEYTOOL_BIN,
      ['-list', '-v', '-keystore', tmpKs, '-alias', fromDb.keyAlias, '-storepass:env', 'KS_PASS'],
      {
        env: { ...process.env, KS_PASS: fromDb.keystorePassword },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const verifiedSha = extractSha256FromKeytoolOutput(listOut);
    if (verifiedSha !== fromDb.certSha256) {
      throw new Error('Restored keystore fingerprint mismatch.');
    }
    const validMatch = listOut.match(/Valid from:\s*(.+)/);
    console.log('RESTORE_VERIFICATION=PASSED');
    console.log('DB_AND_BACKUP_MATCH=TRUE');
    console.log('KEY_ALIAS=' + fromDb.keyAlias);
    console.log('CERT_SHA256=' + verifiedSha);
    if (validMatch) {
      console.log('VALIDITY=' + validMatch[1].trim());
    }
  } finally {
    await secureDelete(tmpKs);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function signReleaseApk(unsignedPath: string, signedOutPath: string): Promise<void> {
  const vault = await loadSigningVaultFromDatabase();
  if (!vault) {
    throw new Error('Signing vault is not initialized in PostgreSQL.');
  }

  const resolvedIn = path.resolve(unsignedPath);
  const resolvedOut = path.resolve(signedOutPath);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'daberha-ks-sign-'));
  const tmpKs = path.join(tmpDir, 'release.p12');

  try {
    await fs.writeFile(tmpKs, Buffer.from(vault.keystoreBase64, 'base64'), { mode: 0o600 });

    // Confirm zipalign BEFORE signing (required for APK Signature Scheme v2/v3)
    execFileSync(ZIPALIGN_BIN, ['-c', '-p', '-v', '4', resolvedIn], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    execFileSync(
      APKSIGNER_BIN,
      [
        'sign',
        '--ks',
        tmpKs,
        '--ks-type',
        'PKCS12',
        '--ks-pass',
        'env:KS_PASS',
        '--ks-key-alias',
        vault.keyAlias,
        '--key-pass',
        'env:KEY_PASS',
        '--v1-signing-enabled',
        'true',
        '--v2-signing-enabled',
        'true',
        '--v3-signing-enabled',
        'true',
        '--out',
        resolvedOut,
        resolvedIn,
      ],
      {
        env: {
          ...process.env,
          JAVA_HOME: '/tmp/android-toolchain/jdk',
          PATH: `/tmp/android-toolchain/jdk/bin:${process.env.PATH || ''}`,
          KS_PASS: vault.keystorePassword,
          KEY_PASS: vault.keyPassword,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    const verifyOut = execFileSync(
      APKSIGNER_BIN,
      ['verify', '--verbose', '--print-certs', resolvedOut],
      {
        env: {
          ...process.env,
          JAVA_HOME: '/tmp/android-toolchain/jdk',
          PATH: `/tmp/android-toolchain/jdk/bin:${process.env.PATH || ''}`,
        },
        encoding: 'utf8',
      }
    );

    const badgingOut = execFileSync(AAPT2_BIN, ['dump', 'badging', resolvedOut], {
      encoding: 'utf8',
    });

    const apkBytes = await fs.readFile(resolvedOut);
    const apkSha256 = crypto.createHash('sha256').update(apkBytes).digest('hex');

    console.log('SIGN_STATUS=SUCCESS');
    console.log('SIGNED_APK_PATH=' + resolvedOut);
    console.log('SIGNED_APK_BYTES=' + apkBytes.byteLength);
    console.log('SIGNED_APK_SHA256=' + apkSha256);
    console.log('CERT_SHA256=' + vault.certSha256);
    console.log('--- BADGING ---');
    console.log(
      badgingOut
        .split('\n')
        .filter((l) => /^(package:|sdkVersion:|targetSdkVersion:|application-label:|application-debuggable)/.test(l))
        .join('\n')
    );
    console.log('--- APKSIGNER VERIFY ---');
    console.log(verifyOut.trim());
  } finally {
    await secureDelete(tmpKs);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--init-if-missing') {
    await initVaultIfMissing();
  } else if (args[0] === '--verify') {
    await verifyVaultRestore();
  } else if (args[0] === '--sign' && args[1] && args[2]) {
    await signReleaseApk(args[1], args[2]);
  } else {
    console.error('Usage: --init-if-missing | --verify | --sign <unsigned.apk> <signed.apk>');
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('SIGNING_VAULT_ERROR:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
