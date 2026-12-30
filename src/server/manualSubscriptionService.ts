import crypto from 'crypto';
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminLogs,
  siteSettings,
  subscriptionOrders,
  subscriptionPlans,
  userNotifications,
  users,
  userSubscriptions,
} from '../db/schema.ts';
import {
  buildOwnerTransferInstructions,
  buildTikTokOrderMessageAr,
  buildTikTokUrls,
  calculateOrderPriceUsd,
  canTransitionOrderStatus,
  formatOrderCode,
  isPaidTierKey,
  normalizeTikTokHandle,
  parseAmanatTransferConfig,
  parsePlanEntitlements,
  resolveDurationSelection,
  type AmanatTransferConfig,
  type PaidTierKey,
  type PlanEntitlementsConfig,
  type SanitizedTransferInstructions,
  type SubscriptionDurationPreset,
  type SubscriptionOrderStatus,
} from '../utils/manualSubscriptionLogic.ts';
import {
  calculateSubscriptionPeriod,
  normalizeTierKey,
  resolveEffectivePlanTier,
} from '../utils/subscriptionLogic.ts';
import { invalidateUserEntitlementCaches } from './payments/subscriptionService.ts';
import { logSecurityEvent } from './security.ts';

/**
 * Strictly private setting key storing Amanat transfer instructions.
 * NEVER exposed via GET /api/public/config or general /api/admin/settings!
 * Served ONLY to the authenticated owner of an open subscription order (or to admins).
 */
export const MANUAL_TRANSFER_CONFIG_SETTING_KEY = 'manual_transfer_config_v1';

export interface AdminActor {
  id: number;
  email: string;
}

function formatDateShortAr(date: Date): string {
  return date.toLocaleDateString('ar-IQ', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

async function readRawTransferConfigJson(): Promise<string | null> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, MANUAL_TRANSFER_CONFIG_SETTING_KEY))
    .limit(1);
  return row?.value ?? null;
}

export async function getAdminAmanatTransferConfig(): Promise<{
  config: AmanatTransferConfig;
  isCompleteAndEnabled: boolean;
}> {
  const raw = await readRawTransferConfigJson();
  return parseAmanatTransferConfig(raw);
}

export async function saveAdminAmanatTransferConfig(params: {
  enabled: boolean;
  transferCode: string;
  recipientName: string;
  instructions: string;
  tiktokHandle?: string;
  admin: AdminActor;
  ipAddress?: string;
}): Promise<{ config: AmanatTransferConfig; isCompleteAndEnabled: boolean }> {
  const nowIso = new Date().toISOString();
  const payload: AmanatTransferConfig = {
    enabled: Boolean(params.enabled),
    transferCode: params.transferCode.trim().slice(0, 120),
    recipientName: params.recipientName.trim().slice(0, 160),
    instructions: params.instructions.trim().slice(0, 2000),
    tiktokHandle: normalizeTikTokHandle(params.tiktokHandle),
    updatedAt: nowIso,
  };

  const jsonStr = JSON.stringify(payload);
  await db
    .insert(siteSettings)
    .values({
      key: MANUAL_TRANSFER_CONFIG_SETTING_KEY,
      value: jsonStr,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: jsonStr, updatedAt: new Date() },
    });

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATE_AMANAT_TRANSFER_CONFIG',
    targetType: 'transfer_config',
    targetId: MANUAL_TRANSFER_CONFIG_SETTING_KEY,
    ipAddress: params.ipAddress,
    severity: 'security',
    details: `enabled=${payload.enabled} · recipient=${payload.recipientName || 'empty'} · handle=${payload.tiktokHandle}`,
  });

  return parseAmanatTransferConfig(jsonStr);
}

export interface EnrichedOrderPayload {
  id: number;
  orderCode: string;
  userId: number;
  planTier: string;
  planNameSnapshot: string;
  durationDays: number;
  durationLabel: string;
  amountUsd: number;
  currency: string;
  status: SubscriptionOrderStatus;
  paymentMethod: string;
  tiktokHandle: string;
  tiktokProfileUrl: string;
  tiktokMessagesUrl: string;
  copyMessageAr: string;
  transferReference: string | null;
  userTransferNote: string | null;
  paymentProofSubmittedAt: Date | null;
  reviewedByAdminId: number | null;
  reviewedByAdminEmail: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  approvedDurationDays: number | null;
  activatedSubscriptionId: number | null;
  transferInstructions: SanitizedTransferInstructions | null;
  transferConfigured: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function enrichOrderForOwner(
  order: typeof subscriptionOrders.$inferSelect,
  rawTransferConfigJson: string | null,
  userEmail?: string | null
): EnrichedOrderPayload {
  const tiktok = buildTikTokUrls(order.tiktokHandle);
  const transferInstructions = buildOwnerTransferInstructions({
    rawConfigJson: rawTransferConfigJson,
    orderCode: order.orderCode,
    amountUsd: order.amountUsd,
    orderStatus: order.status as SubscriptionOrderStatus,
  });

  return {
    id: order.id,
    orderCode: order.orderCode,
    userId: order.userId,
    planTier: order.planTier,
    planNameSnapshot: order.planNameSnapshot,
    durationDays: order.durationDays,
    durationLabel: order.durationLabel,
    amountUsd: order.amountUsd,
    currency: order.currency,
    status: order.status as SubscriptionOrderStatus,
    paymentMethod: order.paymentMethod,
    tiktokHandle: tiktok.handle,
    tiktokProfileUrl: tiktok.profileUrl,
    tiktokMessagesUrl: tiktok.messagesUrl,
    copyMessageAr: buildTikTokOrderMessageAr({
      orderCode: order.orderCode,
      planNameAr: order.planNameSnapshot,
      durationLabel: order.durationLabel,
      amountUsd: order.amountUsd,
      userEmail,
    }),
    transferReference: order.transferReference,
    userTransferNote: order.userTransferNote,
    paymentProofSubmittedAt: order.paymentProofSubmittedAt,
    reviewedByAdminId: order.reviewedByAdminId,
    reviewedByAdminEmail: order.reviewedByAdminEmail,
    reviewedAt: order.reviewedAt,
    rejectionReason: order.rejectionReason,
    approvedDurationDays: order.approvedDurationDays,
    activatedSubscriptionId: order.activatedSubscriptionId,
    transferInstructions,
    transferConfigured: Boolean(transferInstructions),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

/**
 * Creates an immutable manual subscription order for an authenticated user.
 * Price, plan name, and duration are computed strictly on the server from DB plan settings.
 * NEVER activates any subscription upon order creation.
 */
export async function createManualSubscriptionOrder(params: {
  user: { id: number; email: string; displayName: string };
  tierKey: string;
  durationPreset: Exclude<SubscriptionDurationPreset, 'custom'>;
  ipAddress?: string;
}): Promise<{ ok: true; order: EnrichedOrderPayload } | { ok: false; status: number; error: string }> {
  if (!isPaidTierKey(params.tierKey)) {
    return {
      ok: false,
      status: 400,
      error: 'يرجى اختيار باقة مدفوعة صالحة (Basic أو Pro أو Ultra).',
    };
  }
  const normalizedTier: PaidTierKey = normalizeTierKey(params.tierKey) as PaidTierKey;

  const [plan] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.tierKey, normalizedTier))
    .limit(1);

  if (!plan || !plan.isActive) {
    return { ok: false, status: 404, error: 'هذه الباقة غير متاحة للاشتراك حالياً.' };
  }

  const entitlements = parsePlanEntitlements(plan.entitlementsJson, normalizedTier);
  const duration = resolveDurationSelection({ preset: params.durationPreset });
  const amountUsd = calculateOrderPriceUsd({
    priceMonthlyUsd: plan.priceMonthlyUsd,
    preset: params.durationPreset,
    entitlements,
  });

  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'سعر هذه الباقة غير مضبوط حالياً. يرجى التواصل مع الإدارة.',
    };
  }

  const rawTransferConfig = await readRawTransferConfigJson();
  const { config: transferConfig, isCompleteAndEnabled } = parseAmanatTransferConfig(rawTransferConfig);

  // Generate unique cryptographically random order code
  let orderCode = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = formatOrderCode(crypto.randomBytes(3).toString('hex'));
    const [existing] = await db
      .select({ id: subscriptionOrders.id })
      .from(subscriptionOrders)
      .where(eq(subscriptionOrders.orderCode, candidate))
      .limit(1);
    if (!existing) {
      orderCode = candidate;
      break;
    }
  }
  if (!orderCode) {
    orderCode = formatOrderCode(crypto.randomBytes(4).toString('hex'));
  }

  const now = new Date();
  const [created] = await db
    .insert(subscriptionOrders)
    .values({
      orderCode,
      userId: params.user.id,
      planTier: normalizedTier,
      planNameSnapshot: plan.nameAr,
      durationDays: duration.days,
      durationLabel: duration.labelAr,
      amountUsd,
      currency: 'USD',
      status: isCompleteAndEnabled ? 'awaiting_payment' : 'pending',
      paymentMethod: 'amanat_tiktok',
      tiktokHandle: transferConfig.tiktokHandle,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await logSecurityEvent({
    actorUserId: params.user.id,
    actorEmail: params.user.email,
    action: 'MANUAL_SUBSCRIPTION_ORDER_CREATED',
    targetType: 'subscription_order',
    targetId: created.orderCode,
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `طلب اشتراك ${created.planTier} (${created.durationLabel}) بمبلغ $${created.amountUsd} USD`,
  });

  return {
    ok: true,
    order: enrichOrderForOwner(created, rawTransferConfig, params.user.email),
  };
}

/**
 * Fetches a specific order strictly for its authenticated owner (or admin).
 * Returns transfer instructions ONLY to the owner/admin when open & admin-configured.
 */
export async function getSubscriptionOrderForViewer(params: {
  orderCode: string;
  viewerUserId: number;
  viewerEmail?: string | null;
  isAdmin: boolean;
}): Promise<{ ok: true; order: EnrichedOrderPayload } | { ok: false; status: number; error: string }> {
  const cleanCode = params.orderCode.trim().toUpperCase();
  const [order] = await db
    .select()
    .from(subscriptionOrders)
    .where(eq(subscriptionOrders.orderCode, cleanCode))
    .limit(1);

  if (!order) {
    return { ok: false, status: 404, error: 'لم يتم العثور على طلب الاشتراك المطلوب.' };
  }

  if (order.userId !== params.viewerUserId && !params.isAdmin) {
    return {
      ok: false,
      status: 403,
      error: 'غير مصرح لك بعرض تفاصيل هذا الطلب أو معلومات التحويل الخاصة به.',
    };
  }

  const [rawTransferConfig, ownerRows] = await Promise.all([
    readRawTransferConfigJson(),
    order.userId === params.viewerUserId
      ? Promise.resolve([{ email: params.viewerEmail || null }])
      : db.select({ email: users.email }).from(users).where(eq(users.id, order.userId)).limit(1),
  ]);

  return {
    ok: true,
    order: enrichOrderForOwner(order, rawTransferConfig, ownerRows[0]?.email ?? null),
  };
}

/**
 * Allows the authenticated order owner to submit transfer reference/note and request admin review.
 * Moves order to 'payment_verification' ONLY — NEVER activates any subscription!
 */
export async function submitUserOrderTransferProof(params: {
  orderCode: string;
  userId: number;
  userEmail: string;
  transferReference?: string;
  userTransferNote?: string;
  ipAddress?: string;
}): Promise<{ ok: true; order: EnrichedOrderPayload } | { ok: false; status: number; error: string }> {
  const cleanCode = params.orderCode.trim().toUpperCase();
  const [order] = await db
    .select()
    .from(subscriptionOrders)
    .where(eq(subscriptionOrders.orderCode, cleanCode))
    .limit(1);

  if (!order) {
    return { ok: false, status: 404, error: 'طلب الاشتراك غير موجود.' };
  }
  if (order.userId !== params.userId) {
    return { ok: false, status: 403, error: 'غير مصرح لك بتحديث هذا الطلب.' };
  }

  const transition = canTransitionOrderStatus(
    order.status as SubscriptionOrderStatus,
    'payment_verification',
    'user'
  );
  if (!transition.allowed) {
    return { ok: false, status: 409, error: transition.reasonAr || 'لا يمكن تحديث حالة الطلب.' };
  }

  const now = new Date();
  const [updated] = await db
    .update(subscriptionOrders)
    .set({
      status: 'payment_verification',
      transferReference: params.transferReference?.trim().slice(0, 120) || order.transferReference,
      userTransferNote: params.userTransferNote?.trim().slice(0, 600) || order.userTransferNote,
      paymentProofSubmittedAt: now,
      updatedAt: now,
    })
    .where(eq(subscriptionOrders.id, order.id))
    .returning();

  await logSecurityEvent({
    actorUserId: params.userId,
    actorEmail: params.userEmail,
    action: 'USER_SUBMITTED_PAYMENT_VERIFICATION',
    targetType: 'subscription_order',
    targetId: updated.orderCode,
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `إرسال إشعار تحويل للمراجعة الإدارية (المرجع: ${updated.transferReference || 'بدون'})`,
  });

  const rawTransferConfig = await readRawTransferConfigJson();
  return {
    ok: true,
    order: enrichOrderForOwner(updated, rawTransferConfig, params.userEmail),
  };
}

/**
 * Allows the authenticated user to cancel their own unapproved order.
 */
export async function cancelUserManualOrder(params: {
  orderCode: string;
  userId: number;
  userEmail: string;
  ipAddress?: string;
}): Promise<{ ok: true; order: EnrichedOrderPayload } | { ok: false; status: number; error: string }> {
  const cleanCode = params.orderCode.trim().toUpperCase();
  const [order] = await db
    .select()
    .from(subscriptionOrders)
    .where(eq(subscriptionOrders.orderCode, cleanCode))
    .limit(1);

  if (!order) return { ok: false, status: 404, error: 'طلب الاشتراك غير موجود.' };
  if (order.userId !== params.userId) {
    return { ok: false, status: 403, error: 'غير مصرح لك بإلغاء هذا الطلب.' };
  }

  const transition = canTransitionOrderStatus(
    order.status as SubscriptionOrderStatus,
    'cancelled',
    'user'
  );
  if (!transition.allowed) {
    return { ok: false, status: 409, error: transition.reasonAr || 'لا يمكن إلغاء هذا الطلب.' };
  }

  const [updated] = await db
    .update(subscriptionOrders)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(subscriptionOrders.id, order.id))
    .returning();

  await logSecurityEvent({
    actorUserId: params.userId,
    actorEmail: params.userEmail,
    action: 'USER_CANCELLED_SUBSCRIPTION_ORDER',
    targetType: 'subscription_order',
    targetId: updated.orderCode,
    ipAddress: params.ipAddress,
    severity: 'info',
  });

  const rawTransferConfig = await readRawTransferConfigJson();
  return {
    ok: true,
    order: enrichOrderForOwner(updated, rawTransferConfig, params.userEmail),
  };
}

/**
 * Lists the authenticated user's own orders (with owner-only transfer instructions for open orders).
 */
export async function listUserManualOrders(
  userId: number,
  userEmail?: string | null
): Promise<EnrichedOrderPayload[]> {
  const [rows, rawTransferConfig] = await Promise.all([
    db
      .select()
      .from(subscriptionOrders)
      .where(eq(subscriptionOrders.userId, userId))
      .orderBy(desc(subscriptionOrders.createdAt))
      .limit(30),
    readRawTransferConfigJson(),
  ]);

  return rows.map((row) => enrichOrderForOwner(row, rawTransferConfig, userEmail));
}

export async function getUserNotificationsList(userId: number, limit = 30) {
  const rows = await db
    .select()
    .from(userNotifications)
    .where(eq(userNotifications.userId, userId))
    .orderBy(desc(userNotifications.createdAt))
    .limit(Math.min(Math.max(1, limit), 100));

  const unreadCount = rows.filter((r) => !r.isRead).length;
  return {
    notifications: rows.map((r) => ({
      ...r,
      metadata: (() => {
        try {
          return r.metadataJson ? JSON.parse(r.metadataJson) : null;
        } catch {
          return null;
        }
      })(),
    })),
    unreadCount,
  };
}

export async function markUserNotificationsAsRead(userId: number, notificationId?: number) {
  if (notificationId && Number.isInteger(notificationId)) {
    await db
      .update(userNotifications)
      .set({ isRead: true })
      .where(and(eq(userNotifications.id, notificationId), eq(userNotifications.userId, userId)));
  } else {
    await db
      .update(userNotifications)
      .set({ isRead: true })
      .where(eq(userNotifications.userId, userId));
  }
}

// ============================================================================
// ADMIN SUBSCRIPTION MANAGEMENT & ORDER VERIFICATION SERVICES
// ============================================================================

export async function searchAdminSubscribers(params: {
  query?: string;
  tierFilter?: string;
  statusFilter?: string;
  limit?: number;
}) {
  const q = (params.query || '').trim();
  const limit = Math.min(Math.max(1, params.limit || 100), 200);

  const userRows = q
    ? await db
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          planTier: users.planTier,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(or(ilike(users.email, `%${q}%`), ilike(users.displayName, `%${q}%`)))
        .orderBy(desc(users.createdAt))
        .limit(limit)
    : await db
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          planTier: users.planTier,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt))
        .limit(limit);

  if (userRows.length === 0) return [];

  const userIds = userRows.map((u) => u.id);
  const subRows = await db
    .select()
    .from(userSubscriptions)
    .where(inArray(userSubscriptions.userId, userIds))
    .orderBy(desc(userSubscriptions.updatedAt), desc(userSubscriptions.id));

  const latestSubByUser = new Map<number, typeof userSubscriptions.$inferSelect>();
  for (const s of subRows) {
    if (!latestSubByUser.has(s.userId)) {
      latestSubByUser.set(s.userId, s);
    }
  }

  const now = new Date();
  const enriched = userRows.map((u) => {
    const sub = latestSubByUser.get(u.id) || null;
    const resolved = resolveEffectivePlanTier({
      fallbackPlanTier: u.planTier,
      subscription: sub
        ? { planTier: sub.planTier, status: sub.status, expiresAt: sub.expiresAt }
        : null,
      now,
    });

    const liveStatus = sub
      ? resolved.isExpiredPaidSubscription
        ? 'expired'
        : sub.status
      : resolved.effectiveTier === 'free'
      ? 'free'
      : 'active';

    const remainingDays =
      sub && sub.expiresAt
        ? Math.max(0, Math.ceil((sub.expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)))
        : 0;

    return {
      userId: u.id,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      isActive: u.isActive,
      effectiveTier: resolved.effectiveTier,
      subscriptionStatus: liveStatus,
      subscription: sub
        ? {
            id: sub.id,
            planTier: normalizeTierKey(sub.planTier),
            status: liveStatus,
            startsAt: sub.startsAt,
            expiresAt: sub.expiresAt,
            source: sub.source,
            adminNote: sub.adminNote,
            pausedAt: sub.pausedAt,
            orderId: sub.orderId,
            remainingDays,
          }
        : null,
      createdAt: u.createdAt,
    };
  });

  return enriched.filter((row) => {
    if (params.tierFilter && params.tierFilter !== 'all') {
      const targetTier = normalizeTierKey(params.tierFilter);
      if (row.effectiveTier !== targetTier && row.subscription?.planTier !== targetTier) {
        return false;
      }
    }
    if (params.statusFilter && params.statusFilter !== 'all') {
      if (row.subscriptionStatus !== params.statusFilter) return false;
    }
    return true;
  });
}

/**
 * Admin manually grants a subscription (Basic / Pro / Ultra) to any user with preset, custom days,
 * or explicit start/end dates. Updates permissions instantaneously and logs audit trail.
 */
export async function adminGrantManualSubscription(params: {
  targetUserId: number;
  planTier: string;
  durationPreset?: SubscriptionDurationPreset;
  customDays?: number;
  startsAt?: string | null;
  expiresAt?: string | null;
  adminNote?: string | null;
  admin: AdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; subscription: typeof userSubscriptions.$inferSelect; effectiveTier: PaidTierKey }
  | { ok: false; status: number; error: string }
> {
  if (!isPaidTierKey(params.planTier)) {
    return {
      ok: false,
      status: 400,
      error: 'يرجى اختيار باقة صالحة للمنح اليدوي (Basic أو Pro أو Ultra).',
    };
  }
  const tier: PaidTierKey = normalizeTierKey(params.planTier) as PaidTierKey;

  const [targetUser] = await db
    .select({ id: users.id, email: users.email, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, params.targetUserId))
    .limit(1);

  if (!targetUser) {
    return { ok: false, status: 404, error: 'المستخدم المطلوب غير موجود.' };
  }

  const [planRow] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.tierKey, tier))
    .limit(1);

  const now = new Date();
  let startDate = params.startsAt ? new Date(params.startsAt) : now;
  if (Number.isNaN(startDate.getTime())) startDate = now;

  let endDate: Date;
  if (params.expiresAt) {
    endDate = new Date(params.expiresAt);
    if (Number.isNaN(endDate.getTime()) || endDate.getTime() <= startDate.getTime()) {
      return { ok: false, status: 400, error: 'يجب أن يكون تاريخ الانتهاء بعد تاريخ البداية.' };
    }
  } else {
    const resolved = resolveDurationSelection({
      preset: params.durationPreset,
      customDays: params.customDays,
    });
    endDate = new Date(startDate.getTime() + resolved.days * 24 * 60 * 60 * 1000);
  }

  const planNameAr = planRow?.nameAr || tier.toUpperCase();

  const createdSub = await db.transaction(async (tx) => {
    await tx
      .update(userSubscriptions)
      .set({ status: 'expired', updatedAt: now })
      .where(
        and(
          eq(userSubscriptions.userId, targetUser.id),
          inArray(userSubscriptions.status, ['active', 'suspended'])
        )
      );

    const [inserted] = await tx
      .insert(userSubscriptions)
      .values({
        userId: targetUser.id,
        planTier: tier,
        status: 'active',
        startsAt: startDate,
        expiresAt: endDate,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        grantedByAdminId: params.admin.id,
        source: 'manual_admin',
        adminNote: params.adminNote?.trim().slice(0, 400) || null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx
      .update(users)
      .set({ planTier: tier, updatedAt: now })
      .where(eq(users.id, targetUser.id));

    await tx.insert(userNotifications).values({
      userId: targetUser.id,
      type: 'subscription_granted',
      titleAr: `تم تفعيل باقة ${planNameAr} على حسابك بنجاح`,
      bodyAr: `تم منحك اشتراكاً نشطاً في باقة ${planNameAr} من ${formatDateShortAr(startDate)} حتى ${formatDateShortAr(endDate)}. أصبحت جميع صلاحيات الباقة فعّالة فوراً.`,
      metadataJson: JSON.stringify({
        planTier: tier,
        planNameAr,
        status: 'active',
        startsAt: startDate.toISOString(),
        expiresAt: endDate.toISOString(),
        source: 'manual_admin',
      }),
      isRead: false,
      createdAt: now,
    });

    return inserted;
  });

  invalidateUserEntitlementCaches(targetUser.id);

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_GRANT_MANUAL_SUBSCRIPTION',
    targetType: 'user_subscription',
    targetId: String(targetUser.id),
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `منح باقة ${tier.toUpperCase()} للمستخدم ${targetUser.email} (${startDate.toISOString().slice(0, 10)} → ${endDate.toISOString().slice(0, 10)})${params.adminNote ? ` · ملاحظة: ${params.adminNote.trim().slice(0, 160)}` : ''}`,
  });

  return { ok: true, subscription: createdSub, effectiveTier: tier };
}

/**
 * Admin lifecycle actions on a user's subscription:
 * extend, shorten, suspend, reactivate, or cancel.
 */
export async function adminMutateUserSubscription(params: {
  targetUserId: number;
  action: 'extend' | 'shorten' | 'suspend' | 'reactivate' | 'cancel';
  days?: number;
  newExpiresAt?: string | null;
  adminNote?: string | null;
  admin: AdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; subscription: typeof userSubscriptions.$inferSelect; effectiveTier: string; message: string }
  | { ok: false; status: number; error: string }
> {
  const [targetUser] = await db
    .select({ id: users.id, email: users.email, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, params.targetUserId))
    .limit(1);

  if (!targetUser) {
    return { ok: false, status: 404, error: 'المستخدم غير موجود.' };
  }

  const [latestSub] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, targetUser.id))
    .orderBy(desc(userSubscriptions.updatedAt), desc(userSubscriptions.id))
    .limit(1);

  if (!latestSub) {
    return {
      ok: false,
      status: 404,
      error: 'لا يوجد سجل اشتراك لهذا المستخدم. يمكنك منحه اشتراكاً يدوياً أولاً.',
    };
  }

  const now = new Date();
  const subTier = normalizeTierKey(latestSub.planTier);
  const [planRow] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.tierKey, subTier))
    .limit(1);
  const planNameAr = planRow?.nameAr || subTier.toUpperCase();

  let nextStatus = latestSub.status;
  let nextExpiresAt = new Date(latestSub.expiresAt);
  let nextPausedAt: Date | null = latestSub.pausedAt;
  let nextUserTier: string = subTier;
  let notifType = 'subscription_updated';
  let notifTitle = '';
  let notifBody = '';
  let auditAction = 'ADMIN_UPDATE_SUBSCRIPTION';
  let message = '';

  if (params.action === 'extend') {
    const addDays = Math.max(1, Math.min(3650, Math.floor(Number(params.days) || 30)));
    const baseTime = Math.max(now.getTime(), nextExpiresAt.getTime());
    nextExpiresAt = params.newExpiresAt ? new Date(params.newExpiresAt) : new Date(baseTime + addDays * 86_400_000);
    if (Number.isNaN(nextExpiresAt.getTime()) || nextExpiresAt.getTime() <= now.getTime()) {
      return { ok: false, status: 400, error: 'تاريخ الانتهاء الجديد غير صالح.' };
    }
    nextStatus = 'active';
    nextPausedAt = null;
    nextUserTier = subTier;
    auditAction = 'ADMIN_EXTEND_SUBSCRIPTION';
    notifTitle = `تم تمديد اشتراكك في باقة ${planNameAr}`;
    notifBody = `تم تمديد اشتراكك ليصبح سارياً حتى ${formatDateShortAr(nextExpiresAt)}.`;
    message = `تم تمديد اشتراك ${targetUser.email} حتى ${formatDateShortAr(nextExpiresAt)}.`;
  } else if (params.action === 'shorten') {
    const subDays = Math.max(1, Math.min(3650, Math.floor(Number(params.days) || 7)));
    nextExpiresAt = params.newExpiresAt
      ? new Date(params.newExpiresAt)
      : new Date(nextExpiresAt.getTime() - subDays * 86_400_000);
    if (Number.isNaN(nextExpiresAt.getTime())) {
      return { ok: false, status: 400, error: 'تاريخ الانتهاء الجديد غير صالح.' };
    }
    if (nextExpiresAt.getTime() <= now.getTime()) {
      nextStatus = 'expired';
      nextUserTier = 'free';
    } else {
      nextUserTier = latestSub.status === 'active' ? subTier : 'free';
    }
    auditAction = 'ADMIN_SHORTEN_SUBSCRIPTION';
    notifTitle = `تم تعديل مدة اشتراكك في باقة ${planNameAr}`;
    notifBody =
      nextStatus === 'expired'
        ? `تم تعديل مدة اشتراكك وعاد الحساب إلى الخطة المجانية (Free).`
        : `أصبح تاريخ انتهاء اشتراكك الجديد هو ${formatDateShortAr(nextExpiresAt)}.`;
    message = `تم تقصير مدة اشتراك ${targetUser.email} بنجاح.`;
  } else if (params.action === 'suspend') {
    nextStatus = 'suspended';
    nextPausedAt = now;
    nextUserTier = 'free';
    auditAction = 'ADMIN_SUSPEND_SUBSCRIPTION';
    notifType = 'subscription_suspended';
    notifTitle = `تم إيقاف اشتراكك في باقة ${planNameAr} مؤقتاً`;
    notifBody = `تم تعليق اشتراكك مؤقتاً من قِبل الإدارة${params.adminNote ? ` (${params.adminNote.trim()})` : ''}. يعمل حسابك حالياً بحدود الخطة المجانية حتى إعادة التفعيل.`;
    message = `تم إيقاف اشتراك ${targetUser.email} مؤقتاً.`;
  } else if (params.action === 'reactivate') {
    if (nextExpiresAt.getTime() <= now.getTime()) {
      const addDays = Math.max(1, Math.min(3650, Math.floor(Number(params.days) || 30)));
      nextExpiresAt = new Date(now.getTime() + addDays * 86_400_000);
    }
    nextStatus = 'active';
    nextPausedAt = null;
    nextUserTier = subTier;
    auditAction = 'ADMIN_REACTIVATE_SUBSCRIPTION';
    notifType = 'subscription_reactivated';
    notifTitle = `تمت إعادة تفعيل اشتراكك في باقة ${planNameAr}`;
    notifBody = `أصبح اشتراكك في باقة ${planNameAr} نشطاً مجدداً حتى ${formatDateShortAr(nextExpiresAt)}.`;
    message = `تمت إعادة تفعيل اشتراك ${targetUser.email} بنجاح.`;
  } else if (params.action === 'cancel') {
    nextStatus = 'cancelled';
    nextPausedAt = null;
    nextUserTier = 'free';
    auditAction = 'ADMIN_CANCEL_SUBSCRIPTION';
    notifType = 'subscription_cancelled';
    notifTitle = `تم إلغاء اشتراكك في باقة ${planNameAr}`;
    notifBody = `تم إلغاء اشتراكك من قِبل الإدارة وعاد حسابك إلى الخطة المجانية (Free).${params.adminNote ? ` السبب: ${params.adminNote.trim()}` : ''}`;
    message = `تم إلغاء اشتراك ${targetUser.email} وإرجاعه إلى الخطة المجانية.`;
  }

  const updatedSub = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(userSubscriptions)
      .set({
        status: nextStatus,
        expiresAt: nextExpiresAt,
        pausedAt: nextPausedAt,
        adminNote: params.adminNote?.trim().slice(0, 400) || latestSub.adminNote,
        updatedAt: now,
      })
      .where(eq(userSubscriptions.id, latestSub.id))
      .returning();

    await tx
      .update(users)
      .set({ planTier: nextUserTier, updatedAt: now })
      .where(eq(users.id, targetUser.id));

    await tx.insert(userNotifications).values({
      userId: targetUser.id,
      type: notifType,
      titleAr: notifTitle,
      bodyAr: notifBody,
      metadataJson: JSON.stringify({
        planTier: subTier,
        planNameAr,
        status: nextStatus,
        startsAt: updated.startsAt.toISOString(),
        expiresAt: updated.expiresAt.toISOString(),
      }),
      isRead: false,
      createdAt: now,
    });

    return updated;
  });

  invalidateUserEntitlementCaches(targetUser.id);

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: auditAction,
    targetType: 'user_subscription',
    targetId: String(targetUser.id),
    ipAddress: params.ipAddress,
    severity: params.action === 'cancel' || params.action === 'suspend' ? 'warning' : 'info',
    details: `${params.action} · user=${targetUser.email} · tier=${subTier} · status=${nextStatus} · expires=${nextExpiresAt.toISOString().slice(0, 10)}${params.adminNote ? ` · ${params.adminNote.trim().slice(0, 160)}` : ''}`,
  });

  return {
    ok: true,
    subscription: updatedSub,
    effectiveTier: nextUserTier,
    message,
  };
}

export async function getAdminLogsForUser(targetUserId: number) {
  const targetStr = String(targetUserId);
  const [targetUser] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  const rows = await db
    .select()
    .from(adminLogs)
    .where(
      or(
        and(eq(adminLogs.targetType, 'user_subscription'), eq(adminLogs.targetId, targetStr)),
        and(eq(adminLogs.targetType, 'user'), eq(adminLogs.targetId, targetStr)),
        targetUser?.email ? ilike(adminLogs.details, `%${targetUser.email}%`) : sql`false`
      )
    )
    .orderBy(desc(adminLogs.createdAt))
    .limit(80);

  return rows;
}

export async function listAdminManualOrders(params: { status?: string; search?: string }) {
  const statusFilter = (params.status || 'all').trim();
  const search = (params.search || '').trim();

  const rows = await db
    .select({
      order: subscriptionOrders,
      userEmail: users.email,
      userName: users.displayName,
      userPlanTier: users.planTier,
    })
    .from(subscriptionOrders)
    .leftJoin(users, eq(subscriptionOrders.userId, users.id))
    .orderBy(desc(subscriptionOrders.createdAt))
    .limit(200);

  const counts: Record<SubscriptionOrderStatus | 'all', number> = {
    all: rows.length,
    pending: 0,
    awaiting_payment: 0,
    payment_verification: 0,
    approved: 0,
    rejected: 0,
    cancelled: 0,
  };

  for (const r of rows) {
    const s = r.order.status as SubscriptionOrderStatus;
    if (s in counts) counts[s] += 1;
  }

  const filtered = rows.filter((r) => {
    if (statusFilter !== 'all' && r.order.status !== statusFilter) return false;
    if (search) {
      const needle = search.toLowerCase();
      const hit =
        r.order.orderCode.toLowerCase().includes(needle) ||
        (r.userEmail || '').toLowerCase().includes(needle) ||
        (r.userName || '').toLowerCase().includes(needle) ||
        (r.order.transferReference || '').toLowerCase().includes(needle);
      if (!hit) return false;
    }
    return true;
  });

  return {
    orders: filtered.map((r) => ({
      ...r.order,
      userEmail: r.userEmail,
      userName: r.userName,
      userPlanTier: r.userPlanTier,
    })),
    counts,
  };
}

/**
 * Admin verifies real transfer receipt and approves a subscription order atomically.
 * Prevents double-activation via conditional WHERE status IN (...) AND activated_subscription_id IS NULL.
 * Records approving admin ID/email, activates subscription immediately, notifies user, and logs audit trail.
 */
export async function adminApproveSubscriptionOrder(params: {
  orderId: number;
  customDurationDays?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  adminNote?: string | null;
  admin: AdminActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      order: typeof subscriptionOrders.$inferSelect;
      subscription: typeof userSubscriptions.$inferSelect;
    }
  | { ok: false; status: number; error: string }
> {
  const now = new Date();

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(subscriptionOrders)
      .where(eq(subscriptionOrders.id, params.orderId))
      .limit(1);

    if (!existing) {
      return { ok: false as const, status: 404, error: 'طلب الاشتراك غير موجود.' };
    }

    if (existing.status === 'approved' || existing.activatedSubscriptionId !== null) {
      return {
        ok: false as const,
        status: 409,
        error: 'تمت الموافقة على هذا الطلب وتفعيل الاشتراك مسبقاً ولا يمكن تفعيله مرتين.',
      };
    }

    const transition = canTransitionOrderStatus(
      existing.status as SubscriptionOrderStatus,
      'approved',
      'admin'
    );
    if (!transition.allowed) {
      return {
        ok: false as const,
        status: 409,
        error: transition.reasonAr || 'لا يمكن الموافقة على هذا الطلب بحالته الحالية.',
      };
    }

    const tier = normalizeTierKey(existing.planTier);
    if (!isPaidTierKey(tier)) {
      return { ok: false as const, status: 400, error: 'باقة الطلب غير صالحة للتفعيل المدفوع.' };
    }

    const effectiveDurationDays =
      params.customDurationDays && Number.isInteger(params.customDurationDays) && params.customDurationDays > 0
        ? Math.min(3650, params.customDurationDays)
        : existing.durationDays;

    // Atomic conditional claim — guarantees ZERO double-activation even under concurrent requests!
    const [claimedOrder] = await tx
      .update(subscriptionOrders)
      .set({
        status: 'approved',
        reviewedByAdminId: params.admin.id,
        reviewedByAdminEmail: params.admin.email,
        reviewedAt: now,
        approvedDurationDays: effectiveDurationDays,
        rejectionReason: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(subscriptionOrders.id, existing.id),
          inArray(subscriptionOrders.status, ['pending', 'awaiting_payment', 'payment_verification']),
          isNull(subscriptionOrders.activatedSubscriptionId)
        )
      )
      .returning();

    if (!claimedOrder) {
      return {
        ok: false as const,
        status: 409,
        error: 'تمت معالجة هذا الطلب في عملية متزامنة أخرى ولا يمكن تفعيله مرتين.',
      };
    }

    const [currentSub] = await tx
      .select()
      .from(userSubscriptions)
      .where(and(eq(userSubscriptions.userId, existing.userId), eq(userSubscriptions.status, 'active')))
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    let startsAt: Date;
    let expiresAt: Date;

    if (params.startsAt && params.expiresAt) {
      const s = new Date(params.startsAt);
      const e = new Date(params.expiresAt);
      if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e.getTime() <= s.getTime()) {
        throw new Error('INVALID_CUSTOM_DATES');
      }
      startsAt = s;
      expiresAt = e;
    } else {
      const period = calculateSubscriptionPeriod({
        currentPlanTier: currentSub?.planTier,
        currentExpiresAt: currentSub?.expiresAt,
        newPlanTier: tier,
        durationDays: effectiveDurationDays,
        now,
      });
      startsAt = period.startsAt;
      expiresAt = period.expiresAt;
    }

    // Expire any previous active/suspended rows for this user
    await tx
      .update(userSubscriptions)
      .set({ status: 'expired', updatedAt: now })
      .where(
        and(
          eq(userSubscriptions.userId, existing.userId),
          inArray(userSubscriptions.status, ['active', 'suspended'])
        )
      );

    const [createdSub] = await tx
      .insert(userSubscriptions)
      .values({
        userId: existing.userId,
        planTier: tier,
        status: 'active',
        startsAt,
        expiresAt,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        orderId: existing.id,
        grantedByAdminId: params.admin.id,
        source: 'manual_order',
        adminNote: params.adminNote?.trim().slice(0, 400) || `تفعيل بعد التحقق من الطلب ${existing.orderCode}`,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const [finalOrder] = await tx
      .update(subscriptionOrders)
      .set({ activatedSubscriptionId: createdSub.id, updatedAt: now })
      .where(eq(subscriptionOrders.id, existing.id))
      .returning();

    await tx
      .update(users)
      .set({ planTier: tier, updatedAt: now })
      .where(eq(users.id, existing.userId));

    await tx.insert(userNotifications).values({
      userId: existing.userId,
      type: 'subscription_approved',
      titleAr: `تهانينا! تمت الموافقة على طلبك وتفعيل باقة ${existing.planNameSnapshot}`,
      bodyAr: `تم التحقق من الدفع وتفعيل اشتراكك في باقة ${existing.planNameSnapshot} (طلب رقم ${existing.orderCode}) من ${formatDateShortAr(startsAt)} حتى ${formatDateShortAr(expiresAt)}.`,
      metadataJson: JSON.stringify({
        orderCode: existing.orderCode,
        planTier: tier,
        planNameAr: existing.planNameSnapshot,
        amountUsd: existing.amountUsd,
        status: 'active',
        startsAt: startsAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      }),
      isRead: false,
      createdAt: now,
    });

    return {
      ok: true as const,
      order: finalOrder || claimedOrder,
      subscription: createdSub,
    };
  }).catch((err: unknown) => {
    if (err instanceof Error && err.message === 'INVALID_CUSTOM_DATES') {
      return { ok: false as const, status: 400, error: 'تواريخ البداية والانتهاء المخصصة غير صالحة.' };
    }
    throw err;
  });

  if (!txResult.ok) return txResult;

  invalidateUserEntitlementCaches(txResult.order.userId);

  const [targetUser] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, txResult.order.userId))
    .limit(1);

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_APPROVE_SUBSCRIPTION_ORDER',
    targetType: 'user_subscription',
    targetId: String(txResult.order.userId),
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `موافقة وتفعيل الطلب ${txResult.order.orderCode} للمستخدم ${targetUser?.email || txResult.order.userId} · الباقة ${txResult.order.planTier.toUpperCase()} · المبلغ $${txResult.order.amountUsd} USD · المدة ${txResult.order.approvedDurationDays} يوماً`,
  });

  return txResult;
}

export async function adminRejectSubscriptionOrder(params: {
  orderId: number;
  rejectionReason: string;
  admin: AdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; order: typeof subscriptionOrders.$inferSelect }
  | { ok: false; status: number; error: string }
> {
  const reason = params.rejectionReason.trim().slice(0, 500);
  if (reason.length < 3) {
    return { ok: false, status: 400, error: 'يرجى إدخال سبب واضح لرفض الطلب.' };
  }

  const [existing] = await db
    .select()
    .from(subscriptionOrders)
    .where(eq(subscriptionOrders.id, params.orderId))
    .limit(1);

  if (!existing) return { ok: false, status: 404, error: 'الطلب غير موجود.' };

  const transition = canTransitionOrderStatus(
    existing.status as SubscriptionOrderStatus,
    'rejected',
    'admin'
  );
  if (!transition.allowed) {
    return { ok: false, status: 409, error: transition.reasonAr || 'لا يمكن رفض هذا الطلب.' };
  }

  const now = new Date();
  const [updated] = await db
    .update(subscriptionOrders)
    .set({
      status: 'rejected',
      rejectionReason: reason,
      reviewedByAdminId: params.admin.id,
      reviewedByAdminEmail: params.admin.email,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(subscriptionOrders.id, existing.id),
        inArray(subscriptionOrders.status, ['pending', 'awaiting_payment', 'payment_verification'])
      )
    )
    .returning();

  if (!updated) {
    return { ok: false, status: 409, error: 'تعذّر رفض الطلب لأنه تم تحديثه بالفعل.' };
  }

  await db.insert(userNotifications).values({
    userId: existing.userId,
    type: 'order_rejected',
    titleAr: `تم رفض طلب الاشتراك ${existing.orderCode}`,
    bodyAr: `نعتذر، لم تتم الموافقة على طلب الاشتراك في باقة ${existing.planNameSnapshot}. السبب: ${reason}`,
    metadataJson: JSON.stringify({
      orderCode: existing.orderCode,
      planTier: existing.planTier,
      planNameAr: existing.planNameSnapshot,
      status: 'rejected',
      rejectionReason: reason,
    }),
    isRead: false,
    createdAt: now,
  });

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_REJECT_SUBSCRIPTION_ORDER',
    targetType: 'user_subscription',
    targetId: String(existing.userId),
    ipAddress: params.ipAddress,
    severity: 'warning',
    details: `رفض الطلب ${existing.orderCode} · السبب: ${reason}`,
  });

  return { ok: true, order: updated };
}

export async function adminUpdateOpenOrderStatus(params: {
  orderId: number;
  status: Exclude<SubscriptionOrderStatus, 'approved' | 'rejected'>;
  admin: AdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; order: typeof subscriptionOrders.$inferSelect }
  | { ok: false; status: number; error: string }
> {
  const [existing] = await db
    .select()
    .from(subscriptionOrders)
    .where(eq(subscriptionOrders.id, params.orderId))
    .limit(1);

  if (!existing) return { ok: false, status: 404, error: 'الطلب غير موجود.' };

  const transition = canTransitionOrderStatus(
    existing.status as SubscriptionOrderStatus,
    params.status,
    'admin'
  );
  if (!transition.allowed) {
    return { ok: false, status: 409, error: transition.reasonAr || 'لا يمكن تغيير حالة الطلب.' };
  }

  const now = new Date();
  const [updated] = await db
    .update(subscriptionOrders)
    .set({
      status: params.status,
      reviewedByAdminId: params.admin.id,
      reviewedByAdminEmail: params.admin.email,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(eq(subscriptionOrders.id, existing.id))
    .returning();

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATE_SUBSCRIPTION_ORDER_STATUS',
    targetType: 'user_subscription',
    targetId: String(existing.userId),
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `تحديث حالة الطلب ${existing.orderCode} إلى ${params.status}`,
  });

  return { ok: true, order: updated };
}

export async function adminUpdatePlanFull(params: {
  tierKey: string;
  updates: {
    nameAr?: string;
    audienceAr?: string;
    priceMonthlyUsd?: number;
    priceIqd?: number;
    durationDays?: number;
    currency?: 'USD' | 'IQD';
    dailyRequestLimit?: number;
    imageLimitDaily?: number;
    videoLimitDaily?: number;
    maxProjects?: number;
    features?: string[];
    entitlements?: PlanEntitlementsConfig;
    isActive?: boolean;
  };
  admin: AdminActor;
  ipAddress?: string;
}) {
  const tier = normalizeTierKey(params.tierKey);
  const setPayload: Record<string, unknown> = { updatedAt: new Date() };

  if (params.updates.nameAr !== undefined) setPayload.nameAr = params.updates.nameAr.trim();
  if (params.updates.audienceAr !== undefined) setPayload.audienceAr = params.updates.audienceAr.trim();
  if (params.updates.priceMonthlyUsd !== undefined) setPayload.priceMonthlyUsd = params.updates.priceMonthlyUsd;
  if (params.updates.priceIqd !== undefined) setPayload.priceIqd = params.updates.priceIqd;
  if (params.updates.durationDays !== undefined) setPayload.durationDays = params.updates.durationDays;
  if (params.updates.currency !== undefined) setPayload.currency = params.updates.currency;
  if (params.updates.dailyRequestLimit !== undefined) setPayload.dailyRequestLimit = params.updates.dailyRequestLimit;
  if (params.updates.imageLimitDaily !== undefined) setPayload.imageLimitDaily = params.updates.imageLimitDaily;
  if (params.updates.videoLimitDaily !== undefined) setPayload.videoLimitDaily = params.updates.videoLimitDaily;
  if (params.updates.maxProjects !== undefined) setPayload.maxProjects = params.updates.maxProjects;
  if (params.updates.isActive !== undefined) setPayload.isActive = params.updates.isActive;
  if (params.updates.features !== undefined) {
    setPayload.featuresJson = JSON.stringify(
      params.updates.features.map((f) => f.trim()).filter(Boolean).slice(0, 20)
    );
  }
  if (params.updates.entitlements !== undefined) {
    const cleanEnt = parsePlanEntitlements(JSON.stringify(params.updates.entitlements), tier);
    setPayload.entitlementsJson = JSON.stringify(cleanEnt);
  }

  const [updated] = await db
    .update(subscriptionPlans)
    .set(setPayload)
    .where(eq(subscriptionPlans.tierKey, tier))
    .returning();

  if (!updated) return null;

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATE_PLAN',
    targetType: 'subscription_plan',
    targetId: tier,
    ipAddress: params.ipAddress,
    severity: 'info',
    details: JSON.stringify(params.updates).slice(0, 600),
  });

  return updated;
}
