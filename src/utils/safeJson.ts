/**
 * Pure utilities for safely parsing JSON responses and preventing raw
 * `Unexpected token '<', "<!doctype "... is not valid JSON` crashes
 * across both browser and server code.
 */

export interface SafeJsonStringSuccess<T> {
  ok: true;
  data: T;
  isHtml: false;
  errorAr: null;
}

export interface SafeJsonStringFailure {
  ok: false;
  data: null;
  isHtml: boolean;
  errorAr: string;
}

export type SafeJsonStringResult<T> = SafeJsonStringSuccess<T> | SafeJsonStringFailure;

export interface SafeJsonResponseResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  isHtml: boolean;
  errorAr: string | null;
}

/**
 * Detects whether a response payload is HTML (e.g. SPA index.html fallback,
 * reverse-proxy 502/503 page, or server restart interstitial) rather than JSON.
 */
export function isLikelyHtmlPayload(rawText: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const trimmed = rawText.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body')
  );
}

/**
 * Checks whether a Response has an SSE event-stream Content-Type.
 */
export function isEventStreamResponse(res: Pick<Response, 'headers'>): boolean {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('text/event-stream');
}

/**
 * Translates an HTML or non-JSON API response into a clear Arabic user-facing message.
 */
export function buildNonJsonErrorMessage(status: number, isHtml: boolean, fallbackAr?: string): string {
  if (isHtml) {
    if (status === 404) {
      return 'تعذّر الوصول إلى نقطة الخدمة المطلوبة (استجاب الخادم بصفحة HTML بدلاً من JSON). يرجى تحديث الصفحة والمحاولة مجدداً.';
    }
    if (status === 502 || status === 503 || status === 504) {
      return 'الخادم قيد إعادة التشغيل أو مشغول مؤقتاً. انتظر بضع ثوانٍ ثم أعد المحاولة.';
    }
    if (status === 401 || status === 403) {
      return 'انتهت جلسة الاتصال أو تعذّر التحقق من الصلاحية. يرجى تحديث الصفحة والمحاولة مجدداً.';
    }
    return 'أعاد الخادم صفحة ويب (HTML) بدلاً من بيانات JSON. يرجى تحديث الصفحة أو إعادة المحاولة بعد لحظات.';
  }

  if (status >= 500) {
    return fallbackAr || 'حدث خلل مؤقت في استجابة الخادم. يرجى المحاولة مرة أخرى بعد قليل.';
  }
  return fallbackAr || 'استجاب الخادم ببيانات غير مكتملة أو غير صالحة. يرجى إعادة المحاولة.';
}

/**
 * Safely parses a raw string as JSON without throwing `SyntaxError`.
 */
export function parseJsonStringSafe<T = Record<string, unknown>>(
  rawText: string,
  contentType?: string | null,
  status = 200,
  fallbackErrorAr?: string
): SafeJsonStringResult<T> {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const isHtml = isLikelyHtmlPayload(cleaned, contentType);

  if (isHtml) {
    return {
      ok: false,
      data: null,
      isHtml: true,
      errorAr: buildNonJsonErrorMessage(status, true, fallbackErrorAr),
    };
  }

  if (!cleaned) {
    return {
      ok: false,
      data: null,
      isHtml: false,
      errorAr: buildNonJsonErrorMessage(status, false, fallbackErrorAr),
    };
  }

  try {
    const parsed = JSON.parse(cleaned) as T;
    return {
      ok: true,
      data: parsed,
      isHtml: false,
      errorAr: null,
    };
  } catch {
    return {
      ok: false,
      data: null,
      isHtml: false,
      errorAr: buildNonJsonErrorMessage(status, false, fallbackErrorAr),
    };
  }
}

/**
 * Strips optional Markdown ```json ... ``` fences from LLM structured output and parses JSON safely.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function extractJsonFromModelText<T = any>(rawText: string): T {
  let cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const fenceMatch = cleaned.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  const startCandidates = [firstBrace, firstBracket].filter((idx) => idx >= 0);
  if (startCandidates.length > 0) {
    const startIdx = Math.min(...startCandidates);
    const isArray = cleaned[startIdx] === '[';
    const endIdx = cleaned.lastIndexOf(isArray ? ']' : '}');
    if (endIdx > startIdx) {
      cleaned = cleaned.slice(startIdx, endIdx + 1);
    }
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error('أعاد النموذج استجابة غير منسقة بشكل صالح. يرجى إعادة المحاولة مرة أخرى.');
  }
}

/**
 * Reads a Fetch Response body once as text and parses JSON safely.
 * Never throws raw `Unexpected token '<', "<!doctype "... is not valid JSON`.
 */
export async function parseJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackErrorAr?: string
): Promise<SafeJsonResponseResult<T>> {
  const contentType = res.headers.get('content-type');
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      isHtml: false,
      errorAr: fallbackErrorAr || 'تعذّر قراءة استجابة الخادم. يرجى إعادة المحاولة.',
    };
  }

  const parsed = parseJsonStringSafe<T>(rawText, contentType, res.status, fallbackErrorAr);
  if (!parsed.ok) {
    return {
      ok: false,
      status: res.status,
      data: null,
      isHtml: parsed.isHtml,
      errorAr: parsed.errorAr,
    };
  }

  if (!res.ok) {
    const maybeObj = parsed.data as Record<string, unknown> | null;
    const serverError =
      maybeObj && typeof maybeObj.error === 'string' && maybeObj.error.trim()
        ? maybeObj.error.trim()
        : fallbackErrorAr || `تعذّر إتمام الطلب (رمز الحالة ${res.status}).`;
    return {
      ok: false,
      status: res.status,
      data: parsed.data,
      isHtml: false,
      errorAr: serverError,
    };
  }

  return {
    ok: true,
    status: res.status,
    data: parsed.data,
    isHtml: false,
    errorAr: null,
  };
}

/**
 * Convenience helper for endpoints that must return a valid OK JSON object.
 * Throws an Error with a clean Arabic message on HTTP failure or HTML/non-JSON body.
 */
export async function requireJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackErrorAr = 'تعذّر إتمام الطلب حالياً.'
): Promise<T> {
  const result = await parseJsonResponse<T>(res, fallbackErrorAr);
  if (!result.ok || result.data === null) {
    throw new Error(result.errorAr || fallbackErrorAr);
  }
  return result.data;
}
