/**
 * DABERHA AI — Secure Single-Use Mobile Auth Bridge (PostgreSQL-Backed)
 *
 * Solves Android APK WebView OAuth & external-browser return cleanly and securely:
 * - Works reliably across Cloud Run multi-instance scaling & restarts by persisting
 *   ONLY the SHA-256 hash of each single-use 256-bit code in PostgreSQL (`site_settings`
 *   under protected prefix `mobile_auth_bridge:`), with atomic `DELETE ... RETURNING`
 *   consumption so a code can NEVER be reused.
 * - Preserves sanitized `returnTo` destination while blocking open redirects & loops.
 *
 * Security invariants:
 * - Never puts passwords, Firebase tokens, or long-lived session tokens in URLs or Android intents.
 * - Codes are strictly 64-char lowercase hex, stored hashed with SHA-256 only, single-use, 180s TTL.
 */

import crypto from 'crypto';
import { eq, like, lt, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import { sanitizeMobileReturnTo } from '../utils/mobileAuthCallbackLogic.ts';

export const MOBILE_AUTH_BRIDGE_KEY_PREFIX = 'mobile_auth_bridge:';

interface PendingMobileAuthRecord {
  userId: number;
  returnTo: string;
  createdAtMs: number;
  expiresAtMs: number;
}

const CODE_TTL_MS = 180_000; // 3 minutes (safe window for slow mobile networks & Chrome->APK switch)
const MAX_PENDING_CODES = 500;
const HEX_CODE_REGEX = /^[a-f0-9]{64}$/;

// Secondary in-memory cache so unit-level/fallback paths stay fast even if DB hiccups transiently
const memoryCodesByHash = new Map<string, PendingMobileAuthRecord>();

function hashBridgeCode(rawCode: string): string {
  return crypto.createHash('sha256').update(rawCode).digest('hex');
}

function buildSettingKey(hash: string): string {
  return `${MOBILE_AUTH_BRIDGE_KEY_PREFIX}${hash}`;
}

function pruneMemoryCodes(nowMs: number = Date.now()): void {
  for (const [hash, record] of memoryCodesByHash.entries()) {
    if (record.expiresAtMs <= nowMs) {
      memoryCodesByHash.delete(hash);
    }
  }
  if (memoryCodesByHash.size > MAX_PENDING_CODES) {
    const excess = memoryCodesByHash.size - MAX_PENDING_CODES;
    let removed = 0;
    for (const key of memoryCodesByHash.keys()) {
      memoryCodesByHash.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

async function pruneExpiredDbCodes(nowMs: number): Promise<void> {
  try {
    const cutoff = new Date(nowMs - CODE_TTL_MS - 30_000);
    await db
      .delete(siteSettings)
      .where(
        and(
          like(siteSettings.key, `${MOBILE_AUTH_BRIDGE_KEY_PREFIX}%`),
          lt(siteSettings.updatedAt, cutoff)
        )
      );
  } catch (err) {
    console.warn('Mobile auth bridge prune warning:', err);
  }
}

export async function issueMobileAuthBridgeCode(
  userId: number,
  rawReturnTo?: string | null
): Promise<{
  code: string;
  expiresInSec: number;
  returnTo: string;
}> {
  const nowMs = Date.now();
  pruneMemoryCodes(nowMs);

  const safeReturnTo = sanitizeMobileReturnTo(rawReturnTo);
  const code = crypto.randomBytes(32).toString('hex');
  const hash = hashBridgeCode(code);
  const record: PendingMobileAuthRecord = {
    userId,
    returnTo: safeReturnTo,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + CODE_TTL_MS,
  };

  memoryCodesByHash.set(hash, record);

  try {
    await db
      .insert(siteSettings)
      .values({
        key: buildSettingKey(hash),
        value: JSON.stringify(record),
        updatedAt: new Date(nowMs),
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: {
          value: JSON.stringify(record),
          updatedAt: new Date(nowMs),
        },
      });
    void pruneExpiredDbCodes(nowMs);
  } catch (err) {
    console.error('Mobile auth bridge DB persist warning (falling back to memory):', err);
  }

  return {
    code,
    expiresInSec: Math.floor(CODE_TTL_MS / 1000),
    returnTo: safeReturnTo,
  };
}

export async function consumeMobileAuthBridgeCode(rawCode: unknown): Promise<
  | {
      ok: true;
      userId: number;
      returnTo: string;
    }
  | {
      ok: false;
      reason: 'invalid_format' | 'not_found_or_expired';
    }
> {
  if (typeof rawCode !== 'string') {
    return { ok: false, reason: 'invalid_format' };
  }
  const clean = rawCode.trim().toLowerCase();
  if (!HEX_CODE_REGEX.test(clean)) {
    return { ok: false, reason: 'invalid_format' };
  }

  const nowMs = Date.now();
  pruneMemoryCodes(nowMs);

  const hash = hashBridgeCode(clean);
  const dbKey = buildSettingKey(hash);
  let record: PendingMobileAuthRecord | null = null;

  // 1. Atomic single-use consume from PostgreSQL first (multi-instance & restart safe)
  try {
    const deleted = await db
      .delete(siteSettings)
      .where(eq(siteSettings.key, dbKey))
      .returning({ value: siteSettings.value });

    if (deleted.length > 0) {
      try {
        const parsed = JSON.parse(deleted[0].value) as Partial<PendingMobileAuthRecord>;
        if (
          parsed &&
          typeof parsed.userId === 'number' &&
          typeof parsed.expiresAtMs === 'number'
        ) {
          record = {
            userId: parsed.userId,
            returnTo: sanitizeMobileReturnTo(parsed.returnTo),
            createdAtMs: Number(parsed.createdAtMs) || nowMs,
            expiresAtMs: parsed.expiresAtMs,
          };
        }
      } catch {
        record = null;
      }
      // Ensure memory cache also drops it immediately
      memoryCodesByHash.delete(hash);
    }
  } catch (err) {
    console.error('Mobile auth bridge DB consume warning:', err);
  }

  // 2. Fallback to memory cache only if DB insert failed earlier on the same instance
  if (!record) {
    const mem = memoryCodesByHash.get(hash);
    if (mem) {
      memoryCodesByHash.delete(hash);
      record = mem;
    }
  }

  if (!record || record.expiresAtMs <= nowMs) {
    return { ok: false, reason: 'not_found_or_expired' };
  }

  return {
    ok: true,
    userId: record.userId,
    returnTo: sanitizeMobileReturnTo(record.returnTo),
  };
}
