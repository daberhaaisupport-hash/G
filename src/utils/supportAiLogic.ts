/**
 * Pure domain logic for DABERHA AI Support Center automatic AI replies.
 * Decoupled from Express, Drizzle, and network calls for fast unit testing.
 */

import { getSupportCategoryLabelAr } from './supportLogic.ts';

export const SUPPORT_AI_DISPLAY_NAME = 'مساعد دعم DABERHA AI';

export const SUPPORT_AI_RETRY_POLICY = {
  maxAttempts: 2,
  backoffMs: 650,
  timeoutMs: 20_000,
  maxContextMessages: 16,
} as const;

export interface SupportAiTriggerInput {
  senderRole: string;
  ticketSource?: string | null;
  ticketStatus?: string | null;
  isArchived?: boolean | null;
  userId?: number | null;
  messageContent?: string | null;
}

export interface SupportAiTriggerDecision {
  shouldReply: boolean;
  reason: string;
}

/**
 * Strictly determines whether an incoming support message should trigger an
 * automatic AI reply. Prevents infinite loops by NEVER replying to 'ai' or 'admin'
 * messages, nor to automated monitoring tickets or closed/archived threads.
 */
export function shouldTriggerSupportAiReply(
  input: SupportAiTriggerInput
): SupportAiTriggerDecision {
  const role = String(input.senderRole || '').trim().toLowerCase();
  if (role !== 'user') {
    return {
      shouldReply: false,
      reason: `blocked_non_user_sender:${role || 'unknown'}`,
    };
  }

  if (input.userId === null || input.userId === undefined || input.userId <= 0) {
    return {
      shouldReply: false,
      reason: 'blocked_system_or_missing_user',
    };
  }

  const source = String(input.ticketSource || 'user').trim().toLowerCase();
  if (source === 'ai_monitoring') {
    return {
      shouldReply: false,
      reason: 'blocked_ai_monitoring_ticket',
    };
  }

  if (input.isArchived) {
    return {
      shouldReply: false,
      reason: 'blocked_archived_ticket',
    };
  }

  const status = String(input.ticketStatus || '').trim().toLowerCase();
  if (status === 'closed') {
    return {
      shouldReply: false,
      reason: 'blocked_closed_ticket',
    };
  }

  const text = String(input.messageContent || '').trim();
  if (!text) {
    return {
      shouldReply: false,
      reason: 'blocked_empty_message',
    };
  }

  return {
    shouldReply: true,
    reason: 'eligible_user_message',
  };
}

export interface SupportConversationTurn {
  id: number;
  senderRole: string;
  messageContent: string;
  attachmentName?: string | null;
  createdAt?: string | Date | null;
}

export interface SupportTicketContextMeta {
  ticketCode: string;
  subject: string;
  category: string;
  userName?: string | null;
  status?: string | null;
}

/**
 * Builds the Arabic technical-support system prompt tailored to DABERHA AI.
 */
export function buildSupportAiSystemPrompt(meta: SupportTicketContextMeta): string {
  const categoryLabel = getSupportCategoryLabelAr(meta.category);
  const safeUserName = (meta.userName || 'المستخدم').trim();

  return [
    'أنت مساعد الدعم الفني الذكي الرسمي لمنصة DABERHA AI.',
    'مهمتك مساعدة المستخدمين داخل تذكرة الدعم الفني بأسلوب عربي طبيعي، ودود، مباشر، وعملي (يمكن استخدام لهجة عراقية لطيفة وواضحة أو عربية فصحى سلسة تتناسب مع أسلوب المستخدم).',
    '',
    'معلومات المنصة التي تدعمها (DABERHA AI):',
    '- منصة ذكاء اصطناعي عربية شاملة تضم: المحادثة الذكية، أدوات الإنتاجية والبرمجة والتصميم، استوديو الصوت والصور، بوابة المطورين (API Center)، خطط الاشتراك (Free / Basic / Advanced / Professional / Ultra)، ونظام المسابقة الشهرية.',
    '- جميع محركات الذكاء الاصطناعي في المحادثات تستخدم نماذج مجانية متاحة تلقائياً عبر DABERHA AI Auto (Fast / Smart / Ultra).',
    '',
    'قواعد الرد الإلزامية:',
    '1. أجب باللغة العربية فقط (إلا إذا كتب المستخدم مصطلحاً تقنياً إنجليزياً واضحاً مثل API أو Cache).',
    '2. إذا كانت رسالة المستخدم مجرد تحية مثل "مرحباً" أو "السلام عليكم"، رحّب به ترحيباً طبيعياً دافئاً واسأله كيف يمكنك مساعدته اليوم (مثال: أهلاً بك في دعم DABERHA AI، شلون نكدر نساعدك اليوم؟).',
    '3. إذا ذكر المستخدم مشكلة عامة مثل "عندي مشكلة بالمحادثات"، لا تعطِ رداً محفوظاً طويلاً؛ بل تعاطف باختصار واطرح 2 إلى 3 أسئلة تشخيصية محددة لتفهم المشكلة بدقة (مثل: هل تظهر رسالة خطأ معينة؟ هل المشكلة على الهاتف أم الحاسوب؟ هل زر الإرسال لا يستجيب أم الرد يتأخر؟).',
    '4. إذا أوضح المستخدم المشكلة أكثر (مثل "المحادثة ما تشتغل")، قدّم خطوات عملية واضحة ومرتّبة لحلها فوراً (تحديث الصفحة والتحقق من تسجيل الدخول، تجربة فتح محادثة جديدة، التبديل إلى وضع DABERHA AI Auto، التحقق من الاتصال بالإنترنت أو مسح الكاش، والتأكد من عدم نفاد الحصة اليومية)، واسأله إن ظهرت له رسالة خطأ أو لقطة شاشة لإرسالها هنا.',
    '5. إذا قدّم المستخدم اقتراحاً أو طلب ميزة، اشكره بصدق، لخّص فهمك لاقتراحه، وأخبره أن فريقه سيراجعه داخل هذه التذكرة.',
    '6. اقرأ سجل المحادثة بالكامل بعناية، وتابع الحوار بشكل طبيعي ومتصل. ممنوع منعاً باتاً تكرار ردك السابق أو استخدام ردود جاهزة مكررة.',
    '7. كن صادقاً تماماً: لا تدّعِ أبداً أنك عدّلت حساب المستخدم أو فعّلت اشتراكه أو أصلحت الخادم بنفسك. إذا احتاجت الحالة تدخلاً بشرياً (مثل الدفع أو تفعيل باقة أو صلاحيات الحساب)، وجّهه بوضوح وأخبره أن فريق الدعم البشري يرى هذه التذكرة وسيتابعها معه.',
    '8. اجعل ردك مرتباً وواضحاً ومختصراً نسبياً (بين سطرين و8 أسطر حسب الحاجة)، واكتب بنص عربي صافٍ دون استخدام رموز تنسيق مثل ** أو ###.',
    '',
    `بيانات التذكرة الحالية:`,
    `- رقم التذكرة: ${meta.ticketCode}`,
    `- اسم المستخدم: ${safeUserName}`,
    `- عنوان التذكرة: ${meta.subject}`,
    `- التصنيف: ${categoryLabel}`,
  ].join('\n');
}

/**
 * Formats the chronological conversation history + latest message into a clean prompt
 * so the model understands full multi-turn context without repeating itself.
 */
export function formatSupportConversationPrompt(params: {
  ticket: SupportTicketContextMeta;
  history: SupportConversationTurn[];
  latestUserMessage: string;
}): string {
  const recent = params.history
    .slice(-SUPPORT_AI_RETRY_POLICY.maxContextMessages)
    .filter((m) => String(m.messageContent || '').trim().length > 0);

  const lines: string[] = [
    `موضوع التذكرة: ${params.ticket.subject}`,
    '',
    'سجل المحادثة بترتيب زمني (من الأقدم إلى الأحدث):',
  ];

  if (recent.length === 0) {
    lines.push(`[المستخدم]: ${params.latestUserMessage.trim()}`);
  } else {
    for (const msg of recent) {
      const roleLabel =
        msg.senderRole === 'ai'
          ? SUPPORT_AI_DISPLAY_NAME
          : msg.senderRole === 'admin'
            ? 'فريق الدعم البشري'
            : 'المستخدم';
      const attachmentNote = msg.attachmentName
        ? ` [أرفق صورة: ${msg.attachmentName}]`
        : '';
      lines.push(`[${roleLabel}]: ${msg.messageContent.trim()}${attachmentNote}`);
    }
  }

  lines.push('');
  lines.push(
    'اكتب الآن ردّك التالي كمساعد دعم فني على آخر رسالة من المستخدم أعلاه مباشرةً، دون كتابة بادئة مثل "[مساعد دعم DABERHA AI]:" ودون تكرار ردودك السابقة.'
  );

  return lines.join('\n');
}

/**
 * Sanitizes raw LLM output by stripping accidental speaker prefixes or wrapping quotes.
 */
export function sanitizeSupportAiReplyText(rawText: string): string {
  let cleaned = String(rawText || '').trim();
  cleaned = cleaned.replace(
    /^(?:\[?\s*(?:مساعد دعم DABERHA AI|مساعد الدعم|الدعم الفني|Assistant|AI)\s*\]?\s*[:\-–—]\s*)+/i,
    ''
  );
  // Strip literal Markdown bold/header markers so plain-text chat bubbles stay crisp
  cleaned = cleaned.replace(/\*\*([^*\n]+)\*\*/g, '$1');
  cleaned = cleaned.replace(/^#{1,4}\s+/gm, '');
  cleaned = cleaned.trim();
  if (cleaned.length > 4000) {
    cleaned = `${cleaned.slice(0, 3997).trimEnd()}...`;
  }
  return cleaned;
}

/**
 * Clear, honest Arabic apology saved & displayed ONLY when all free AI retry attempts fail.
 */
export function buildSupportAiFailureApologyAr(attemptCount: number): string {
  const tries = Math.max(1, attemptCount);
  return `نعتذر منك، تعذّر الاتصال بمحرك الرد التلقائي حالياً بعد ${tries === 1 ? 'محاولة واحدة' : `${tries} محاولات`} بسبب ضغط مؤقت على الخدمة. تم حفظ رسالتك داخل هذه التذكرة بنجاح، ويمكنك إرسال رسالة أخرى بعد لحظات للمحاولة مجدداً أو انتظار متابعة فريق الدعم الفني البشري معك قريباً.`;
}

/**
 * Verifies that the latest chronological message in the database is still a user message
 * (DB-level guard against duplicate/loop replies).
 */
export function isLatestMessageEligibleForAiReply(
  chronologicalMessages: Array<{ id: number; senderRole: string }>,
  triggerMessageId: number
): boolean {
  if (chronologicalMessages.length === 0) return false;
  const latest = chronologicalMessages[chronologicalMessages.length - 1];
  if (latest.senderRole !== 'user') return false;
  if (latest.id !== triggerMessageId) return false;
  return true;
}
