/**
 * DABERHA AI – Support Center Automatic AI Reply Engine
 *
 * Responsibilities:
 * - Automatically generates a direct, contextual Arabic support reply whenever a user
 *   creates a support ticket or sends a follow-up message.
 * - Uses ONLY verified $0.00 free AI models via the existing freeEngineHub (`executeFreeMultiEngineText`).
 * - Feeds chronological conversation history from PostgreSQL so multi-turn dialogue stays natural
 *   and never repeats canned answers.
 * - Strictly prevents infinite self-reply loops (role guard + DB latest-message guard + per-ticket lock + processed-ID deduplication).
 * - Implements an explicit retry policy (`SUPPORT_AI_RETRY_POLICY`) and, if all free engines fail,
 *   saves and emits a clear Arabic apology message instead of failing silently.
 */

import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { supportMessages, supportTickets } from '../db/schema.ts';
import {
  buildSupportAiFailureApologyAr,
  buildSupportAiSystemPrompt,
  formatSupportConversationPrompt,
  isLatestMessageEligibleForAiReply,
  sanitizeSupportAiReplyText,
  shouldTriggerSupportAiReply,
  SUPPORT_AI_DISPLAY_NAME,
  SUPPORT_AI_RETRY_POLICY,
} from '../utils/supportAiLogic.ts';
import { executeFreeMultiEngineText } from './freeEngineHub.ts';
import { emitSupportToTicketParticipants } from './supportRealtime.ts';

export interface SupportTicketForAi {
  id: number;
  ticketCode: string;
  userId: number | null;
  subject: string;
  category: string;
  status: string;
  isArchived: boolean;
  source?: string | null;
}

export interface SupportTriggerMessage {
  id: number;
  senderRole: string;
  messageContent: string;
  attachmentName?: string | null;
  createdAt?: Date | string | null;
}

export interface SupportAiReplyResult {
  message: typeof supportMessages.$inferSelect & { senderDisplayName: string };
  ticket: typeof supportTickets.$inferSelect;
  modelUsed: string | null;
  providerUsed: string | null;
  attempts: number;
  isFallbackApology: boolean;
}

// Per-ticket active generation lock + last processed user message ID (anti-duplicate / anti-loop)
const activeTicketLocks = new Set<number>();
const lastProcessedTriggerByTicket = new Map<number, number>();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateAndSaveSupportAiReply(params: {
  ticket: SupportTicketForAi;
  userDisplayName: string;
  triggerMessage: SupportTriggerMessage;
}): Promise<SupportAiReplyResult | null> {
  const { ticket, userDisplayName, triggerMessage } = params;

  // 1. Strict rule-based anti-loop & eligibility gate
  const decision = shouldTriggerSupportAiReply({
    senderRole: triggerMessage.senderRole,
    ticketSource: ticket.source,
    ticketStatus: ticket.status,
    isArchived: ticket.isArchived,
    userId: ticket.userId,
    messageContent: triggerMessage.messageContent,
  });

  if (!decision.shouldReply || ticket.userId === null) {
    return null;
  }

  // 2. Idempotency & concurrency guard (never double-reply to the same user message)
  if (lastProcessedTriggerByTicket.get(ticket.id) === triggerMessage.id) {
    return null;
  }
  if (activeTicketLocks.has(ticket.id)) {
    return null;
  }

  activeTicketLocks.add(ticket.id);
  emitSupportToTicketParticipants(ticket.userId, 'support:ai_typing', {
    ticketId: ticket.id,
    typing: true,
  });

  try {
    // 3. Fetch recent chronological history directly from PostgreSQL
    const recentDesc = await db
      .select({
        id: supportMessages.id,
        senderRole: supportMessages.senderRole,
        messageContent: supportMessages.messageContent,
        attachmentName: supportMessages.attachmentName,
        createdAt: supportMessages.createdAt,
      })
      .from(supportMessages)
      .where(eq(supportMessages.ticketId, ticket.id))
      .orderBy(desc(supportMessages.id))
      .limit(SUPPORT_AI_RETRY_POLICY.maxContextMessages);

    const chronological = [...recentDesc].reverse();

    // 4. DB-level anti-loop check: ensure latest message is STILL the triggering user message
    if (!isLatestMessageEligibleForAiReply(chronological, triggerMessage.id)) {
      return null;
    }

    const systemInstruction = buildSupportAiSystemPrompt({
      ticketCode: ticket.ticketCode,
      subject: ticket.subject,
      category: ticket.category,
      userName: userDisplayName,
      status: ticket.status,
    });

    const prompt = formatSupportConversationPrompt({
      ticket: {
        ticketCode: ticket.ticketCode,
        subject: ticket.subject,
        category: ticket.category,
        userName: userDisplayName,
        status: ticket.status,
      },
      history: chronological,
      latestUserMessage: triggerMessage.messageContent,
    });

    // 5. Execute real verified $0.00 free AI model with explicit retry policy
    let replyText = '';
    let modelUsed: string | null = null;
    let providerUsed: string | null = null;
    let attempts = 0;
    let isFallbackApology = false;
    const failedModels: string[] = [];

    for (let attempt = 1; attempt <= SUPPORT_AI_RETRY_POLICY.maxAttempts; attempt++) {
      attempts = attempt;
      try {
        const aiResult = await executeFreeMultiEngineText({
          engine: 'auto',
          mode: attempt === 1 ? 'auto' : 'flash',
          toolSlug: 'support_auto_reply',
          systemInstruction,
          prompt,
          timeoutMs: SUPPORT_AI_RETRY_POLICY.timeoutMs,
          excludeModels: failedModels.length > 0 ? failedModels : undefined,
          allowFallbackAcrossEngines: true,
        });

        const cleaned = sanitizeSupportAiReplyText(aiResult.text);
        if (!cleaned) {
          if (aiResult.actualModelId) failedModels.push(aiResult.actualModelId);
          throw new Error('EMPTY_SUPPORT_AI_REPLY');
        }

        replyText = cleaned;
        modelUsed = aiResult.actualModelId;
        providerUsed = aiResult.backingProvider;
        break;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(
          `[Support AI] Attempt ${attempt}/${SUPPORT_AI_RETRY_POLICY.maxAttempts} failed for ticket ${ticket.ticketCode}:`,
          msg
        );
        if (attempt < SUPPORT_AI_RETRY_POLICY.maxAttempts) {
          await delay(SUPPORT_AI_RETRY_POLICY.backoffMs * attempt);
        }
      }
    }

    if (!replyText) {
      isFallbackApology = true;
      replyText = buildSupportAiFailureApologyAr(attempts);
    }

    // 6. Save AI reply permanently in PostgreSQL under the exact same support ticket
    const now = new Date();
    const [savedAiMsg] = await db
      .insert(supportMessages)
      .values({
        ticketId: ticket.id,
        senderId: null,
        senderRole: 'ai',
        messageContent: replyText,
        attachmentName: null,
        attachmentMime: null,
        attachmentDataUrl: null,
        readAt: null,
        createdAt: now,
      })
      .returning();

    const [updatedTicket] = await db
      .update(supportTickets)
      .set({
        lastMessageAt: now,
        updatedAt: now,
      })
      .where(eq(supportTickets.id, ticket.id))
      .returning();

    lastProcessedTriggerByTicket.set(ticket.id, triggerMessage.id);

    const enrichedAiMessage = {
      ...savedAiMsg,
      senderDisplayName: SUPPORT_AI_DISPLAY_NAME,
    };

    // 7. Broadcast live via SSE to the user AND all connected admins immediately
    emitSupportToTicketParticipants(ticket.userId, 'support:message', enrichedAiMessage);
    emitSupportToTicketParticipants(ticket.userId, 'support:ticket_updated', updatedTicket);

    return {
      message: enrichedAiMessage,
      ticket: updatedTicket,
      modelUsed,
      providerUsed,
      attempts,
      isFallbackApology,
    };
  } catch (err) {
    console.error(`[Support AI] Unexpected failure on ticket ${ticket.ticketCode}:`, err);
    return null;
  } finally {
    activeTicketLocks.delete(ticket.id);
    if (ticket.userId !== null) {
      emitSupportToTicketParticipants(ticket.userId, 'support:ai_typing', {
        ticketId: ticket.id,
        typing: false,
      });
    }
  }
}
