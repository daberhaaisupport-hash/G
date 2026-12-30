import { eq } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  announcements,
  siteSettings,
  subscriptionPlans,
  toolsConfig,
} from '../db/schema.ts';
import { DEFAULT_PLANS, PLATFORM_TOOLS } from '../data/platformData.ts';
import { ensureMonitoringSettingsSeeded } from './aiMonitoringService.ts';
import { ensureApiCenterSeeded } from './apiCenterService.ts';
import { ensureOfficialGiveawaySeeded } from './giveawayService.ts';
import { ensureGovernanceSeeded } from './aiGovernanceService.ts';
import { ensureCertificationsSeeded } from './certificationsService.ts';

let seedPromise: Promise<void> | null = null;

/**
 * Lazily seeds essential configuration tables once per server lifecycle on first HTTP request.
 * Never invoked at module top-level (complies with lazy Cloud SQL pooling rules).
 */
export function ensurePlatformSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      console.error('Platform seed failed:', err);
      throw new Error('تعذّر تهيئة بيانات المنصة الأساسية.', { cause: err });
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // 1. Seed Subscription Plans (FREE, BASIC, PRO, ULTRA)
  for (const plan of DEFAULT_PLANS) {
    await db
      .insert(subscriptionPlans)
      .values({
        tierKey: plan.tierKey,
        nameAr: plan.nameAr,
        audienceAr: plan.audienceAr,
        priceMonthlyUsd: plan.priceMonthlyUsd,
        priceIqd: plan.priceIqd,
        durationDays: plan.durationDays,
        currency: plan.currency,
        priorityLevel: plan.priorityLevel,
        dailyRequestLimit: plan.dailyRequestLimit,
        imageLimitDaily: plan.imageLimitDaily,
        videoLimitDaily: plan.videoLimitDaily,
        maxProjects: plan.maxProjects,
        featuresJson: JSON.stringify(plan.features),
        entitlementsJson: JSON.stringify({
          allowedEngines: ['auto', 'daberha-ultra', 'gemini', 'groq', 'openrouter', 'gpt', 'claude'],
          allowImageGeneration: true,
          allowProjectMaster: true,
          allowSuperPlatform: true,
          prioritySupport: plan.tierKey === 'pro' || plan.tierKey === 'ultra',
        }),
        isActive: true,
      })
      .onConflictDoNothing({ target: subscriptionPlans.tierKey });
  }

  // Ensure canonical priority ordering and clean legacy 'premium' plan row if it exists
  const existingPlans = await db.select().from(subscriptionPlans);
  const priorityMap: Record<string, number> = { free: 1, basic: 2, pro: 3, ultra: 4 };
  for (const row of existingPlans) {
    if (row.tierKey === 'premium' && row.isActive) {
      await db
        .update(subscriptionPlans)
        .set({ isActive: false, priorityLevel: 99, updatedAt: new Date() })
        .where(eq(subscriptionPlans.id, row.id));
      continue;
    }

    const updates: Partial<typeof subscriptionPlans.$inferInsert> = {};
    if (row.featuresJson && /gemini/i.test(row.featuresJson)) {
      const updatedFeatures = row.featuresJson.replace(
        /لنموذج\s+Gemini/gi,
        'لأوضاع DABERHA AI Pro و Ultra'
      );
      if (updatedFeatures !== row.featuresJson) {
        updates.featuresJson = updatedFeatures;
      }
    }
    if (!row.entitlementsJson) {
      updates.entitlementsJson = JSON.stringify({
        allowedEngines: ['auto', 'daberha-ultra', 'gemini', 'groq', 'openrouter', 'gpt', 'claude'],
        allowImageGeneration: true,
        allowProjectMaster: true,
        allowSuperPlatform: true,
        prioritySupport: row.tierKey === 'pro' || row.tierKey === 'ultra',
      });
    }
    const targetPriority = priorityMap[row.tierKey];
    if (targetPriority && row.priorityLevel !== targetPriority) {
      updates.priorityLevel = targetPriority;
    }
    if (Object.keys(updates).length > 0) {
      await db
        .update(subscriptionPlans)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(subscriptionPlans.id, row.id));
    }
  }

  // 2. Seed Tools Config
  for (const tool of PLATFORM_TOOLS) {
    await db
      .insert(toolsConfig)
      .values({
        slug: tool.slug,
        nameAr: tool.nameAr,
        category: tool.category,
        isEnabled: true,
        isFeatured: tool.isFeatured,
        isNew: tool.isNew,
        minTier: tool.minTier,
      })
      .onConflictDoNothing({ target: toolsConfig.slug });
  }

  // 3. Seed Site Settings
  const defaultSettings: Array<{ key: string; value: string }> = [
    { key: 'site_name', value: 'دبّرها AI' },
    { key: 'site_slogan', value: 'كل مشكلة إلها حل، وكل فكرة إلها طريق' },
    { key: 'support_email', value: 'daberha.ai.support@gmail.com' },
    { key: 'maintenance_mode', value: 'false' },
    { key: 'allow_registrations', value: 'true' },
    { key: 'default_language', value: 'ar' },
    { key: 'gemini_text_model', value: 'gemini-4-hydrogen' },
    { key: 'gemini_image_model', value: 'free-ai-image' },
    { key: 'otp_enabled', value: 'true' },
    { key: 'otp_expiry_minutes', value: '5' },
    { key: 'otp_resend_cooldown_seconds', value: '60' },
    { key: 'otp_max_attempts', value: '5' },
    { key: 'session_duration_days', value: '30' },
  ];

  for (const item of defaultSettings) {
    await db
      .insert(siteSettings)
      .values(item)
      .onConflictDoNothing({ target: siteSettings.key });
  }

  // Migrate any legacy support_email value to official daberha.ai.support@gmail.com
  const [existingSupportEmail] = await db
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.key, 'support_email'))
    .limit(1);
  if (
    existingSupportEmail &&
    (existingSupportEmail.value === 'support@dabberha.ai' ||
      existingSupportEmail.value === 'support@daberha-ai.com')
  ) {
    await db
      .update(siteSettings)
      .set({ value: 'daberha.ai.support@gmail.com', updatedAt: new Date() })
      .where(eq(siteSettings.key, 'support_email'));
  }

  // 4. Seed one welcome announcement if none exist
  const existingAnnouncements = await db.select().from(announcements).limit(1);
  if (existingAnnouncements.length === 0) {
    await db.insert(announcements).values({
      titleAr: 'إطلاق منصة دبّرها AI العربية الشاملة',
      bodyAr: 'جميع أدوات الذكاء الاصطناعي النصية والبرمجية والتعليمية وتشخيص الأجهزة متاحة الآن باللهجة العراقية والعربية الفصحى.',
      placement: 'banner',
      isActive: true,
    });
  }

  // 5. Seed Official DABERHA AI MEGA GIVEAWAY 2026, DABERHA AI API CENTER & AI Site Intelligence Agent
  await ensureOfficialGiveawaySeeded();
  await ensureApiCenterSeeded();
  await ensureMonitoringSettingsSeeded();
  await ensureGovernanceSeeded();
  await ensureCertificationsSeeded();

  // 6. Ensure non-destructive PostgreSQL indexes on hot query paths (zero data modification)
  const indexStatements = [
    'CREATE INDEX IF NOT EXISTS idx_usage_logs_user_created ON usage_logs (user_id, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_conversations_user_tool_updated ON conversations (user_id, tool_type, updated_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages (conversation_id, created_at ASC)',
    'CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions (user_id, expires_at)',
    'CREATE INDEX IF NOT EXISTS idx_user_notifications_user_read ON user_notifications (user_id, is_read)',
    'CREATE INDEX IF NOT EXISTS idx_support_notifications_recipient_read ON support_notifications (recipient_id, is_read)',
  ];
  for (const stmt of indexStatements) {
    try {
      await pool.query(stmt);
    } catch {
      // Safe fallback if a table or privilege differs
    }
  }
}

export function getInitialAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || 'axr5984@gmail.com').trim().toLowerCase();
}
