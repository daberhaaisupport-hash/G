/**
 * Pure domain logic, validation, formatting, access control, and branded email helpers
 * for DABERHA AI – Professional Support & Live Ticket System 2.0.
 */

export const SUPPORT_CATEGORIES = [
  { key: 'technical', labelAr: 'مشكلة تقنية' },
  { key: 'ai', labelAr: 'مشكلة في الذكاء الاصطناعي' },
  { key: 'content', labelAr: 'مشكلة في إنشاء المحتوى' },
  { key: 'account', labelAr: 'مشكلة في الحساب' },
  { key: 'billing', labelAr: 'مشكلة في الاشتراك أو الدفع' },
  { key: 'suggestion', labelAr: 'اقتراح أو طلب تطوير' },
  { key: 'other', labelAr: 'مشكلة أخرى' },
] as const;

export type SupportCategoryKey = (typeof SUPPORT_CATEGORIES)[number]['key'];

export const SUPPORT_STATUSES = [
  { key: 'new', labelAr: 'جديدة' },
  { key: 'in_progress', labelAr: 'قيد المعالجة' },
  { key: 'resolved', labelAr: 'تم الحل' },
  { key: 'closed', labelAr: 'مغلقة' },
] as const;

export type SupportStatusKey = (typeof SUPPORT_STATUSES)[number]['key'];

export const SUPPORT_PRIORITIES = [
  { key: 'low', labelAr: 'منخفضة' },
  { key: 'medium', labelAr: 'متوسطة' },
  { key: 'high', labelAr: 'عالية' },
  { key: 'urgent', labelAr: 'عاجلة' },
] as const;

export type SupportPriorityKey = (typeof SUPPORT_PRIORITIES)[number]['key'];

export const MAX_SUPPORT_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB
export const ALLOWED_SUPPORT_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type AllowedSupportImageMime = (typeof ALLOWED_SUPPORT_IMAGE_MIMES)[number];

export function getSupportCategoryLabelAr(key: string): string {
  return SUPPORT_CATEGORIES.find((c) => c.key === key)?.labelAr ?? 'مشكلة أخرى';
}

export function getSupportStatusLabelAr(key: string): string {
  return SUPPORT_STATUSES.find((s) => s.key === key)?.labelAr ?? 'جديدة';
}

export function getSupportPriorityLabelAr(key: string): string {
  return SUPPORT_PRIORITIES.find((p) => p.key === key)?.labelAr ?? 'متوسطة';
}

export function isValidSupportCategory(value: string): value is SupportCategoryKey {
  return SUPPORT_CATEGORIES.some((c) => c.key === value);
}

export function isValidSupportStatus(value: string): value is SupportStatusKey {
  return SUPPORT_STATUSES.some((s) => s.key === value);
}

export function isValidSupportPriority(value: string): value is SupportPriorityKey {
  return SUPPORT_PRIORITIES.some((p) => p.key === value);
}

/**
 * Deterministic human-readable DABERHA AI ticket code.
 */
export function formatTicketCode(ticketId: number): string {
  const safeId = Number.isFinite(ticketId) && ticketId > 0 ? Math.floor(ticketId) : 0;
  return `DBR-${10000 + safeId}`;
}

/**
 * Strict server-side & client-side authorization helper:
 * only the ticket owner or an admin may access a ticket.
 */
export function canUserAccessTicket(
  actor: { id: number; role: string },
  ticket: { userId: number | null }
): boolean {
  if (!actor || !ticket) return false;
  if (actor.role === 'admin') return true;
  if (ticket.userId === null || ticket.userId === undefined) return false;
  return Number(actor.id) === Number(ticket.userId);
}

/**
 * Determines whether a regular user can post another reply in a ticket.
 */
export function canUserReplyToTicket(ticket: {
  status: string;
  isArchived?: boolean;
}): { allowed: boolean; reasonAr?: string } {
  if (ticket.isArchived) {
    return {
      allowed: false,
      reasonAr: 'تمت أرشفة هذه التذكرة. يمكنك فتح تذكرة دعم جديدة إذا كنت تحتاج متابعة إضافية.',
    };
  }
  if (ticket.status === 'closed') {
    return {
      allowed: false,
      reasonAr: 'هذه التذكرة مغلقة حالياً. يمكنك فتح تذكرة جديدة أو انتظار إعادة فتحها من قِبل الإدارة.',
    };
  }
  return { allowed: true };
}

/**
 * Detects PNG, JPEG, or WebP magic bytes from raw image binary content.
 */
export function detectSupportImageMime(bytes: Uint8Array): AllowedSupportImageMime | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function sanitizeAttachmentFileName(fileName?: string | null, mime?: AllowedSupportImageMime): string {
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const raw = (fileName || '').trim();
  if (!raw) return `attachment.${ext}`;
  const cleaned = raw
    .replace(/[/\\<>:"|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 100);
  return cleaned || `attachment.${ext}`;
}

function decodeBase64ToBytes(base64: string): Uint8Array | null {
  try {
    const cleaned = base64.replace(/\s+/g, '');
    if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
      return null;
    }
    if (typeof Buffer !== 'undefined') {
      const buf = Buffer.from(cleaned, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    const binary = atob(cleaned);
    const arr = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      arr[i] = binary.charCodeAt(i);
    }
    return arr;
  } catch {
    return null;
  }
}

export type ValidatedSupportAttachmentResult =
  | { ok: true; attachment: null }
  | {
      ok: true;
      attachment: {
        dataUrl: string;
        mimeType: AllowedSupportImageMime;
        fileName: string;
        sizeBytes: number;
      };
    }
  | { ok: false; errorAr: string };

/**
 * Validates optional image attachment from data URL:
 * checks allowed MIME, decodes base64, enforces 4MB cap, and verifies binary magic bytes.
 */
export function validateSupportAttachment(input?: {
  dataUrl?: string | null;
  fileName?: string | null;
}): ValidatedSupportAttachmentResult {
  const rawUrl = input?.dataUrl?.trim();
  if (!rawUrl) {
    return { ok: true, attachment: null };
  }

  const match = rawUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return {
      ok: false,
      errorAr: 'صيغة الصورة غير مدعومة. الصيغ المسموحة هي PNG أو JPEG أو WebP فقط.',
    };
  }

  const base64Body = match[2].replace(/\s+/g, '');
  // Fast pre-check before decoding huge payloads
  const estimatedBytes = Math.floor((base64Body.length * 3) / 4);
  if (estimatedBytes > MAX_SUPPORT_ATTACHMENT_BYTES + 1024) {
    return {
      ok: false,
      errorAr: 'حجم الصورة المرفقة يتجاوز الحد الأقصى المسموح به (4 ميجابايت).',
    };
  }

  const bytes = decodeBase64ToBytes(base64Body);
  if (!bytes || bytes.length === 0) {
    return { ok: false, errorAr: 'تعذّر قراءة الصورة المرفقة. يرجى اختيار صورة صالحة.' };
  }

  if (bytes.length > MAX_SUPPORT_ATTACHMENT_BYTES) {
    return {
      ok: false,
      errorAr: 'حجم الصورة المرفقة يتجاوز الحد الأقصى المسموح به (4 ميجابايت).',
    };
  }

  const detectedMime = detectSupportImageMime(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      errorAr: 'الملف المرفق ليس صورة صالحة (PNG / JPEG / WebP). تم رفضه لأسباب أمنية.',
    };
  }

  return {
    ok: true,
    attachment: {
      dataUrl: `data:${detectedMime};base64,${base64Body}`,
      mimeType: detectedMime,
      fileName: sanitizeAttachmentFileName(input?.fileName, detectedMime),
      sizeBytes: bytes.length,
    },
  };
}

/**
 * Escapes HTML special characters to prevent XSS / HTML injection in outbound emails.
 */
export function escapeHtmlForEmail(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds a safe absolute URL back to the user's ticket thread inside DABERHA AI.
 */
export function buildSafeTicketUrl(appUrl: string | undefined, ticketId: number): string {
  const safeId = Math.max(1, Math.floor(Number(ticketId) || 1));
  const raw = (appUrl || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw) && !raw.includes('MY_APP_URL')) {
    return `${raw}/support?ticket=${safeId}`;
  }
  return `https://daberha-ai.ai.studio/support?ticket=${safeId}`;
}

/**
 * Builds the branded DABERHA AI RTL Arabic HTML email body for admin replies.
 */
export function buildSupportReplyEmailHtml(params: {
  recipientName: string;
  ticketCode: string;
  subject: string;
  replyText: string;
  ticketUrl: string;
}): string {
  const safeName = escapeHtmlForEmail(params.recipientName || 'عميلنا العزيز');
  const safeCode = escapeHtmlForEmail(params.ticketCode);
  const safeSubject = escapeHtmlForEmail(params.subject);
  const safeReply = escapeHtmlForEmail(params.replyText).replace(/\r?\n/g, '<br />');
  const safeUrl = escapeHtmlForEmail(params.ticketUrl);

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>رد جديد من دعم DABERHA AI - ${safeCode}</title>
</head>
<body style="margin:0;padding:0;background-color:#060914;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#e2e8f0;direction:rtl;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#060914;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#0c1224;border:1px solid #1e293b;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;background:linear-gradient(135deg,#0f172a,#172554);border-bottom:1px solid #1e293b;">
              <div style="font-size:20px;font-weight:800;color:#38bdf8;letter-spacing:0.5px;">DABERHA AI</div>
              <div style="font-size:13px;color:#cbd5e1;margin-top:4px;">مركز الدعم الفني الرسمي · منصة دبّرها AI</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px;font-size:15px;color:#f8fafc;">مرحباً ${safeName}،</p>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.8;color:#cbd5e1;">
                وصلك رد جديد من فريق الدعم الفني في <strong>DABERHA AI</strong> بخصوص تذكرتك:
              </p>
              <div style="background-color:#070b16;border:1px solid #1e293b;border-radius:12px;padding:14px 16px;margin-bottom:20px;">
                <div style="font-size:12px;color:#94a3b8;">رقم التذكرة: <strong style="color:#38bdf8;">${safeCode}</strong></div>
                <div style="font-size:14px;font-weight:700;color:#ffffff;margin-top:6px;">${safeSubject}</div>
              </div>
              <div style="background-color:#0f172a;border-right:3px solid #38bdf8;border-radius:10px;padding:16px 18px;margin-bottom:24px;font-size:14px;line-height:1.9;color:#f1f5f9;">
                ${safeReply}
              </div>
              <div style="text-align:center;margin:28px 0 12px;">
                <a href="${safeUrl}" style="display:inline-block;padding:12px 28px;background-color:#0284c7;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;border-radius:10px;">
                  العودة إلى المحادثة والرد داخل DABERHA AI
                </a>
              </div>
              <p style="margin:18px 0 0;font-size:12px;color:#64748b;line-height:1.7;">
                يمكنك متابعة المحادثة كاملة وإرسال ردود إضافية مباشرة من داخل حسابك في صفحة الدعم الفني على منصة DABERHA AI.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#070b16;border-top:1px solid #1e293b;font-size:11px;color:#64748b;text-align:center;">
              © DABERHA AI · جميع الحقوق محفوظة · رسالة إشعار آلية من نظام الدعم الفني
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Idempotently merges real-time incoming messages into the thread list sorted chronologically.
 */
export function mergeMessagesIdempotently<T extends { id: number }>(
  existing: T[],
  incoming: T[]
): T[] {
  const byId = new Map<number, T>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) => a.id - b.id);
}

/**
 * Idempotently merges real-time notifications sorted newest-first.
 */
export function mergeNotificationsIdempotently<T extends { id: number }>(
  existing: T[],
  incoming: T[]
): T[] {
  const byId = new Map<number, T>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) => b.id - a.id);
}
