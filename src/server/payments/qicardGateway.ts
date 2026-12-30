import {
  normalizeQiCardStatus,
  validateQiCardBaseUrl,
  verifyHmacSha256Signature,
  verifyQiCardRsaSignature,
  type PaymentStatus,
} from '../../utils/subscriptionLogic.ts';

export interface QiCardGatewayStatus {
  configured: boolean;
  webhookVerificationConfigured: boolean;
  providerName: string;
  apiHost: string | null;
  currency: 'IQD' | 'USD';
  missingEnvKeys: string[];
  docsUrl: string;
  webhookPath: string;
}

interface QiCardServerConfig {
  baseUrl: string;
  host: string;
  terminalId: string;
  authHeader: string;
  currency: 'IQD' | 'USD';
}

function getCurrency(): 'IQD' | 'USD' {
  return process.env.QICARD_CURRENCY?.trim().toUpperCase() === 'USD' ? 'USD' : 'IQD';
}

export function getQiCardGatewayStatus(): QiCardGatewayStatus {
  const missingEnvKeys: string[] = [];

  const baseCheck = validateQiCardBaseUrl(process.env.QICARD_API_BASE_URL);
  if (!baseCheck.valid) {
    missingEnvKeys.push('QICARD_API_BASE_URL');
  }

  const terminalId = process.env.QICARD_TERMINAL_ID?.trim() || '';
  if (!terminalId) {
    missingEnvKeys.push('QICARD_TERMINAL_ID');
  }

  const apiKey = process.env.QICARD_API_KEY?.trim() || '';
  const username = process.env.QICARD_USERNAME?.trim() || '';
  const password = process.env.QICARD_PASSWORD?.trim() || '';
  const hasAuth = Boolean(apiKey || (username && password));
  if (!hasAuth) {
    missingEnvKeys.push('QICARD_API_KEY (أو QICARD_USERNAME و QICARD_PASSWORD)');
  }

  const hasWebhookKey = Boolean(
    process.env.QICARD_WEBHOOK_PUBLIC_KEY?.trim() || process.env.QICARD_WEBHOOK_SECRET?.trim()
  );
  if (!hasWebhookKey) {
    missingEnvKeys.push('QICARD_WEBHOOK_PUBLIC_KEY');
  }

  const configured = Boolean(baseCheck.valid && terminalId && hasAuth);

  return {
    configured,
    webhookVerificationConfigured: hasWebhookKey,
    providerName: 'Qi Card Payment Gateway',
    apiHost: baseCheck.valid ? baseCheck.host ?? null : null,
    currency: getCurrency(),
    missingEnvKeys,
    docsUrl: 'https://developers-gate.qi.iq/',
    webhookPath: '/api/payments/qicard/webhook',
  };
}

function getQiCardConfig(): QiCardServerConfig | null {
  const baseCheck = validateQiCardBaseUrl(process.env.QICARD_API_BASE_URL);
  const terminalId = process.env.QICARD_TERMINAL_ID?.trim() || '';
  const apiKey = process.env.QICARD_API_KEY?.trim() || '';
  const username = process.env.QICARD_USERNAME?.trim() || '';
  const password = process.env.QICARD_PASSWORD?.trim() || '';

  if (!baseCheck.valid || !baseCheck.normalizedUrl || !baseCheck.host || !terminalId) {
    return null;
  }

  let authHeader = '';
  if (apiKey) {
    authHeader = apiKey.startsWith('Bearer ') || apiKey.startsWith('Basic ') ? apiKey : `Bearer ${apiKey}`;
  } else if (username && password) {
    const encoded = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    authHeader = `Basic ${encoded}`;
  } else {
    return null;
  }

  return {
    baseUrl: baseCheck.normalizedUrl,
    host: baseCheck.host,
    terminalId,
    authHeader,
    currency: getCurrency(),
  };
}

export interface CreateQiCardPaymentInput {
  referenceId: string;
  amount: number;
  currency: 'IQD' | 'USD';
  description: string;
  finishPaymentUrl: string;
  notificationUrl: string;
  customerName: string;
  customerEmail: string;
}

export interface CreateQiCardPaymentResult {
  ok: true;
  gatewayPaymentId: string;
  checkoutUrl: string;
  rawStatus: string;
}

export interface QiCardGatewayFailure {
  ok: false;
  errorAr: string;
  httpStatus?: number;
}

/**
 * Initiates an official Qi Card Hosted Checkout session via server-to-server REST API.
 * NEVER handles or collects any card number, PIN, CVV, or OTP on Dabberha AI servers.
 */
export async function createQiCardHostedPayment(
  input: CreateQiCardPaymentInput
): Promise<CreateQiCardPaymentResult | QiCardGatewayFailure> {
  const config = getQiCardConfig();
  if (!config) {
    return {
      ok: false,
      errorAr:
        'بوابة الدفع الرسمية Qi Card غير مكتملة الإعداد على الخادم. يرجى إضافة بيانات التاجر الرسمية في إعدادات الخادم أولاً.',
      httpStatus: 503,
    };
  }

  const endpoint = `${config.baseUrl}/api/v1/payment`;
  const payload = {
    requestId: input.referenceId,
    amount: input.amount,
    currency: input.currency,
    locale: 'ar',
    description: input.description,
    finishPaymentUrl: input.finishPaymentUrl,
    notificationUrl: input.notificationUrl,
    customerInfo: {
      name: input.customerName.slice(0, 80),
      email: input.customerEmail.slice(0, 120),
    },
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Terminal-Id': config.terminalId,
        Authorization: config.authHeader,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !data) {
      const gatewayMsg =
        (typeof data?.message === 'string' && data.message) ||
        (typeof data?.error === 'string' && data.error) ||
        `HTTP ${response.status}`;
      console.error('QiCard create payment failed:', response.status, gatewayMsg);
      return {
        ok: false,
        errorAr: 'تعذّر إنشاء جلسة الدفع لدى بوابة Qi Card. تأكد من صحة بيانات التاجر وحاول مجدداً.',
        httpStatus: 502,
      };
    }

    const checkoutUrl = String(data.formUrl || data.paymentUrl || data.checkoutUrl || '').trim();
    const gatewayPaymentId = String(data.paymentId || data.id || input.referenceId).trim();
    const rawStatus = String(data.status || 'PENDING').trim();

    if (!checkoutUrl || !checkoutUrl.startsWith('https://')) {
      console.error('QiCard response missing valid HTTPS checkoutUrl');
      return {
        ok: false,
        errorAr: 'استجابة بوابة Qi Card لم تتضمن رابط صفحة دفع رسمية صالحة.',
        httpStatus: 502,
      };
    }

    return {
      ok: true,
      gatewayPaymentId,
      checkoutUrl,
      rawStatus,
    };
  } catch (err) {
    console.error('QiCard network/timeout error:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      errorAr: 'تعذّر الاتصال ببوابة Qi Card حالياً. يرجى المحاولة بعد قليل.',
      httpStatus: 502,
    };
  }
}

export interface QiCardStatusCheckResult {
  ok: true;
  status: PaymentStatus;
  rawStatus: string;
  gatewayPaymentId: string | null;
  paidAmount: number | null;
  paidCurrency: string | null;
  failureReason: string | null;
}

/**
 * Verifies payment status directly from Qi Card's server API (NEVER trusting client browser parameters).
 */
export async function fetchQiCardPaymentStatus(params: {
  gatewayPaymentId?: string | null;
  referenceId: string;
}): Promise<QiCardStatusCheckResult | QiCardGatewayFailure> {
  const config = getQiCardConfig();
  if (!config) {
    return {
      ok: false,
      errorAr: 'بوابة Qi Card غير مهيأة على الخادم بعد.',
      httpStatus: 503,
    };
  }

  const lookupId = params.gatewayPaymentId?.trim() || params.referenceId;
  const endpoint = `${config.baseUrl}/api/v1/payment/${encodeURIComponent(lookupId)}/status`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Terminal-Id': config.terminalId,
        Authorization: config.authHeader,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !data) {
      return {
        ok: false,
        errorAr: 'تعذّر التحقق من حالة الدفع لدى بوابة Qi Card حالياً.',
        httpStatus: 502,
      };
    }

    const rawStatus = String(data.status || data.paymentStatus || 'PENDING').trim();
    const status = normalizeQiCardStatus(rawStatus);
    const amountRaw = Number(data.amount);
    const paidAmount = Number.isFinite(amountRaw) ? amountRaw : null;
    const paidCurrency = typeof data.currency === 'string' ? data.currency.trim().toUpperCase() : null;
    const failureReason =
      typeof data.failureReason === 'string'
        ? data.failureReason
        : typeof data.reason === 'string'
        ? data.reason
        : typeof data.message === 'string' && status !== 'paid'
        ? data.message
        : null;

    return {
      ok: true,
      status,
      rawStatus,
      gatewayPaymentId: typeof data.paymentId === 'string' ? data.paymentId : params.gatewayPaymentId ?? null,
      paidAmount,
      paidCurrency,
      failureReason,
    };
  } catch (err) {
    console.error('QiCard verify payment error:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      errorAr: 'فشل الاتصال بخادم التحقق في Qi Card.',
      httpStatus: 502,
    };
  }
}

/**
 * Verifies cryptographic signature on incoming Qi Card webhook notifications.
 * Strictly fails closed if signature header or verification key is absent.
 */
export function verifyQiCardIncomingWebhook(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined
): { valid: boolean; reason?: string } {
  if (!rawBody || rawBody.length === 0) {
    return { valid: false, reason: 'missing_raw_body' };
  }
  const signature = signatureHeader?.trim() || '';
  if (!signature) {
    return { valid: false, reason: 'missing_signature_header' };
  }

  const publicKeyPem = process.env.QICARD_WEBHOOK_PUBLIC_KEY?.trim() || '';
  if (publicKeyPem) {
    const ok = verifyQiCardRsaSignature(rawBody, signature, publicKeyPem);
    return ok ? { valid: true } : { valid: false, reason: 'invalid_rsa_signature' };
  }

  const hmacSecret = process.env.QICARD_WEBHOOK_SECRET?.trim() || '';
  if (hmacSecret) {
    const ok = verifyHmacSha256Signature(rawBody, signature, hmacSecret);
    return ok ? { valid: true } : { valid: false, reason: 'invalid_hmac_signature' };
  }

  return { valid: false, reason: 'webhook_verification_key_not_configured' };
}
