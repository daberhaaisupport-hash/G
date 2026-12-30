import { buildSafeTicketUrl, buildSupportReplyEmailHtml } from '../utils/supportLogic.ts';

export interface SupportEmailConfigStatus {
  configured: boolean;
  provider: 'resend' | null;
  fromEmail: string | null;
  missingEnvVars: string[];
  noteAr: string;
}

export interface SupportEmailDeliveryResult {
  status: 'sent' | 'not_configured' | 'failed' | 'skipped';
  provider: 'resend' | null;
  recipientEmail: string;
  messageId?: string;
  detailAr: string;
  missingEnvVars?: string[];
}

function getResendApiKey(): string {
  const raw = (process.env.RESEND_API_KEY || '').trim();
  if (!raw || raw.startsWith('MY_') || raw === 'your_key_here') return '';
  return raw;
}

function getSupportFromEmail(): string {
  const raw = (process.env.SUPPORT_FROM_EMAIL || '').trim();
  return raw || 'DABERHA AI Support <onboarding@resend.dev>';
}

export function getSupportEmailConfigStatus(): SupportEmailConfigStatus {
  const apiKey = getResendApiKey();
  const fromEmail = getSupportFromEmail();

  if (!apiKey) {
    return {
      configured: false,
      provider: null,
      fromEmail: null,
      missingEnvVars: ['RESEND_API_KEY', 'SUPPORT_FROM_EMAIL'],
      noteAr:
        'خدمة إرسال البريد الإلكتروني الحقيقي غير مفعّلة بعد. أضف RESEND_API_KEY و SUPPORT_FROM_EMAIL في متغيرات البيئة (Settings > Secrets) لتفعيل إرسال الردود بالبريد.',
    };
  }

  return {
    configured: true,
    provider: 'resend',
    fromEmail,
    missingEnvVars: [],
    noteAr: `خدمة البريد الإلكتروني مفعّلة وجاهزة للإرسال عبر (${fromEmail}).`,
  };
}

/**
 * Attempts real email delivery via Resend HTTPS API when an admin replies to a ticket.
 * Strictly honest: NEVER claims sent if unconfigured or if the provider rejects the request.
 */
export async function sendSupportReplyEmail(params: {
  recipientEmail: string;
  recipientName: string;
  ticketId: number;
  ticketCode: string;
  subject: string;
  replyText: string;
  appBaseUrl?: string;
}): Promise<SupportEmailDeliveryResult> {
  const apiKey = getResendApiKey();
  const recipientEmail = params.recipientEmail.trim();

  if (!apiKey) {
    return {
      status: 'not_configured',
      provider: null,
      recipientEmail,
      missingEnvVars: ['RESEND_API_KEY', 'SUPPORT_FROM_EMAIL'],
      detailAr:
        'تم حفظ الرد داخل المنصة وإرسال إشعار فوري للمستخدم، ولكن لم يُرسل بريد إلكتروني لأن مفتاح RESEND_API_KEY غير مُعدّ في إعدادات الخادم.',
    };
  }

  const fromEmail = getSupportFromEmail();
  const ticketUrl = buildSafeTicketUrl(params.appBaseUrl || process.env.APP_URL, params.ticketId);
  const html = buildSupportReplyEmailHtml({
    recipientName: params.recipientName,
    ticketCode: params.ticketCode,
    subject: params.subject,
    replyText: params.replyText,
    ticketUrl,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        reply_to: 'daberha.ai.support@gmail.com',
        to: [recipientEmail],
        subject: `[DABERHA AI] رد جديد على تذكرتك ${params.ticketCode}: ${params.subject}`,
        html,
        text: [
          `مرحباً ${params.recipientName || 'عميلنا العزيز'}،`,
          '',
          `وصلك رد جديد من فريق دعم DABERHA AI على التذكرة (${params.ticketCode}):`,
          `الموضوع: ${params.subject}`,
          '',
          params.replyText,
          '',
          `للعودة إلى المحادثة والرد داخل المنصة:`,
          ticketUrl,
        ].join('\n'),
      }),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
    };

    if (!res.ok) {
      return {
        status: 'failed',
        provider: 'resend',
        recipientEmail,
        detailAr: `تم حفظ الرد داخل المنصة، لكن فشل إرسال البريد الإلكتروني إلى ${recipientEmail} (رمز ${res.status}${data.message ? `: ${data.message}` : ''}).`,
      };
    }

    return {
      status: 'sent',
      provider: 'resend',
      recipientEmail,
      messageId: data.id,
      detailAr: `تم حفظ الرد داخل المنصة وإرسال نسخة بالبريد الإلكتروني بنجاح إلى ${recipientEmail}.`,
    };
  } catch (err: unknown) {
    const reason = err instanceof Error && err.name === 'AbortError' ? 'انتهت مهلة الاتصال بخدمة البريد' : 'تعذّر الاتصال بخدمة البريد';
    return {
      status: 'failed',
      provider: 'resend',
      recipientEmail,
      detailAr: `تم حفظ الرد داخل المنصة، لكن تعذّر إرسال البريد الإلكتروني (${reason}).`,
    };
  } finally {
    clearTimeout(timer);
  }
}
