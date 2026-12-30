/**
 * DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B) — Pure Decoupled Logic
 *
 * Covers:
 * - Official NVIDIA NIM OpenAI-compatible endpoint & immutable model identifier
 * - Independent HTTP & network error classification (401, 402, 403, 404, 429, 500/502/503, Timeout, Network, Abort)
 * - Strict secret redaction so API keys NEVER leak in messages or logs
 * - Pre-flight quota, key validity, model availability & cost/billing guard (never claims unlimited free usage)
 * - Generation parameter validation (Temperature, Top P, Max Tokens)
 * - Streaming internal-thinking suppression (<think>...</think> & reasoning_content hidden from user)
 */

export const NVIDIA_API_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const NVIDIA_NEMOTRON_ULTRA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
export const DABERHA_ULTRA_ENGINE_ID = 'daberha-ultra' as const;
export const DABERHA_ULTRA_ENGINE_NAME = 'DABERHA ULTRA';
export const DABERHA_ULTRA_DESCRIPTION_AR =
  'محرك الذكاء الاصطناعي المتقدم المدعوم بنموذج NVIDIA Nemotron 3 Ultra 550B.';

export type NvidiaErrorCode =
  | 'NVIDIA_NOT_CONFIGURED'
  | 'NVIDIA_AUTH_INVALID'
  | 'NVIDIA_BILLING_REQUIRED'
  | 'NVIDIA_PERMISSION_DENIED'
  | 'NVIDIA_MODEL_NOT_FOUND'
  | 'NVIDIA_QUOTA_EXCEEDED'
  | 'NVIDIA_SERVER_ERROR'
  | 'NVIDIA_TIMEOUT'
  | 'NVIDIA_NETWORK_ERROR'
  | 'NVIDIA_CLIENT_ABORTED'
  | 'NVIDIA_BAD_REQUEST'
  | 'NVIDIA_DUPLICATE_REQUEST'
  | 'NVIDIA_UNKNOWN_ERROR';

export type NvidiaQuotaPolicyState =
  | 'unconfigured'
  | 'ready_limited_quota'
  | 'quota_exhausted'
  | 'billing_required'
  | 'auth_error'
  | 'model_unavailable'
  | 'degraded';

export interface NvidiaClassifiedError {
  statusCode: number;
  code: NvidiaErrorCode;
  userMessageAr: string;
  retryable: boolean;
  maxRetries: number;
  triggersCooldownMs: number;
  marksQuotaExhausted: boolean;
  marksBillingRequired: boolean;
  marksAuthInvalid: boolean;
  marksModelUnavailable: boolean;
}

export interface NvidiaGenerationParams {
  temperature: number;
  topP: number;
  maxTokens: number;
}

export interface NvidiaPreflightInput {
  configured: boolean;
  keyValid: boolean;
  modelAvailable: boolean;
  billingRequired: boolean;
  quotaExhaustedUntilMs: number;
  remainingRequests: number | null;
  remainingTokens: number | null;
  adminDisabled?: boolean;
  nowMs?: number;
}

export interface NvidiaPreflightResult {
  allowed: boolean;
  statusCode: number;
  code: NvidiaErrorCode | 'OK';
  reasonAr: string | null;
  quotaState: NvidiaQuotaPolicyState;
}

/**
 * Strips any potential secret/token pattern before displaying or logging errors.
 */
export function sanitizeNvidiaErrorText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/nvapi-[A-Za-z0-9_-]{8,}/gi, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk|gsk|AIza)[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
    .slice(0, 320);
}

/**
 * Sanitizes Temperature, Top P, and Max Tokens into safe NVIDIA NIM bounds.
 */
export function sanitizeNvidiaGenerationParams(input?: {
  temperature?: number | null;
  topP?: number | null;
  maxTokens?: number | null;
}): NvidiaGenerationParams {
  const rawTemp = typeof input?.temperature === 'number' && Number.isFinite(input.temperature)
    ? input.temperature
    : 0.6;
  const rawTopP = typeof input?.topP === 'number' && Number.isFinite(input.topP)
    ? input.topP
    : 0.95;
  const rawMax = typeof input?.maxTokens === 'number' && Number.isFinite(input.maxTokens)
    ? Math.floor(input.maxTokens)
    : 4096;

  return {
    temperature: Math.min(1.5, Math.max(0, Number(rawTemp.toFixed(2)))),
    topP: Math.min(1, Math.max(0.05, Number(rawTopP.toFixed(2)))),
    maxTokens: Math.min(16384, Math.max(64, rawMax)),
  };
}

/**
 * Independently classifies every NVIDIA API / HTTP / Timeout / Network / Quota / Billing error
 * into safe, clear Arabic user messages without exposing keys or internal stack details.
 */
export function classifyNvidiaError(input: {
  statusCode?: number | null;
  code?: string | null;
  message?: string | null;
  abortedByUser?: boolean;
}): NvidiaClassifiedError {
  const status = typeof input.statusCode === 'number' ? input.statusCode : 0;
  const codeUpper = (input.code || '').toUpperCase();
  const msgLower = sanitizeNvidiaErrorText(input.message || '').toLowerCase();

  if (input.abortedByUser || status === 499 || codeUpper.includes('ABORT')) {
    return {
      statusCode: 499,
      code: 'NVIDIA_CLIENT_ABORTED',
      userMessageAr: 'تم إيقاف التوليد في محرك DABERHA ULTRA بناءً على طلبك.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 0,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  // Billing / Payment Required / Depleted trial credits — strictly stop & never auto-charge
  if (
    status === 402 ||
    msgLower.includes('payment required') ||
    msgLower.includes('insufficient credits') ||
    msgLower.includes('out of credits') ||
    msgLower.includes('billing') ||
    msgLower.includes('credit balance') ||
    msgLower.includes('purchase credits')
  ) {
    return {
      statusCode: 402,
      code: 'NVIDIA_BILLING_REQUIRED',
      userMessageAr:
        'انتهت الحصة المتاحة لمحرك DABERHA ULTRA أو يتطلب الحساب تفعيل رصيد مدفوع. تم إيقاف الطلب تلقائياً ولن يتم خصم أي رسوم أو التحويل لنموذج مدفوع.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 15 * 60_000,
      marksQuotaExhausted: true,
      marksBillingRequired: true,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  // 401 Unauthorized — Invalid API key
  if (
    status === 401 ||
    codeUpper.includes('AUTH') ||
    msgLower.includes('unauthorized') ||
    msgLower.includes('invalid api key') ||
    msgLower.includes('authentication failed')
  ) {
    return {
      statusCode: 401,
      code: 'NVIDIA_AUTH_INVALID',
      userMessageAr:
        'مفتاح الاتصال بمحرك DABERHA ULTRA غير صالح أو منتهي الصلاحية. يرجى مراجعة إعدادات المفاتيح في لوحة الإدارة.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 10 * 60_000,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: true,
      marksModelUnavailable: false,
    };
  }

  // 403 Forbidden — Insufficient permissions
  if (
    status === 403 ||
    codeUpper.includes('PERMISSION') ||
    msgLower.includes('forbidden') ||
    msgLower.includes('access denied') ||
    msgLower.includes('not authorized')
  ) {
    return {
      statusCode: 403,
      code: 'NVIDIA_PERMISSION_DENIED',
      userMessageAr:
        'صلاحيات الحساب الحالية غير كافية لتشغيل نموذج DABERHA ULTRA. تم إيقاف الطلب دون أي تكلفة.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 10 * 60_000,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: true,
    };
  }

  // 404 Not Found — Model or endpoint unavailable
  if (
    status === 404 ||
    codeUpper.includes('NOT_FOUND') ||
    msgLower.includes('model not found') ||
    msgLower.includes('does not exist') ||
    msgLower.includes('endpoint not found')
  ) {
    return {
      statusCode: 404,
      code: 'NVIDIA_MODEL_NOT_FOUND',
      userMessageAr:
        'نموذج NVIDIA Nemotron 3 Ultra 550B أو نقطة الاتصال غير متاحة حالياً من المزود. يمكنك المحاولة لاحقاً أو اختيار محرك آخر.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 5 * 60_000,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: true,
    };
  }

  // 429 Too Many Requests / Quota Exceeded — Stop request, never auto-switch to paid
  if (
    status === 429 ||
    codeUpper.includes('RATE_LIMIT') ||
    codeUpper.includes('QUOTA') ||
    msgLower.includes('rate limit') ||
    msgLower.includes('too many requests') ||
    msgLower.includes('quota exceeded') ||
    msgLower.includes('limit exceeded')
  ) {
    return {
      statusCode: 429,
      code: 'NVIDIA_QUOTA_EXCEEDED',
      userMessageAr:
        'تم تجاوز الحصة المتاحة أو حد الطلبات المسموح به لمحرك DABERHA ULTRA حالياً. تم إيقاف الطلب مؤقتاً ولن يتم خصم أي مبالغ — يمكنك المحاولة بعد قليل أو استخدام محرك آخر.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 90_000,
      marksQuotaExhausted: true,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  // Timeout (504 or Abort/Timeout error)
  if (
    status === 504 ||
    codeUpper.includes('TIMEOUT') ||
    codeUpper === 'ETIMEDOUT' ||
    msgLower.includes('timeout') ||
    msgLower.includes('timed out')
  ) {
    return {
      statusCode: 504,
      code: 'NVIDIA_TIMEOUT',
      userMessageAr:
        'انتهت مهلة الانتظار أثناء الاتصال بمحرك DABERHA ULTRA. يرجى الضغط على «إعادة المحاولة» أو تقصير الطلب.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 20_000,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  // Network Error (DNS / socket / connection reset / fetch failed)
  if (
    codeUpper.includes('NETWORK') ||
    codeUpper === 'ECONNREFUSED' ||
    codeUpper === 'ENOTFOUND' ||
    codeUpper === 'ECONNRESET' ||
    msgLower.includes('fetch failed') ||
    msgLower.includes('network error') ||
    msgLower.includes('socket hang up') ||
    msgLower.includes('connection error') ||
    msgLower.includes('econnreset') ||
    msgLower.includes('enotfound')
  ) {
    return {
      statusCode: 503,
      code: 'NVIDIA_NETWORK_ERROR',
      userMessageAr:
        'انقطع الاتصال بالشبكة أثناء التواصل مع محرك DABERHA ULTRA. يرجى التحقق من الاتصال ثم إعادة المحاولة.',
      retryable: true,
      maxRetries: 1,
      triggersCooldownMs: 15_000,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  // 500 / 502 / 503 Server Errors — bounded max 1 retry
  if (status === 500 || status === 502 || status === 503 || status >= 500) {
    return {
      statusCode: status || 503,
      code: 'NVIDIA_SERVER_ERROR',
      userMessageAr:
        'يواجه خادم NVIDIA عطلاً مؤقتاً حالياً (خطأ خادم). يرجى إعادة المحاولة بعد لحظات.',
      retryable: true,
      maxRetries: 1,
      triggersCooldownMs: 25_000,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  // 400 Bad Request
  if (status === 400) {
    return {
      statusCode: 400,
      code: 'NVIDIA_BAD_REQUEST',
      userMessageAr:
        'تعذّر قبول صيغة الطلب في محرك DABERHA ULTRA. يرجى تقليل طول الرسالة أو تعديل النص والمحاولة مجدداً.',
      retryable: false,
      maxRetries: 0,
      triggersCooldownMs: 0,
      marksQuotaExhausted: false,
      marksBillingRequired: false,
      marksAuthInvalid: false,
      marksModelUnavailable: false,
    };
  }

  return {
    statusCode: status || 503,
    code: 'NVIDIA_UNKNOWN_ERROR',
    userMessageAr: 'حدث خطأ غير متوقع أثناء تشغيل محرك DABERHA ULTRA. يرجى إعادة المحاولة لاحقاً.',
    retryable: false,
    maxRetries: 0,
    triggersCooldownMs: 15_000,
    marksQuotaExhausted: false,
    marksBillingRequired: false,
    marksAuthInvalid: false,
    marksModelUnavailable: false,
  };
}

/**
 * Mandatory pre-flight cost, quota, key & model availability verification BEFORE every NVIDIA request.
 * Never treats NVIDIA API as unlimited free; strictly stops if quota is exhausted or billing is required.
 */
export function evaluateNvidiaPreflight(input: NvidiaPreflightInput): NvidiaPreflightResult {
  const now = input.nowMs ?? Date.now();

  if (input.adminDisabled) {
    return {
      allowed: false,
      statusCode: 503,
      code: 'NVIDIA_PERMISSION_DENIED',
      reasonAr: 'محرك DABERHA ULTRA متوقف حالياً من إعدادات الإدارة.',
      quotaState: 'degraded',
    };
  }

  if (!input.configured) {
    return {
      allowed: false,
      statusCode: 503,
      code: 'NVIDIA_NOT_CONFIGURED',
      reasonAr:
        'مفتاح NVIDIA_API_KEY غير مضاف في أسرار الخادم (Secrets) حالياً. يرجى إضافته من الإدارة لتفعيل محرك DABERHA ULTRA.',
      quotaState: 'unconfigured',
    };
  }

  if (!input.keyValid) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'NVIDIA_AUTH_INVALID',
      reasonAr:
        'تعذّر التحقق من صلاحية مفتاح NVIDIA_API_KEY على الخادم. يرجى التأكد من المفتاح في Secrets.',
      quotaState: 'auth_error',
    };
  }

  if (input.billingRequired) {
    return {
      allowed: false,
      statusCode: 402,
      code: 'NVIDIA_BILLING_REQUIRED',
      reasonAr:
        'انتهى الرصيد التجريبي أو يتطلب محرك DABERHA ULTRA تفعيل الدفع. تم إيقاف الطلب تلقائياً ولن يتم خصم أي رسوم دون موافقة.',
      quotaState: 'billing_required',
    };
  }

  if (
    now < input.quotaExhaustedUntilMs ||
    (typeof input.remainingRequests === 'number' && input.remainingRequests <= 0) ||
    (typeof input.remainingTokens === 'number' && input.remainingTokens <= 0)
  ) {
    const waitSec = Math.max(1, Math.ceil((input.quotaExhaustedUntilMs - now) / 1000));
    return {
      allowed: false,
      statusCode: 429,
      code: 'NVIDIA_QUOTA_EXCEEDED',
      reasonAr:
        input.quotaExhaustedUntilMs > now
          ? `تم الوصول إلى حد الحصة المتاحة لمحرك DABERHA ULTRA حالياً (إعادة الفحص خلال ${waitSec} ثانية). تم إيقاف الطلب دون أي رسوم أو تحويل لنموذج مدفوع.`
          : 'انتهت الحصة المتاحة لمحرك DABERHA ULTRA حالياً. تم إيقاف الطلب ولن يتم التحويل لأي نموذج مدفوع.',
      quotaState: 'quota_exhausted',
    };
  }

  if (!input.modelAvailable) {
    return {
      allowed: false,
      statusCode: 404,
      code: 'NVIDIA_MODEL_NOT_FOUND',
      reasonAr: `النموذج ${NVIDIA_NEMOTRON_ULTRA_MODEL} غير متاح حالياً في حساب NVIDIA المرتبط.`,
      quotaState: 'model_unavailable',
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    code: 'OK',
    reasonAr: null,
    quotaState: 'ready_limited_quota',
  };
}

/**
 * Stateful streaming filter that hides internal <think>...</think> reasoning blocks
 * across arbitrary chunk boundaries so internal thoughts NEVER appear to the user.
 */
export function createThinkingStreamFilter() {
  let insideThink = false;
  let pending = '';

  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  function processChunk(rawDelta: string): { visibleText: string; isThinking: boolean } {
    if (!rawDelta) {
      return { visibleText: '', isThinking: insideThink };
    }

    let buffer = pending + rawDelta;
    pending = '';
    let visible = '';

    while (buffer.length > 0) {
      if (insideThink) {
        const closeIdx = buffer.indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          insideThink = false;
          buffer = buffer.slice(closeIdx + CLOSE_TAG.length);
          // Trim single leading newline immediately after </think>
          if (buffer.startsWith('\n')) buffer = buffer.slice(1);
          continue;
        }
        // Keep trailing suffix that could be a partial </think> tag
        const keepLen = Math.min(buffer.length, CLOSE_TAG.length - 1);
        pending = buffer.slice(buffer.length - keepLen);
        buffer = '';
      } else {
        const openIdx = buffer.indexOf(OPEN_TAG);
        if (openIdx !== -1) {
          visible += buffer.slice(0, openIdx);
          insideThink = true;
          buffer = buffer.slice(openIdx + OPEN_TAG.length);
          continue;
        }
        // Check if buffer ends with a partial prefix of <think>
        let partialMatchLen = 0;
        const maxCheck = Math.min(buffer.length, OPEN_TAG.length - 1);
        for (let len = maxCheck; len >= 1; len--) {
          if (OPEN_TAG.startsWith(buffer.slice(buffer.length - len))) {
            partialMatchLen = len;
            break;
          }
        }
        if (partialMatchLen > 0) {
          visible += buffer.slice(0, buffer.length - partialMatchLen);
          pending = buffer.slice(buffer.length - partialMatchLen);
        } else {
          visible += buffer;
        }
        buffer = '';
      }
    }

    return { visibleText: visible, isThinking: insideThink };
  }

  function flush(): string {
    if (insideThink) {
      pending = '';
      return '';
    }
    const rest = pending;
    pending = '';
    return rest;
  }

  return { processChunk, flush };
}

/**
 * Strips any <think>...</think> blocks from a complete non-streamed text response.
 */
export function stripThinkBlocksComplete(text: string): string {
  if (!text) return '';
  return text.replace(/<think>[\s\S]*?<\/think>\s*/gi, '').trim();
}
