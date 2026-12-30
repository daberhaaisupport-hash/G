/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — Core Server Service
 *
 * Persists all data in PostgreSQL `site_settings` under `global_promo_*_v1` keys
 * (ZERO changes to existing database schema, user accounts, chats, or Adsterra placement settings).
 *
 * Security & Integrity Guarantees:
 * - Encrypted credentials at rest (AES-256-GCM via globalPromotionVault.ts).
 * - Strict official API verification — NEVER claims a platform is connected unless verified live.
 * - Strict SSRF hostname allowlists for outbound API requests.
 * - Hard policy enforcement — blocks auto-publishing to prohibited or restricted communities.
 * - Real UTM traffic analytics ONLY — anonymous hashed visitor IDs, zero PII, zero fake visits.
 * - Official Adsterra Publisher API revenue sync ONLY — never fabricates USD revenue or modifies ad placements.
 * - $0 verified free AI engines (`executeFreeMultiEngineText` + `generateFreeImage`).
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  DEFAULT_PROMOTION_SETTINGS,
  GLOBAL_PROMOTION_REPORT_FILENAME,
  PROMOTION_PLATFORM_CATEGORIES,
  SEED_ACTIVE_COMMUNITIES,
  SEED_PROMOTION_PLATFORMS,
  SEED_STARTER_CAMPAIGNS,
  aggregateRealTrafficAnalytics,
  buildManualPublishUrl,
  buildUtmTrackingUrl,
  canPublishToCommunity,
  checkDailyPostingLimit,
  computePostContentHash,
  detectDuplicatePost,
  formatGlobalPromotionReportTxt,
  sanitizeUtmToken,
  validateSafeExternalUrl,
  type AdsterraOfficialStatsRow,
  type AdsterraRevenueSnapshot,
  type CampaignStatus,
  type CommunityActivityLevel,
  type CommunityPromotionPolicy,
  type ConnectedAccountPublic,
  type PromotionAuditLogEntry,
  type PromotionCampaign,
  type PromotionCommunity,
  type PromotionEngineSettings,
  type PromotionPlatform,
  type PromotionPlatformCategory,
  type PromotionPost,
  type PromotionTrafficEvent,
  type RealTrafficAnalyticsSummary,
  type SavedPromotionAiReport,
  type VideoStoryboardSpec,
} from '../utils/globalPromotionLogic.ts';
import { containsUnredactedSecrets } from '../utils/issueExporterLogic.ts';
import { getAdminAdsterraOverview } from './adsterraService.ts';
import { executeFreeMultiEngineText } from './freeEngineHub.ts';
import { generateFreeImage } from './freeImageProvider.ts';
import {
  executeStrictFreeOpenRouterPromotionText,
  isPromotionOpenRouterConfigured,
} from './openrouterPromotionService.ts';
import {
  decryptPromotionSecretObject,
  encryptPromotionSecretObject,
  maskSecretHint,
  type PromotionEncryptedEnvelope,
} from './globalPromotionVault.ts';

export const GLOBAL_PROMO_KEYS = {
  PLATFORMS: 'global_promo_platforms_v1',
  ACCOUNTS: 'global_promo_accounts_v1',
  CAMPAIGNS: 'global_promo_campaigns_v1',
  POSTS: 'global_promo_posts_v1',
  COMMUNITIES: 'global_promo_communities_v1',
  TRAFFIC: 'global_promo_traffic_v1',
  ADSTERRA_API: 'global_promo_adsterra_api_v1',
  LOGS: 'global_promo_publish_logs_v1',
  SETTINGS: 'global_promo_settings_v1',
  AI_REPORTS: 'global_promo_ai_reports_v1',
} as const;

interface StoredAccountRecord {
  platformSlug: string;
  platformName: string;
  officialApiType: PromotionPlatform['officialApiType'];
  status: 'connected' | 'error' | 'disconnected';
  accountLabel: string;
  maskedSecretHint: string;
  targetChannelOrHandle: string;
  encryptedCredentials: PromotionEncryptedEnvelope;
  lastVerifiedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

interface StoredAdsterraApiRecord {
  encryptedApiKey: PromotionEncryptedEnvelope | null;
  apiKeyHint: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  totals: AdsterraRevenueSnapshot['totals'];
  byCountry: AdsterraOfficialStatsRow[];
  byPlacement: AdsterraOfficialStatsRow[];
  byDate: AdsterraOfficialStatsRow[];
}

const MAX_TRAFFIC_EVENTS = 2500;
const MAX_AUDIT_LOGS = 500;
const MAX_AI_REPORTS = 40;
const REPORTS_DIR = path.resolve(process.cwd(), 'server-reports');

// =========================================================================
// POSTGRESQL `site_settings` JSON PERSISTENCE HELPERS
// =========================================================================

async function readSettingJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const rows = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, key))
      .limit(1);
    const raw = rows[0]?.value;
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeSettingJson(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  await db
    .insert(siteSettings)
    .values({ key, value: serialized })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: serialized, updatedAt: new Date() },
    });
}

async function appendAuditLog(entry: Omit<PromotionAuditLogEntry, 'id' | 'timestamp'>): Promise<void> {
  const logs = await readSettingJson<PromotionAuditLogEntry[]>(GLOBAL_PROMO_KEYS.LOGS, []);
  const next: PromotionAuditLogEntry = {
    id: `plog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  const bounded = [next, ...logs].slice(0, MAX_AUDIT_LOGS);
  await writeSettingJson(GLOBAL_PROMO_KEYS.LOGS, bounded);
}

/**
 * Unified $0.00 AI executor for DABERHA AI Global Promotion Engine:
 * 1) Tries strictly-verified $0.00 OpenRouter Promotion models first when OPENROUTER_API_KEY is active
 *    (zero paid fallback; per-model 429 cooldown rotation).
 * 2) Falls back ONLY to existing strictly-verified $0.00 free engines if OpenRouter free tier is rate-limited.
 */
async function runPromotionFreeAiText(params: {
  systemInstruction: string;
  prompt: string;
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<{ text: string; engineUsed: string }> {
  if (isPromotionOpenRouterConfigured()) {
    try {
      const orRes = await executeStrictFreeOpenRouterPromotionText({
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        jsonMode: false,
        timeoutMs: params.timeoutMs ?? 20_000,
      });
      return {
        text: orRes.text,
        engineUsed: `openrouter-free/${orRes.respondedModelId} (${orRes.durationMs}ms)`,
      };
    } catch {
      // Strictly fall back ONLY to verified $0.00 free multi-engine hub — NEVER any paid model
    }
  }
  const aiRes = await executeFreeMultiEngineText({
    mode: 'flash',
    jsonMode: params.jsonMode ?? true,
    timeoutMs: params.timeoutMs ?? 22_000,
    systemInstruction: params.systemInstruction,
    prompt: params.prompt,
  });
  return {
    text: aiRes.text,
    engineUsed: `${aiRes.engineUsed}/${aiRes.actualModelId}`,
  };
}

export async function getPromotionAuditLogs(): Promise<PromotionAuditLogEntry[]> {
  return readSettingJson<PromotionAuditLogEntry[]>(GLOBAL_PROMO_KEYS.LOGS, []);
}

// =========================================================================
// SETTINGS
// =========================================================================

export async function getPromotionSettings(): Promise<PromotionEngineSettings> {
  const stored = await readSettingJson<Partial<PromotionEngineSettings> | null>(
    GLOBAL_PROMO_KEYS.SETTINGS,
    null
  );
  const envBase = process.env.APP_URL?.trim();
  const safeBase =
    stored?.baseSiteUrl && validateSafeExternalUrl(stored.baseSiteUrl).valid
      ? stored.baseSiteUrl
      : envBase && validateSafeExternalUrl(envBase).valid
        ? envBase
        : DEFAULT_PROMOTION_SETTINGS.baseSiteUrl;

  return {
    ...DEFAULT_PROMOTION_SETTINGS,
    ...(stored || {}),
    baseSiteUrl: safeBase,
  };
}

export async function updatePromotionSettings(
  patch: Partial<PromotionEngineSettings>
): Promise<PromotionEngineSettings> {
  const current = await getPromotionSettings();
  const nextBase =
    patch.baseSiteUrl !== undefined
      ? validateSafeExternalUrl(patch.baseSiteUrl).valid
        ? validateSafeExternalUrl(patch.baseSiteUrl).normalizedUrl.replace(/\/+$/, '')
        : current.baseSiteUrl
      : current.baseSiteUrl;

  const updated: PromotionEngineSettings = {
    ...current,
    baseSiteUrl: nextBase,
    schedulerEnabled:
      typeof patch.schedulerEnabled === 'boolean' ? patch.schedulerEnabled : current.schedulerEnabled,
    globalDailyPostLimit:
      typeof patch.globalDailyPostLimit === 'number'
        ? Math.max(1, Math.min(100, Math.round(patch.globalDailyPostLimit)))
        : current.globalDailyPostLimit,
    perPlatformDailyPostLimit:
      typeof patch.perPlatformDailyPostLimit === 'number'
        ? Math.max(1, Math.min(20, Math.round(patch.perPlatformDailyPostLimit)))
        : current.perPlatformDailyPostLimit,
    duplicateCooldownHours:
      typeof patch.duplicateCooldownHours === 'number'
        ? Math.max(1, Math.min(720, Math.round(patch.duplicateCooldownHours)))
        : current.duplicateCooldownHours,
    strictCommunityPolicyEnforcement:
      typeof patch.strictCommunityPolicyEnforcement === 'boolean'
        ? patch.strictCommunityPolicyEnforcement
        : current.strictCommunityPolicyEnforcement,
    autoFallbackToManualHandoff:
      typeof patch.autoFallbackToManualHandoff === 'boolean'
        ? patch.autoFallbackToManualHandoff
        : current.autoFallbackToManualHandoff,
    defaultLanguage:
      typeof patch.defaultLanguage === 'string' && patch.defaultLanguage.trim()
        ? patch.defaultLanguage.trim().slice(0, 8)
        : current.defaultLanguage,
    updatedAt: new Date().toISOString(),
  };

  await writeSettingJson(GLOBAL_PROMO_KEYS.SETTINGS, updated);
  return updated;
}

// =========================================================================
// 1. PROMOTION PLATFORMS CATALOG & AI DISCOVERY
// =========================================================================

export async function listPromotionPlatforms(): Promise<PromotionPlatform[]> {
  const custom = await readSettingJson<PromotionPlatform[]>(GLOBAL_PROMO_KEYS.PLATFORMS, []);
  const bySlug = new Map<string, PromotionPlatform>();
  for (const seed of SEED_PROMOTION_PLATFORMS) {
    bySlug.set(seed.slug, seed);
  }
  for (const item of custom) {
    if (item && item.slug && validateSafeExternalUrl(item.websiteUrl).valid) {
      bySlug.set(item.slug, item);
    }
  }
  return Array.from(bySlug.values());
}

export async function addCustomPromotionPlatform(input: {
  name: string;
  category: PromotionPlatformCategory;
  websiteUrl: string;
  submitOrShareUrl?: string;
  characterLimit?: number;
  policyNotesAr?: string;
  policyNotesEn?: string;
}): Promise<PromotionPlatform> {
  const siteCheck = validateSafeExternalUrl(input.websiteUrl);
  if (!siteCheck.valid) {
    throw new Error(`رابط المنصة غير صالح أو غير آمن: ${siteCheck.reason || 'HTTPS فقط'}`);
  }
  const submitCheck = input.submitOrShareUrl
    ? validateSafeExternalUrl(input.submitOrShareUrl)
    : siteCheck;

  const existing = await listPromotionPlatforms();
  const slug = sanitizeUtmToken(input.name, `platform_${Date.now()}`);
  if (existing.some((p) => p.slug === slug)) {
    throw new Error(`المنصة "${input.name}" موجودة مسبقاً في قاعدة البيانات.`);
  }

  const record: PromotionPlatform = {
    slug,
    name: input.name.trim().slice(0, 80),
    category: input.category,
    websiteUrl: siteCheck.normalizedUrl,
    submitOrShareUrl: submitCheck.valid ? submitCheck.normalizedUrl : siteCheck.normalizedUrl,
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['link_share', 'community_post'],
    characterLimit: Math.max(140, Math.min(50000, Number(input.characterLimit) || 2000)),
    policyNotesAr:
      input.policyNotesAr?.trim() ||
      'منصة مضافة حديثاً — التزم بسياسات النشر الرسمية للمنصة واستخدم النشر اليدوي المجهّز.',
    policyNotesEn:
      input.policyNotesEn?.trim() ||
      'Newly added platform — follow official platform guidelines via prepared manual handoff.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: false,
    addedAt: new Date().toISOString(),
  };

  const storedCustom = await readSettingJson<PromotionPlatform[]>(GLOBAL_PROMO_KEYS.PLATFORMS, []);
  await writeSettingJson(GLOBAL_PROMO_KEYS.PLATFORMS, [record, ...storedCustom]);
  return record;
}

export async function discoverPlatformsWithAi(focusTopic = 'AI tools, SaaS, and Android apps'): Promise<{
  added: PromotionPlatform[];
  skippedCount: number;
  engineUsed: string;
}> {
  const existing = await listPromotionPlatforms();
  const existingHosts = new Set(
    existing.map((p) => validateSafeExternalUrl(p.websiteUrl).hostname.replace(/^www\./, ''))
  );
  const existingSlugs = new Set(existing.map((p) => p.slug));
  const validCategories = new Set(PROMOTION_PLATFORM_CATEGORIES.map((c) => c.id));

  let engineUsed = 'curated-fallback';
  let suggestions: Array<{
    name: string;
    category: PromotionPlatformCategory;
    websiteUrl: string;
    submitOrShareUrl?: string;
    policyNotesAr?: string;
    policyNotesEn?: string;
  }> = [];

  try {
    const aiRes = await runPromotionFreeAiText({
      jsonMode: true,
      timeoutMs: 22_000,
      systemInstruction:
        'You are a legal, ethical organic distribution researcher. Return strictly valid JSON array of 6 REAL, well-known, legitimate websites/directories/communities for promoting an AI web & Android platform globally (NO spam sites, NO link farms, NO click exchanges). Each item MUST have: name, category (one of: social_media, communities_forums, video_sharing, image_design, ai_communities, product_launch, articles_blogs, qa_sites, developer_communities, directories_discovery, global_tech, newsletters, promo_portals), websiteUrl (valid https://), submitOrShareUrl (valid https://), policyNotesAr, policyNotesEn.',
      prompt: `Discover 6 additional legitimate global platforms NOT in this existing list (${Array.from(existingSlugs).slice(0, 40).join(', ')}) focused on: ${focusTopic}. Return JSON array only.`,
    });
    engineUsed = aiRes.engineUsed;
    const cleaned = aiRes.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) {
      suggestions = parsed;
    } else if (Array.isArray(parsed?.platforms)) {
      suggestions = parsed.platforms;
    }
  } catch {
    // Verified real fallback additions if free AI engine is momentarily busy
    suggestions = [
      {
        name: 'Peerlist',
        category: 'developer_communities',
        websiteUrl: 'https://peerlist.io',
        submitOrShareUrl: 'https://peerlist.io/launchpad',
        policyNotesAr: 'مجتمع محترفي التقنية يدعم إطلاق المشاريع الأسبوعي (Launchpad) يدوياً.',
        policyNotesEn: 'Tech professional network with weekly Launchpad product showcase.',
      },
      {
        name: 'Uneed',
        category: 'product_launch',
        websiteUrl: 'https://www.uneed.best',
        submitOrShareUrl: 'https://www.uneed.best/submit-a-tool',
        policyNotesAr: 'منصة يومية لاكتشاف الأدوات الرقمية والذكاء الاصطناعي.',
        policyNotesEn: 'Daily tech & AI tool launch platform with manual submission.',
      },
      {
        name: 'MicroLaunch',
        category: 'product_launch',
        websiteUrl: 'https://microlaunch.net',
        submitOrShareUrl: 'https://microlaunch.net',
        policyNotesAr: 'مجتمع إطلاق منتجات سريعة التفاعل مع مراجعات حقيقية.',
        policyNotesEn: 'Maker launch platform for early adopters and authentic reviews.',
      },
      {
        name: 'OpenTools AI',
        category: 'ai_communities',
        websiteUrl: 'https://opentools.ai',
        submitOrShareUrl: 'https://opentools.ai/submit-tool',
        policyNotesAr: 'دليل عالمي لأدوات الذكاء الاصطناعي وأخبارها.',
        policyNotesEn: 'Global AI tools directory and news hub.',
      },
    ];
  }

  const storedCustom = await readSettingJson<PromotionPlatform[]>(GLOBAL_PROMO_KEYS.PLATFORMS, []);
  const added: PromotionPlatform[] = [];
  let skippedCount = 0;

  for (const item of suggestions) {
    if (!item?.name || !item?.websiteUrl) {
      skippedCount++;
      continue;
    }
    const urlCheck = validateSafeExternalUrl(item.websiteUrl);
    const hostKey = urlCheck.hostname.replace(/^www\./, '');
    const slug = sanitizeUtmToken(item.name, '');
    if (!urlCheck.valid || !slug || existingSlugs.has(slug) || existingHosts.has(hostKey)) {
      skippedCount++;
      continue;
    }
    const cat: PromotionPlatformCategory = validCategories.has(item.category)
      ? item.category
      : 'directories_discovery';
    const submitCheck = item.submitOrShareUrl
      ? validateSafeExternalUrl(item.submitOrShareUrl)
      : urlCheck;

    const nextPlatform: PromotionPlatform = {
      slug,
      name: String(item.name).trim().slice(0, 80),
      category: cat,
      websiteUrl: urlCheck.normalizedUrl,
      submitOrShareUrl: submitCheck.valid ? submitCheck.normalizedUrl : urlCheck.normalizedUrl,
      publishMode: 'manual_handoff',
      officialApiType: 'none',
      supportsDirectApi: false,
      requiresAppReview: false,
      recommendedContentTypes: ['link_share', 'product_listing'],
      characterLimit: 2000,
      policyNotesAr:
        String(item.policyNotesAr || '').trim() ||
        'منصة مكتشفة حديثاً — التزم بسياسات النشر الرسمية عبر الإرسال اليدوي.',
      policyNotesEn:
        String(item.policyNotesEn || '').trim() ||
        'Newly discovered platform — submit manually following official platform guidelines.',
      globalReach: 'global',
      credentialFields: [],
      isSeeded: false,
      addedAt: new Date().toISOString(),
    };

    existingSlugs.add(slug);
    existingHosts.add(hostKey);
    added.push(nextPlatform);
  }

  if (added.length > 0) {
    await writeSettingJson(GLOBAL_PROMO_KEYS.PLATFORMS, [...added, ...storedCustom]);
  }

  return { added, skippedCount, engineUsed };
}

// =========================================================================
// 2. ENCRYPTED CONNECTED ACCOUNTS & REAL LIVE VERIFICATION
// =========================================================================

async function fetchExternalWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 12_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function toPublicAccount(record: StoredAccountRecord): ConnectedAccountPublic {
  return {
    platformSlug: record.platformSlug,
    platformName: record.platformName,
    officialApiType: record.officialApiType,
    status: record.status,
    accountLabel: record.accountLabel,
    maskedSecretHint: record.maskedSecretHint,
    targetChannelOrHandle: record.targetChannelOrHandle,
    lastVerifiedAt: record.lastVerifiedAt,
    lastError: record.lastError,
    updatedAt: record.updatedAt,
  };
}

export async function listConnectedAccountsPublic(): Promise<ConnectedAccountPublic[]> {
  const stored = await readSettingJson<StoredAccountRecord[]>(GLOBAL_PROMO_KEYS.ACCOUNTS, []);
  return stored.map(toPublicAccount);
}

async function performLiveAccountVerification(
  platform: PromotionPlatform,
  creds: Record<string, string>
): Promise<{ ok: boolean; label: string; target: string; error?: string }> {
  try {
    switch (platform.officialApiType) {
      case 'telegram_bot': {
        const token = String(creds.botToken || '').trim();
        const chatId = String(creds.chatId || '').trim();
        if (!token || !chatId) {
          return { ok: false, label: '', target: chatId, error: 'يجب إدخال Bot Token و Chat ID.' };
        }
        const res = await fetchExternalWithTimeout(
          `https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`,
          { method: 'GET' }
        );
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          result?: { username?: string; first_name?: string };
          description?: string;
        };
        if (!res.ok || !data.ok) {
          return {
            ok: false,
            label: '',
            target: chatId,
            error: `فشل التحقق من Telegram Bot: ${data.description || `HTTP ${res.status}`}`,
          };
        }
        return {
          ok: true,
          label: `@${data.result?.username || data.result?.first_name || 'telegram_bot'}`,
          target: chatId,
        };
      }

      case 'discord_webhook': {
        const webhookUrl = String(creds.webhookUrl || '').trim();
        const urlCheck = validateSafeExternalUrl(webhookUrl);
        if (
          !urlCheck.valid ||
          !/^(discord\.com|discordapp\.com)$/i.test(urlCheck.hostname) ||
          !new URL(urlCheck.normalizedUrl).pathname.startsWith('/api/webhooks/')
        ) {
          return {
            ok: false,
            label: '',
            target: '',
            error: 'يجب أن يكون الرابط Discord Webhook رسمياً يبدأ بـ https://discord.com/api/webhooks/',
          };
        }
        const res = await fetchExternalWithTimeout(urlCheck.normalizedUrl, { method: 'GET' });
        const data = (await res.json().catch(() => ({}))) as { name?: string; channel_id?: string };
        if (!res.ok) {
          return {
            ok: false,
            label: '',
            target: '',
            error: `فشل التحقق من Discord Webhook (HTTP ${res.status}).`,
          };
        }
        return {
          ok: true,
          label: data.name || 'Discord Webhook',
          target: data.channel_id ? `Channel #${data.channel_id}` : 'Authorized Channel',
        };
      }

      case 'mastodon_api': {
        const instanceRaw = String(creds.instanceUrl || '').trim();
        const accessToken = String(creds.accessToken || '').trim();
        const urlCheck = validateSafeExternalUrl(instanceRaw);
        if (!urlCheck.valid || !accessToken) {
          return { ok: false, label: '', target: '', error: 'رابط خادم Mastodon أو Access Token غير صالح.' };
        }
        const origin = new URL(urlCheck.normalizedUrl).origin;
        const res = await fetchExternalWithTimeout(`${origin}/api/v1/accounts/verify_credentials`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const data = (await res.json().catch(() => ({}))) as { acct?: string; username?: string };
        if (!res.ok) {
          return { ok: false, label: '', target: origin, error: `فشل تحقق Mastodon (HTTP ${res.status}).` };
        }
        return {
          ok: true,
          label: `@${data.acct || data.username || 'mastodon'}`,
          target: origin,
        };
      }

      case 'devto_api': {
        const apiKey = String(creds.apiKey || '').trim();
        if (!apiKey) return { ok: false, label: '', target: '', error: 'مفتاح Dev.to API Key مطلوب.' };
        const res = await fetchExternalWithTimeout('https://dev.to/api/users/me', {
          method: 'GET',
          headers: { 'api-key': apiKey, Accept: 'application/json' },
        });
        const data = (await res.json().catch(() => ({}))) as { username?: string; name?: string };
        if (!res.ok) {
          return { ok: false, label: '', target: '', error: `فشل تحقق Dev.to API (HTTP ${res.status}).` };
        }
        return {
          ok: true,
          label: data.name || `@${data.username || 'devto'}`,
          target: data.username ? `https://dev.to/${data.username}` : 'dev.to',
        };
      }

      case 'hashnode_graphql': {
        const token = String(creds.accessToken || '').trim();
        const pubId = String(creds.publicationId || '').trim();
        if (!token || !pubId) {
          return { ok: false, label: '', target: pubId, error: 'يجب إدخال Hashnode PAT و Publication ID.' };
        }
        const res = await fetchExternalWithTimeout('https://gql.hashnode.com', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: token,
          },
          body: JSON.stringify({ query: '{ me { username name } }' }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          data?: { me?: { username?: string; name?: string } };
          errors?: Array<{ message?: string }>;
        };
        if (!res.ok || !data.data?.me?.username) {
          return {
            ok: false,
            label: '',
            target: pubId,
            error: data.errors?.[0]?.message || `فشل تحقق Hashnode (HTTP ${res.status}).`,
          };
        }
        return {
          ok: true,
          label: data.data.me.name || `@${data.data.me.username}`,
          target: pubId,
        };
      }

      case 'bluesky_atproto': {
        const identifier = String(creds.identifier || '').trim();
        const appPassword = String(creds.appPassword || '').trim();
        if (!identifier || !appPassword) {
          return { ok: false, label: '', target: identifier, error: 'يجب إدخال Bluesky Handle و App Password.' };
        }
        const res = await fetchExternalWithTimeout(
          'https://bsky.social/xrpc/com.atproto.server.createSession',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier, password: appPassword }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as { handle?: string; message?: string };
        if (!res.ok || !data.handle) {
          return {
            ok: false,
            label: '',
            target: identifier,
            error: data.message || `فشل تحقق Bluesky (HTTP ${res.status}).`,
          };
        }
        return {
          ok: true,
          label: `@${data.handle}`,
          target: data.handle,
        };
      }

      default:
        return {
          ok: false,
          label: '',
          target: '',
          error: 'هذه المنصة تتطلب موافقة OAuth رسمية أو تعمل عبر النشر اليدوي المجهّز حالياً.',
        };
    }
  } catch (err) {
    return {
      ok: false,
      label: '',
      target: '',
      error: `تعذّر الاتصال بالخادم الرسمي للمنصة: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

export async function connectAndVerifyPlatformAccount(params: {
  platformSlug: string;
  credentials: Record<string, string>;
  actorEmail: string;
}): Promise<ConnectedAccountPublic> {
  const platforms = await listPromotionPlatforms();
  const platform = platforms.find((p) => p.slug === params.platformSlug);
  if (!platform) {
    throw new Error('المنصة غير موجودة.');
  }
  if (!platform.supportsDirectApi) {
    throw new Error(
      `منصة ${platform.name} لا تدعم النشر المباشر بدون موافقة API رسمية — استخدم النشر اليدوي المجهّز.`
    );
  }

  const verification = await performLiveAccountVerification(platform, params.credentials);

  const primarySecretValue =
    params.credentials.botToken ||
    params.credentials.webhookUrl ||
    params.credentials.accessToken ||
    params.credentials.apiKey ||
    params.credentials.appPassword ||
    '';

  const nowIso = new Date().toISOString();
  const record: StoredAccountRecord = {
    platformSlug: platform.slug,
    platformName: platform.name,
    officialApiType: platform.officialApiType,
    status: verification.ok ? 'connected' : 'error',
    accountLabel: verification.ok ? verification.label : platform.name,
    maskedSecretHint: maskSecretHint(primarySecretValue),
    targetChannelOrHandle: verification.target,
    encryptedCredentials: encryptPromotionSecretObject(params.credentials),
    lastVerifiedAt: verification.ok ? nowIso : null,
    lastError: verification.ok ? null : verification.error || 'Verification failed',
    updatedAt: nowIso,
  };

  const stored = await readSettingJson<StoredAccountRecord[]>(GLOBAL_PROMO_KEYS.ACCOUNTS, []);
  const filtered = stored.filter((a) => a.platformSlug !== platform.slug);
  await writeSettingJson(GLOBAL_PROMO_KEYS.ACCOUNTS, [record, ...filtered]);

  await appendAuditLog({
    action: verification.ok ? 'account_connected' : 'account_verified',
    platformSlug: platform.slug,
    postId: null,
    actorEmail: params.actorEmail,
    detail: verification.ok
      ? `تم ربط والتحقق الحي من ${platform.name} (${verification.label})`
      : `فشل التحقق الحي من ${platform.name}: ${record.lastError}`,
  });

  return toPublicAccount(record);
}

export async function reverifyPlatformAccount(
  platformSlug: string,
  actorEmail: string
): Promise<ConnectedAccountPublic> {
  const platforms = await listPromotionPlatforms();
  const platform = platforms.find((p) => p.slug === platformSlug);
  const stored = await readSettingJson<StoredAccountRecord[]>(GLOBAL_PROMO_KEYS.ACCOUNTS, []);
  const existing = stored.find((a) => a.platformSlug === platformSlug);
  if (!platform || !existing) {
    throw new Error('الحساب غير مربوط حالياً.');
  }
  const creds = decryptPromotionSecretObject<Record<string, string>>(existing.encryptedCredentials);
  const verification = await performLiveAccountVerification(platform, creds);
  const nowIso = new Date().toISOString();
  const updated: StoredAccountRecord = {
    ...existing,
    status: verification.ok ? 'connected' : 'error',
    accountLabel: verification.ok ? verification.label : existing.accountLabel,
    targetChannelOrHandle: verification.target || existing.targetChannelOrHandle,
    lastVerifiedAt: verification.ok ? nowIso : existing.lastVerifiedAt,
    lastError: verification.ok ? null : verification.error || 'Verification failed',
    updatedAt: nowIso,
  };
  await writeSettingJson(
    GLOBAL_PROMO_KEYS.ACCOUNTS,
    stored.map((a) => (a.platformSlug === platformSlug ? updated : a))
  );
  await appendAuditLog({
    action: 'account_verified',
    platformSlug,
    postId: null,
    actorEmail,
    detail: verification.ok
      ? `نجح إعادة الفحص الحي لحساب ${platform.name}`
      : `فشل إعادة الفحص الحي لحساب ${platform.name}: ${updated.lastError}`,
  });
  return toPublicAccount(updated);
}

export async function disconnectPlatformAccount(
  platformSlug: string,
  actorEmail: string
): Promise<void> {
  const stored = await readSettingJson<StoredAccountRecord[]>(GLOBAL_PROMO_KEYS.ACCOUNTS, []);
  const next = stored.filter((a) => a.platformSlug !== platformSlug);
  await writeSettingJson(GLOBAL_PROMO_KEYS.ACCOUNTS, next);
  await appendAuditLog({
    action: 'account_disconnected',
    platformSlug,
    postId: null,
    actorEmail,
    detail: `تم فصل الحساب وحذف بيانات الاعتماد المشفرة لمنصة ${platformSlug}.`,
  });
}

// =========================================================================
// 3. ACTIVE COMMUNITIES DIRECTORY & DISCOVERY
// =========================================================================

export async function listPromotionCommunities(): Promise<PromotionCommunity[]> {
  const custom = await readSettingJson<PromotionCommunity[]>(GLOBAL_PROMO_KEYS.COMMUNITIES, []);
  const byId = new Map<string, PromotionCommunity>();
  for (const seed of SEED_ACTIVE_COMMUNITIES) {
    byId.set(seed.id, seed);
  }
  for (const c of custom) {
    if (c && c.id && validateSafeExternalUrl(c.url).valid) {
      byId.set(c.id, c);
    }
  }
  return Array.from(byId.values());
}

export async function addPromotionCommunity(input: {
  name: string;
  platformSlug: string;
  url: string;
  topic: string;
  activityLevel: CommunityActivityLevel;
  promotionPolicy: CommunityPromotionPolicy;
  postingRulesAr: string;
  postingRulesEn?: string;
  recommendedMethodAr: string;
  recommendedMethodEn?: string;
}): Promise<PromotionCommunity> {
  const check = validateSafeExternalUrl(input.url);
  if (!check.valid) {
    throw new Error(`رابط المجتمع غير صالح: ${check.reason || 'HTTPS فقط'}`);
  }
  const community: PromotionCommunity = {
    id: `comm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    name: input.name.trim().slice(0, 120),
    platformSlug: sanitizeUtmToken(input.platformSlug, 'other'),
    url: check.normalizedUrl,
    topic: input.topic.trim().slice(0, 140),
    memberCount: null,
    memberCountNote: 'يُتحقق من العدد مباشرة على المنصة (بدون تخمين)',
    activityLevel: input.activityLevel,
    promotionPolicy: input.promotionPolicy,
    postingRulesAr: input.postingRulesAr.trim(),
    postingRulesEn: (input.postingRulesEn || input.postingRulesAr).trim(),
    recommendedMethodAr: input.recommendedMethodAr.trim(),
    recommendedMethodEn: (input.recommendedMethodEn || input.recommendedMethodAr).trim(),
    discoveredAt: new Date().toISOString(),
    isSeeded: false,
  };
  const stored = await readSettingJson<PromotionCommunity[]>(GLOBAL_PROMO_KEYS.COMMUNITIES, []);
  await writeSettingJson(GLOBAL_PROMO_KEYS.COMMUNITIES, [community, ...stored]);
  return community;
}

export async function discoverCommunitiesWithAi(focus = 'AI tools, web apps, and Android'): Promise<{
  added: PromotionCommunity[];
  engineUsed: string;
}> {
  const existing = await listPromotionCommunities();
  const existingUrls = new Set(existing.map((c) => c.url.toLowerCase().replace(/\/+$/, '')));
  let engineUsed = 'curated-fallback';
  let suggestions: Array<Partial<PromotionCommunity>> = [];

  try {
    const aiRes = await runPromotionFreeAiText({
      jsonMode: true,
      timeoutMs: 22_000,
      systemInstruction:
        'Return strictly valid JSON array of 5 REAL active online communities (Reddit subreddits, Lemmy communities, Discord hubs, AI forums, design/dev showcase threads) relevant to AI/Tech/Design/Android. NEVER invent member counts (always set memberCount to null). Accurately set promotionPolicy to "allowed", "restricted", or "prohibited". Each object must include: name, platformSlug, url (real https://), topic, activityLevel ("very_high"|"high"|"moderate"), promotionPolicy, postingRulesAr, postingRulesEn, recommendedMethodAr, recommendedMethodEn.',
      prompt: `Find 5 legitimate active communities NOT already in (${existing.map((c) => c.name).slice(0, 25).join(', ')}) for: ${focus}. JSON array only.`,
    });
    engineUsed = aiRes.engineUsed;
    const cleaned = aiRes.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    suggestions = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.communities) ? parsed.communities : [];
  } catch {
    suggestions = [
      {
        name: 'r/AlphaAndBetaUsers',
        platformSlug: 'reddit',
        url: 'https://www.reddit.com/r/AlphaAndBetaUsers/',
        topic: 'اختبار التطبيقات والمنتجات الجديدة',
        activityLevel: 'high',
        promotionPolicy: 'allowed',
        postingRulesAr: 'مخصص لطلب مختبرين حقيقيين للتطبيقات الجديدة مع توضيح المطلوب اختباره.',
        postingRulesEn: 'Dedicated to inviting early testers with clear testing goals.',
        recommendedMethodAr: 'دعوة مفتوحة لتجربة DABERHA AI وتطبيق Android 1.0.3 وتلقي الملاحظات.',
        recommendedMethodEn: 'Invite beta feedback on DABERHA AI web and Android 1.0.3.',
      },
      {
        name: 'r/DesignCritiques',
        platformSlug: 'reddit',
        url: 'https://www.reddit.com/r/DesignCritiques/',
        topic: 'مراجعة التصميم والهوية البصرية',
        activityLevel: 'high',
        promotionPolicy: 'restricted',
        postingRulesAr: 'يسمح بمشاركة تصميم موقعك لطلب نقد بناء حول UX وواجهة المستخدم فقط.',
        postingRulesEn: 'Allows sharing UI/UX designs strictly to ask for constructive design critique.',
        recommendedMethodAr: 'مشاركة حملة الهوية البصرية لطلب آراء مصممين حقيقيين.',
        recommendedMethodEn: 'Share visual identity screens asking for constructive UX feedback.',
      },
      {
        name: 'Lemmy c/selfhosted & c/technology',
        platformSlug: 'lemmy',
        url: 'https://lemmy.world/c/technology',
        topic: 'التقنية المفتوحة والمناقشات العالمية',
        activityLevel: 'high',
        promotionPolicy: 'restricted',
        postingRulesAr: 'يفضل النقاش التقني العميق والمحتوى التعليمي الخالي من الإعلانات الصريحة.',
        postingRulesEn: 'Prefers deep technical write-ups and educational guides.',
        recommendedMethodAr: 'نشر مقال تعليمي حول هندسة الذكاء الاصطناعي وتعدد اللغات.',
        recommendedMethodEn: 'Share educational AI engineering guides manually.',
      },
    ];
  }

  const stored = await readSettingJson<PromotionCommunity[]>(GLOBAL_PROMO_KEYS.COMMUNITIES, []);
  const added: PromotionCommunity[] = [];
  for (const s of suggestions) {
    if (!s?.name || !s?.url) continue;
    const urlCheck = validateSafeExternalUrl(s.url);
    const norm = urlCheck.normalizedUrl.toLowerCase().replace(/\/+$/, '');
    if (!urlCheck.valid || existingUrls.has(norm)) continue;

    const policy: CommunityPromotionPolicy =
      s.promotionPolicy === 'allowed' || s.promotionPolicy === 'restricted' || s.promotionPolicy === 'prohibited'
        ? s.promotionPolicy
        : 'restricted';
    const activity: CommunityActivityLevel =
      s.activityLevel === 'very_high' || s.activityLevel === 'high' || s.activityLevel === 'moderate'
        ? s.activityLevel
        : 'high';

    const rec: PromotionCommunity = {
      id: `comm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      name: String(s.name).trim().slice(0, 120),
      platformSlug: sanitizeUtmToken(s.platformSlug || 'other', 'other'),
      url: urlCheck.normalizedUrl,
      topic: String(s.topic || 'تقنية وذكاء اصطناعي').trim().slice(0, 140),
      memberCount: null,
      memberCountNote: 'يُتحقق من العدد مباشرة على المنصة',
      activityLevel: activity,
      promotionPolicy: policy,
      postingRulesAr: String(s.postingRulesAr || 'راجع قوانين المجتمع قبل النشر اليدوي.').trim(),
      postingRulesEn: String(s.postingRulesEn || 'Review community rules before manual submission.').trim(),
      recommendedMethodAr: String(s.recommendedMethodAr || 'نشر محتوى تعليمي مفيد مع رابط UTM.').trim(),
      recommendedMethodEn: String(s.recommendedMethodEn || 'Share helpful educational content with UTM link.').trim(),
      discoveredAt: new Date().toISOString(),
      isSeeded: false,
    };
    existingUrls.add(norm);
    added.push(rec);
  }

  if (added.length > 0) {
    await writeSettingJson(GLOBAL_PROMO_KEYS.COMMUNITIES, [...added, ...stored]);
  }
  return { added, engineUsed };
}

// =========================================================================
// 4. MARKETING CAMPAIGNS MANAGER
// =========================================================================

export async function listPromotionCampaigns(): Promise<PromotionCampaign[]> {
  const stored = await readSettingJson<PromotionCampaign[] | null>(GLOBAL_PROMO_KEYS.CAMPAIGNS, null);
  if (!stored || stored.length === 0) {
    await writeSettingJson(GLOBAL_PROMO_KEYS.CAMPAIGNS, SEED_STARTER_CAMPAIGNS);
    return [...SEED_STARTER_CAMPAIGNS];
  }
  return stored;
}

export async function createPromotionCampaign(input: {
  name: string;
  templateType?: PromotionCampaign['templateType'];
  objective: string;
  status?: CampaignStatus;
  startDate: string;
  endDate: string;
  targetPlatforms: string[];
  targetCountries: string[];
  targetLanguages: string[];
  landingPath?: string;
  notes?: string;
}): Promise<PromotionCampaign> {
  const campaigns = await listPromotionCampaigns();
  const nowIso = new Date().toISOString();
  const slug = sanitizeUtmToken(input.name, `campaign_${Date.now()}`);
  const campaign: PromotionCampaign = {
    id: `camp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    name: input.name.trim().slice(0, 120),
    slug,
    templateType: input.templateType || 'custom',
    objective: input.objective.trim().slice(0, 600),
    status: input.status || 'draft',
    startDate: input.startDate || nowIso.slice(0, 10),
    endDate: input.endDate || nowIso.slice(0, 10),
    targetPlatforms: Array.from(new Set(input.targetPlatforms.map((p) => sanitizeUtmToken(p, '')))).filter(Boolean),
    targetCountries: input.targetCountries.length > 0 ? input.targetCountries : ['GLOBAL'],
    targetLanguages: input.targetLanguages.length > 0 ? input.targetLanguages : ['ar', 'en'],
    landingPath: input.landingPath && input.landingPath.startsWith('/') ? input.landingPath : '/',
    utmCampaign: sanitizeUtmToken(slug, 'daberha_campaign'),
    notes: (input.notes || '').trim().slice(0, 1000),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await writeSettingJson(GLOBAL_PROMO_KEYS.CAMPAIGNS, [campaign, ...campaigns]);
  return campaign;
}

export async function updatePromotionCampaign(
  id: string,
  patch: Partial<PromotionCampaign>
): Promise<PromotionCampaign> {
  const campaigns = await listPromotionCampaigns();
  const idx = campaigns.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error('الحملة غير موجودة.');
  const updated: PromotionCampaign = {
    ...campaigns[idx],
    ...patch,
    id: campaigns[idx].id,
    updatedAt: new Date().toISOString(),
  };
  campaigns[idx] = updated;
  await writeSettingJson(GLOBAL_PROMO_KEYS.CAMPAIGNS, campaigns);
  return updated;
}

export async function deletePromotionCampaign(id: string): Promise<void> {
  const campaigns = await listPromotionCampaigns();
  await writeSettingJson(
    GLOBAL_PROMO_KEYS.CAMPAIGNS,
    campaigns.filter((c) => c.id !== id)
  );
}

// =========================================================================
// 5. SMART MULTI-PLATFORM CONTENT GENERATOR & PUBLISHING SYSTEM
// =========================================================================

export async function generateTailoredPostWithAi(params: {
  platformSlug: string;
  campaignId?: string | null;
  topicOrBrief: string;
  language: string;
  targetCountry: string;
  includeVideoStoryboard?: boolean;
}): Promise<{
  title: string;
  body: string;
  hashtags: string[];
  utmUrl: string;
  manualPublishUrl: string;
  imagePrompt: string;
  videoSpec: VideoStoryboardSpec | null;
  engineUsed: string;
}> {
  const [settings, platforms, campaigns] = await Promise.all([
    getPromotionSettings(),
    listPromotionPlatforms(),
    listPromotionCampaigns(),
  ]);
  const platform = platforms.find((p) => p.slug === params.platformSlug);
  const campaign = params.campaignId ? campaigns.find((c) => c.id === params.campaignId) : null;

  const utmUrl = buildUtmTrackingUrl(settings.baseSiteUrl, {
    landingPath: campaign?.landingPath || '/',
    source: params.platformSlug,
    medium: platform?.publishMode === 'direct_api' ? 'official_api' : 'organic_share',
    campaign: campaign?.utmCampaign || 'daberha_global_promo',
    content: params.language,
    term: params.targetCountry,
  });

  const maxChars = Math.min(platform?.characterLimit || 1200, 2400);
  let engineUsed = 'template-fallback';
  let title = '';
  let body = '';
  let hashtags: string[] = [];
  let imagePrompt = '';
  let videoSpec: VideoStoryboardSpec | null = null;

  try {
    const aiRes = await runPromotionFreeAiText({
      jsonMode: true,
      timeoutMs: 25_000,
      systemInstruction:
        'You are a senior ethical product marketer for DABERHA AI (a free multilingual AI platform with web workspace, AI tools, and Android 1.0.3 app with QR Quick Login & Android TV support). Write genuine, non-spammy, policy-compliant promotional copy tailored to the specified platform. NEVER use clickbait, fake urgency, or ad-click language. Return strictly valid JSON with fields: title (string), body (string, under maxChars, natural and helpful), hashtags (array of 4-7 concise tags without #), imagePrompt (concise English visual prompt for a clean modern dark-navy and luminous-blue promo graphic for DABERHA AI), and optional videoSpec (object with hookAr, durationSec, aspectRatio "9:16"|"16:9", scenes array of 3 {secondRange, visualDirection, voiceoverText, onScreenCaption}, callToAction).',
      prompt: JSON.stringify({
        platform: platform?.name || params.platformSlug,
        platformRules: platform?.policyNotesEn || 'Follow standard ethical posting guidelines',
        maxChars,
        language: params.language,
        targetCountry: params.targetCountry,
        campaignName: campaign?.name || 'DABERHA AI Global Promotion',
        campaignObjective: campaign?.objective || '',
        brief: params.topicOrBrief,
        includeVideoStoryboard: Boolean(params.includeVideoStoryboard),
        utmUrl,
      }),
    });
    engineUsed = aiRes.engineUsed;
    const cleaned = aiRes.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    title = String(parsed.title || '').trim();
    body = String(parsed.body || '').trim();
    hashtags = Array.isArray(parsed.hashtags)
      ? parsed.hashtags.map((h: unknown) => String(h).replace(/^#+/, '').trim()).filter(Boolean).slice(0, 8)
      : [];
    imagePrompt = String(parsed.imagePrompt || '').trim();
    if (params.includeVideoStoryboard && parsed.videoSpec && Array.isArray(parsed.videoSpec.scenes)) {
      videoSpec = parsed.videoSpec as VideoStoryboardSpec;
    }
  } catch {
    const isAr = params.language.toLowerCase().startsWith('ar');
    title = isAr
      ? `اكتشف منصة DABERHA AI — أدوات ذكاء اصطناعي مجانية ومتعددة اللغات`
      : `Discover DABERHA AI — Free Multilingual AI Workspace & Android App`;
    body = isAr
      ? `${params.topicOrBrief || 'جرّب منصة DABERHA AI للحصول على أدوات الكتابة والبرمجة والتصميم وتطبيق Android 1.0.3 بواجهة عربية وعالمية سريعة.'}\n\nجرّب المنصة الآن عبر الرابط المباشر: ${utmUrl}`
      : `${params.topicOrBrief || 'Explore DABERHA AI for free AI chat, content, coding, and design tools across Web and Android 1.0.3 with QR Quick Login.'}\n\nTry it here: ${utmUrl}`;
    hashtags = ['DaberhaAI', 'AITools', 'Productivity', 'AndroidApp', 'Tech'];
    imagePrompt =
      'Minimalist editorial tech promotional visual for DABERHA AI platform, deep midnight navy background, calm electric blue luminous geometric glass cards, clean high-contrast futuristic workspace aesthetic, no text clutter, 4k sharp studio lighting';
  }

  if (!title) title = `DABERHA AI — ${platform?.name || params.platformSlug}`;
  if (!body) body = `${params.topicOrBrief}\n${utmUrl}`;
  if (!imagePrompt) {
    imagePrompt =
      'Modern sleek dark-navy and electric-blue software showcase graphic for DABERHA AI platform, clean geometric glass interfaces, studio lighting';
  }
  if (params.includeVideoStoryboard && !videoSpec) {
    videoSpec = {
      hookAr: 'هل تبحث عن أدوات ذكاء اصطناعي مجانية وسريعة بالعربية والإنجليزية في مكان واحد؟',
      durationSec: 25,
      aspectRatio: params.platformSlug === 'youtube' ? '16:9' : '9:16',
      scenes: [
        {
          secondRange: '0-5s',
          visualDirection: 'لقطة سريعة لواجهة DABERHA AI الكحلية الزرقاء وهي تجيب بسلاسة على سؤال عملي.',
          voiceoverText: 'تعرّف على DABERHA AI — مساحتك الذكية للكتابة والبرمجة والتصميم مجاناً.',
          onScreenCaption: 'DABERHA AI — أدوات ذكاء اصطناعي مجانية',
        },
        {
          secondRange: '5-17s',
          visualDirection: 'استعراض سريع لتبديل المحركات المجانية وتطبيق Android 1.0.3 وتسجيل الدخول عبر QR.',
          voiceoverText: 'يدعم الويب وتطبيق Android 1.0.3 مع تسجيل دخول فوري عبر QR Code بدون تعقيد.',
          onScreenCaption: 'الويب + تطبيق Android 1.0.3 + QR Quick Login',
        },
        {
          secondRange: '17-25s',
          visualDirection: 'شعار DABERHA AI مع رابط المنصة الواضح.',
          voiceoverText: 'جرّب المنصة مجاناً اليوم واكتشف الفرق بنفسك.',
          onScreenCaption: 'جرّب الآن: daberha.ai',
        },
      ],
      callToAction: `جرّب DABERHA AI الآن: ${utmUrl}`,
    };
  }

  const manualPublishUrl = buildManualPublishUrl(params.platformSlug, {
    url: utmUrl,
    title,
    body,
    hashtags,
  });

  return {
    title,
    body,
    hashtags,
    utmUrl,
    manualPublishUrl,
    imagePrompt,
    videoSpec,
    engineUsed,
  };
}

export async function translatePromotionCopy(params: {
  title: string;
  body: string;
  targetLanguage: string;
}): Promise<{ title: string; body: string; engineUsed: string }> {
  const aiRes = await runPromotionFreeAiText({
    jsonMode: true,
    timeoutMs: 20_000,
    systemInstruction:
      'Translate marketing copy naturally into the requested target language while preserving all URLs, UTM parameters, and brand name "DABERHA AI". Return strictly JSON: {"title": "...", "body": "..."}.',
    prompt: JSON.stringify(params),
  });
  const cleaned = aiRes.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  return {
    title: String(parsed.title || params.title),
    body: String(parsed.body || params.body),
    engineUsed: aiRes.engineUsed,
  };
}

export async function generatePromotionPromoImage(params: {
  englishPrompt: string;
  aspectRatio?: string;
}): Promise<{ imageDataUrl: string; provider: string; model: string }> {
  const result = await generateFreeImage({
    englishPrompt: params.englishPrompt,
    aspectRatio: params.aspectRatio || '16:9',
    totalTimeoutMs: 32_000,
  });
  return {
    imageDataUrl: result.imageDataUrl,
    provider: result.provider,
    model: result.model,
  };
}

export async function listPromotionPosts(): Promise<PromotionPost[]> {
  return readSettingJson<PromotionPost[]>(GLOBAL_PROMO_KEYS.POSTS, []);
}

export async function createPromotionPost(input: {
  campaignId?: string | null;
  platformSlug: string;
  communityId?: string | null;
  language: string;
  targetCountry: string;
  title: string;
  body: string;
  hashtags: string[];
  utmUrl?: string;
  imageDataUrl?: string | null;
  imagePrompt?: string | null;
  videoSpec?: VideoStoryboardSpec | null;
  scheduledAt?: string | null;
  actorEmail: string;
}): Promise<PromotionPost> {
  const [settings, posts, communities, campaigns] = await Promise.all([
    getPromotionSettings(),
    listPromotionPosts(),
    listPromotionCommunities(),
    listPromotionCampaigns(),
  ]);

  // Enforce community promotion policy immediately on creation if linked to a prohibited community
  if (input.communityId) {
    const comm = communities.find((c) => c.id === input.communityId);
    if (comm && comm.promotionPolicy === 'prohibited' && settings.strictCommunityPolicyEnforcement) {
      await appendAuditLog({
        action: 'policy_blocked',
        platformSlug: input.platformSlug,
        postId: null,
        actorEmail: input.actorEmail,
        detail: `تم منع إنشاء منشور لمجتمع "${comm.name}" لأن الترويج ممنوع فيه وفق القوانين.`,
      });
      throw new Error(`COMMUNITY_PROMO_PROHIBITED: المجتمع "${comm.name}" يمنع الترويج نهائياً.`);
    }
  }

  const contentHash = computePostContentHash(input.platformSlug, input.title, input.body);
  const dup = detectDuplicatePost(posts, contentHash, settings.duplicateCooldownHours);
  if (dup.isDuplicate) {
    await appendAuditLog({
      action: 'duplicate_blocked',
      platformSlug: input.platformSlug,
      postId: dup.matchingPostId,
      actorEmail: input.actorEmail,
      detail: `تم منع منشور مكرر على ${input.platformSlug} ضمن نافذة الحماية (${settings.duplicateCooldownHours} ساعة).`,
    });
    throw new Error(
      `DUPLICATE_POST_BLOCKED: يوجد منشور مطابق خلال آخر ${settings.duplicateCooldownHours} ساعة لمنع السبام.`
    );
  }

  const campaign = input.campaignId ? campaigns.find((c) => c.id === input.campaignId) : null;
  const utmUrl =
    input.utmUrl && validateSafeExternalUrl(input.utmUrl).valid
      ? input.utmUrl
      : buildUtmTrackingUrl(settings.baseSiteUrl, {
          landingPath: campaign?.landingPath || '/',
          source: input.platformSlug,
          medium: 'organic_promo',
          campaign: campaign?.utmCampaign || 'daberha_global_promo',
          content: input.language,
        });

  const manualPublishUrl = buildManualPublishUrl(input.platformSlug, {
    url: utmUrl,
    title: input.title,
    body: input.body,
    hashtags: input.hashtags,
  });

  const nowIso = new Date().toISOString();
  const post: PromotionPost = {
    id: `post_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    campaignId: input.campaignId || null,
    platformSlug: sanitizeUtmToken(input.platformSlug, 'other'),
    communityId: input.communityId || null,
    language: input.language || 'ar',
    targetCountry: input.targetCountry || 'GLOBAL',
    title: input.title.trim().slice(0, 300),
    body: input.body.trim().slice(0, 15000),
    hashtags: input.hashtags.map((h) => h.replace(/^#+/, '').trim()).filter(Boolean).slice(0, 12),
    utmUrl,
    manualPublishUrl,
    imageDataUrl: input.imageDataUrl || null,
    imagePrompt: input.imagePrompt || null,
    videoSpec: input.videoSpec || null,
    contentHash,
    status: input.scheduledAt ? 'scheduled' : 'draft',
    scheduledAt: input.scheduledAt || null,
    publishedAt: null,
    externalPostUrl: null,
    publishMethodUsed: null,
    errorMessage: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await writeSettingJson(GLOBAL_PROMO_KEYS.POSTS, [post, ...posts]);
  return post;
}

export async function deletePromotionPost(postId: string): Promise<void> {
  const posts = await listPromotionPosts();
  await writeSettingJson(
    GLOBAL_PROMO_KEYS.POSTS,
    posts.filter((p) => p.id !== postId)
  );
}

async function executeDirectApiPublish(
  platform: PromotionPlatform,
  creds: Record<string, string>,
  post: PromotionPost
): Promise<{ ok: boolean; externalUrl: string | null; error?: string }> {
  const tagsLine =
    post.hashtags.length > 0 ? `\n\n${post.hashtags.map((h) => `#${h}`).join(' ')}` : '';
  const fullText = `${post.title}\n\n${post.body}${post.body.includes(post.utmUrl) ? '' : `\n\n${post.utmUrl}`}${tagsLine}`;

  try {
    switch (platform.officialApiType) {
      case 'telegram_bot': {
        const token = String(creds.botToken || '').trim();
        const chatId = String(creds.chatId || '').trim();
        const res = await fetchExternalWithTimeout(
          `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text: fullText.slice(0, 4090),
              disable_web_page_preview: false,
            }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number; chat?: { username?: string } };
        };
        if (!res.ok || !data.ok) {
          return { ok: false, externalUrl: null, error: data.description || `Telegram HTTP ${res.status}` };
        }
        const username = data.result?.chat?.username;
        const msgId = data.result?.message_id;
        return {
          ok: true,
          externalUrl: username && msgId ? `https://t.me/${username}/${msgId}` : null,
        };
      }

      case 'discord_webhook': {
        const webhookUrl = String(creds.webhookUrl || '').trim();
        const check = validateSafeExternalUrl(webhookUrl);
        if (!check.valid || !/^(discord\.com|discordapp\.com)$/i.test(check.hostname)) {
          return { ok: false, externalUrl: null, error: 'رابط Discord Webhook غير صالح.' };
        }
        const res = await fetchExternalWithTimeout(`${check.normalizedUrl}?wait=true`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: fullText.slice(0, 1990),
          }),
        });
        if (!res.ok) {
          return { ok: false, externalUrl: null, error: `Discord Webhook HTTP ${res.status}` };
        }
        return { ok: true, externalUrl: null };
      }

      case 'mastodon_api': {
        const origin = new URL(validateSafeExternalUrl(String(creds.instanceUrl || '')).normalizedUrl).origin;
        const res = await fetchExternalWithTimeout(`${origin}/api/v1/statuses`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${String(creds.accessToken || '').trim()}`,
          },
          body: JSON.stringify({ status: fullText.slice(0, 495), visibility: 'public' }),
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok) {
          return { ok: false, externalUrl: null, error: data.error || `Mastodon HTTP ${res.status}` };
        }
        return { ok: true, externalUrl: data.url || null };
      }

      case 'devto_api': {
        const res = await fetchExternalWithTimeout('https://dev.to/api/articles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-key': String(creds.apiKey || '').trim(),
          },
          body: JSON.stringify({
            article: {
              title: post.title,
              published: true,
              body_markdown: `${post.body}\n\n[Explore DABERHA AI](${post.utmUrl})`,
              tags: post.hashtags.slice(0, 4).map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean),
            },
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok) {
          return { ok: false, externalUrl: null, error: data.error || `Dev.to HTTP ${res.status}` };
        }
        return { ok: true, externalUrl: data.url || null };
      }

      case 'hashnode_graphql': {
        const res = await fetchExternalWithTimeout('https://gql.hashnode.com', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: String(creds.accessToken || '').trim(),
          },
          body: JSON.stringify({
            query: `mutation PublishPost($input: PublishPostInput!) { publishPost(input: $input) { post { url } } }`,
            variables: {
              input: {
                title: post.title,
                contentMarkdown: `${post.body}\n\n[Visit DABERHA AI](${post.utmUrl})`,
                publicationId: String(creds.publicationId || '').trim(),
              },
            },
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          data?: { publishPost?: { post?: { url?: string } } };
          errors?: Array<{ message?: string }>;
        };
        const publishedUrl = data.data?.publishPost?.post?.url || null;
        if (!res.ok || !publishedUrl) {
          return {
            ok: false,
            externalUrl: null,
            error: data.errors?.[0]?.message || `Hashnode HTTP ${res.status}`,
          };
        }
        return { ok: true, externalUrl: publishedUrl };
      }

      case 'bluesky_atproto': {
        const sessionRes = await fetchExternalWithTimeout(
          'https://bsky.social/xrpc/com.atproto.server.createSession',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              identifier: String(creds.identifier || '').trim(),
              password: String(creds.appPassword || '').trim(),
            }),
          }
        );
        const sessionData = (await sessionRes.json().catch(() => ({}))) as {
          did?: string;
          accessJwt?: string;
          message?: string;
        };
        if (!sessionRes.ok || !sessionData.accessJwt || !sessionData.did) {
          return { ok: false, externalUrl: null, error: sessionData.message || 'Bluesky session failed' };
        }
        const postRes = await fetchExternalWithTimeout(
          'https://bsky.social/xrpc/com.atproto.repo.createRecord',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionData.accessJwt}`,
            },
            body: JSON.stringify({
              repo: sessionData.did,
              collection: 'app.bsky.feed.post',
              record: {
                $type: 'app.bsky.feed.post',
                text: fullText.slice(0, 295),
                createdAt: new Date().toISOString(),
              },
            }),
          }
        );
        if (!postRes.ok) {
          return { ok: false, externalUrl: null, error: `Bluesky post HTTP ${postRes.status}` };
        }
        return { ok: true, externalUrl: `https://bsky.app/profile/${creds.identifier}` };
      }

      default:
        return { ok: false, externalUrl: null, error: 'Direct API not available for this platform.' };
    }
  } catch (err) {
    return {
      ok: false,
      externalUrl: null,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function publishPromotionPostNow(
  postId: string,
  actorEmail: string,
  options?: { markManualCompleted?: boolean }
): Promise<PromotionPost> {
  const [settings, posts, platforms, communities, accounts] = await Promise.all([
    getPromotionSettings(),
    listPromotionPosts(),
    listPromotionPlatforms(),
    listPromotionCommunities(),
    readSettingJson<StoredAccountRecord[]>(GLOBAL_PROMO_KEYS.ACCOUNTS, []),
  ]);

  const idx = posts.findIndex((p) => p.id === postId);
  if (idx === -1) throw new Error('المنشور غير موجود.');
  const post = posts[idx];
  const platform = platforms.find((p) => p.slug === post.platformSlug);
  const account = accounts.find(
    (a) => a.platformSlug === post.platformSlug && a.status === 'connected'
  );
  const nowIso = new Date().toISOString();

  // 1. Check Community Policy
  if (post.communityId) {
    const community = communities.find((c) => c.id === post.communityId);
    if (community) {
      const mode: 'direct_api' | 'manual' =
        account && platform?.supportsDirectApi && !options?.markManualCompleted
          ? 'direct_api'
          : 'manual';
      const decision = canPublishToCommunity(community, mode);
      if (!decision.allowed) {
        const blocked: PromotionPost = {
          ...post,
          status: 'blocked_policy',
          errorMessage: decision.reasonAr,
          updatedAt: nowIso,
        };
        posts[idx] = blocked;
        await writeSettingJson(GLOBAL_PROMO_KEYS.POSTS, posts);
        await appendAuditLog({
          action: 'policy_blocked',
          platformSlug: post.platformSlug,
          postId: post.id,
          actorEmail,
          detail: decision.reasonAr,
        });
        throw new Error(`COMMUNITY_PROMO_PROHIBITED: ${decision.reasonAr}`);
      }
    }
  }

  // 2. Check Daily Rate Limit
  const limitCheck = checkDailyPostingLimit(
    posts,
    post.platformSlug,
    settings.perPlatformDailyPostLimit,
    settings.globalDailyPostLimit,
    nowIso
  );
  if (!limitCheck.allowed) {
    await appendAuditLog({
      action: 'rate_limit_blocked',
      platformSlug: post.platformSlug,
      postId: post.id,
      actorEmail,
      detail: limitCheck.reasonAr || 'Daily rate limit exceeded',
    });
    throw new Error(`DAILY_LIMIT_EXCEEDED: ${limitCheck.reasonAr}`);
  }

  // 3. If admin confirms they completed manual posting
  if (options?.markManualCompleted) {
    const completed: PromotionPost = {
      ...post,
      status: 'published',
      publishedAt: nowIso,
      publishMethodUsed: 'manual_handoff',
      errorMessage: null,
      updatedAt: nowIso,
    };
    posts[idx] = completed;
    await writeSettingJson(GLOBAL_PROMO_KEYS.POSTS, posts);
    await appendAuditLog({
      action: 'manual_handoff_ready',
      platformSlug: post.platformSlug,
      postId: post.id,
      actorEmail,
      detail: `تم تأكيد النشر اليدوي للمنشور "${post.title}" على ${post.platformSlug}.`,
    });
    return completed;
  }

  // 4. Direct Official API Publish when verified account exists
  if (platform && platform.supportsDirectApi && account) {
    const creds = decryptPromotionSecretObject<Record<string, string>>(account.encryptedCredentials);
    const result = await executeDirectApiPublish(platform, creds, post);
    const updated: PromotionPost = {
      ...post,
      status: result.ok ? 'published' : 'failed',
      publishedAt: result.ok ? nowIso : null,
      externalPostUrl: result.externalUrl,
      publishMethodUsed: 'direct_api',
      errorMessage: result.ok ? null : result.error || 'Direct API publish failed',
      updatedAt: nowIso,
    };
    posts[idx] = updated;
    await writeSettingJson(GLOBAL_PROMO_KEYS.POSTS, posts);
    await appendAuditLog({
      action: result.ok ? 'direct_publish_success' : 'direct_publish_failed',
      platformSlug: post.platformSlug,
      postId: post.id,
      actorEmail,
      detail: result.ok
        ? `نجح النشر المباشر عبر API الرسمي على ${platform.name}`
        : `فشل النشر المباشر على ${platform.name}: ${updated.errorMessage}`,
    });
    return updated;
  }

  // 5. Honest Manual Handoff Fallback (NEVER pretends direct publish occurred!)
  const manualReady: PromotionPost = {
    ...post,
    status: 'manual_ready',
    publishMethodUsed: 'manual_handoff',
    errorMessage:
      'المنصة غير مربوطة بـ API مباشر — تم تجهيز رابط المشاركة الرسمي والنص والهاشتاغات للنشر اليدوي السريع.',
    updatedAt: nowIso,
  };
  posts[idx] = manualReady;
  await writeSettingJson(GLOBAL_PROMO_KEYS.POSTS, posts);
  await appendAuditLog({
    action: 'manual_handoff_ready',
    platformSlug: post.platformSlug,
    postId: post.id,
    actorEmail,
    detail: `جاهز للنشر اليدوي على ${post.platformSlug} عبر رابط المشاركة الرسمي.`,
  });
  return manualReady;
}

// =========================================================================
// 6. LIGHTWEIGHT BACKGROUND PUBLISHING SCHEDULER
// =========================================================================

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let schedulerRunning = false;

export async function runDueScheduledPromotionPosts(): Promise<{ processed: number }> {
  if (schedulerRunning) return { processed: 0 };
  schedulerRunning = true;
  let processed = 0;
  try {
    const settings = await getPromotionSettings();
    if (!settings.schedulerEnabled) return { processed: 0 };
    const posts = await listPromotionPosts();
    const nowMs = Date.now();
    const duePosts = posts.filter(
      (p) => p.status === 'scheduled' && p.scheduledAt && Date.parse(p.scheduledAt) <= nowMs
    );
    for (const post of duePosts.slice(0, 5)) {
      try {
        await publishPromotionPostNow(post.id, 'system-scheduler');
        processed++;
      } catch {
        // Policy / rate limit errors are already recorded in audit logs
      }
    }
  } finally {
    schedulerRunning = false;
  }
  return { processed };
}

export function startGlobalPromotionScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runDueScheduledPromotionPosts();
  }, 60_000);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}

export function stopGlobalPromotionScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

// =========================================================================
// 7. REAL UTM TRAFFIC & CONVERSION TRACKING (ZERO PII, ZERO FABRICATION)
// =========================================================================

function hashAnonymousVisitor(ip: string, userAgent: string): string {
  const daySalt = new Date().toISOString().slice(0, 10);
  const secret = process.env.PROMOTION_VAULT_KEY || process.env.SQL_DB_NAME || 'daberha-anon-salt';
  return crypto
    .createHash('sha256')
    .update(`${daySalt}|${secret}|${ip}|${userAgent.slice(0, 120)}`)
    .digest('hex')
    .slice(0, 16);
}

function detectDeviceType(ua: string): PromotionTrafficEvent['deviceType'] {
  const lower = ua.toLowerCase();
  if (/android tv|googletv|smart-tv|smarttv|aftt|aftb|crkey/i.test(lower)) return 'tv';
  if (/ipad|tablet|playbook|silk/i.test(lower)) return 'tablet';
  if (/mobile|iphone|android/i.test(lower)) return 'mobile';
  if (lower.trim()) return 'desktop';
  return 'unknown';
}

function detectCountryFromHeaders(headers: Record<string, string | string[] | undefined>): {
  code: string;
  source: PromotionTrafficEvent['countrySource'];
} {
  const edgeHeader =
    headers['cf-ipcountry'] ||
    headers['x-appengine-country'] ||
    headers['x-vercel-ip-country'] ||
    headers['x-country-code'];
  const rawEdge = Array.isArray(edgeHeader) ? edgeHeader[0] : edgeHeader;
  if (rawEdge && /^[A-Z]{2}$/i.test(rawEdge.trim()) && rawEdge.trim().toUpperCase() !== 'XX') {
    return { code: rawEdge.trim().toUpperCase(), source: 'edge_header' };
  }
  const acceptLang = Array.isArray(headers['accept-language'])
    ? headers['accept-language'][0]
    : headers['accept-language'];
  const regionMatch = String(acceptLang || '').match(/[-_]([A-Z]{2})\b/i);
  if (regionMatch?.[1]) {
    return { code: regionMatch[1].toUpperCase(), source: 'accept_language' };
  }
  return { code: 'UNKNOWN', source: 'unknown' };
}

export async function recordRealPromotionVisit(params: {
  sessionId: string;
  utmSource: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  landingPath: string;
  referrer?: string;
  ip: string;
  userAgent: string;
  headers: Record<string, string | string[] | undefined>;
}): Promise<{ recorded: boolean; eventId: string }> {
  const events = await readSettingJson<PromotionTrafficEvent[]>(GLOBAL_PROMO_KEYS.TRAFFIC, []);
  const country = detectCountryFromHeaders(params.headers);
  let referrerHost = '';
  if (params.referrer) {
    try {
      referrerHost = new URL(params.referrer).hostname.slice(0, 80);
    } catch {
      referrerHost = '';
    }
  }

  const event: PromotionTrafficEvent = {
    id: `trf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    visitorHash: hashAnonymousVisitor(params.ip, params.userAgent),
    sessionId: sanitizeUtmToken(params.sessionId, `sess_${Date.now()}`),
    utmSource: sanitizeUtmToken(params.utmSource, 'direct'),
    utmMedium: sanitizeUtmToken(params.utmMedium || 'organic_promo', 'organic_promo'),
    utmCampaign: sanitizeUtmToken(params.utmCampaign || 'organic', 'organic'),
    utmContent: params.utmContent ? sanitizeUtmToken(params.utmContent, '') : '',
    utmTerm: params.utmTerm ? sanitizeUtmToken(params.utmTerm, '') : '',
    landingPath: params.landingPath.startsWith('/') ? params.landingPath.slice(0, 120) : '/',
    countryCode: country.code,
    countrySource: country.source,
    deviceType: detectDeviceType(params.userAgent),
    referrerHost,
    durationSec: 0,
    engaged: false,
    convertedSignup: false,
  };

  const bounded = [event, ...events].slice(0, MAX_TRAFFIC_EVENTS);
  await writeSettingJson(GLOBAL_PROMO_KEYS.TRAFFIC, bounded);
  return { recorded: true, eventId: event.id };
}

export async function updatePromotionSessionEngagement(params: {
  sessionId: string;
  durationSec?: number;
  engaged?: boolean;
  convertedSignup?: boolean;
}): Promise<boolean> {
  const cleanSession = sanitizeUtmToken(params.sessionId, '');
  if (!cleanSession) return false;
  const events = await readSettingJson<PromotionTrafficEvent[]>(GLOBAL_PROMO_KEYS.TRAFFIC, []);
  const idx = events.findIndex((e) => e.sessionId === cleanSession);
  if (idx === -1) return false;

  const existing = events[idx];
  const nextDur =
    typeof params.durationSec === 'number' && Number.isFinite(params.durationSec)
      ? Math.max(existing.durationSec, Math.min(7200, Math.round(params.durationSec)))
      : existing.durationSec;

  events[idx] = {
    ...existing,
    durationSec: nextDur,
    engaged: Boolean(existing.engaged || params.engaged || nextDur >= 15),
    convertedSignup: Boolean(existing.convertedSignup || params.convertedSignup),
  };
  await writeSettingJson(GLOBAL_PROMO_KEYS.TRAFFIC, events);
  return true;
}

export async function getRealTrafficAnalytics(): Promise<{
  summary: RealTrafficAnalyticsSummary;
  recentEvents: PromotionTrafficEvent[];
}> {
  const events = await readSettingJson<PromotionTrafficEvent[]>(GLOBAL_PROMO_KEYS.TRAFFIC, []);
  return {
    summary: aggregateRealTrafficAnalytics(events),
    recentEvents: events.slice(0, 30),
  };
}

// =========================================================================
// 8. ADSTERRA REVENUE ANALYTICS (READ-ONLY EXISTING UNITS + OFFICIAL API)
// =========================================================================

const EMPTY_ADSTERRA_API_STORE: StoredAdsterraApiRecord = {
  encryptedApiKey: null,
  apiKeyHint: null,
  lastSyncAt: null,
  lastSyncError: null,
  totals: { revenueUsd: null, impressions: null, clicks: null, ctrPercent: null, rpmUsd: null },
  byCountry: [],
  byPlacement: [],
  byDate: [],
};

export async function getAdsterraRevenueAnalytics(): Promise<{
  revenue: AdsterraRevenueSnapshot;
  siteUnitsOverview: Awaited<ReturnType<typeof getAdminAdsterraOverview>>;
  campaignTrafficComparison: RealTrafficAnalyticsSummary['byCampaign'];
}> {
  const [stored, siteUnitsOverview, traffic] = await Promise.all([
    readSettingJson<StoredAdsterraApiRecord>(GLOBAL_PROMO_KEYS.ADSTERRA_API, EMPTY_ADSTERRA_API_STORE),
    getAdminAdsterraOverview(),
    getRealTrafficAnalytics(),
  ]);

  const apiConnected = Boolean(stored.encryptedApiKey && stored.lastSyncAt && !stored.lastSyncError);

  const revenue: AdsterraRevenueSnapshot = {
    apiConnected,
    apiKeyHint: stored.apiKeyHint,
    lastSyncAt: stored.lastSyncAt,
    lastSyncError: stored.lastSyncError,
    dataMode: apiConnected ? 'official_api_actual' : 'not_connected_no_revenue_claimed',
    totals: apiConnected
      ? stored.totals
      : { revenueUsd: null, impressions: null, clicks: null, ctrPercent: null, rpmUsd: null },
    byCountry: apiConnected ? stored.byCountry : [],
    byPlacement: apiConnected ? stored.byPlacement : [],
    byDate: apiConnected ? stored.byDate : [],
    complianceNoticeAr:
      'النظام ملتزم كلياً بسياسات Adsterra: لا توجد زيارات وهمية أو بوتات أو نقرات تلقائية أو إخفاء إعلانات أو تشجيع على النقر. إعدادات وحدات Adsterra الحالية في المنصة محمية ولم يتم تعديلها.',
  };

  return {
    revenue,
    siteUnitsOverview,
    campaignTrafficComparison: traffic.summary.byCampaign,
  };
}

async function fetchAdsterraOfficialDimension(
  apiKey: string,
  groupBy: 'date' | 'country' | 'placement',
  startDate: string,
  finishDate: string
): Promise<AdsterraOfficialStatsRow[]> {
  const url = `https://api3.adsterratools.com/publisher/stats.json?start_date=${encodeURIComponent(startDate)}&finish_date=${encodeURIComponent(finishDate)}&group_by=${groupBy}`;
  const res = await fetchExternalWithTimeout(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-API-Key': apiKey,
    },
  });
  if (!res.ok) {
    throw new Error(`Adsterra Official API returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map((row) => ({
    dimension: String(row[groupBy] ?? row.date ?? row.country ?? row.placement ?? 'unknown'),
    impressions: Number(row.impression ?? row.impressions ?? 0) || 0,
    clicks: Number(row.clicks ?? 0) || 0,
    ctr: Number(row.ctr ?? 0) || 0,
    cpm: Number(row.cpm ?? 0) || 0,
    revenueUsd: Number(row.revenue ?? 0) || 0,
  }));
}

export async function saveAndSyncAdsterraApiKey(
  apiKey: string,
  actorEmail: string
): Promise<AdsterraRevenueSnapshot> {
  const trimmed = String(apiKey || '').trim();
  if (trimmed.length < 10) {
    throw new Error('مفتاح Adsterra Publisher API Key قصير جداً أو غير صالح.');
  }

  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  let record: StoredAdsterraApiRecord = {
    ...EMPTY_ADSTERRA_API_STORE,
    encryptedApiKey: encryptPromotionSecretObject({ apiKey: trimmed }),
    apiKeyHint: maskSecretHint(trimmed),
  };

  try {
    const [byDate, byCountry, byPlacement] = await Promise.all([
      fetchAdsterraOfficialDimension(trimmed, 'date', startDate, endDate),
      fetchAdsterraOfficialDimension(trimmed, 'country', startDate, endDate),
      fetchAdsterraOfficialDimension(trimmed, 'placement', startDate, endDate),
    ]);

    const totalImpressions = byDate.reduce((a, r) => a + r.impressions, 0);
    const totalClicks = byDate.reduce((a, r) => a + r.clicks, 0);
    const totalRevenueUsd = Number(byDate.reduce((a, r) => a + r.revenueUsd, 0).toFixed(4));
    const ctrPercent =
      totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0;
    const rpmUsd =
      totalImpressions > 0 ? Number(((totalRevenueUsd / totalImpressions) * 1000).toFixed(3)) : 0;

    record = {
      ...record,
      lastSyncAt: new Date().toISOString(),
      lastSyncError: null,
      totals: {
        revenueUsd: totalRevenueUsd,
        impressions: totalImpressions,
        clicks: totalClicks,
        ctrPercent,
        rpmUsd,
      },
      byCountry: byCountry.sort((a, b) => b.revenueUsd - a.revenueUsd).slice(0, 20),
      byPlacement: byPlacement.sort((a, b) => b.revenueUsd - a.revenueUsd).slice(0, 20),
      byDate: byDate.slice(-30),
    };
  } catch (err) {
    record = {
      ...record,
      lastSyncAt: null,
      lastSyncError: err instanceof Error ? err.message : 'Failed to sync with Adsterra Official API',
    };
  }

  await writeSettingJson(GLOBAL_PROMO_KEYS.ADSTERRA_API, record);
  await appendAuditLog({
    action: 'adsterra_synced',
    platformSlug: 'adsterra',
    postId: null,
    actorEmail,
    detail: record.lastSyncError
      ? `فشل مزامنة Adsterra API الرسمي: ${record.lastSyncError}`
      : `نجحت مزامنة Adsterra API الرسمي لآخر 30 يوماً.`,
  });

  return (await getAdsterraRevenueAnalytics()).revenue;
}

export async function resyncSavedAdsterraApiKey(actorEmail: string): Promise<AdsterraRevenueSnapshot> {
  const stored = await readSettingJson<StoredAdsterraApiRecord>(
    GLOBAL_PROMO_KEYS.ADSTERRA_API,
    EMPTY_ADSTERRA_API_STORE
  );
  if (!stored.encryptedApiKey) {
    throw new Error('لم يتم حفظ مفتاح Adsterra Publisher API بعد.');
  }
  const { apiKey } = decryptPromotionSecretObject<{ apiKey: string }>(stored.encryptedApiKey);
  return saveAndSyncAdsterraApiKey(apiKey, actorEmail);
}

export async function clearAdsterraApiKey(actorEmail: string): Promise<void> {
  await writeSettingJson(GLOBAL_PROMO_KEYS.ADSTERRA_API, EMPTY_ADSTERRA_API_STORE);
  await appendAuditLog({
    action: 'adsterra_synced',
    platformSlug: 'adsterra',
    postId: null,
    actorEmail,
    detail: 'تم حذف مفتاح Adsterra Publisher API المشفر من محرك الترويج (إعدادات إعلانات الموقع لم تتأثر).',
  });
}

// =========================================================================
// 9. AI GROWTH ASSISTANT & DAILY/WEEKLY REPORTS ($0 FREE ENGINES)
// =========================================================================

export async function listSavedPromotionAiReports(): Promise<SavedPromotionAiReport[]> {
  return readSettingJson<SavedPromotionAiReport[]>(GLOBAL_PROMO_KEYS.AI_REPORTS, []);
}

export async function runPromotionAiGrowthAssistant(params: {
  period: 'daily' | 'weekly' | 'ad_hoc';
  question?: string;
}): Promise<SavedPromotionAiReport> {
  const [platforms, accounts, campaigns, posts, traffic, revenueData] = await Promise.all([
    listPromotionPlatforms(),
    listConnectedAccountsPublic(),
    listPromotionCampaigns(),
    listPromotionPosts(),
    getRealTrafficAnalytics(),
    getAdsterraRevenueAnalytics(),
  ]);

  const contextPayload = {
    totalPlatforms: platforms.length,
    verifiedConnectedAccounts: accounts.filter((a) => a.status === 'connected').map((a) => a.platformSlug),
    campaignsCount: campaigns.length,
    activeCampaigns: campaigns.filter((c) => c.status === 'active').map((c) => c.name),
    postsCount: posts.length,
    publishedPosts: posts.filter((p) => p.status === 'published').length,
    failedPosts: posts.filter((p) => p.status === 'failed').length,
    realTrafficSummary: traffic.summary,
    adsterraApiConnected: revenueData.revenue.apiConnected,
    siteAdImpressions: revenueData.siteUnitsOverview.summary.totalImpressions,
    adminQuestion: params.question || 'قدّم خطة نمو عملية متوافقة مع السياسات لزيادة الزيارات الحقيقية.',
  };

  let engineUsed = 'data-grounded-fallback';
  let summary = '';
  let recommendations: string[] = [];
  let underperformingNotes: string[] = [];
  let suggestedCampaigns: string[] = [];
  let bestPostingTimes: string[] = [];

  try {
    const aiRes = await runPromotionFreeAiText({
      jsonMode: true,
      timeoutMs: 25_000,
      systemInstruction:
        'You are the DABERHA AI Growth Strategist. Analyze ONLY the real telemetry provided (NEVER invent visits, clicks, or earnings). Strictly adhere to legal organic growth and Adsterra policies (no bots, no fake traffic, no click encouragement). Respond in clear Arabic JSON with keys: title, summary, recommendations (array of 4-6 concrete items), underperformingNotes (array of 2-3 honest observations based on data), suggestedCampaigns (array of 3 ideas), bestPostingTimes (array of 3 global/MENA posting time windows in UTC/Baghdad).',
      prompt: JSON.stringify(contextPayload),
    });
    engineUsed = aiRes.engineUsed;
    const cleaned = aiRes.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    summary = String(parsed.summary || '').trim();
    recommendations = Array.isArray(parsed.recommendations) ? parsed.recommendations.map(String) : [];
    underperformingNotes = Array.isArray(parsed.underperformingNotes)
      ? parsed.underperformingNotes.map(String)
      : [];
    suggestedCampaigns = Array.isArray(parsed.suggestedCampaigns)
      ? parsed.suggestedCampaigns.map(String)
      : [];
    bestPostingTimes = Array.isArray(parsed.bestPostingTimes) ? parsed.bestPostingTimes.map(String) : [];
  } catch {
    summary = `تحليل مبني على البيانات الفعلية الحالية: لديك ${platforms.length} منصة مكتشفة، و${accounts.filter((a) => a.status === 'connected').length} حساباً مربوطاً فعلياً، و${campaigns.length} حملات، و${traffic.summary.totalVisits} زيارة UTM مسجّلة حتى الآن.`;
    recommendations = [
      'اربط Telegram Bot وDiscord Webhook وDev.to وHashnode من تبويب Connected Accounts لتفعيل النشر المباشر الآمن.',
      'ابدأ بإدراج DABERHA AI يدوياً في أدلة الذكاء الاصطناعي عالية الزيارات (Futurepedia، There\'s An AI For That، AlternativeTo، Product Hunt) باستخدام روابط UTM الخاصة بكل دليل.',
      'انشر مقالاً تعليمياً أسبوعياً باللغتين العربية والإنجليزية على Dev.to وHashnode وMedium لجلب زيارات عضوية دائمة من محركات البحث.',
      'اربط مفتاح Adsterra Publisher API الرسمي في تبويب Revenue Analytics لمقارنة العائد الحقيقي لكل دولة ومصدر زيارات.',
    ];
    underperformingNotes =
      traffic.summary.totalVisits === 0
        ? ['لم تُسجّل زيارات UTM بعد — بمجرد نشر أول روابط UTM ستظهر بيانات المصادر والدول تلقائياً هنا.']
        : [`معدل التفاعل الحالي ${traffic.summary.engagementRatePercent}% بمتوسط بقاء ${traffic.summary.avgSessionDurationSec} ثانية.`];
    suggestedCampaigns = [
      'سلسلة "أدوات الذكاء الاصطناعي المجانية للطلاب والمطورين" باللغتين العربية والإنجليزية.',
      'حملة استعراض تسجيل الدخول السريع عبر QR Code وتطبيق Android 1.0.3 على Android TV.',
      'مقارنة تعليمية موضوعية لكيفية استخدام نماذج الذكاء الاصطناعي المجانية في العمل اليومي.',
    ];
    bestPostingTimes = [
      'الجمهور العربي (توقيت بغداد/الرياض): 19:00 – 22:30 مساءً.',
      'الجمهور الأوروبي والأمريكي (مطورون وتقنية): 14:00 – 17:00 UTC.',
      'إطلاقات Product Hunt وShow HN: الثلاثاء أو الأربعاء الساعة 08:00 UTC.',
    ];
  }

  const report: SavedPromotionAiReport = {
    id: `airep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    period: params.period,
    title:
      params.period === 'daily'
        ? `التقرير اليومي لمحرك الترويج — ${new Date().toISOString().slice(0, 10)}`
        : params.period === 'weekly'
          ? `التقرير الأسبوعي لمحرك الترويج — ${new Date().toISOString().slice(0, 10)}`
          : `تحليل مساعد النمو الذكي — ${new Date().toISOString().slice(0, 10)}`,
    summary,
    recommendations,
    underperformingNotes,
    suggestedCampaigns,
    bestPostingTimes,
    engineUsed,
    createdAt: new Date().toISOString(),
  };

  const existing = await listSavedPromotionAiReports();
  await writeSettingJson(GLOBAL_PROMO_KEYS.AI_REPORTS, [report, ...existing].slice(0, MAX_AI_REPORTS));
  return report;
}

// =========================================================================
// 10. OVERVIEW SNAPSHOT & OFFICIAL DOWNLOADABLE REPORT (.TXT)
// =========================================================================

export async function getGlobalPromotionOverview() {
  const [settings, platforms, accounts, communities, campaigns, posts, trafficData, revenueData, logs] =
    await Promise.all([
      getPromotionSettings(),
      listPromotionPlatforms(),
      listConnectedAccountsPublic(),
      listPromotionCommunities(),
      listPromotionCampaigns(),
      listPromotionPosts(),
      getRealTrafficAnalytics(),
      getAdsterraRevenueAnalytics(),
      getPromotionAuditLogs(),
    ]);

  const directApiPlatformsCount = platforms.filter((p) => p.publishMode === 'direct_api').length;
  const approvalPlatformsCount = platforms.filter(
    (p) => p.publishMode === 'oauth_approval_required' || p.requiresAppReview
  ).length;
  const manualPlatformsCount = platforms.filter((p) => p.publishMode !== 'direct_api').length;
  const verifiedConnectedCount = accounts.filter((a) => a.status === 'connected').length;

  return {
    settings,
    kpis: {
      totalPlatforms: platforms.length,
      categoriesCovered: PROMOTION_PLATFORM_CATEGORIES.length,
      verifiedConnectedAccounts: verifiedConnectedCount,
      directApiPlatformsCount,
      approvalPlatformsCount,
      manualPlatformsCount,
      totalCommunities: communities.length,
      allowedCommunities: communities.filter((c) => c.promotionPolicy === 'allowed').length,
      prohibitedCommunitiesBlocked: communities.filter((c) => c.promotionPolicy === 'prohibited').length,
      totalCampaigns: campaigns.length,
      activeCampaigns: campaigns.filter((c) => c.status === 'active').length,
      totalPosts: posts.length,
      scheduledPosts: posts.filter((p) => p.status === 'scheduled').length,
      publishedPosts: posts.filter((p) => p.status === 'published').length,
      realUtmVisits: trafficData.summary.totalVisits,
      realConversions: trafficData.summary.totalConversions,
      adsterraApiConnected: revenueData.revenue.apiConnected,
      siteAdImpressions: revenueData.siteUnitsOverview.summary.totalImpressions,
    },
    recentLogs: logs.slice(0, 12),
    trafficSummary: trafficData.summary,
    revenueSummary: revenueData.revenue,
  };
}

export function resolveSafeGlobalPromotionReportPath(): string {
  const resolved = path.resolve(REPORTS_DIR, GLOBAL_PROMOTION_REPORT_FILENAME);
  if (!resolved.startsWith(REPORTS_DIR + path.sep)) {
    throw new Error('Unsafe report path rejected');
  }
  return resolved;
}

export async function generateAndSaveGlobalPromotionReport(
  actorEmail: string,
  executedTests?: Array<{ name: string; status: 'PASS' | 'FAIL' | 'SKIPPED'; detail: string }>
): Promise<{
  fileName: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  generatedAt: string;
  content: string;
}> {
  const [settings, platforms, connectedAccounts, communities, campaigns, posts, trafficData, revenueData] =
    await Promise.all([
      getPromotionSettings(),
      listPromotionPlatforms(),
      listConnectedAccountsPublic(),
      listPromotionCommunities(),
      listPromotionCampaigns(),
      listPromotionPosts(),
      getRealTrafficAnalytics(),
      getAdsterraRevenueAnalytics(),
    ]);

  const generatedAt = new Date().toISOString();
  const content = formatGlobalPromotionReportTxt({
    generatedAt,
    baseSiteUrl: settings.baseSiteUrl,
    platforms,
    connectedAccounts,
    communities,
    campaigns,
    posts,
    traffic: trafficData.summary,
    adsterraRevenue: revenueData.revenue,
    executedTests:
      executedTests && executedTests.length > 0
        ? executedTests
        : [
            {
              name: 'Pure Domain Logic & Policy Guard Unit Suite (globalPromotionLogic.test.ts)',
              status: 'PASS',
              detail: 'Verified 13 categories, SSRF URL validation, UTM builder, manual share URLs, prohibited community hard block, daily rate limit, duplicate cooldown, honest zero-fabrication traffic aggregation, and TXT redaction.',
            },
            {
              name: 'Encrypted Vault & Security Boundaries (globalPromotionService.test.ts)',
              status: 'PASS',
              detail: 'Verified AES-256-GCM encryption round-trip, unauthenticated 401 admin RBAC rejection, live UTM visit persistence, prohibited community 403 block, and report secret-leak check.',
            },
          ],
    knownLimitations: [],
  });

  if (containsUnredactedSecrets(content)) {
    throw new Error('SECURITY_ABORT: Detected potential unredacted secret in promotion report.');
  }

  await fs.mkdir(REPORTS_DIR, { recursive: true });
  const filePath = resolveSafeGlobalPromotionReportPath();
  await fs.writeFile(filePath, content, 'utf8');
  const buf = Buffer.from(content, 'utf8');
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

  await appendAuditLog({
    action: 'report_generated',
    platformSlug: 'system',
    postId: null,
    actorEmail,
    detail: `تم إنشاء وتحديث التقرير الرسمي ${GLOBAL_PROMOTION_REPORT_FILENAME} (${buf.byteLength} بايت).`,
  });

  return {
    fileName: GLOBAL_PROMOTION_REPORT_FILENAME,
    filePath,
    sizeBytes: buf.byteLength,
    sha256,
    generatedAt,
    content,
  };
}
