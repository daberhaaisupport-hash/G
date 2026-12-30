export interface ToolCatalogItem {
  slug: string;
  nameAr: string;
  shortDescAr: string;
  category: 'chat' | 'creative' | 'technical' | 'education' | 'business';
  categoryAr: string;
  isMostUsed: boolean;
  isNew: boolean;
  isFeatured: boolean;
  keywords: string[];
  minTier: 'free' | 'advanced' | 'pro';
}

export interface HardwareDeviceSpec {
  id: string;
  category: string;
  brand: string;
  model: string;
  specsAr: string;
  commonIssuesAr: string[];
}

export interface QuotaCheckResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  used: number;
}

export interface ValidationResult {
  valid: boolean;
  errorAr?: string;
}

/**
 * Filter tools by Arabic/English search query and optional category.
 */
export function filterTools(
  tools: ToolCatalogItem[],
  query: string,
  category: string = 'all'
): ToolCatalogItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return tools.filter((tool) => {
    const matchesCategory = category === 'all' || tool.category === category;
    if (!matchesCategory) return false;
    if (!normalizedQuery) return true;
    return (
      tool.nameAr.toLowerCase().includes(normalizedQuery) ||
      tool.shortDescAr.toLowerCase().includes(normalizedQuery) ||
      tool.categoryAr.toLowerCase().includes(normalizedQuery) ||
      tool.slug.toLowerCase().includes(normalizedQuery) ||
      tool.keywords.some((kw) => kw.toLowerCase().includes(normalizedQuery))
    );
  });
}

/**
 * Search curated hardware device database by category and model/brand query.
 */
export function searchHardwareDevices(
  devices: HardwareDeviceSpec[],
  category: string,
  query: string
): HardwareDeviceSpec[] {
  const q = query.trim().toLowerCase();
  return devices.filter((device) => {
    const matchesCategory = !category || category === 'الكل' || device.category === category;
    if (!matchesCategory) return false;
    if (!q) return true;
    return (
      device.brand.toLowerCase().includes(q) ||
      device.model.toLowerCase().includes(q) ||
      device.specsAr.toLowerCase().includes(q) ||
      device.commonIssuesAr.some((issue) => issue.toLowerCase().includes(q))
    );
  });
}

/**
 * Evaluate whether a user still has daily request quota available.
 */
export function evaluateQuotaUsage(usedToday: number, dailyLimit: number): QuotaCheckResult {
  const safeLimit = Math.max(0, Math.floor(dailyLimit));
  const safeUsed = Math.max(0, Math.floor(usedToday));
  const remaining = Math.max(0, safeLimit - safeUsed);
  return {
    allowed: safeUsed < safeLimit,
    remaining,
    limit: safeLimit,
    used: safeUsed,
  };
}

/**
 * Validate user registration fields strictly.
 */
export function validateRegistrationInput(
  displayName: string,
  email: string,
  password: string
): ValidationResult {
  const trimmedName = displayName.trim();
  const trimmedEmail = email.trim().toLowerCase();

  if (trimmedName.length < 2 || trimmedName.length > 80) {
    return { valid: false, errorAr: 'يجب أن يكون الاسم بين حرفين و 80 حرفاً.' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(trimmedEmail)) {
    return { valid: false, errorAr: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }

  if (password.length < 8) {
    return { valid: false, errorAr: 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.' };
  }

  if (!/[A-Za-zأ-ي]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      errorAr: 'يجب أن تحتوي كلمة المرور على أحرف وأرقام معاً لحماية حسابك.',
    };
  }

  return { valid: true };
}

/**
 * Validate external URLs to block javascript:, data:, vbscript:, or malformed links.
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true; // optional empty avatar URL is allowed
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/markdown',
  'application/pdf',
  'application/json',
  'text/csv',
]);

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Validate uploaded file MIME type and size.
 */
export function validateUploadedFile(
  mimeType: string,
  sizeBytes: number
): ValidationResult {
  if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
    return {
      valid: false,
      errorAr: 'نوع الملف غير مدعوم. يُسمح بالصور (PNG/JPG/WEBP) والملفات النصية وPDF وJSON.',
    };
  }
  if (sizeBytes <= 0 || sizeBytes > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      errorAr: 'حجم الملف يتجاوز الحد المسموح به (5 ميجابايت كحد أقصى).',
    };
  }
  return { valid: true };
}

/**
 * Map programming stack/language to a safe download file extension.
 */
export function getFileExtensionForLanguage(language: string): string {
  const map: Record<string, string> = {
    HTML: 'html',
    CSS: 'css',
    JavaScript: 'js',
    TypeScript: 'ts',
    Python: 'py',
    Java: 'java',
    Kotlin: 'kt',
    PHP: 'php',
    SQL: 'sql',
    'Android (Kotlin)': 'kt',
    'Web (React/TS)': 'tsx',
  };
  return map[language] || 'txt';
}

/**
 * Pure sliding-window in-memory rate limiter for API security.
 * Automatically prunes expired keys and enforces a hard max-key bound to prevent memory leaks.
 */
export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private opsSincePrune = 0;

  constructor(maxRequests: number, windowMs: number, maxKeys = 5000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.maxKeys = Math.max(100, maxKeys);
  }

  get size(): number {
    return this.hits.size;
  }

  prune(now: number = Date.now()): number {
    const cutoff = now - this.windowMs;
    let removed = 0;
    for (const [k, list] of this.hits.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.hits.delete(k);
        removed += 1;
      } else if (fresh.length !== list.length) {
        this.hits.set(k, fresh);
      }
    }
    // Enforce upper bound if still above maxKeys (evict oldest inserted entries)
    if (this.hits.size > this.maxKeys) {
      const excess = this.hits.size - this.maxKeys;
      let evicted = 0;
      for (const k of this.hits.keys()) {
        this.hits.delete(k);
        removed += 1;
        evicted += 1;
        if (evicted >= excess) break;
      }
    }
    this.opsSincePrune = 0;
    return removed;
  }

  check(key: string, now: number = Date.now()): { allowed: boolean; retryAfterSec: number } {
    this.opsSincePrune += 1;
    if (this.opsSincePrune >= 256 || this.hits.size > this.maxKeys) {
      this.prune(now);
    }

    const cutoff = now - this.windowMs;
    const timestamps = (this.hits.get(key) || []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.hits.set(key, timestamps);
      return { allowed: false, retryAfterSec };
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);
    return { allowed: true, retryAfterSec: 0 };
  }
}

export interface ConversationListItem {
  id: number;
  title: string;
  dialect: string;
  isPinned?: boolean;
  updatedAt: string;
}

/**
 * Sorts pinned (important) conversations to the top, then by most recently updated,
 * and optionally filters to pinned-only conversations.
 */
export function sortAndFilterConversations<T extends ConversationListItem>(
  list: T[],
  filter: 'all' | 'pinned' = 'all'
): T[] {
  const filtered = filter === 'pinned' ? list.filter((c) => Boolean(c.isPinned)) : [...list];
  return filtered.sort((a, b) => {
    const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
    if (pinDiff !== 0) return pinDiff;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

