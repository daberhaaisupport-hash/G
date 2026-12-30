/**
 * Pure domain logic for DABERHA AI Site Intelligence Agent (Autonomous QA & Support Agent).
 *
 * Covers:
 * - Sensitive secret/PII redaction (passwords, API keys, tokens, cookies, DB URLs, user emails)
 * - Deterministic Issue Fingerprinting & fuzzy similarity deduplication
 * - Duplicate handling policy (create_new | update_open | reopen_closed)
 * - Structured Arabic Support Ticket report generation under "DABERHA AI Monitoring"
 * - 15-minute scheduler interval math, stale-lock recovery, and safe AI JSON parsing
 */

import crypto from 'crypto';
import type { SupportCategoryKey, SupportPriorityKey } from './supportLogic.ts';

export const MONITORING_AGENT_KEY = 'site_intelligence_agent' as const;
export const MONITORING_AGENT_NAME = 'DABERHA AI Site Intelligence Agent' as const;
export const MONITORING_REPORTER_NAME = 'DABERHA AI Monitoring' as const;
export const MONITORING_REPORTER_EMAIL = 'monitoring@daberha.ai' as const;
export const DEFAULT_MONITORING_INTERVAL_MINUTES = 15;
export const MONITORING_LOCK_TTL_MS = 10 * 60 * 1000; // 10 min safety TTL for crashed runs
export const MONITORING_RETRY_DELAY_MS = 3 * 60 * 1000; // 3 min retry delay on transient failure
export const MAX_MONITORING_RETRIES = 2;

export const MONITORING_ISSUE_TYPES = [
  'Bug Report',
  'Technical Issue',
  'Feature Request',
  'UI/UX Improvement',
  'Performance Issue',
  'Security Finding',
] as const;

export type MonitoringIssueType = (typeof MONITORING_ISSUE_TYPES)[number];

export const MONITORING_CHECK_CATEGORIES = [
  'pages',
  'navigation',
  'auth_chat',
  'api_endpoints',
  'js_server_logs',
  'file_upload',
  'performance',
  'responsive_ui',
  'ux_analysis',
  'feature_opportunity',
] as const;

export type MonitoringCheckCategory = (typeof MONITORING_CHECK_CATEGORIES)[number];

export type MonitoringAgentStatus = 'active' | 'paused' | 'error';

export interface MonitoringFindingCandidate {
  checkCategory: MonitoringCheckCategory;
  issueType: MonitoringIssueType;
  priority: SupportPriorityKey;
  affectedPage: string;
  title: string;
  description: string;
  reproductionSteps: string;
  evidence: string;
  proposedSolution: string;
  aiGenerated?: boolean;
  detectedAtIso?: string;
}

export interface TrackedIssueSnapshot {
  id: number;
  fingerprint: string;
  issueType: string;
  checkCategory: string;
  affectedPage: string;
  title: string;
  normalizedTitle: string;
  supportTicketId: number | null;
  supportTicketCode: string | null;
  ticketStatus: string | null; // 'new' | 'in_progress' | 'resolved' | 'closed' | null
  ticketArchived: boolean;
}

const SAFE_SYSTEM_EMAILS = new Set([
  'monitoring@daberha.ai',
  'daberha.ai.support@gmail.com',
]);

/**
 * Aggressively redacts secrets, API keys, passwords, session cookies, JWTs, DB URLs,
 * and private user email addresses before anything is persisted to monitoring logs or support tickets.
 */
export function redactSensitiveTelemetry(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = String(raw);

  // 1. Known API key prefixes (DABERHA, Google, Groq, OpenAI, NVIDIA, Resend, GitHub, AWS)
  text = text.replace(/\bdbr_live_[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_DABERHA_API_KEY]');
  text = text.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bgsk_[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bsk-(?:or-v1-|proj-|live-|test-)?[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bnvapi-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bre_[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\b(?:ghp|gho|ghu|ghs)_[0-9A-Za-z]{20,}\b/g, '[REDACTED_TOKEN]');

  // 2. Authorization headers & JWTs
  text = text.replace(/(Authorization\s*:\s*Bearer\s+)[^\s"',;]+/gi, '$1[REDACTED_TOKEN]');
  text = text.replace(/\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi, 'Bearer [REDACTED_TOKEN]');
  text = text.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]');

  // 3. Session cookies & connection strings
  text = text.replace(/(daberha_session\s*=\s*)[^;\s"']+/gi, '$1[REDACTED_SESSION]');
  text = text.replace(/((?:Cookie|Set-Cookie)\s*:\s*)[^\r\n]+/gi, '$1[REDACTED_COOKIE]');
  text = text.replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[REDACTED_DB_URL]');

  // 4. Key-value secrets (password, secret, token, otp, api_key)
  text = text.replace(
    /((?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|otp[_-]?code|smtp[_-]?pass)\s*["']?\s*[:=]\s*["']?)([^"',;\s}]+)/gi,
    '$1[REDACTED]'
  );

  // 5. Private user email addresses (preserve official system addresses only)
  text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (match) => {
    return SAFE_SYSTEM_EMAILS.has(match.toLowerCase()) ? match : '[REDACTED_EMAIL]';
  });

  return text;
}

/**
 * Normalizes Arabic & English text for deterministic fingerprinting and similarity comparison.
 * Strips volatile timestamps, UUIDs, numbers, and punctuation so recurring issues match reliably.
 */
export function normalizeMonitoringText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?z?\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:ms|s|kb|mb|%)\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s/_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAffectedPage(page: string): string {
  const clean = String(page || '/').trim();
  if (!clean) return '/';
  const withoutQuery = clean.split('?')[0].split('#')[0].trim();
  const withLeadingSlash = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  return withLeadingSlash.length > 1 ? withLeadingSlash.replace(/\/+$/, '') : '/';
}

/**
 * Deterministic SHA-256 Issue Fingerprint combining type, category, affected page, and normalized title.
 */
export function computeIssueFingerprint(params: {
  issueType: string;
  checkCategory: string;
  affectedPage: string;
  title: string;
}): string {
  const canonical = [
    params.issueType.trim().toLowerCase(),
    params.checkCategory.trim().toLowerCase(),
    normalizeAffectedPage(params.affectedPage).toLowerCase(),
    normalizeMonitoringText(params.title).slice(0, 120),
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

/**
 * Computes Jaccard token similarity (0..1) between two titles/descriptions.
 */
export function computeTextSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeMonitoringText(a).split(' ').filter((w) => w.length >= 2));
  const tokensB = new Set(normalizeMonitoringText(b).split(' ').filter((w) => w.length >= 2));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export type DuplicateDecision =
  | { action: 'create_new'; reason: string }
  | { action: 'update_open'; matchedIssue: TrackedIssueSnapshot; reason: string }
  | { action: 'reopen_closed'; matchedIssue: TrackedIssueSnapshot; reason: string };

/**
 * Intelligent deduplication engine:
 * 1. Exact fingerprint match
 * 2. High title similarity (>= 0.62) on same affectedPage + issueType
 * - If existing ticket is open ('new' | 'in_progress' and not archived) -> 'update_open'
 * - If existing ticket is 'resolved' | 'closed' | archived -> 'reopen_closed'
 * - If existing ticket was deleted (supportTicketId === null) -> 'create_new'
 */
export function decideDuplicateAction(params: {
  candidate: MonitoringFindingCandidate;
  fingerprint: string;
  existingIssues: TrackedIssueSnapshot[];
}): DuplicateDecision {
  const candPage = normalizeAffectedPage(params.candidate.affectedPage).toLowerCase();
  const candType = params.candidate.issueType.toLowerCase();

  // 1. Exact fingerprint match
  let matched = params.existingIssues.find((i) => i.fingerprint === params.fingerprint);
  let matchReason = 'exact_fingerprint';

  // 2. Semantic/title similarity on same page & issueType
  if (!matched) {
    let bestScore = 0;
    for (const issue of params.existingIssues) {
      if (
        normalizeAffectedPage(issue.affectedPage).toLowerCase() === candPage &&
        issue.issueType.toLowerCase() === candType
      ) {
        const sim = computeTextSimilarity(params.candidate.title, issue.title);
        if (sim >= 0.62 && sim > bestScore) {
          bestScore = sim;
          matched = issue;
          matchReason = `similar_title_same_page (${Math.round(sim * 100)}%)`;
        }
      }
    }
  }

  if (!matched || !matched.supportTicketId || !matched.ticketStatus) {
    return { action: 'create_new', reason: 'no_existing_ticket_match' };
  }

  const isClosedOrResolved =
    matched.ticketArchived ||
    matched.ticketStatus === 'closed' ||
    matched.ticketStatus === 'resolved';

  if (isClosedOrResolved) {
    return {
      action: 'reopen_closed',
      matchedIssue: matched,
      reason: `recurred_after_${matched.ticketArchived ? 'archived' : matched.ticketStatus} (${matchReason})`,
    };
  }

  return {
    action: 'update_open',
    matchedIssue: matched,
    reason: `open_ticket_exists (${matchReason})`,
  };
}

/**
 * Maps Monitoring Issue Type into the existing Support Tickets category enum without breaking schema constraints.
 */
export function mapMonitoringTypeToSupportCategory(
  issueType: MonitoringIssueType,
  checkCategory?: MonitoringCheckCategory
): SupportCategoryKey {
  if (checkCategory === 'auth_chat' && issueType === 'Technical Issue') return 'ai';
  switch (issueType) {
    case 'Feature Request':
    case 'UI/UX Improvement':
      return 'suggestion';
    case 'Bug Report':
    case 'Technical Issue':
    case 'Performance Issue':
    case 'Security Finding':
    default:
      return 'technical';
  }
}

export function isSuggestionIssueType(issueType: string): boolean {
  return issueType === 'Feature Request' || issueType === 'UI/UX Improvement';
}

export function getMonitoringTypeLabelAr(issueType: string): string {
  switch (issueType) {
    case 'Bug Report':
      return 'تقرير خطأ برمجي (Bug Report)';
    case 'Technical Issue':
      return 'مشكلة تقنية (Technical Issue)';
    case 'Feature Request':
      return 'طلب ميزة جديدة (Feature Request)';
    case 'UI/UX Improvement':
      return 'تحسين تجربة المستخدم (UI/UX Improvement)';
    case 'Performance Issue':
      return 'مشكلة أداء وسرعة (Performance Issue)';
    case 'Security Finding':
      return 'ملاحظة أمنية (Security Finding)';
    default:
      return issueType;
  }
}

export function getPriorityLabelAr(priority: SupportPriorityKey): string {
  switch (priority) {
    case 'urgent':
      return 'عاجلة (Urgent)';
    case 'high':
      return 'عالية (High)';
    case 'low':
      return 'منخفضة (Low)';
    case 'medium':
    default:
      return 'متوسطة (Medium)';
  }
}

export function formatBaghdadTimestamp(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      timeZone: 'Asia/Baghdad',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/**
 * Builds a complete, structured Arabic support ticket body clearly attributed to DABERHA AI Monitoring.
 * Every field is passed through redactSensitiveTelemetry() to guarantee zero secret or PII leakage.
 */
export function buildStructuredMonitoringTicketBody(params: {
  finding: MonitoringFindingCandidate;
  fingerprint: string;
  runCode: string;
  detectedAt?: Date;
}): string {
  const detectedAt = params.detectedAt ?? new Date();
  const safeTitle = redactSensitiveTelemetry(params.finding.title).slice(0, 180);
  const safeDesc = redactSensitiveTelemetry(params.finding.description);
  const safeSteps = redactSensitiveTelemetry(params.finding.reproductionSteps);
  const safeEvidence = redactSensitiveTelemetry(params.finding.evidence);
  const safeSolution = redactSensitiveTelemetry(params.finding.proposedSolution);
  const safePage = normalizeAffectedPage(params.finding.affectedPage);

  return [
    `[تقرير آلي من نظام المراقبة الذكية — ${MONITORING_REPORTER_NAME}]`,
    '',
    `• العنوان: ${safeTitle}`,
    `• نوع الطلب: ${getMonitoringTypeLabelAr(params.finding.issueType)}`,
    `• درجة الأولوية: ${getPriorityLabelAr(params.finding.priority)}`,
    `• الصفحة / المسار المتأثر: ${safePage}`,
    `• وقت الاكتشاف (بغداد): ${formatBaghdadTimestamp(detectedAt)}`,
    `• رمز الدورة: ${params.runCode}`,
    `• بصمة المشكلة (Fingerprint): ${params.fingerprint}`,
    '',
    '1) الوصف التفصيلي:',
    safeDesc,
    '',
    '2) خطوات إعادة إنتاج المشكلة / التحقق:',
    safeSteps,
    '',
    '3) الأدلة وسجلات الفحص المتاحة (بعد حجب البيانات الحساسة):',
    safeEvidence,
    '',
    '4) الحل العملي المقترح:',
    safeSolution,
    '',
    `— تم إنشاء هذه التذكرة تلقائياً بواسطة ${MONITORING_AGENT_NAME} دون إجراء أي تعديل تلقائي على بيئة الإنتاج.`,
  ]
    .join('\n')
    .slice(0, 5900);
}

/**
 * Builds a concise follow-up message when a recurring issue updates an open ticket or reopens a closed ticket.
 */
export function buildMonitoringFollowUpMessage(params: {
  mode: 'update_open' | 'reopen_closed';
  finding: MonitoringFindingCandidate;
  fingerprint: string;
  runCode: string;
  occurrenceNumber: number;
  detectedAt?: Date;
}): string {
  const detectedAt = params.detectedAt ?? new Date();
  const header =
    params.mode === 'reopen_closed'
      ? `[إعادة فتح تلقائية — ${MONITORING_REPORTER_NAME}] عادت المشكلة للظهور بعد إغلاقها`
      : `[تحديث رصد متكرر #${params.occurrenceNumber} — ${MONITORING_REPORTER_NAME}] المشكلة ما زالت قائمة (تم منع إنشاء تذكرة مكررة)`;

  return [
    header,
    `• وقت الرصد الجديد (بغداد): ${formatBaghdadTimestamp(detectedAt)}`,
    `• رمز الدورة: ${params.runCode}`,
    `• الصفحة المتأثرة: ${normalizeAffectedPage(params.finding.affectedPage)}`,
    `• بصمة المشكلة: ${params.fingerprint}`,
    '',
    'الأدلة المحدّثة:',
    redactSensitiveTelemetry(params.finding.evidence),
    '',
    'التوصية المحدّثة:',
    redactSensitiveTelemetry(params.finding.proposedSolution),
  ]
    .join('\n')
    .slice(0, 5800);
}

export function computeNextScheduledRun(fromDate: Date, intervalMinutes: number): Date {
  const safeMinutes = Math.max(1, Math.min(1440, Math.round(intervalMinutes || DEFAULT_MONITORING_INTERVAL_MINUTES)));
  return new Date(fromDate.getTime() + safeMinutes * 60 * 1000);
}

export function isLockActive(
  isRunning: boolean,
  lockExpiresAt: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!isRunning) return false;
  if (!lockExpiresAt) return false;
  return lockExpiresAt.getTime() > now.getTime();
}

export interface ParsedAiAnalysisOutput {
  summaryAr: string;
  enrichedIssues: Array<{
    checkCategory: MonitoringCheckCategory;
    issueType: MonitoringIssueType;
    priority: SupportPriorityKey;
    affectedPage: string;
    title: string;
    description: string;
    reproductionSteps: string;
    evidence: string;
    proposedSolution: string;
  }>;
}

const VALID_PRIORITIES = new Set<SupportPriorityKey>(['low', 'medium', 'high', 'urgent']);
const VALID_ISSUE_TYPES = new Set<MonitoringIssueType>(MONITORING_ISSUE_TYPES);
const VALID_CATEGORIES = new Set<MonitoringCheckCategory>(MONITORING_CHECK_CATEGORIES);

/**
 * Safely parses structured JSON output from the free AI engine without ever throwing.
 */
export function parseAiMonitoringAnalysisJson(rawText: string): ParsedAiAnalysisOutput | null {
  if (!rawText || typeof rawText !== 'string') return null;

  // Extract JSON block if wrapped in markdown fences
  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : rawText).trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  try {
    const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as {
      summaryAr?: unknown;
      items?: unknown;
    };
    const summaryAr =
      typeof parsed.summaryAr === 'string' && parsed.summaryAr.trim().length > 0
        ? redactSensitiveTelemetry(parsed.summaryAr.trim()).slice(0, 600)
        : 'تم تحليل نتائج الفحص التلقائي بواسطة محرك DABERHA AI المجاني.';

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const enrichedIssues: ParsedAiAnalysisOutput['enrichedIssues'] = [];

    for (const item of rawItems.slice(0, 6)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const issueType = String(obj.issueType || '').trim() as MonitoringIssueType;
      const checkCategory = String(obj.checkCategory || 'ux_analysis').trim() as MonitoringCheckCategory;
      const priority = String(obj.priority || 'medium').trim().toLowerCase() as SupportPriorityKey;
      const title = redactSensitiveTelemetry(String(obj.title || '').trim()).slice(0, 160);
      const description = redactSensitiveTelemetry(String(obj.description || '').trim()).slice(0, 1500);
      const reproductionSteps = redactSensitiveTelemetry(
        String(obj.reproductionSteps || 'مراجعة الصفحة والمسار المذكورين عبر أداة الفحص في لوحة الإدارة.').trim()
      ).slice(0, 1000);
      const evidence = redactSensitiveTelemetry(String(obj.evidence || '').trim()).slice(0, 1200);
      const proposedSolution = redactSensitiveTelemetry(String(obj.proposedSolution || '').trim()).slice(0, 1200);
      const affectedPage = normalizeAffectedPage(String(obj.affectedPage || '/'));

      if (!title || title.length < 6 || !description || description.length < 15 || !proposedSolution) {
        continue;
      }

      enrichedIssues.push({
        checkCategory: VALID_CATEGORIES.has(checkCategory) ? checkCategory : 'ux_analysis',
        issueType: VALID_ISSUE_TYPES.has(issueType) ? issueType : 'UI/UX Improvement',
        priority: VALID_PRIORITIES.has(priority) ? priority : 'medium',
        affectedPage,
        title,
        description,
        reproductionSteps,
        evidence: evidence || 'مستند إلى نتائج فحص دورة المراقبة الآلية الفعلية.',
        proposedSolution,
      });
    }

    return { summaryAr, enrichedIssues };
  } catch {
    return null;
  }
}
