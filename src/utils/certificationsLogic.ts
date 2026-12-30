/**
 * Pure core logic for DABERHA AI International Certifications System.
 * Zero DB/DOM side effects — fully unit-tested via node:test.
 *
 * Security & Integrity Guarantees:
 * - Automatic expiry enforcement: never reports a certificate as 'valid' past its expiryDate.
 * - Strict PDF validation: magic bytes (%PDF-), EOF marker, MIME type, and 10 MB size limit.
 * - Exact byte-for-byte preservation with SHA-256 checksum (never alters QR, signature, or cert number).
 * - Safe HTTPS-only verification URL validation (blocks javascript:, data:, private hosts).
 * - Path traversal confinement and safe Content-Disposition filename builder.
 */

import crypto from 'crypto';
import path from 'path';

export type StoredCertificateStatus = 'valid' | 'expired' | 'revoked';
export type EffectiveCertificateStatus = 'valid' | 'expired' | 'revoked';

export const MAX_CERTIFICATE_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MIN_CERTIFICATE_PDF_BYTES = 100;

export const SEEDED_RAIUC_ASSET_RELATIVE_PATH =
  'RAIUC_Certificate_-_RAIUC-2026-693Z6X4E1U_b053984b.pdf';

export const SEEDED_RAIUC_CERTIFICATE = {
  slug: 'raiuc-2026-693z6x4e1u',
  organizationName: 'DABERHA AI',
  departmentName: 'AI and Automation Department',
  certificateName: 'Responsible AI Use Certificate',
  certificateNameAr: 'شهادة الاستخدام المسؤول للذكاء الاصطناعي',
  issuingOrganization: 'Responsible AI Use Campaign (RAIUC)',
  issuingOrgKey: 'raiuc',
  certificateNumber: 'RAIUC-2026-693Z6X4E1U',
  issueDate: '2026-12-18',
  expiryDate: '2027-12-18',
  status: 'valid' as StoredCertificateStatus,
  verificationUrl: 'https://www.raiuc.org/certificate/RAIUC-2026-693Z6X4E1U',
  descriptionAr:
    'شهادة التزام صادرة عن حملة الاستخدام المسؤول للذكاء الاصطناعي (RAIUC) توثّق التزام قسم الذكاء الاصطناعي والأتمتة في DABERHA AI بالالتزامات العشرة للذكاء الاصطناعي المسؤول وإعلانه الرسمي استخدام الذكاء الاصطناعي بطريقة آمنة وعادلة وشفافة وقابلة للمساءلة.',
  descriptionEn:
    'A Certificate of Commitment issued by the Responsible AI Use Campaign (RAIUC) documenting that DABERHA AI (AI and Automation Department) has committed to all 10 Responsible AI Commitments and declared its intention to use artificial intelligence in a safe, fair, transparent, and accountable way.',
  disclaimerAr:
    'إيضاح الشفافية: توثّق شهادة RAIUC إعلان التزام المؤسسة بالالتزامات العشرة للذكاء الاصطناعي المسؤول؛ وهي ليست شهادة ISO، وليست تدقيقاً مستقلاً أو اعتماداً حكومياً أو تزكية لمنتج.',
  disclaimerEn:
    'Transparency Notice: RAIUC certification records an organisation’s declaration of commitment to the 10 Responsible AI Commitments. It is not an ISO certification, independent audit, statutory approval, or product endorsement.',
  pdfOriginalFilename: 'RAIUC_Certificate_-_RAIUC-2026-693Z6X4E1U.pdf',
} as const;

/**
 * Validates strict YYYY-MM-DD calendar date format.
 */
export function isValidIsoDateString(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Computes effective certificate validity status honestly.
 * CRITICAL RULE: A certificate is NEVER returned as 'valid' after its expiryDate passes,
 * even if the database stored status is still 'valid'.
 */
export function computeEffectiveCertificateStatus(input: {
  storedStatus: string;
  expiryDate: string | null | undefined;
  now?: Date;
}): {
  effectiveStatus: EffectiveCertificateStatus;
  isExpired: boolean;
  daysRemaining: number | null;
} {
  const now = input.now ?? new Date();
  const normalizedStored = (input.storedStatus || 'valid').trim().toLowerCase();

  let daysRemaining: number | null = null;
  let isPastExpiry = false;

  if (isValidIsoDateString(input.expiryDate)) {
    const [y, m, d] = input.expiryDate!.trim().split('-').map(Number);
    // Valid through the end of the expiry calendar day (23:59:59.999 UTC)
    const expiryEndUtc = Date.UTC(y, m - 1, d, 23, 59, 59, 999);
    const diffMs = expiryEndUtc - now.getTime();
    daysRemaining = Math.floor(diffMs / 86_400_000);
    isPastExpiry = diffMs < 0;
  }

  if (normalizedStored === 'revoked') {
    return { effectiveStatus: 'revoked', isExpired: isPastExpiry, daysRemaining };
  }

  if (normalizedStored === 'expired' || isPastExpiry) {
    return { effectiveStatus: 'expired', isExpired: true, daysRemaining };
  }

  return { effectiveStatus: 'valid', isExpired: false, daysRemaining };
}

export interface PdfValidationResult {
  valid: boolean;
  errorAr?: string;
  errorEn?: string;
  sizeBytes?: number;
  sha256?: string;
}

/**
 * Strictly validates an uploaded PDF buffer without modifying a single byte.
 * Checks MIME type, filename extension, size limits, %PDF- magic header, and %%EOF trailer.
 */
export function validateUploadedPdfBuffer(input: {
  buffer: Buffer;
  filename: string;
  mimeType?: string | null;
}): PdfValidationResult {
  const { buffer, filename, mimeType } = input;

  if (!filename || !filename.trim().toLowerCase().endsWith('.pdf')) {
    return {
      valid: false,
      errorAr: 'يجب أن يكون الملف المرفوع بصيغة PDF فقط (.pdf).',
      errorEn: 'Uploaded file must have a .pdf extension.',
    };
  }

  if (mimeType && mimeType.trim() !== '') {
    const normalizedMime = mimeType.trim().toLowerCase().split(';')[0];
    if (normalizedMime !== 'application/pdf' && normalizedMime !== 'application/x-pdf') {
      return {
        valid: false,
        errorAr: 'نوع الملف غير مسموح؛ يُقبل فقط application/pdf.',
        errorEn: 'Invalid MIME type; only application/pdf is allowed.',
      };
    }
  }

  if (!Buffer.isBuffer(buffer) || buffer.length < MIN_CERTIFICATE_PDF_BYTES) {
    return {
      valid: false,
      errorAr: 'ملف PDF فارغ أو تالف (الحجم أقل من الحد الأدنى الصالح).',
      errorEn: 'PDF file is empty or corrupted.',
    };
  }

  if (buffer.length > MAX_CERTIFICATE_PDF_BYTES) {
    return {
      valid: false,
      errorAr: 'حجم ملف PDF يتجاوز الحد الأقصى المسموح به (10 ميجابايت).',
      errorEn: 'PDF file exceeds the 10 MB maximum size limit.',
    };
  }

  // Magic header check: PDF spec requires "%PDF-1." or "%PDF-2." near start of file
  const headerAscii = buffer.subarray(0, 16).toString('ascii');
  if (!/%PDF-[12]\.\d/.test(headerAscii)) {
    return {
      valid: false,
      errorAr: 'محتوى الملف لا يطابق ترويسة PDF أصلية صالحة (%PDF-).',
      errorEn: 'File signature does not match a valid PDF header (%PDF-).',
    };
  }

  // Check tail for %%EOF marker (last 2048 bytes per PDF specification allowance)
  const tailStart = Math.max(0, buffer.length - 2048);
  const tailAscii = buffer.subarray(tailStart).toString('latin1');
  if (!tailAscii.includes('%%EOF')) {
    return {
      valid: false,
      errorAr: 'ملف PDF غير مكتمل أو يفتقر إلى علامة نهاية الملف القياسية (%%EOF).',
      errorEn: 'PDF file appears truncated or missing %%EOF trailer.',
    };
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    valid: true,
    sizeBytes: buffer.length,
    sha256,
  };
}

/**
 * Validates external verification URLs strictly (HTTPS only, no private/loopback/script schemes).
 */
export function validateVerificationUrl(urlRaw: string | null | undefined): {
  valid: boolean;
  normalizedUrl: string | null;
  errorAr?: string;
} {
  if (!urlRaw || !urlRaw.trim()) {
    return { valid: true, normalizedUrl: null };
  }
  const trimmed = urlRaw.trim();
  if (trimmed.length > 500) {
    return { valid: false, normalizedUrl: null, errorAr: 'رابط التحقق طويل جداً.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: null,
        errorAr: 'يجب أن يبدأ رابط التحقق الرسمي ببروتوكول https:// الآمن فقط.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      !host.includes('.')
    ) {
      return {
        valid: false,
        normalizedUrl: null,
        errorAr: 'نطاق رابط التحقق غير صالح للاستخدام العام.',
      };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, normalizedUrl: null, errorAr: 'صيغة رابط التحقق الرسمي غير صالحة.' };
  }
}

/**
 * Produces a strictly safe ASCII filename for Content-Disposition headers.
 */
export function buildSafePdfDownloadFilename(
  preferredName: string | null | undefined,
  certificateNumber: string
): string {
  const baseSource =
    (preferredName && preferredName.trim()) || `DABERHA_AI_${certificateNumber}.pdf`;
  const baseName = path.basename(baseSource);
  const cleaned = baseName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-_.]+/, '');
  const withExt = cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned || 'certificate'}.pdf`;
  return withExt.slice(0, 120);
}

/**
 * Strictly confines a relative bundled asset path inside a known base directory.
 * Prevents path traversal attacks (../, absolute paths, null bytes).
 */
export function resolveSafeCertificatePath(
  baseDir: string,
  relativeFilename: string
): string | null {
  if (!relativeFilename || relativeFilename.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, relativeFilename);
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return candidate;
}

/**
 * Generates a clean URL-safe slug for new certifications.
 */
export function buildCertificateSlug(certificateNumber: string, certificateName: string): string {
  const raw = `${certificateNumber || certificateName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return raw || `cert-${Date.now().toString(36)}`;
}
