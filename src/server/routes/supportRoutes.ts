import { Router } from 'express';
import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  supportInternalNotes,
  supportMessages,
  supportNotifications,
  supportTickets,
  users,
} from '../../db/schema.ts';
import {
  canUserAccessTicket,
  canUserReplyToTicket,
  formatTicketCode,
  getSupportStatusLabelAr,
  isValidSupportCategory,
  isValidSupportPriority,
  isValidSupportStatus,
  validateSupportAttachment,
} from '../../utils/supportLogic.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { createRateLimitMiddleware, getClientIp, logSecurityEvent } from '../security.ts';
import {
  getSupportEmailConfigStatus,
  sendSupportReplyEmail,
  type SupportEmailDeliveryResult,
} from '../supportEmail.ts';
import {
  emitSupportToAdmins,
  emitSupportToTicketParticipants,
  emitSupportToUser,
  registerSupportSseClient,
  removeSupportSseClient,
} from '../supportRealtime.ts';
import { SUPPORT_AI_DISPLAY_NAME } from '../../utils/supportAiLogic.ts';
import { generateAndSaveSupportAiReply } from '../supportAiService.ts';

export const supportRouter = Router();

const createTicketSchema = z.object({
  email: z.string().trim().email('يرجى إدخال بريد إلكتروني صحيح.').max(180),
  subject: z.string().trim().min(3, 'يرجى كتابة عنوان واضح للمشكلة (3 أحرف على الأقل).').max(180),
  category: z.string().trim().refine(isValidSupportCategory, 'نوع المشكلة المحدد غير صالح.'),
  message: z.string().trim().min(2, 'يرجى كتابة رسالتك أو تفاصيل المشكلة قبل الإرسال.').max(6000),
  attachmentDataUrl: z.string().optional().nullable(),
  attachmentName: z.string().max(150).optional().nullable(),
});

const userMessageSchema = z.object({
  message: z.string().trim().min(1, 'يرجى كتابة رسالتك قبل الإرسال.').max(6000),
  attachmentDataUrl: z.string().optional().nullable(),
  attachmentName: z.string().max(150).optional().nullable(),
});

const adminReplySchema = z.object({
  message: z.string().trim().min(1, 'يرجى كتابة نص الرد قبل الإرسال.').max(8000),
  attachmentDataUrl: z.string().optional().nullable(),
  attachmentName: z.string().max(150).optional().nullable(),
  sendEmail: z.boolean().optional().default(true),
  nextStatus: z
    .string()
    .trim()
    .refine(isValidSupportStatus, 'حالة التذكرة غير صالحة.')
    .optional(),
});

const adminPatchTicketSchema = z.object({
  status: z.string().trim().refine(isValidSupportStatus, 'حالة التذكرة غير صالحة.').optional(),
  priority: z.string().trim().refine(isValidSupportPriority, 'أولوية التذكرة غير صالحة.').optional(),
  isArchived: z.boolean().optional(),
  reopen: z.boolean().optional(),
});

const adminNoteSchema = z.object({
  noteContent: z.string().trim().min(1, 'يرجى كتابة الملاحظة الداخلية.').max(4000),
});

const markNotificationsReadSchema = z.object({
  notificationId: z.number().int().positive().optional(),
  ticketId: z.number().int().positive().optional(),
  all: z.boolean().optional(),
});

function parseNumericId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function notifyAllAdmins(params: {
  ticketId: number;
  notificationType: 'new_ticket' | 'user_reply';
  titleAr: string;
  bodyAr: string;
}): Promise<void> {
  const adminUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));

  if (adminUsers.length === 0) return;

  const inserted = await db
    .insert(supportNotifications)
    .values(
      adminUsers.map((admin) => ({
        recipientId: admin.id,
        ticketId: params.ticketId,
        notificationType: params.notificationType,
        titleAr: params.titleAr,
        bodyAr: params.bodyAr,
        isRead: false,
      }))
    )
    .returning();

  for (const notif of inserted) {
    emitSupportToUser(notif.recipientId, 'support:notification', notif);
  }
}

async function notifyTicketOwner(params: {
  recipientId: number;
  ticketId: number;
  notificationType: 'admin_reply' | 'status_changed';
  titleAr: string;
  bodyAr: string;
}): Promise<void> {
  const [notif] = await db
    .insert(supportNotifications)
    .values({
      recipientId: params.recipientId,
      ticketId: params.ticketId,
      notificationType: params.notificationType,
      titleAr: params.titleAr,
      bodyAr: params.bodyAr,
      isRead: false,
    })
    .returning();

  if (notif) {
    emitSupportToUser(params.recipientId, 'support:notification', notif);
  }
}

async function fetchPaginatedMessages(
  ticketId: number,
  limitRaw: unknown,
  beforeIdRaw: unknown,
  reporterName?: string | null
) {
  const limit = Math.min(100, Math.max(5, Number(limitRaw) || 40));
  const beforeId = Number(beforeIdRaw);
  const hasBefore = Number.isInteger(beforeId) && beforeId > 0;

  const rows = await db
    .select({
      id: supportMessages.id,
      ticketId: supportMessages.ticketId,
      senderId: supportMessages.senderId,
      senderRole: supportMessages.senderRole,
      senderName: users.displayName,
      messageContent: supportMessages.messageContent,
      attachmentName: supportMessages.attachmentName,
      attachmentMime: supportMessages.attachmentMime,
      attachmentDataUrl: supportMessages.attachmentDataUrl,
      readAt: supportMessages.readAt,
      createdAt: supportMessages.createdAt,
    })
    .from(supportMessages)
    .leftJoin(users, eq(supportMessages.senderId, users.id))
    .where(
      hasBefore
        ? and(eq(supportMessages.ticketId, ticketId), lt(supportMessages.id, beforeId))
        : eq(supportMessages.ticketId, ticketId)
    )
    .orderBy(desc(supportMessages.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const trimmed = hasMore ? rows.slice(0, limit) : rows;
  // Chronological order (oldest -> newest)
  const messages = trimmed.reverse().map((m) => ({
    ...m,
    senderDisplayName:
      m.senderRole === 'admin'
        ? 'فريق دعم DABERHA AI'
        : m.senderRole === 'ai'
          ? SUPPORT_AI_DISPLAY_NAME
          : m.senderName || reporterName || 'المستخدم',
  }));

  return {
    messages,
    hasMore,
    nextBeforeId: hasMore && messages.length > 0 ? messages[0].id : null,
  };
}

// ============================================================
// 1. REAL-TIME SERVER-SENT EVENTS STREAM (AUTHENTICATED)
// ============================================================

supportRouter.get('/stream', requireAuth, (req: AuthRequest, res) => {
  const user = req.dbUser!;
  const clientId = registerSupportSseClient(user.id, user.role, res);

  req.on('close', () => {
    removeSupportSseClient(clientId);
  });
});

// ============================================================
// 2. NOTIFICATIONS (USER & ADMIN — STRICTLY SCOPED TO SELF)
// ============================================================

supportRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const rows = await db
      .select({
        id: supportNotifications.id,
        recipientId: supportNotifications.recipientId,
        ticketId: supportNotifications.ticketId,
        ticketCode: supportTickets.ticketCode,
        ticketSubject: supportTickets.subject,
        notificationType: supportNotifications.notificationType,
        titleAr: supportNotifications.titleAr,
        bodyAr: supportNotifications.bodyAr,
        isRead: supportNotifications.isRead,
        createdAt: supportNotifications.createdAt,
      })
      .from(supportNotifications)
      .leftJoin(supportTickets, eq(supportNotifications.ticketId, supportTickets.id))
      .where(eq(supportNotifications.recipientId, userId))
      .orderBy(desc(supportNotifications.id))
      .limit(30);

    const [unreadAgg] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(supportNotifications)
      .where(
        and(eq(supportNotifications.recipientId, userId), eq(supportNotifications.isRead, false))
      );

    return res.json({
      notifications: rows,
      unreadCount: unreadAgg?.count ?? 0,
    });
  } catch (err) {
    console.error('Support notifications fetch error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل إشعارات الدعم الفني.' });
  }
});

supportRouter.patch('/notifications/read', requireAuth, async (req: AuthRequest, res) => {
  const parsed = markNotificationsReadSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'طلب تحديث الإشعارات غير صالح.' });
  }

  try {
    const userId = req.dbUser!.id;
    const { notificationId, ticketId, all } = parsed.data;

    if (all) {
      await db
        .update(supportNotifications)
        .set({ isRead: true })
        .where(
          and(eq(supportNotifications.recipientId, userId), eq(supportNotifications.isRead, false))
        );
    } else if (notificationId) {
      await db
        .update(supportNotifications)
        .set({ isRead: true })
        .where(
          and(
            eq(supportNotifications.id, notificationId),
            eq(supportNotifications.recipientId, userId)
          )
        );
    } else if (ticketId) {
      await db
        .update(supportNotifications)
        .set({ isRead: true })
        .where(
          and(
            eq(supportNotifications.ticketId, ticketId),
            eq(supportNotifications.recipientId, userId),
            eq(supportNotifications.isRead, false)
          )
        );
    }

    const [unreadAgg] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(supportNotifications)
      .where(
        and(eq(supportNotifications.recipientId, userId), eq(supportNotifications.isRead, false))
      );

    return res.json({ ok: true, unreadCount: unreadAgg?.count ?? 0 });
  } catch (err) {
    console.error('Mark notifications read error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حالة الإشعارات.' });
  }
});

// ============================================================
// 3. USER SUPPORT TICKETS (STRICT OWNERSHIP ENFORCED)
// ============================================================

supportRouter.get('/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const ticketRows = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.userId, userId))
      .orderBy(desc(supportTickets.lastMessageAt));

    if (ticketRows.length === 0) {
      return res.json({ tickets: [] });
    }

    const ticketIds = ticketRows.map((t) => t.id);

    const unreadRows = await db
      .select({
        ticketId: supportMessages.ticketId,
        count: sql<number>`count(*)::int`,
      })
      .from(supportMessages)
      .where(
        and(
          inArray(supportMessages.ticketId, ticketIds),
          inArray(supportMessages.senderRole, ['admin', 'ai']),
          isNull(supportMessages.readAt)
        )
      )
      .groupBy(supportMessages.ticketId);

    const msgCountRows = await db
      .select({
        ticketId: supportMessages.ticketId,
        count: sql<number>`count(*)::int`,
      })
      .from(supportMessages)
      .where(inArray(supportMessages.ticketId, ticketIds))
      .groupBy(supportMessages.ticketId);

    const unreadMap = new Map(unreadRows.map((r) => [r.ticketId, r.count]));
    const countMap = new Map(msgCountRows.map((r) => [r.ticketId, r.count]));

    return res.json({
      tickets: ticketRows.map((t) => ({
        ...t,
        unreadCount: unreadMap.get(t.id) ?? 0,
        messageCount: countMap.get(t.id) ?? 0,
      })),
    });
  } catch (err) {
    console.error('User tickets list error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل تذاكر الدعم الفني الخاصة بك.' });
  }
});

supportRouter.post(
  '/tickets',
  requireAuth,
  createRateLimitMiddleware('api'),
  async (req: AuthRequest, res) => {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات التذكرة غير مكتملة.',
      });
    }

    const attachmentCheck = validateSupportAttachment({
      dataUrl: parsed.data.attachmentDataUrl,
      fileName: parsed.data.attachmentName,
    });
    if (!attachmentCheck.ok) {
      return res.status(400).json({ error: attachmentCheck.errorAr });
    }

    try {
      const user = req.dbUser!;
      const now = new Date();
      const tempCode = `TMP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const [created] = await db
        .insert(supportTickets)
        .values({
          ticketCode: tempCode,
          userId: user.id,
          userEmail: parsed.data.email.toLowerCase(),
          subject: parsed.data.subject,
          category: parsed.data.category,
          status: 'new',
          priority: 'medium',
          isArchived: false,
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const ticketCode = formatTicketCode(created.id);
      const [ticket] = await db
        .update(supportTickets)
        .set({ ticketCode })
        .where(eq(supportTickets.id, created.id))
        .returning();

      const [firstMessage] = await db
        .insert(supportMessages)
        .values({
          ticketId: ticket.id,
          senderId: user.id,
          senderRole: 'user',
          messageContent: parsed.data.message,
          attachmentName: attachmentCheck.attachment?.fileName ?? null,
          attachmentMime: attachmentCheck.attachment?.mimeType ?? null,
          attachmentDataUrl: attachmentCheck.attachment?.dataUrl ?? null,
          readAt: null,
          createdAt: now,
        })
        .returning();

      const enrichedMessage = {
        ...firstMessage,
        senderDisplayName: user.displayName || 'المستخدم',
      };

      const adminTicketPayload = {
        ...ticket,
        userName: user.displayName,
        unreadUserMessages: 1,
        messageCount: 1,
      };

      emitSupportToAdmins('support:ticket_created', adminTicketPayload);
      await notifyAllAdmins({
        ticketId: ticket.id,
        notificationType: 'new_ticket',
        titleAr: `تذكرة دعم جديدة (${ticket.ticketCode})`,
        bodyAr: `${user.displayName}: ${ticket.subject}`,
      });

      await logSecurityEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'SUPPORT_TICKET_CREATED',
        targetType: 'support_ticket',
        targetId: ticket.ticketCode,
        ipAddress: getClientIp(req),
        details: `إنشاء تذكرة دعم جديدة (${ticket.category}): ${ticket.subject}`,
      });

      // Automatically generate & persist an immediate DABERHA AI support reply using verified $0 free models
      const aiReply = await generateAndSaveSupportAiReply({
        ticket,
        userDisplayName: user.displayName || 'المستخدم',
        triggerMessage: firstMessage,
      });

      const finalTicket = aiReply?.ticket || ticket;

      return res.status(201).json({
        ticket: {
          ...finalTicket,
          unreadCount: 0,
          messageCount: aiReply ? 2 : 1,
        },
        message: enrichedMessage,
        aiMessage: aiReply?.message ?? null,
        aiMeta: aiReply
          ? {
              modelUsed: aiReply.modelUsed,
              providerUsed: aiReply.providerUsed,
              isFallbackApology: aiReply.isFallbackApology,
            }
          : null,
        confirmationAr: `تم إرسال تذكرتك بنجاح برقم ${finalTicket.ticketCode}. يمكنك متابعة المحادثة الفورية هنا مباشرة.`,
      });
    } catch (err) {
      console.error('Create support ticket error:', err);
      return res.status(500).json({ error: 'تعذّر إنشاء تذكرة الدعم الفني حالياً.' });
    }
  }
);

supportRouter.get('/tickets/:id', requireAuth, async (req: AuthRequest, res) => {
  const ticketId = parseNumericId(String(req.params.id));
  if (!ticketId) {
    return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
  }

  try {
    const user = req.dbUser!;
    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.id, ticketId))
      .limit(1);

    if (!ticket) {
      return res.status(404).json({ error: 'التذكرة غير موجودة.' });
    }

    if (!canUserAccessTicket(user, ticket)) {
      await logSecurityEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'UNAUTHORIZED_TICKET_ACCESS_ATTEMPT',
        targetType: 'support_ticket',
        targetId: String(ticketId),
        ipAddress: getClientIp(req),
        severity: 'security',
        details: `محاولة وصول غير مصرح بها إلى التذكرة #${ticketId}`,
      });
      return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذه التذكرة.' });
    }

    // Mark admin replies as read when the ticket owner opens the thread
    if (user.id === ticket.userId) {
      const readNow = new Date();
      const updatedRead = await db
        .update(supportMessages)
        .set({ readAt: readNow })
        .where(
          and(
            eq(supportMessages.ticketId, ticket.id),
            inArray(supportMessages.senderRole, ['admin', 'ai']),
            isNull(supportMessages.readAt)
          )
        )
        .returning({ id: supportMessages.id });

      await db
        .update(supportNotifications)
        .set({ isRead: true })
        .where(
          and(
            eq(supportNotifications.recipientId, user.id),
            eq(supportNotifications.ticketId, ticket.id),
            eq(supportNotifications.isRead, false)
          )
        );

      if (updatedRead.length > 0) {
        emitSupportToAdmins('support:messages_read', {
          ticketId: ticket.id,
          readerRole: 'user',
          messageIds: updatedRead.map((r) => r.id),
          readAt: readNow.toISOString(),
        });
      }
    }

    const page = await fetchPaginatedMessages(ticket.id, req.query.limit, req.query.beforeId);

    // STRICT: Internal admin notes are NEVER returned on user endpoints
    return res.json({
      ticket,
      messages: page.messages,
      hasMore: page.hasMore,
      nextBeforeId: page.nextBeforeId,
    });
  } catch (err) {
    console.error('Get user ticket detail error:', err);
    return res.status(500).json({ error: 'تعذّر فتح محادثة التذكرة.' });
  }
});

supportRouter.post(
  '/tickets/:id/messages',
  requireAuth,
  createRateLimitMiddleware('api'),
  async (req: AuthRequest, res) => {
    const ticketId = parseNumericId(String(req.params.id));
    if (!ticketId) {
      return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
    }

    const parsed = userMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'محتوى الرسالة غير صالح.',
      });
    }

    const attachmentCheck = validateSupportAttachment({
      dataUrl: parsed.data.attachmentDataUrl,
      fileName: parsed.data.attachmentName,
    });
    if (!attachmentCheck.ok) {
      return res.status(400).json({ error: attachmentCheck.errorAr });
    }

    try {
      const user = req.dbUser!;
      const [ticket] = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, ticketId))
        .limit(1);

      if (!ticket) {
        return res.status(404).json({ error: 'التذكرة غير موجودة.' });
      }

      if (ticket.userId !== user.id) {
        await logSecurityEvent({
          actorUserId: user.id,
          actorEmail: user.email,
          action: 'UNAUTHORIZED_TICKET_REPLY_ATTEMPT',
          targetType: 'support_ticket',
          targetId: String(ticketId),
          ipAddress: getClientIp(req),
          severity: 'security',
          details: `محاولة إرسال رد غير مصرح به على التذكرة #${ticketId}`,
        });
        return res.status(403).json({ error: 'غير مصرح لك بالرد على هذه التذكرة.' });
      }

      const replyGuard = canUserReplyToTicket(ticket);
      if (!replyGuard.allowed) {
        return res.status(400).json({ error: replyGuard.reasonAr });
      }

      const now = new Date();
      const [createdMsg] = await db
        .insert(supportMessages)
        .values({
          ticketId: ticket.id,
          senderId: user.id,
          senderRole: 'user',
          messageContent: parsed.data.message,
          attachmentName: attachmentCheck.attachment?.fileName ?? null,
          attachmentMime: attachmentCheck.attachment?.mimeType ?? null,
          attachmentDataUrl: attachmentCheck.attachment?.dataUrl ?? null,
          readAt: null,
          createdAt: now,
        })
        .returning();

      const nextStatus = ticket.status === 'resolved' ? 'in_progress' : ticket.status;
      const [updatedTicket] = await db
        .update(supportTickets)
        .set({
          status: nextStatus,
          lastMessageAt: now,
          updatedAt: now,
        })
        .where(eq(supportTickets.id, ticket.id))
        .returning();

      const enrichedMsg = {
        ...createdMsg,
        senderDisplayName: user.displayName || 'المستخدم',
      };

      emitSupportToTicketParticipants(ticket.userId, 'support:message', enrichedMsg);
      emitSupportToTicketParticipants(ticket.userId, 'support:ticket_updated', updatedTicket);

      await notifyAllAdmins({
        ticketId: ticket.id,
        notificationType: 'user_reply',
        titleAr: `رد جديد من مستخدم على ${ticket.ticketCode}`,
        bodyAr: `${user.displayName}: ${parsed.data.message.slice(0, 120)}`,
      });

      // Automatically generate & persist a contextual DABERHA AI follow-up reply using verified $0 free models
      const aiReply = await generateAndSaveSupportAiReply({
        ticket: updatedTicket,
        userDisplayName: user.displayName || 'المستخدم',
        triggerMessage: createdMsg,
      });

      const finalTicket = aiReply?.ticket || updatedTicket;

      return res.status(201).json({
        message: enrichedMsg,
        aiMessage: aiReply?.message ?? null,
        aiMeta: aiReply
          ? {
              modelUsed: aiReply.modelUsed,
              providerUsed: aiReply.providerUsed,
              isFallbackApology: aiReply.isFallbackApology,
            }
          : null,
        ticket: finalTicket,
      });
    } catch (err) {
      console.error('User ticket reply error:', err);
      return res.status(500).json({ error: 'تعذّر إرسال ردك حالياً.' });
    }
  }
);

// ============================================================
// 4. ADMIN SUPPORT CONTROL CENTER (STRICT requireAdmin RBAC)
// ============================================================

supportRouter.get('/admin/tickets', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || 'all').trim();
    const priorityFilter = String(req.query.priority || 'all').trim();
    const archivedFilter = String(req.query.archived || 'active').trim(); // 'active' | 'archived' | 'all'
    const sortDir = String(req.query.sort || 'newest').trim() === 'oldest' ? 'oldest' : 'newest';

    const allRows = await db
      .select({
        id: supportTickets.id,
        ticketCode: supportTickets.ticketCode,
        userId: supportTickets.userId,
        userEmail: supportTickets.userEmail,
        source: supportTickets.source,
        reporterName: supportTickets.reporterName,
        userName: users.displayName,
        userPlanTier: users.planTier,
        subject: supportTickets.subject,
        category: supportTickets.category,
        status: supportTickets.status,
        priority: supportTickets.priority,
        isArchived: supportTickets.isArchived,
        lastMessageAt: supportTickets.lastMessageAt,
        createdAt: supportTickets.createdAt,
        updatedAt: supportTickets.updatedAt,
      })
      .from(supportTickets)
      .leftJoin(users, eq(supportTickets.userId, users.id))
      .orderBy(sortDir === 'oldest' ? asc(supportTickets.lastMessageAt) : desc(supportTickets.lastMessageAt));

    const unreadUserMsgRows = await db
      .select({
        ticketId: supportMessages.ticketId,
        count: sql<number>`count(*)::int`,
      })
      .from(supportMessages)
      .where(and(eq(supportMessages.senderRole, 'user'), isNull(supportMessages.readAt)))
      .groupBy(supportMessages.ticketId);

    const totalMsgRows = await db
      .select({
        ticketId: supportMessages.ticketId,
        count: sql<number>`count(*)::int`,
      })
      .from(supportMessages)
      .groupBy(supportMessages.ticketId);

    const unreadMap = new Map(unreadUserMsgRows.map((r) => [r.ticketId, r.count]));
    const countMap = new Map(totalMsgRows.map((r) => [r.ticketId, r.count]));

    const enriched = allRows.map((row) => ({
      ...row,
      userName: row.reporterName || row.userName || 'مستخدم',
      unreadUserMessages: unreadMap.get(row.id) ?? 0,
      messageCount: countMap.get(row.id) ?? 0,
    }));

    const activeSet = enriched.filter((t) => !t.isArchived);
    const stats = {
      total: activeSet.length,
      newCount: activeSet.filter((t) => t.status === 'new').length,
      unreadCount: activeSet.filter((t) => t.unreadUserMessages > 0).length,
      inProgressCount: activeSet.filter((t) => t.status === 'in_progress').length,
      resolvedCount: activeSet.filter((t) => t.status === 'resolved').length,
      closedCount: activeSet.filter((t) => t.status === 'closed').length,
      archivedCount: enriched.filter((t) => t.isArchived).length,
    };

    const filtered = enriched.filter((t) => {
      if (archivedFilter === 'active' && t.isArchived) return false;
      if (archivedFilter === 'archived' && !t.isArchived) return false;

      if (statusFilter === 'unread') {
        if (t.unreadUserMessages <= 0) return false;
      } else if (statusFilter !== 'all' && t.status !== statusFilter) {
        return false;
      }

      if (priorityFilter !== 'all' && t.priority !== priorityFilter) {
        return false;
      }

      if (search) {
        const hay = `${t.ticketCode} ${t.userEmail} ${t.userName} ${t.subject}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }

      return true;
    });

    return res.json({
      stats,
      tickets: filtered,
      emailConfig: getSupportEmailConfigStatus(),
    });
  } catch (err) {
    console.error('Admin support list error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل تذاكر الدعم الفني.' });
  }
});

supportRouter.get('/admin/tickets/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const ticketId = parseNumericId(String(req.params.id));
  if (!ticketId) {
    return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
  }

  try {
    const adminUser = req.dbUser!;
    const rows = await db
      .select({
        ticket: supportTickets,
        user: {
          id: users.id,
          displayName: users.displayName,
          email: users.email,
          planTier: users.planTier,
          isActive: users.isActive,
          createdAt: users.createdAt,
        },
      })
      .from(supportTickets)
      .leftJoin(users, eq(supportTickets.userId, users.id))
      .where(eq(supportTickets.id, ticketId))
      .limit(1);

    if (rows.length === 0) {
      return res.status(404).json({ error: 'التذكرة غير موجودة.' });
    }

    const { ticket, user: ticketOwner } = rows[0];

    // Mark unread user messages as read now that an admin opened the conversation
    const readNow = new Date();
    const updatedRead = await db
      .update(supportMessages)
      .set({ readAt: readNow })
      .where(
        and(
          eq(supportMessages.ticketId, ticket.id),
          eq(supportMessages.senderRole, 'user'),
          isNull(supportMessages.readAt)
        )
      )
      .returning({ id: supportMessages.id });

    await db
      .update(supportNotifications)
      .set({ isRead: true })
      .where(
        and(
          eq(supportNotifications.recipientId, adminUser.id),
          eq(supportNotifications.ticketId, ticket.id),
          eq(supportNotifications.isRead, false)
        )
      );

    if (updatedRead.length > 0 && ticket.userId !== null) {
      emitSupportToUser(ticket.userId, 'support:messages_read', {
        ticketId: ticket.id,
        readerRole: 'admin',
        messageIds: updatedRead.map((r) => r.id),
        readAt: readNow.toISOString(),
      });
    }

    const page = await fetchPaginatedMessages(
      ticket.id,
      req.query.limit,
      req.query.beforeId,
      ticket.reporterName
    );

    const notes = await db
      .select({
        id: supportInternalNotes.id,
        ticketId: supportInternalNotes.ticketId,
        adminId: supportInternalNotes.adminId,
        adminName: users.displayName,
        noteContent: supportInternalNotes.noteContent,
        createdAt: supportInternalNotes.createdAt,
      })
      .from(supportInternalNotes)
      .leftJoin(users, eq(supportInternalNotes.adminId, users.id))
      .where(eq(supportInternalNotes.ticketId, ticket.id))
      .orderBy(desc(supportInternalNotes.id));

    return res.json({
      ticket,
      ticketOwner,
      messages: page.messages,
      hasMore: page.hasMore,
      nextBeforeId: page.nextBeforeId,
      internalNotes: notes.map((n) => ({
        ...n,
        adminName: n.adminName || 'الإدارة',
      })),
      emailConfig: getSupportEmailConfigStatus(),
    });
  } catch (err) {
    console.error('Admin ticket detail error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل تفاصيل التذكرة.' });
  }
});

supportRouter.post(
  '/admin/tickets/:id/reply',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const ticketId = parseNumericId(String(req.params.id));
    if (!ticketId) {
      return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
    }

    const parsed = adminReplySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'محتوى الرد غير صالح.',
      });
    }

    const attachmentCheck = validateSupportAttachment({
      dataUrl: parsed.data.attachmentDataUrl,
      fileName: parsed.data.attachmentName,
    });
    if (!attachmentCheck.ok) {
      return res.status(400).json({ error: attachmentCheck.errorAr });
    }

    try {
      const adminUser = req.dbUser!;
      const rows = await db
        .select({
          ticket: supportTickets,
          ownerName: users.displayName,
        })
        .from(supportTickets)
        .leftJoin(users, eq(supportTickets.userId, users.id))
        .where(eq(supportTickets.id, ticketId))
        .limit(1);

      if (rows.length === 0) {
        return res.status(404).json({ error: 'التذكرة غير موجودة.' });
      }

      const { ticket, ownerName } = rows[0];
      const now = new Date();

      const [savedMsg] = await db
        .insert(supportMessages)
        .values({
          ticketId: ticket.id,
          senderId: adminUser.id,
          senderRole: 'admin',
          messageContent: parsed.data.message,
          attachmentName: attachmentCheck.attachment?.fileName ?? null,
          attachmentMime: attachmentCheck.attachment?.mimeType ?? null,
          attachmentDataUrl: attachmentCheck.attachment?.dataUrl ?? null,
          readAt: null,
          createdAt: now,
        })
        .returning();

      const nextStatus =
        parsed.data.nextStatus ||
        (ticket.status === 'new' || ticket.status === 'closed' ? 'in_progress' : ticket.status);

      const [updatedTicket] = await db
        .update(supportTickets)
        .set({
          status: nextStatus,
          isArchived: false,
          lastMessageAt: now,
          updatedAt: now,
        })
        .where(eq(supportTickets.id, ticket.id))
        .returning();

      const enrichedMsg = {
        ...savedMsg,
        senderDisplayName: 'فريق دعم DABERHA AI',
      };

      // Broadcast real-time updates to user + admins immediately
      if (ticket.userId !== null) {
        emitSupportToTicketParticipants(ticket.userId, 'support:message', enrichedMsg);
        emitSupportToTicketParticipants(ticket.userId, 'support:ticket_updated', updatedTicket);

        await notifyTicketOwner({
          recipientId: ticket.userId,
          ticketId: ticket.id,
          notificationType: 'admin_reply',
          titleAr: `رد جديد من دعم DABERHA AI (${ticket.ticketCode})`,
          bodyAr: parsed.data.message.slice(0, 140),
        });
      } else {
        emitSupportToAdmins('support:message', enrichedMsg);
        emitSupportToAdmins('support:ticket_updated', updatedTicket);
      }

      // Attempt real email delivery (strictly honest reporting; skip external email for automated monitoring tickets)
      let emailDelivery: SupportEmailDeliveryResult;
      if (ticket.source === 'ai_monitoring' || ticket.userId === null) {
        emailDelivery = {
          status: 'skipped',
          provider: null,
          recipientEmail: ticket.userEmail,
          detailAr: 'تم حفظ الرد الإداري داخل تذكرة نظام المراقبة الذكية (لا يتطلب إرسال بريد خارجي).',
        };
      } else if (parsed.data.sendEmail === false) {
        emailDelivery = {
          status: 'skipped',
          provider: null,
          recipientEmail: ticket.userEmail,
          detailAr: 'تم حفظ الرد داخل المنصة دون إرسال نسخة بالبريد بناءً على اختيارك.',
        };
      } else {
        const requestBaseUrl = `${req.protocol}://${req.get('host')}`;
        emailDelivery = await sendSupportReplyEmail({
          recipientEmail: ticket.userEmail,
          recipientName: ownerName || 'عميلنا العزيز',
          ticketId: ticket.id,
          ticketCode: ticket.ticketCode,
          subject: ticket.subject,
          replyText: parsed.data.message,
          appBaseUrl: process.env.APP_URL || requestBaseUrl,
        });
      }

      await logSecurityEvent({
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        action: 'ADMIN_SUPPORT_REPLY',
        targetType: 'support_ticket',
        targetId: ticket.ticketCode,
        ipAddress: getClientIp(req),
        details: `رد إداري على ${ticket.ticketCode} (حالة البريد: ${emailDelivery.status})`,
      });

      return res.status(201).json({
        message: enrichedMsg,
        ticket: updatedTicket,
        emailDelivery,
      });
    } catch (err) {
      console.error('Admin reply error:', err);
      return res.status(500).json({ error: 'تعذّر إرسال الرد وحفظه في قاعدة البيانات.' });
    }
  }
);

supportRouter.patch(
  '/admin/tickets/:id',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const ticketId = parseNumericId(String(req.params.id));
    if (!ticketId) {
      return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
    }

    const parsed = adminPatchTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'بيانات التحديث غير صالحة.',
      });
    }

    try {
      const adminUser = req.dbUser!;
      const [existing] = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, ticketId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'التذكرة غير موجودة.' });
      }

      const patch: Partial<typeof supportTickets.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (parsed.data.reopen) {
        patch.status = 'in_progress';
        patch.isArchived = false;
      } else {
        if (parsed.data.status !== undefined) patch.status = parsed.data.status;
        if (parsed.data.isArchived !== undefined) patch.isArchived = parsed.data.isArchived;
      }
      if (parsed.data.priority !== undefined) {
        patch.priority = parsed.data.priority;
      }

      const [updated] = await db
        .update(supportTickets)
        .set(patch)
        .where(eq(supportTickets.id, ticketId))
        .returning();

      if (existing.userId !== null) {
        emitSupportToTicketParticipants(existing.userId, 'support:ticket_updated', updated);

        if (patch.status && patch.status !== existing.status) {
          await notifyTicketOwner({
            recipientId: existing.userId,
            ticketId: existing.id,
            notificationType: 'status_changed',
            titleAr: `تحديث حالة التذكرة ${existing.ticketCode}`,
            bodyAr: `أصبحت حالة تذكرتك الآن: ${getSupportStatusLabelAr(patch.status)}`,
          });
        }
      } else {
        emitSupportToAdmins('support:ticket_updated', updated);
      }

      await logSecurityEvent({
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        action: 'ADMIN_SUPPORT_TICKET_UPDATED',
        targetType: 'support_ticket',
        targetId: existing.ticketCode,
        ipAddress: getClientIp(req),
        details: JSON.stringify({
          status: updated.status,
          priority: updated.priority,
          isArchived: updated.isArchived,
        }),
      });

      return res.json({ ticket: updated });
    } catch (err) {
      console.error('Admin patch ticket error:', err);
      return res.status(500).json({ error: 'تعذّر تحديث التذكرة.' });
    }
  }
);

supportRouter.post(
  '/admin/tickets/:id/notes',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const ticketId = parseNumericId(String(req.params.id));
    if (!ticketId) {
      return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
    }

    const parsed = adminNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'محتوى الملاحظة غير صالح.',
      });
    }

    try {
      const adminUser = req.dbUser!;
      const [ticket] = await db
        .select({ id: supportTickets.id, ticketCode: supportTickets.ticketCode })
        .from(supportTickets)
        .where(eq(supportTickets.id, ticketId))
        .limit(1);

      if (!ticket) {
        return res.status(404).json({ error: 'التذكرة غير موجودة.' });
      }

      const [note] = await db
        .insert(supportInternalNotes)
        .values({
          ticketId: ticket.id,
          adminId: adminUser.id,
          noteContent: parsed.data.noteContent,
        })
        .returning();

      const enrichedNote = {
        ...note,
        adminName: adminUser.displayName || 'الإدارة',
      };

      // STRICT: Internal notes broadcast ONLY to admin sessions (never to users!)
      emitSupportToAdmins('support:note', enrichedNote);

      return res.status(201).json({ note: enrichedNote });
    } catch (err) {
      console.error('Admin internal note error:', err);
      return res.status(500).json({ error: 'تعذّر حفظ الملاحظة الداخلية.' });
    }
  }
);

supportRouter.delete(
  '/admin/tickets/:id',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const ticketId = parseNumericId(String(req.params.id));
    if (!ticketId) {
      return res.status(400).json({ error: 'رقم التذكرة غير صالح.' });
    }

    try {
      const adminUser = req.dbUser!;
      const [existing] = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, ticketId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'التذكرة غير موجودة.' });
      }

      await db.delete(supportTickets).where(eq(supportTickets.id, ticketId));

      if (existing.userId !== null) {
        emitSupportToTicketParticipants(existing.userId, 'support:ticket_deleted', {
          ticketId: existing.id,
          ticketCode: existing.ticketCode,
        });
      } else {
        emitSupportToAdmins('support:ticket_deleted', {
          ticketId: existing.id,
          ticketCode: existing.ticketCode,
        });
      }

      await logSecurityEvent({
        actorUserId: adminUser.id,
        actorEmail: adminUser.email,
        action: 'ADMIN_SUPPORT_TICKET_DELETED',
        targetType: 'support_ticket',
        targetId: existing.ticketCode,
        ipAddress: getClientIp(req),
        severity: 'warning',
        details: `حذف التذكرة ${existing.ticketCode} (${existing.userEmail}) نهائياً`,
      });

      return res.json({ ok: true, deletedTicketId: existing.id });
    } catch (err) {
      console.error('Admin delete ticket error:', err);
      return res.status(500).json({ error: 'تعذّر حذف التذكرة.' });
    }
  }
);
