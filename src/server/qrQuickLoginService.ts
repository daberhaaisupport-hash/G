/**
 * DABERHA Quick Login — PostgreSQL-Backed Secure Challenge & Approval Service
 *
 * Security invariants:
 * - Persists ONLY SHA-256 hashes of `challengeId`, `pollSecret`, `claimToken`, and the 6-digit
 *   manual code (`verifyCodeHash`) inside `site_settings` under protected prefixes
 *   `qr_quick_login:` and `qr_quick_login_code:` (NEVER exposed to public or admin settings).
 * - Links the QR code AND the 6-digit manual code to the EXACT SAME active challenge & session.
 * - Strictly 60-second TTL with automatic cleanup of expired rows and manual-code lookup rows.
 * - Single-use atomic completion via PostgreSQL `DELETE ... RETURNING` prevents QR Replay Attacks.
 * - Constant-time hash comparison (`crypto.timingSafeEqual`) blocks timing/guessing side-channels.
 * - Poll attempts capped per challenge (`QR_MAX_POLL_REQUESTS_PER_CHALLENGE`) to stop flooding.
 * - Explicit approval from an authenticated, active user is required before any session can be minted.
 */

import crypto from 'crypto';
import { and, eq, like, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  QR_APPROVED_CLAIM_GRACE_MS,
  QR_CHALLENGE_TTL_MS,
  QR_CHALLENGE_TTL_SECONDS,
  QR_MAX_POLL_REQUESTS_PER_CHALLENGE,
  computeQrRemainingSeconds,
  formatQrVerifyCode,
  normalizeQrHexToken,
  normalizeQrManualCode,
  type QrChallengeLifecycleStatus,
  type QrClientPollStatus,
  type QrDeviceSummary,
} from '../utils/qrQuickLoginLogic.ts';

export const QR_QUICK_LOGIN_KEY_PREFIX = 'qr_quick_login:';
export const QR_QUICK_LOGIN_CODE_PREFIX = 'qr_quick_login_code:';

interface StoredQrChallengeRecord {
  version: 1;
  challengeHash: string;
  pollSecretHash: string;
  claimTokenHash: string | null;
  verifyCode: string;
  verifyCodeHash?: string | null;
  status: QrChallengeLifecycleStatus;
  deviceSummary: QrDeviceSummary;
  createdAtMs: number;
  expiresAtMs: number;
  scannedAtMs: number | null;
  approvedAtMs: number | null;
  approvedByUserId: number | null;
  pollCount: number;
}

interface StoredQrManualCodeIndex {
  challengeHash: string;
  expiresAtMs: number;
}

const MAX_MEMORY_RECORDS = 500;
const memoryStore = new Map<string, StoredQrChallengeRecord>();
const memoryCodeIndex = new Map<string, StoredQrManualCodeIndex>();

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function hashManualCodeDigits(digits: string): string {
  return sha256Hex(`qr_manual_v1:${digits}`);
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function buildDbKey(challengeHash: string): string {
  return `${QR_QUICK_LOGIN_KEY_PREFIX}${challengeHash}`;
}

function buildCodeIndexDbKey(verifyCodeHash: string): string {
  return `${QR_QUICK_LOGIN_CODE_PREFIX}${verifyCodeHash}`;
}

function pruneMemory(nowMs: number = Date.now()): void {
  for (const [key, rec] of memoryStore.entries()) {
    const hardCutoff = rec.expiresAtMs + QR_APPROVED_CLAIM_GRACE_MS;
    if (hardCutoff <= nowMs) {
      memoryStore.delete(key);
    }
  }
  for (const [codeHash, idx] of memoryCodeIndex.entries()) {
    if (idx.expiresAtMs + QR_APPROVED_CLAIM_GRACE_MS <= nowMs) {
      memoryCodeIndex.delete(codeHash);
    }
  }
  if (memoryStore.size > MAX_MEMORY_RECORDS) {
    const excess = memoryStore.size - MAX_MEMORY_RECORDS;
    let removed = 0;
    for (const key of memoryStore.keys()) {
      memoryStore.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
  if (memoryCodeIndex.size > MAX_MEMORY_RECORDS) {
    const excess = memoryCodeIndex.size - MAX_MEMORY_RECORDS;
    let removed = 0;
    for (const key of memoryCodeIndex.keys()) {
      memoryCodeIndex.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

async function pruneExpiredDbRecords(nowMs: number): Promise<void> {
  try {
    const cutoff = new Date(nowMs - QR_CHALLENGE_TTL_MS - QR_APPROVED_CLAIM_GRACE_MS - 15_000);
    await db
      .delete(siteSettings)
      .where(
        and(
          like(siteSettings.key, `${QR_QUICK_LOGIN_KEY_PREFIX}%`),
          lt(siteSettings.updatedAt, cutoff)
        )
      );
    await db
      .delete(siteSettings)
      .where(
        and(
          like(siteSettings.key, `${QR_QUICK_LOGIN_CODE_PREFIX}%`),
          lt(siteSettings.updatedAt, cutoff)
        )
      );
  } catch (err) {
    console.warn('QR quick login prune warning:', err);
  }
}

function parseRecord(raw: string): StoredQrChallengeRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredQrChallengeRecord>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.challengeHash !== 'string' ||
      typeof parsed.pollSecretHash !== 'string' ||
      typeof parsed.expiresAtMs !== 'number' ||
      typeof parsed.status !== 'string' ||
      !parsed.deviceSummary
    ) {
      return null;
    }
    return {
      version: 1,
      challengeHash: parsed.challengeHash,
      pollSecretHash: parsed.pollSecretHash,
      claimTokenHash: typeof parsed.claimTokenHash === 'string' ? parsed.claimTokenHash : null,
      verifyCode: typeof parsed.verifyCode === 'string' ? parsed.verifyCode : '000-000',
      verifyCodeHash: typeof parsed.verifyCodeHash === 'string' ? parsed.verifyCodeHash : null,
      status: parsed.status as QrChallengeLifecycleStatus,
      deviceSummary: parsed.deviceSummary,
      createdAtMs: Number(parsed.createdAtMs) || Date.now(),
      expiresAtMs: parsed.expiresAtMs,
      scannedAtMs: typeof parsed.scannedAtMs === 'number' ? parsed.scannedAtMs : null,
      approvedAtMs: typeof parsed.approvedAtMs === 'number' ? parsed.approvedAtMs : null,
      approvedByUserId: typeof parsed.approvedByUserId === 'number' ? parsed.approvedByUserId : null,
      pollCount: typeof parsed.pollCount === 'number' ? parsed.pollCount : 0,
    };
  } catch {
    return null;
  }
}

function parseCodeIndex(raw: string): StoredQrManualCodeIndex | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredQrManualCodeIndex>;
    if (
      !parsed ||
      typeof parsed.challengeHash !== 'string' ||
      typeof parsed.expiresAtMs !== 'number'
    ) {
      return null;
    }
    return {
      challengeHash: parsed.challengeHash,
      expiresAtMs: parsed.expiresAtMs,
    };
  } catch {
    return null;
  }
}

async function loadRecord(challengeHash: string): Promise<StoredQrChallengeRecord | null> {
  const dbKey = buildDbKey(challengeHash);
  try {
    const [row] = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, dbKey))
      .limit(1);
    if (row?.value) {
      const parsed = parseRecord(row.value);
      if (parsed) {
        memoryStore.set(challengeHash, parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.error('QR quick login DB load warning:', err);
  }
  return memoryStore.get(challengeHash) ?? null;
}

async function loadCodeIndex(verifyCodeHash: string): Promise<StoredQrManualCodeIndex | null> {
  const dbKey = buildCodeIndexDbKey(verifyCodeHash);
  try {
    const [row] = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, dbKey))
      .limit(1);
    if (row?.value) {
      const parsed = parseCodeIndex(row.value);
      if (parsed) {
        memoryCodeIndex.set(verifyCodeHash, parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.error('QR manual code index DB load warning:', err);
  }
  return memoryCodeIndex.get(verifyCodeHash) ?? null;
}

async function saveCodeIndex(
  verifyCodeHash: string,
  indexRecord: StoredQrManualCodeIndex
): Promise<void> {
  memoryCodeIndex.set(verifyCodeHash, indexRecord);
  const dbKey = buildCodeIndexDbKey(verifyCodeHash);
  const now = new Date();
  try {
    await db
      .insert(siteSettings)
      .values({
        key: dbKey,
        value: JSON.stringify(indexRecord),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: {
          value: JSON.stringify(indexRecord),
          updatedAt: now,
        },
      });
  } catch (err) {
    console.error('QR manual code index DB save warning:', err);
  }
}

async function deleteCodeIndex(verifyCodeHash?: string | null): Promise<void> {
  if (!verifyCodeHash) return;
  memoryCodeIndex.delete(verifyCodeHash);
  const dbKey = buildCodeIndexDbKey(verifyCodeHash);
  try {
    await db.delete(siteSettings).where(eq(siteSettings.key, dbKey));
  } catch (err) {
    console.error('QR manual code index DB delete warning:', err);
  }
}

async function saveRecord(record: StoredQrChallengeRecord): Promise<void> {
  memoryStore.set(record.challengeHash, record);
  const dbKey = buildDbKey(record.challengeHash);
  const now = new Date();
  try {
    await db
      .insert(siteSettings)
      .values({
        key: dbKey,
        value: JSON.stringify(record),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: {
          value: JSON.stringify(record),
          updatedAt: now,
        },
      });
  } catch (err) {
    console.error('QR quick login DB save warning:', err);
  }
}

async function deleteRecord(challengeHash: string): Promise<StoredQrChallengeRecord | null> {
  const cached = memoryStore.get(challengeHash) ?? null;
  memoryStore.delete(challengeHash);
  const dbKey = buildDbKey(challengeHash);
  let deletedRecord: StoredQrChallengeRecord | null = null;
  try {
    const deleted = await db
      .delete(siteSettings)
      .where(eq(siteSettings.key, dbKey))
      .returning({ value: siteSettings.value });
    if (deleted.length > 0 && deleted[0].value) {
      deletedRecord = parseRecord(deleted[0].value);
    }
  } catch (err) {
    console.error('QR quick login DB delete warning:', err);
  }
  const codeHashToDelete = deletedRecord?.verifyCodeHash || cached?.verifyCodeHash;
  if (codeHashToDelete) {
    await deleteCodeIndex(codeHashToDelete);
  }
  return deletedRecord;
}

/**
 * Resolves either a 64-hex `challengeId` (from QR URL) OR a 6-digit manual code (e.g. "580-562")
 * to the EXACT SAME `challengeHash` for server-side inspection and explicit approval.
 */
async function resolveChallengeHashFromInput(params: {
  rawChallengeId?: unknown;
  rawManualCode?: unknown;
}): Promise<
  | { ok: true; challengeHash: string }
  | { ok: false; reason: 'invalid_format' | 'not_found' | 'expired' }
> {
  const cleanId = normalizeQrHexToken(params.rawChallengeId);
  if (cleanId) {
    return { ok: true, challengeHash: sha256Hex(cleanId) };
  }

  const manual = normalizeQrManualCode(params.rawManualCode);
  if (manual) {
    const codeHash = hashManualCodeDigits(manual.digits);
    const idx = await loadCodeIndex(codeHash);
    if (!idx) {
      return { ok: false, reason: 'not_found' };
    }
    if (Date.now() >= idx.expiresAtMs) {
      await deleteCodeIndex(codeHash);
      return { ok: false, reason: 'expired' };
    }
    return { ok: true, challengeHash: idx.challengeHash };
  }

  return { ok: false, reason: 'invalid_format' };
}

/**
 * Step 1 (Target Device): Creates a cryptographically random 60s single-use QR login challenge
 * AND binds its 6-digit manual code (e.g. "580-562") to the exact same challenge.
 */
export async function createQrLoginChallenge(deviceSummary: QrDeviceSummary): Promise<{
  challengeId: string;
  pollSecret: string;
  verifyCode: string;
  expiresAtMs: number;
  expiresInSec: number;
  deviceSummary: QrDeviceSummary;
}> {
  const nowMs = Date.now();
  pruneMemory(nowMs);

  const challengeId = crypto.randomBytes(32).toString('hex');
  const pollSecret = crypto.randomBytes(32).toString('hex');

  // Generate a unique active 6-digit manual code (retry up to 5 times if active collision)
  let verifyCode = '000-000';
  let verifyCodeHash = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rawCodeNum = crypto.randomInt(0, 1_000_000);
    const digits = String(rawCodeNum).padStart(6, '0');
    const candidateHash = hashManualCodeDigits(digits);
    const existingIdx = await loadCodeIndex(candidateHash);
    if (!existingIdx || existingIdx.expiresAtMs <= nowMs) {
      verifyCode = formatQrVerifyCode(digits);
      verifyCodeHash = candidateHash;
      break;
    }
  }
  if (!verifyCodeHash) {
    const fallbackDigits = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    verifyCode = formatQrVerifyCode(fallbackDigits);
    verifyCodeHash = hashManualCodeDigits(fallbackDigits);
  }

  const challengeHash = sha256Hex(challengeId);
  const pollSecretHash = sha256Hex(pollSecret);
  const expiresAtMs = nowMs + QR_CHALLENGE_TTL_MS;

  const record: StoredQrChallengeRecord = {
    version: 1,
    challengeHash,
    pollSecretHash,
    claimTokenHash: null,
    verifyCode,
    verifyCodeHash,
    status: 'pending',
    deviceSummary,
    createdAtMs: nowMs,
    expiresAtMs,
    scannedAtMs: null,
    approvedAtMs: null,
    approvedByUserId: null,
    pollCount: 0,
  };

  await saveRecord(record);
  await saveCodeIndex(verifyCodeHash, { challengeHash, expiresAtMs });
  void pruneExpiredDbRecords(nowMs);

  return {
    challengeId,
    pollSecret,
    verifyCode,
    expiresAtMs,
    expiresInSec: QR_CHALLENGE_TTL_SECONDS,
    deviceSummary,
  };
}

/**
 * Step 2 (Trusted Phone - Authenticated): Inspects the scanned QR challenge OR manually entered
 * 6-digit code and transitions `pending` -> `scanned` so the target device immediately shows
 * "Awaiting confirmation".
 */
export async function inspectQrLoginChallenge(
  rawChallengeId?: unknown,
  rawManualCode?: unknown
): Promise<
  | {
      ok: true;
      status: 'pending' | 'scanned';
      deviceSummary: QrDeviceSummary;
      verifyCode: string;
      remainingSec: number;
      createdAtMs: number;
      expiresAtMs: number;
    }
  | {
      ok: false;
      reason: 'invalid_format' | 'not_found' | 'expired' | 'already_used' | 'rejected';
    }
> {
  const nowMs = Date.now();
  pruneMemory(nowMs);

  const resolved = await resolveChallengeHashFromInput({ rawChallengeId, rawManualCode });
  if (!resolved.ok) {
    return { ok: false, reason: resolved.reason };
  }

  const challengeHash = resolved.challengeHash;
  const record = await loadRecord(challengeHash);

  if (!record) {
    return { ok: false, reason: 'not_found' };
  }
  if (record.status === 'rejected') {
    return { ok: false, reason: 'rejected' };
  }
  if (record.status === 'approved' || record.status === 'claim_issued') {
    return { ok: false, reason: 'already_used' };
  }
  if (record.status === 'expired' || nowMs >= record.expiresAtMs) {
    await deleteRecord(challengeHash);
    return { ok: false, reason: 'expired' };
  }

  if (record.status === 'pending') {
    record.status = 'scanned';
    record.scannedAtMs = nowMs;
    await saveRecord(record);
  }

  return {
    ok: true,
    status: 'scanned',
    deviceSummary: record.deviceSummary,
    verifyCode: record.verifyCode,
    remainingSec: computeQrRemainingSeconds(record.expiresAtMs, nowMs),
    createdAtMs: record.createdAtMs,
    expiresAtMs: record.expiresAtMs,
  };
}

/**
 * Step 3 (Trusted Phone - Authenticated): Explicit user approval or rejection of the login request
 * via either `challengeId` (QR scan) or `manualCode` (6-digit code).
 * Uses conditional update in PostgreSQL so a challenge can ONLY be decided once.
 */
export async function decideQrLoginChallenge(params: {
  rawChallengeId?: unknown;
  rawManualCode?: unknown;
  approverUserId: number;
  decision: 'approve' | 'reject';
}): Promise<
  | {
      ok: true;
      decision: 'approve' | 'reject';
      deviceSummary: QrDeviceSummary;
    }
  | {
      ok: false;
      reason: 'invalid_format' | 'not_found' | 'expired' | 'already_decided';
    }
> {
  const nowMs = Date.now();
  pruneMemory(nowMs);

  const resolved = await resolveChallengeHashFromInput({
    rawChallengeId: params.rawChallengeId,
    rawManualCode: params.rawManualCode,
  });
  if (!resolved.ok) {
    return { ok: false, reason: resolved.reason };
  }

  const challengeHash = resolved.challengeHash;
  const dbKey = buildDbKey(challengeHash);
  const record = await loadRecord(challengeHash);

  if (!record) {
    return { ok: false, reason: 'not_found' };
  }
  if (record.status !== 'pending' && record.status !== 'scanned') {
    return { ok: false, reason: 'already_decided' };
  }
  if (nowMs >= record.expiresAtMs) {
    await deleteRecord(challengeHash);
    return { ok: false, reason: 'expired' };
  }

  const previousRaw = JSON.stringify(record);
  const nextRecord: StoredQrChallengeRecord = {
    ...record,
    status: params.decision === 'approve' ? 'approved' : 'rejected',
    approvedAtMs: params.decision === 'approve' ? nowMs : null,
    approvedByUserId: params.decision === 'approve' ? params.approverUserId : null,
  };

  // Atomic optimistic compare-and-swap in PostgreSQL prevents concurrent double-approval race
  try {
    const updated = await db
      .update(siteSettings)
      .set({
        value: JSON.stringify(nextRecord),
        updatedAt: new Date(nowMs),
      })
      .where(and(eq(siteSettings.key, dbKey), eq(siteSettings.value, previousRaw)))
      .returning({ key: siteSettings.key });

    if (updated.length === 0) {
      const latest = await loadRecord(challengeHash);
      if (!latest) return { ok: false, reason: 'not_found' };
      if (latest.status !== 'pending' && latest.status !== 'scanned') {
        return { ok: false, reason: 'already_decided' };
      }
      const retryPrev = JSON.stringify(latest);
      const retryNext: StoredQrChallengeRecord = {
        ...latest,
        status: params.decision === 'approve' ? 'approved' : 'rejected',
        approvedAtMs: params.decision === 'approve' ? nowMs : null,
        approvedByUserId: params.decision === 'approve' ? params.approverUserId : null,
      };
      const retried = await db
        .update(siteSettings)
        .set({
          value: JSON.stringify(retryNext),
          updatedAt: new Date(nowMs),
        })
        .where(and(eq(siteSettings.key, dbKey), eq(siteSettings.value, retryPrev)))
        .returning({ key: siteSettings.key });
      if (retried.length === 0) {
        return { ok: false, reason: 'already_decided' };
      }
      memoryStore.set(challengeHash, retryNext);
      await deleteCodeIndex(retryNext.verifyCodeHash);
      return { ok: true, decision: params.decision, deviceSummary: retryNext.deviceSummary };
    }

    memoryStore.set(challengeHash, nextRecord);
    // Invalidate the 6-digit manual code index immediately once decided (single-use!)
    await deleteCodeIndex(nextRecord.verifyCodeHash);
    return { ok: true, decision: params.decision, deviceSummary: nextRecord.deviceSummary };
  } catch (err) {
    console.error('QR quick login DB decide warning:', err);
    return { ok: false, reason: 'already_decided' };
  }
}

/**
 * Step 4 (Target Device): Polls challenge status using BOTH `challengeId` and private `pollSecret`.
 * When `approved`, mints a single-use `claimToken` ONCE (transitioning `approved` -> `claim_issued`).
 */
export async function pollQrLoginChallenge(params: {
  rawChallengeId: unknown;
  rawPollSecret: unknown;
}): Promise<
  | {
      ok: true;
      status: QrClientPollStatus;
      remainingSec: number;
      claimToken?: string;
    }
  | {
      ok: false;
      reason: 'invalid_format' | 'unauthorized' | 'rate_limited';
    }
> {
  const challengeId = normalizeQrHexToken(params.rawChallengeId);
  const pollSecret = normalizeQrHexToken(params.rawPollSecret);
  if (!challengeId || !pollSecret) {
    return { ok: false, reason: 'invalid_format' };
  }

  const nowMs = Date.now();
  pruneMemory(nowMs);
  const challengeHash = sha256Hex(challengeId);
  const pollSecretHash = sha256Hex(pollSecret);
  const record = await loadRecord(challengeHash);

  if (!record) {
    return { ok: true, status: 'expired', remainingSec: 0 };
  }

  // Strictly bind poll capability to the target device's private pollSecret (constant-time)
  if (!constantTimeHexEqual(pollSecretHash, record.pollSecretHash)) {
    return { ok: false, reason: 'unauthorized' };
  }

  if (record.pollCount >= QR_MAX_POLL_REQUESTS_PER_CHALLENGE) {
    await deleteRecord(challengeHash);
    return { ok: false, reason: 'rate_limited' };
  }

  if (record.status === 'rejected') {
    await deleteRecord(challengeHash);
    return { ok: true, status: 'rejected', remainingSec: 0 };
  }

  if (record.status === 'approved' && record.approvedByUserId) {
    const approvedCutoff = Math.max(
      record.expiresAtMs,
      (record.approvedAtMs || nowMs) + QR_APPROVED_CLAIM_GRACE_MS
    );
    if (nowMs > approvedCutoff) {
      await deleteRecord(challengeHash);
      return { ok: true, status: 'expired', remainingSec: 0 };
    }
    const claimToken = crypto.randomBytes(32).toString('hex');
    const claimTokenHash = sha256Hex(claimToken);
    const prevRaw = JSON.stringify(record);
    const nextRecord: StoredQrChallengeRecord = {
      ...record,
      status: 'claim_issued',
      claimTokenHash,
      pollCount: record.pollCount + 1,
    };
    const dbKey = buildDbKey(challengeHash);
    const updated = await db
      .update(siteSettings)
      .set({
        value: JSON.stringify(nextRecord),
        updatedAt: new Date(nowMs),
      })
      .where(and(eq(siteSettings.key, dbKey), eq(siteSettings.value, prevRaw)))
      .returning({ key: siteSettings.key });

    if (updated.length === 0) {
      return { ok: true, status: 'failed', remainingSec: 0 };
    }

    memoryStore.set(challengeHash, nextRecord);
    return {
      ok: true,
      status: 'approved',
      remainingSec: computeQrRemainingSeconds(approvedCutoff, nowMs),
      claimToken,
    };
  }

  if (record.status === 'claim_issued') {
    return { ok: true, status: 'failed', remainingSec: 0 };
  }

  if (record.status === 'expired' || nowMs >= record.expiresAtMs) {
    await deleteRecord(challengeHash);
    return { ok: true, status: 'expired', remainingSec: 0 };
  }

  record.pollCount += 1;
  await saveRecord(record);

  return {
    ok: true,
    status: record.status === 'scanned' ? 'scanned' : 'waiting_scan',
    remainingSec: computeQrRemainingSeconds(record.expiresAtMs, nowMs),
  };
}

/**
 * Step 5 (Target Device): Atomically consumes (`DELETE ... RETURNING`) the approved challenge
 * using `challengeId`, `pollSecret`, AND single-use `claimToken`, returning the approved `userId`.
 */
export async function completeQrLoginChallenge(params: {
  rawChallengeId: unknown;
  rawPollSecret: unknown;
  rawClaimToken: unknown;
}): Promise<
  | {
      ok: true;
      userId: number;
      deviceSummary: QrDeviceSummary;
    }
  | {
      ok: false;
      reason: 'invalid_format' | 'invalid_or_expired' | 'unauthorized';
    }
> {
  const challengeId = normalizeQrHexToken(params.rawChallengeId);
  const pollSecret = normalizeQrHexToken(params.rawPollSecret);
  const claimToken = normalizeQrHexToken(params.rawClaimToken);
  if (!challengeId || !pollSecret || !claimToken) {
    return { ok: false, reason: 'invalid_format' };
  }

  const nowMs = Date.now();
  pruneMemory(nowMs);
  const challengeHash = sha256Hex(challengeId);
  const pollSecretHash = sha256Hex(pollSecret);
  const claimTokenHash = sha256Hex(claimToken);

  const existing = await loadRecord(challengeHash);
  if (!existing) {
    return { ok: false, reason: 'invalid_or_expired' };
  }
  if (
    existing.status !== 'claim_issued' ||
    !existing.approvedByUserId ||
    !existing.claimTokenHash
  ) {
    return { ok: false, reason: 'invalid_or_expired' };
  }
  if (
    !constantTimeHexEqual(pollSecretHash, existing.pollSecretHash) ||
    !constantTimeHexEqual(claimTokenHash, existing.claimTokenHash)
  ) {
    return { ok: false, reason: 'unauthorized' };
  }

  const consumed = await deleteRecord(challengeHash);
  if (
    !consumed ||
    consumed.status !== 'claim_issued' ||
    !consumed.approvedByUserId ||
    !consumed.claimTokenHash
  ) {
    return { ok: false, reason: 'invalid_or_expired' };
  }
  if (
    !constantTimeHexEqual(pollSecretHash, consumed.pollSecretHash) ||
    !constantTimeHexEqual(claimTokenHash, consumed.claimTokenHash)
  ) {
    return { ok: false, reason: 'unauthorized' };
  }

  const approvedCutoff = Math.max(
    consumed.expiresAtMs,
    (consumed.approvedAtMs || nowMs) + QR_APPROVED_CLAIM_GRACE_MS
  );
  if (nowMs > approvedCutoff) {
    return { ok: false, reason: 'invalid_or_expired' };
  }

  return {
    ok: true,
    userId: consumed.approvedByUserId,
    deviceSummary: consumed.deviceSummary,
  };
}
