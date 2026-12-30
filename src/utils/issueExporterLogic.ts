/**
 * DABERHA AI – Complete Error & Issue Exporter (Pure Logic)
 *
 * Responsibilities:
 * 1. Strict secret & PII redaction -> replaces sensitive values with [REDACTED]
 * 2. Issue deduplication while preserving all log/source references
 * 3. Accurate separation of confirmed errors vs warnings, and dev vs production environments
 * 4. Complete UTF-8 TXT report generation (DABERHA_AI_COMPLETE_ISSUES_REPORT.txt)
 * 5. Safe report filename validation (blocks path traversal)
 */

export type IssueSeverity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Warning';

export type IssueStatus = 'Open' | 'In Progress' | 'Fixed' | 'Unverified';

export type IssueEnvironment = 'Development' | 'Production' | 'Shared/Codebase' | 'Unknown';

export type SourceScanStatus = 'completed' | 'partial' | 'failed' | 'inaccessible';

export interface ExportedIssue {
  serialNumber?: number;
  fingerprint?: string;
  title: string;
  category: string;
  severity: IssueSeverity;
  environment: IssueEnvironment;
  description: string;
  originalErrorMessage: string;
  file: string;
  line: number | null;
  reproductionSteps: string;
  cause: string;
  userImpact: string;
  isConfirmedError: boolean; // true = Confirmed Error, false = Warning / Observation
  previouslyFixed: boolean;
  status: IssueStatus;
  suggestedFix: string;
  sourceId: string;
  logReferences: string[];
}

export interface InspectedSourceRecord {
  id: string;
  nameAr: string;
  nameEn: string;
  category: string;
  status: SourceScanStatus;
  environment: IssueEnvironment;
  durationMs: number;
  itemsChecked: number;
  errorsFound: number;
  warningsFound: number;
  filesInspected: string[];
  note: string;
}

export interface InaccessibleSourceRecord {
  nameAr: string;
  nameEn: string;
  environment: IssueEnvironment;
  reason: string;
}

export interface IssueExportSummary {
  totalIssues: number;
  confirmedErrorsCount: number;
  warningsCount: number;
  unverifiedCount: number;
  fixedPreviouslyCount: number;
  bySeverity: Record<IssueSeverity, number>;
  byEnvironment: Record<IssueEnvironment, number>;
  sourcesTotal: number;
  sourcesCompleted: number;
  sourcesFailed: number;
  inaccessibleSourcesCount: number;
}

export interface CompleteIssueExportPayload {
  reportTitle: string;
  generatedAtIso: string;
  generatedAtLocal: string;
  projectVersion: string;
  androidVersion: string | null;
  windowsDesktopVersion: string | null;
  scanEnvironment: string;
  nodeVersion: string;
  summary: IssueExportSummary;
  issues: ExportedIssue[];
  unverifiedIssues: ExportedIssue[];
  inspectedSources: InspectedSourceRecord[];
  inaccessibleSources: InaccessibleSourceRecord[];
  inspectedFiles: string[];
}

export const LATEST_REPORT_FILENAME = 'DABERHA_AI_COMPLETE_ISSUES_REPORT.txt';
export const FINAL_FIX_REPORT_FILENAME = 'DABERHA_AI_FINAL_ERROR_FIX_REPORT.txt';
export const ARCHIVED_REPORT_FILENAME_REGEX =
  /^DABERHA_AI_COMPLETE_ISSUES_REPORT(?:_[0-9]{8}_[0-9]{6}_[a-f0-9]{6})?\.txt$/;

const SEVERITY_RANK: Record<IssueSeverity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
  Warning: 4,
};

/**
 * Validates that a requested report filename is strictly a canonical report name
 * or a valid server-generated archive filename (zero path traversal possibility).
 */
export function isSafeReportFileName(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes('\0')) {
    return false;
  }
  return name === FINAL_FIX_REPORT_FILENAME || ARCHIVED_REPORT_FILENAME_REGEX.test(name);
}

/**
 * Generates a collision-resistant archived TXT filename preserving all prior reports.
 */
export function buildArchivedReportFileName(now: Date, shortHex: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getUTCFullYear();
  const m = pad(now.getUTCMonth() + 1);
  const d = pad(now.getUTCDate());
  const hh = pad(now.getUTCHours());
  const mm = pad(now.getUTCMinutes());
  const ss = pad(now.getUTCSeconds());
  const safeHex = (shortHex || '000000').toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 6).padEnd(6, '0');
  return `DABERHA_AI_COMPLETE_ISSUES_REPORT_${y}${m}${d}_${hh}${mm}${ss}_${safeHex}.txt`;
}

/**
 * Strict Secret & PII Redactor.
 * Replaces API keys, passwords, OAuth client secrets, cookies, JWTs, bearer tokens,
 * private keys/certificates, database credentials, emails, and phone numbers with [REDACTED]
 * while preserving error codes, file paths, line numbers, and technical stack context.
 */
export function redactSensitiveText(input: string): string {
  if (!input || typeof input !== 'string') return '';

  let out = input;

  // 1. Private key / certificate PEM blocks
  out = out.replace(
    /-----BEGIN [A-Z0-9 ]*(?:PRIVATE KEY|RSA PRIVATE KEY|EC PRIVATE KEY|ENCRYPTED PRIVATE KEY|OPENSSH PRIVATE KEY|PGP PRIVATE KEY BLOCK)-----[\s\S]*?-----END [A-Z0-9 ]*-----/gi,
    '[REDACTED]'
  );

  // 2. Database connection strings with embedded credentials (postgres://user:pass@host)
  out = out.replace(
    /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/@]+:[^@\s/]+@/gi,
    '$1://[REDACTED]:[REDACTED]@'
  );

  // 3. Known provider API key formats
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bsk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]');
  out = out.replace(/\bgsk_[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]');
  out = out.replace(/\bnvapi-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]');
  out = out.replace(/\bre_[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]');
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, '[REDACTED]');
  out = out.replace(/\bGOCSPX-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]');
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]');

  // 4. JWT tokens (3 dot-separated base64url segments starting with eyJ)
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]');

  // 5. Authorization Bearer / Basic headers & Cookie / Set-Cookie headers
  out = out.replace(/\b(Authorization\s*:\s*(?:Bearer|Basic)\s+)[^\s;,"']+/gi, '$1[REDACTED]');
  out = out.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED]');
  out = out.replace(/\b((?:Set-)?Cookie\s*:\s*)[^\r\n]+/gi, '$1[REDACTED]');
  out = out.replace(
    /\b(daberha_session|__session|connect\.sid|session_id|session_token)\s*=\s*[^;\s,"']+/gi,
    '$1=[REDACTED]'
  );

  // 6. Key-value secrets in env/logs/JSON (apiKey, client_secret, password, access_token, refresh_token, etc.)
  out = out.replace(
    /((?:["']?)(?:api[_-]?key|secret[_-]?key|client[_-]?secret|oauth[_-]?secret|password|passwd|pwd|storePassword|keyPassword|private[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?secret|jwt[_-]?secret|cron[_-]?secret|webhook[_-]?secret|signing[_-]?key)(?:["']?)\s*[:=]\s*)(?:["'][^"'\r\n]{2,}["']|[^\s,;}"'\]]{4,})/gi,
    '$1[REDACTED]'
  );

  // 7. Query parameter tokens (?token=..., &api_key=..., &code=... long tokens)
  out = out.replace(
    /([?&](?:api_key|apikey|key|token|access_token|refresh_token|secret|password|session|auth)=)[^&\s"']+/gi,
    '$1[REDACTED]'
  );

  // 8. User PII: email addresses (preserve obvious non-PII npm scoped packages like @types/node)
  out = out.replace(
    /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,24}\b/g,
    '[REDACTED]'
  );

  // 9. Phone numbers (international +964 / +1 etc. or 10-15 digit subscriber numbers with separators)
  out = out.replace(/(?<!\w)(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3,4}\)?[\s.-]){2}\d{3,5}(?!\w)/g, '[REDACTED]');

  return out;
}

/**
 * Sanity check verifying no obvious unredacted secret patterns remain in the final report.
 */
export function containsUnredactedSecrets(text: string): boolean {
  const forbiddenPatterns = [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
    /\bAIza[0-9A-Za-z_-]{20,}\b/,
    /\bsk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{16,}\b/,
    /\bgsk_[0-9A-Za-z_-]{16,}\b/,
    /\bnvapi-[0-9A-Za-z_-]{16,}\b/,
    /\bGOCSPX-[0-9A-Za-z_-]{16,}\b/,
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
    /\bpostgres(?:ql)?:\/\/(?!\[REDACTED\])[^:\s/@]+:(?!\[REDACTED\])[^@\s/]+@/i,
    /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,24}\b/,
  ];
  return forbiddenPatterns.some((rx) => rx.test(text));
}

function normalizeFingerprintPart(val: string): string {
  return val
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9\u0600-\u06ff:/._-]/g, '')
    .trim()
    .slice(0, 120);
}

/**
 * Computes a deterministic deduplication key for an issue.
 */
export function computeIssueFingerprint(issue: ExportedIssue): string {
  if (issue.fingerprint && issue.fingerprint.trim()) {
    return normalizeFingerprintPart(issue.fingerprint);
  }
  return [
    normalizeFingerprintPart(issue.category),
    normalizeFingerprintPart(issue.environment),
    normalizeFingerprintPart(issue.file || 'general'),
    issue.line !== null && Number.isFinite(issue.line) ? String(issue.line) : '0',
    normalizeFingerprintPart(issue.title),
  ].join('|');
}

/**
 * Redacts all text fields of an issue, enforces accuracy rule (Warning => isConfirmedError=false),
 * deduplicates identical issues while keeping all distinct logReferences, and sorts by severity.
 */
export function normalizeAndDeduplicateIssues(rawIssues: ExportedIssue[]): ExportedIssue[] {
  const byKey = new Map<string, ExportedIssue>();

  for (const raw of rawIssues) {
    // Enforce accuracy rule #2: Warning is never marked as a confirmed error
    const isConfirmed = raw.severity === 'Warning' ? false : Boolean(raw.isConfirmedError);

    const sanitized: ExportedIssue = {
      ...raw,
      title: redactSensitiveText(raw.title || 'مشكلة تقنية غير معنونة').trim(),
      category: redactSensitiveText(raw.category || 'عام').trim(),
      severity: raw.severity,
      environment: raw.environment || 'Development',
      description: redactSensitiveText(raw.description || 'غير متاح').trim(),
      originalErrorMessage: redactSensitiveText(raw.originalErrorMessage || 'لا توجد رسالة خطأ نصية خام').trim(),
      file: redactSensitiveText(raw.file || 'غير محدد').trim(),
      line: typeof raw.line === 'number' && Number.isFinite(raw.line) && raw.line > 0 ? Math.floor(raw.line) : null,
      reproductionSteps: redactSensitiveText(raw.reproductionSteps || 'غير متوفرة تلقائياً').trim(),
      cause: redactSensitiveText(raw.cause || 'يتطلب مراجعة تقنية إضافية').trim(),
      userImpact: redactSensitiveText(raw.userImpact || 'تأثير محدود أو غير مؤكد على المستخدمين').trim(),
      isConfirmedError: isConfirmed,
      previouslyFixed: Boolean(raw.previouslyFixed),
      status: raw.status || 'Open',
      suggestedFix: redactSensitiveText(raw.suggestedFix || 'مراجعة الملف والسجل المرجعي ومعالجة السبب الجذري').trim(),
      sourceId: raw.sourceId || 'unknown',
      logReferences: Array.from(
        new Set(
          (raw.logReferences || [])
            .map((ref) => redactSensitiveText(ref).trim())
            .filter(Boolean)
        )
      ),
    };

    const key = computeIssueFingerprint(sanitized);
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, { ...sanitized, fingerprint: key });
    } else {
      // Merge duplicate references without duplicating the issue card
      const mergedRefs = Array.from(new Set([...existing.logReferences, ...sanitized.logReferences]));
      const strongerSeverity =
        SEVERITY_RANK[sanitized.severity] < SEVERITY_RANK[existing.severity]
          ? sanitized.severity
          : existing.severity;

      existing.logReferences = mergedRefs;
      existing.severity = strongerSeverity;
      existing.isConfirmedError =
        strongerSeverity === 'Warning'
          ? false
          : existing.isConfirmedError || sanitized.isConfirmedError;

      // Keep richer error message if the existing one was empty/generic
      if (
        existing.originalErrorMessage.length < sanitized.originalErrorMessage.length &&
        sanitized.originalErrorMessage !== 'لا توجد رسالة خطأ نصية خام'
      ) {
        existing.originalErrorMessage = sanitized.originalErrorMessage;
      }
    }
  }

  const deduped = Array.from(byKey.values());
  deduped.sort((a, b) => {
    // Open confirmed errors first, then by severity, then status, then file
    if (a.status === 'Unverified' && b.status !== 'Unverified') return 1;
    if (a.status !== 'Unverified' && b.status === 'Unverified') return -1;
    if (a.status === 'Fixed' && b.status !== 'Fixed') return 1;
    if (a.status !== 'Fixed' && b.status === 'Fixed') return -1;
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.file.localeCompare(b.file);
  });

  return deduped.map((item, idx) => ({
    ...item,
    serialNumber: idx + 1,
  }));
}

/**
 * Computes exact summary counts from normalized issues and inspected/inaccessible sources.
 */
export function buildExportSummary(
  issues: ExportedIssue[],
  inspectedSources: InspectedSourceRecord[],
  inaccessibleSources: InaccessibleSourceRecord[]
): IssueExportSummary {
  const bySeverity: Record<IssueSeverity, number> = {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
    Warning: 0,
  };
  const byEnvironment: Record<IssueEnvironment, number> = {
    Development: 0,
    Production: 0,
    'Shared/Codebase': 0,
    Unknown: 0,
  };

  let confirmedErrorsCount = 0;
  let warningsCount = 0;
  let unverifiedCount = 0;
  let fixedPreviouslyCount = 0;

  for (const issue of issues) {
    bySeverity[issue.severity] += 1;
    byEnvironment[issue.environment] += 1;
    if (issue.status === 'Unverified') {
      unverifiedCount += 1;
    } else if (issue.previouslyFixed && issue.status === 'Fixed') {
      fixedPreviouslyCount += 1;
    } else if (issue.isConfirmedError) {
      confirmedErrorsCount += 1;
    } else {
      warningsCount += 1;
    }
  }

  return {
    totalIssues: issues.length,
    confirmedErrorsCount,
    warningsCount,
    unverifiedCount,
    fixedPreviouslyCount,
    bySeverity,
    byEnvironment,
    sourcesTotal: inspectedSources.length,
    sourcesCompleted: inspectedSources.filter((s) => s.status === 'completed' || s.status === 'partial').length,
    sourcesFailed: inspectedSources.filter((s) => s.status === 'failed').length,
    inaccessibleSourcesCount: inaccessibleSources.length,
  };
}

function formatIssueBlock(issue: ExportedIssue, index: number): string {
  const lines: string[] = [];
  const serial = issue.serialNumber ?? index + 1;
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`#${serial} | [${issue.severity}] ${issue.title}`);
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`- الرقم التسلسلي: ${serial}`);
  lines.push(`- عنوان المشكلة: ${issue.title}`);
  lines.push(`- تصنيف المشكلة: ${issue.category}`);
  lines.push(`- مستوى الخطورة: ${issue.severity}`);
  lines.push(`- بيئة المشكلة: ${issue.environment}`);
  lines.push(`- حالة المشكلة: ${issue.status}`);
  lines.push(
    `- نوع التحقق: ${issue.isConfirmedError ? 'خطأ مؤكد (Confirmed Error)' : 'تحذير / ملاحظة تقنية (Warning / Observation)'}`
  );
  lines.push(`- هل تم إصلاحها سابقاً؟: ${issue.previouslyFixed ? 'نعم (مسجلة كمحلولة أو محدثة سابقاً)' : 'لا'}`);
  lines.push(`- الملف المتسبب بالمشكلة: ${issue.file}`);
  lines.push(`- رقم السطر: ${issue.line !== null ? String(issue.line) : 'غير متوفر'}`);
  lines.push(`- وصف المشكلة: ${issue.description}`);
  lines.push(`- رسالة الخطأ الأصلية كاملة:`);
  lines.push(`  ${issue.originalErrorMessage.replace(/\r?\n/g, '\n  ')}`);
  lines.push(`- خطوات إعادة إنتاج المشكلة: ${issue.reproductionSteps}`);
  lines.push(`- السبب المحتمل أو المؤكد: ${issue.cause}`);
  lines.push(`- تأثير المشكلة على المستخدمين: ${issue.userImpact}`);
  lines.push(`- الحل المقترح: ${issue.suggestedFix}`);
  lines.push(
    `- مراجع السجلات والمصادر (${issue.logReferences.length}): ${
      issue.logReferences.length > 0 ? issue.logReferences.join(' | ') : issue.sourceId
    }`
  );
  return lines.join('\n');
}

/**
 * Formats the complete, readable, UTF-8 TXT report file (DABERHA_AI_COMPLETE_ISSUES_REPORT.txt)
 * and runs a final redaction pass to guarantee zero secrets or PII leak.
 */
export function formatCompleteIssuesReportTxt(payload: CompleteIssueExportPayload): string {
  const verifiedIssues = payload.issues.filter((i) => i.status !== 'Unverified');
  const unverifiedIssues =
    payload.unverifiedIssues.length > 0
      ? payload.unverifiedIssues
      : payload.issues.filter((i) => i.status === 'Unverified');

  const devIssues = verifiedIssues.filter((i) => i.environment === 'Development');
  const prodIssues = verifiedIssues.filter((i) => i.environment === 'Production');
  const sharedIssues = verifiedIssues.filter(
    (i) => i.environment === 'Shared/Codebase' || i.environment === 'Unknown'
  );

  const out: string[] = [];

  out.push('================================================================================');
  out.push('           DABERHA AI – COMPLETE ERROR & ISSUE EXPORTER REPORT');
  out.push('       تقرير شامل لجميع الأخطاء والمشاكل والتحذيرات التقنية - دبّرها AI');
  out.push('================================================================================');
  out.push(`تاريخ ووقت إنشاء التقرير (ISO UTC): ${payload.generatedAtIso}`);
  out.push(`التوقيت المحلي للخادم: ${payload.generatedAtLocal}`);
  out.push(`إصدار المشروع (Web / package.json): ${payload.projectVersion}`);
  out.push(`إصدار Android APK المنشور محلياً: ${payload.androidVersion || 'غير متوفر'}`);
  out.push(`إصدار Windows Desktop (Tauri): ${payload.windowsDesktopVersion || 'غير متوفر'}`);
  out.push(`بيئة الفحص الفعلية: ${payload.scanEnvironment}`);
  out.push(`إصدار Node.js: ${payload.nodeVersion}`);
  out.push(`سياسة الخصوصية وحماية البيانات: تم حجب جميع المفاتيح وكلمات المرور والرموز وبيانات المستخدمين بعلامة [REDACTED]`);
  out.push(`وضع الجمع: قراءة فقط (Read-Only) — لم يتم تنفيذ أي إصلاحات أو تعديلات أثناء الفحص`);
  out.push('');

  // Section 1: Executive Summary
  out.push('================================================================================');
  out.push('1. الملخص التنفيذي الإجمالي (EXECUTIVE SUMMARY)');
  out.push('================================================================================');
  out.push(`- إجمالي العناصر المسجّلة بعد منع التكرار: ${payload.summary.totalIssues}`);
  out.push(`- إجمالي الأخطاء المؤكدة (Confirmed Errors): ${payload.summary.confirmedErrorsCount}`);
  out.push(`- إجمالي التحذيرات والملاحظات (Warnings / Observations): ${payload.summary.warningsCount}`);
  out.push(`- إجمالي المشاكل التي تعذر التحقق منها (Unverified): ${payload.summary.unverifiedCount}`);
  out.push(`- مشاكل سابقة تم إصلاحها وموثّقة بالسجل (Previously Fixed): ${payload.summary.fixedPreviouslyCount}`);
  out.push('');
  out.push('توزيع المشاكل حسب مستوى الخطورة (By Severity):');
  out.push(`  * Critical : ${payload.summary.bySeverity.Critical}`);
  out.push(`  * High     : ${payload.summary.bySeverity.High}`);
  out.push(`  * Medium   : ${payload.summary.bySeverity.Medium}`);
  out.push(`  * Low      : ${payload.summary.bySeverity.Low}`);
  out.push(`  * Warning  : ${payload.summary.bySeverity.Warning}`);
  out.push('');
  out.push('فصل المشاكل حسب البيئة (Environment Separation):');
  out.push(`  * بيئة التطوير (Development)      : ${payload.summary.byEnvironment.Development}`);
  out.push(`  * بيئة الإنتاج (Production)       : ${payload.summary.byEnvironment.Production}`);
  out.push(`  * الشيفرة المشتركة (Shared/Code)  : ${payload.summary.byEnvironment['Shared/Codebase']}`);
  out.push(`  * غير محدد (Unknown)              : ${payload.summary.byEnvironment.Unknown}`);
  out.push('');
  out.push(
    `حالة مصادر الفحص: اكتمل ${payload.summary.sourcesCompleted} من أصل ${payload.summary.sourcesTotal} مصدراً متاحاً | فشل ${payload.summary.sourcesFailed} | مصادر غير متاحة للوصول: ${payload.summary.inaccessibleSourcesCount}`
  );
  out.push('');

  // Section 2: Detailed Issues (Separated cleanly by Environment)
  out.push('================================================================================');
  out.push('2. قائمة المشاكل والتحذيرات بالتفصيل (DETAILED ISSUES)');
  out.push('================================================================================');

  out.push('');
  out.push('>>> 2.A. مشاكل وتحذيرات بيئة التطوير (DEVELOPMENT ENVIRONMENT) <<<');
  if (devIssues.length === 0) {
    out.push('لا توجد مشاكل مفتوحة مرصودة في بيئة التطوير ضمن المصادر المفحوصة.');
  } else {
    devIssues.forEach((issue, idx) => out.push(formatIssueBlock(issue, idx)));
  }

  out.push('');
  out.push('>>> 2.B. مشاكل وتحذيرات بيئة الإنتاج (PRODUCTION ENVIRONMENT) <<<');
  if (prodIssues.length === 0) {
    out.push('لم تُرصد أخطاء إنتاج مؤكدة ضمن السجلات المتاحة محلياً (راجع قسم المصادر غير المتاحة للوصول).');
  } else {
    prodIssues.forEach((issue, idx) => out.push(formatIssueBlock(issue, idx)));
  }

  out.push('');
  out.push('>>> 2.C. مشاكل وتحذيرات الشيفرة المصدرية والتكوين المشترك (SHARED / CODEBASE) <<<');
  if (sharedIssues.length === 0) {
    out.push('لا توجد مشاكل مرصودة في الشيفرة المشتركة ضمن الفحوصات المنفّذة.');
  } else {
    sharedIssues.forEach((issue, idx) => out.push(formatIssueBlock(issue, idx)));
  }
  out.push('');

  // Section 3: Unverified Issues
  out.push('================================================================================');
  out.push('3. المشاكل التي تعذر التحقق منها (UNVERIFIED ISSUES)');
  out.push('================================================================================');
  if (unverifiedIssues.length === 0) {
    out.push('لا توجد مشاكل معلّقة بدون تحقق ضمن المصادر المفحوصة.');
  } else {
    unverifiedIssues.forEach((issue, idx) => out.push(formatIssueBlock(issue, idx)));
  }
  out.push('');

  // Section 4: Inspected Sources & Files
  out.push('================================================================================');
  out.push('4. المصادر والملفات التي تم فحصها فعلياً (INSPECTED SOURCES & FILES)');
  out.push('================================================================================');
  payload.inspectedSources.forEach((src, i) => {
    out.push(
      `[${i + 1}] ${src.nameAr} (${src.nameEn}) | الحالة: ${src.status} | البيئة: ${src.environment} | أخطاء: ${src.errorsFound} | تحذيرات: ${src.warningsFound} | المدة: ${src.durationMs}ms`
    );
    out.push(`    ملاحظة: ${src.note}`);
    if (src.filesInspected.length > 0) {
      out.push(`    عينة ملفات مفحوصة (${src.filesInspected.length}): ${src.filesInspected.slice(0, 12).join(', ')}`);
    }
  });
  out.push('');
  out.push(`إجمالي الملفات/الجداول المفحوصة (${payload.inspectedFiles.length}):`);
  if (payload.inspectedFiles.length > 0) {
    payload.inspectedFiles.slice(0, 250).forEach((f) => out.push(`  - ${f}`));
    if (payload.inspectedFiles.length > 250) {
      out.push(`  ... و${payload.inspectedFiles.length - 250} ملفاً إضافياً تم فحصها بالكامل.`);
    }
  }
  out.push('');

  // Section 5: Inaccessible Sources
  out.push('================================================================================');
  out.push('5. المصادر التي تعذر الوصول إليها (INACCESSIBLE SOURCES)');
  out.push('================================================================================');
  out.push('التزاماً بدقة التقرير، لم يتم الوصول إلى المصادر التالية من بيئة التشغيل الحالية:');
  payload.inaccessibleSources.forEach((src, i) => {
    out.push(`[${i + 1}] ${src.nameAr} (${src.nameEn}) | البيئة: ${src.environment}`);
    out.push(`    السبب: ${src.reason}`);
  });
  out.push('');
  out.push('================================================================================');
  out.push('نهاية التقرير — DABERHA AI – Complete Error & Issue Exporter');
  out.push('================================================================================');

  // Final defense-in-depth redaction pass across the entire rendered document
  return redactSensitiveText(out.join('\n')) + '\n';
}
