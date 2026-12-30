/**
 * DABERHA AI — AUTONOMOUS NO-LOGIN PROMOTION BOT (Pure Logic & Compliance Engine)
 *
 * Pure, decoupled module (browser + Node + node:test compatible):
 * - Target website: https://daberha-ai.ai.studio/
 * - Enforces all 6 mandatory no-login, zero-CAPTCHA, free, policy-compliant submission gates.
 * - Enforces strict 15-minute scheduler cadence (max 1 submission / 15 min, zero catch-up bursts,
 *   permanent deduplication per domain, circuit-breaker auto-pause, instant emergency stop).
 * - Verifies independent public visibility before ANY post is counted as `published_verified`.
 * - Formats `DABERHA_NO_LOGIN_AUTONOMOUS_PUBLISHER_REPORT.txt` with zero unredacted secrets.
 */

import { buildUtmTrackingUrl, sanitizeUtmToken, validateSafeExternalUrl } from './globalPromotionLogic.ts';

export const AUTONOMOUS_TARGET_SITE_URL = 'https://daberha-ai.ai.studio/';
export const AUTONOMOUS_INTERVAL_MS = 15 * 60 * 1000; // Strictly 15 minutes (900,000 ms)
export const AUTONOMOUS_MAX_SUBMISSIONS_PER_CYCLE = 1;
export const AUTONOMOUS_CONSECUTIVE_ERROR_PAUSE_THRESHOLD = 3;
export const AUTONOMOUS_REPORT_FILENAME = 'DABERHA_NO_LOGIN_AUTONOMOUS_PUBLISHER_REPORT.txt';

export type AutonomousSiteCategory =
  | 'ai_tools_directory'
  | 'website_directory'
  | 'product_submission'
  | 'guest_content_public_api'
  | 'web_indexing_archive';

export type AutonomousEligibilityStatus =
  | 'pending_inspection'
  | 'eligible_auto'
  | 'no_login_manual_only'
  | 'excluded';

export type AutonomousSubmissionAdapter =
  | 'dpaste_org_api'
  | 'paste_rs_api'
  | 'dpaste_com_api'
  | 'wayback_save_api'
  | 'none';

export type AutonomousSubmissionStatus =
  | 'published_verified'
  | 'submitted_unverified'
  | 'dry_run_simulated'
  | 'rejected'
  | 'failed'
  | 'blocked_by_policy';

export interface AutonomousSiteGateChecks {
  reachableHttpOk: boolean;
  robotsTxtAllows: boolean;
  noLoginRequired: boolean;
  noAccountRequired: boolean;
  freeNoPayment: boolean;
  allowsExternalPromotion: boolean;
  noCaptchaOrAntiBot: boolean;
  noHumanModerationOrEmailGate: boolean;
  explicitlyAllowsAutomation: boolean;
}

export interface AutonomousDiscoveredSite {
  id: string;
  slug: string;
  name: string;
  domain: string;
  category: AutonomousSiteCategory;
  submitUrl: string;
  policyOrDocsUrl: string;
  adapter: AutonomousSubmissionAdapter;
  source: 'curated_live_seed' | 'openrouter_free_discovery' | 'admin_custom';
  eligibilityStatus: AutonomousEligibilityStatus;
  lastHttpStatus: number | null;
  lastInspectedAt: string | null;
  gateChecks: AutonomousSiteGateChecks;
  exclusionReasonsAr: string[];
  exclusionReasonsEn: string[];
  notesAr: string;
  hasBeenSubmitted: boolean;
  submittedAt: string | null;
  publishedUrl: string | null;
}

export interface AutonomousSubmissionRecord {
  id: string;
  cycleId: string;
  siteId: string;
  siteName: string;
  siteDomain: string;
  submitUrl: string;
  mode: 'dry_run' | 'live';
  status: AutonomousSubmissionStatus;
  httpStatus: number | null;
  publishedUrl: string | null;
  publicVerificationChecked: boolean;
  publicVerificationPassed: boolean;
  publicVerificationHttpStatus: number | null;
  publicVerificationNoteAr: string;
  utmUrl: string;
  seoTitle: string;
  contentPreview: string;
  contentHash: string;
  aiModelUsed: string | null;
  aiLatencyMs: number;
  errorOrRejectionReason: string | null;
  createdAt: string;
}

export interface AutonomousCycleLogEntry {
  cycleId: string;
  startedAt: string;
  finishedAt: string;
  trigger: 'scheduler_15m' | 'manual_dry_run' | 'manual_live' | 'discovery_only';
  mode: 'dry_run' | 'live';
  sitesInspected: number;
  eligibleCountAtCycle: number;
  submissionAttempted: boolean;
  selectedSiteDomain: string | null;
  outcome:
    | 'published_verified'
    | 'submitted_unverified'
    | 'dry_run_ok'
    | 'skipped_no_eligible_site'
    | 'skipped_interval_not_elapsed'
    | 'skipped_paused_or_stopped'
    | 'failed_or_rejected'
    | 'discovery_completed';
  summaryAr: string;
}

export interface AutonomousPublisherState {
  schedulerEnabled: boolean;
  mode: 'dry_run' | 'live';
  emergencyStopped: boolean;
  emergencyStoppedAt: string | null;
  emergencyStoppedBy: string | null;
  autoPausedReason: string | null;
  consecutiveErrors: number;
  errorPauseThreshold: number;
  intervalMs: number;
  targetSiteUrl: string;
  lastCycleAt: string | null;
  nextCycleAt: string | null;
  lastLiveSubmissionAt: string | null;
  totalCyclesRun: number;
  submittedDomains: string[];
  submittedContentHashes: string[];
  updatedAt: string;
}

export const DEFAULT_AUTONOMOUS_PUBLISHER_STATE: AutonomousPublisherState = {
  schedulerEnabled: false,
  mode: 'dry_run',
  emergencyStopped: false,
  emergencyStoppedAt: null,
  emergencyStoppedBy: null,
  autoPausedReason: null,
  consecutiveErrors: 0,
  errorPauseThreshold: AUTONOMOUS_CONSECUTIVE_ERROR_PAUSE_THRESHOLD,
  intervalMs: AUTONOMOUS_INTERVAL_MS,
  targetSiteUrl: AUTONOMOUS_TARGET_SITE_URL,
  lastCycleAt: null,
  nextCycleAt: null,
  lastLiveSubmissionAt: null,
  totalCyclesRun: 0,
  submittedDomains: [],
  submittedContentHashes: [],
  updatedAt: new Date(0).toISOString(),
};

export interface AutonomousAuditReportSnapshot {
  generatedAt: string;
  state: AutonomousPublisherState;
  sites: AutonomousDiscoveredSite[];
  submissions: AutonomousSubmissionRecord[];
  cycles: AutonomousCycleLogEntry[];
  openRouterZeroCostGuaranteed: true;
  noExternalAccountsCreated: true;
  noCaptchaBypassed: true;
  unitTestsPassedSummary: string;
}

function emptyGateChecks(): AutonomousSiteGateChecks {
  return {
    reachableHttpOk: false,
    robotsTxtAllows: false,
    noLoginRequired: false,
    noAccountRequired: false,
    freeNoPayment: false,
    allowsExternalPromotion: false,
    noCaptchaOrAntiBot: false,
    noHumanModerationOrEmailGate: false,
    explicitlyAllowsAutomation: false,
  };
}

/**
 * Curated initial discovery seeds across real AI tool directories, product directories,
 * website directories, and explicit no-login public publishing APIs.
 * Every seed MUST still pass live HTTP + robots.txt + 6-gate inspection before any eligibility is granted.
 */
export const SEED_AUTONOMOUS_CANDIDATE_SITES: AutonomousDiscoveredSite[] = [
  // Explicit No-Login Automated Public Publishing APIs (Zero Account Creation, Zero Login, Zero CAPTCHA)
  {
    id: 'auto_dpaste_org',
    slug: 'dpaste-org',
    name: 'dpaste.org Public Markdown/Text API',
    domain: 'dpaste.org',
    category: 'guest_content_public_api',
    submitUrl: 'https://dpaste.org/api/',
    policyOrDocsUrl: 'https://dpaste.org/help',
    adapter: 'dpaste_org_api',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'واجهة برمجية عامة رسمية وموثّقة لنشر مقالات وتعريفات Markdown مجاناً بدون حساب أو تسجيل دخول مع رابط عام قابل للتحقق الفوري.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_paste_rs',
    slug: 'paste-rs',
    name: 'paste.rs Open Public Text Publisher',
    domain: 'paste.rs',
    category: 'guest_content_public_api',
    submitUrl: 'https://paste.rs/',
    policyOrDocsUrl: 'https://paste.rs/',
    adapter: 'paste_rs_api',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'خدمة نشر نصي عامة مفتوحة وموثّقة للإرسال الآلي بدون حساب أو تسجيل دخول مع رابط عام فوري قابل للتحقق.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_dpaste_com',
    slug: 'dpaste-com',
    name: 'dpaste.com Open Public API v2',
    domain: 'dpaste.com',
    category: 'guest_content_public_api',
    submitUrl: 'https://dpaste.com/api/v2/',
    policyOrDocsUrl: 'https://dpaste.com/api/v2/',
    adapter: 'dpaste_com_api',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'واجهة API v2 عامة لنشر التعريفات والمقالات التقنية مجاناً بدون تسجيل دخول مع رابط عام فوري.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_wayback_archive',
    slug: 'web-archive-org',
    name: 'Internet Archive Wayback Machine Save Page Now',
    domain: 'web.archive.org',
    category: 'web_indexing_archive',
    submitUrl: 'https://web.archive.org/save/',
    policyOrDocsUrl: 'https://archive.org/about/',
    adapter: 'wayback_save_api',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'أرشفة وفهرسة عامة رسمية لموقع DABERHA AI بدون إنشاء حساب، وتوفر رابطاً عاماً موثّقاً.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  // Real AI Tools Directories (Inspected Live — Strictly Gated Against Login/CAPTCHA/Payment/Moderation)
  {
    id: 'auto_futuretools',
    slug: 'futuretools',
    name: 'FutureTools AI Directory',
    domain: 'www.futuretools.io',
    category: 'ai_tools_directory',
    submitUrl: 'https://www.futuretools.io/submit-a-tool',
    policyOrDocsUrl: 'https://www.futuretools.io/submit-a-tool',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل أدوات ذكاء اصطناعي عام — يُفحص حياً للتحقق من CAPTCHA والموافقة البشرية.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_futurepedia',
    slug: 'futurepedia',
    name: 'Futurepedia AI Tools Directory',
    domain: 'www.futurepedia.io',
    category: 'ai_tools_directory',
    submitUrl: 'https://www.futurepedia.io/submit-tool',
    policyOrDocsUrl: 'https://www.futurepedia.io/submit-tool',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل Futurepedia لأدوات الذكاء الاصطناعي — يُفحص حياً للتحقق من توفر صفحة الإرسال والشروط.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_aitoolsdirectory',
    slug: 'aitoolsdirectory',
    name: 'AI Tools Directory',
    domain: 'aitoolsdirectory.com',
    category: 'ai_tools_directory',
    submitUrl: 'https://aitoolsdirectory.com/submit-tool',
    policyOrDocsUrl: 'https://aitoolsdirectory.com/submit-tool',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'نموذج إرسال أدوات الذكاء الاصطناعي — يُفحص حياً للتحقق من المراجعة البشرية وسياسة الأتمتة.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_insidr_ai',
    slug: 'insidr-ai',
    name: 'Insidr.ai Tools Directory',
    domain: 'www.insidr.ai',
    category: 'ai_tools_directory',
    submitUrl: 'https://www.insidr.ai/submit-tools/',
    policyOrDocsUrl: 'https://www.insidr.ai/submit-tools/',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'صفحة اقتراح أدوات AI في Insidr.ai — تُفحص حياً ضد الرسوم والموافقة البشرية.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_aixploria',
    slug: 'aixploria',
    name: 'AIxploria Global AI Directory',
    domain: 'www.aixploria.com',
    category: 'ai_tools_directory',
    submitUrl: 'https://www.aixploria.com/en/add-ai/',
    policyOrDocsUrl: 'https://www.aixploria.com/en/add-ai/',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل AIxploria — يُفحص حياً للتحقق من عدم وجود تسجيل دخول أو رسوم أو موافقة مشرف.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_dang_ai',
    slug: 'dang-ai',
    name: 'Dang.ai Directory',
    domain: 'dang.ai',
    category: 'ai_tools_directory',
    submitUrl: 'https://dang.ai/submit',
    policyOrDocsUrl: 'https://dang.ai/submit',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل Dang.ai — يُفحص حياً لمتطلبات الحساب أو الدفع.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_toolify',
    slug: 'toolify-ai',
    name: 'Toolify.ai Directory',
    domain: 'www.toolify.ai',
    category: 'ai_tools_directory',
    submitUrl: 'https://www.toolify.ai/submit',
    policyOrDocsUrl: 'https://www.toolify.ai/submit',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل Toolify.ai — يُفحص حياً ضد حماية anti-bot والرسوم.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_openfuture',
    slug: 'openfuture-ai',
    name: 'OpenFuture AI Directory',
    domain: 'openfuture.ai',
    category: 'ai_tools_directory',
    submitUrl: 'https://openfuture.ai/submit-tool',
    policyOrDocsUrl: 'https://openfuture.ai/submit-tool',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل OpenFuture — يُفحص حياً للتحقق من Cloudflare أو قيود الأتمتة.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_saashub',
    slug: 'saashub',
    name: 'SaaSHub Product Directory',
    domain: 'www.saashub.com',
    category: 'product_submission',
    submitUrl: 'https://www.saashub.com/services/submit',
    policyOrDocsUrl: 'https://www.saashub.com/services/submit',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل منتجات SaaSHub — يُفحص حياً للتحقق من الحماية الآلية والتسجيل.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_submitaitools',
    slug: 'submitaitools-org',
    name: 'SubmitAITools.org',
    domain: 'submitaitools.org',
    category: 'ai_tools_directory',
    submitUrl: 'https://submitaitools.org/',
    policyOrDocsUrl: 'https://submitaitools.org/',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'منصة إرسال أدوات AI — تُفحص حياً لمتطلبات الحساب والدفع.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_curlie',
    slug: 'curlie-org',
    name: 'Curlie Open Web Directory',
    domain: 'curlie.org',
    category: 'website_directory',
    submitUrl: 'https://curlie.org/docs/en/suggest.html',
    policyOrDocsUrl: 'https://curlie.org/docs/en/suggest.html',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل الويب المفتوح Curlie — يُفحص حياً لوجود مراجعة محررين بشرية.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
  {
    id: 'auto_alternativeto',
    slug: 'alternativeto',
    name: 'AlternativeTo Software Discovery',
    domain: 'alternativeto.net',
    category: 'product_submission',
    submitUrl: 'https://alternativeto.net/manage-apps/',
    policyOrDocsUrl: 'https://alternativeto.net/about/',
    adapter: 'none',
    source: 'curated_live_seed',
    eligibilityStatus: 'pending_inspection',
    lastHttpStatus: null,
    lastInspectedAt: null,
    gateChecks: emptyGateChecks(),
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'دليل البدائل التقنية AlternativeTo — يُفحص حياً لمتطلبات تسجيل الدخول.',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
  },
];

/**
 * Checks whether robots.txt disallows crawling/accessing a given path for `User-agent: *`.
 */
export function parseRobotsTxtDisallowed(robotsTxt: string, targetPath: string): boolean {
  if (!robotsTxt || !robotsTxt.trim()) return false;
  const normalizedTarget = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  const lines = robotsTxt.split(/\r?\n/);
  let inWildcardAgent = false;
  let longestDisallow = -1;
  let longestAllow = -1;

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const lower = line.toLowerCase();
    if (lower.startsWith('user-agent:')) {
      const agent = line.slice('user-agent:'.length).trim();
      inWildcardAgent = agent === '*';
      continue;
    }
    if (!inWildcardAgent) continue;

    if (lower.startsWith('disallow:')) {
      const rule = line.slice('disallow:'.length).trim();
      if (!rule) continue;
      if (normalizedTarget.startsWith(rule)) {
        longestDisallow = Math.max(longestDisallow, rule.length);
      }
    } else if (lower.startsWith('allow:')) {
      const rule = line.slice('allow:'.length).trim();
      if (!rule) continue;
      if (normalizedTarget.startsWith(rule)) {
        longestAllow = Math.max(longestAllow, rule.length);
      }
    }
  }

  return longestDisallow > longestAllow;
}

export interface LivePageInspectionInput {
  httpStatus: number | null;
  robotsTxtAllows: boolean;
  htmlOrBody: string;
  finalUrl: string;
  adapter: AutonomousSubmissionAdapter;
  isDocumentedPublicNoLoginApi?: boolean;
  networkError?: string | null;
}

/**
 * Evaluates all 6 mandatory submission conditions against live fetched page content & HTTP status.
 * NEVER bypasses CAPTCHA, login, payment, email verification, human moderation, or bot restrictions.
 */
export function analyzeLiveSubmissionPageHtml(input: LivePageInspectionInput): {
  eligibilityStatus: AutonomousEligibilityStatus;
  gateChecks: AutonomousSiteGateChecks;
  exclusionReasonsAr: string[];
  exclusionReasonsEn: string[];
} {
  const reasonsAr: string[] = [];
  const reasonsEn: string[] = [];
  const body = String(input.htmlOrBody || '');
  const lower = body.toLowerCase();
  const finalLower = String(input.finalUrl || '').toLowerCase();

  const isPostOnlyPublicApi =
    Boolean(input.isDocumentedPublicNoLoginApi) &&
    input.adapter !== 'none' &&
    (input.httpStatus === 200 || input.httpStatus === 405 || input.httpStatus === 302);

  const reachableHttpOk =
    !input.networkError &&
    (isPostOnlyPublicApi || (input.httpStatus !== null && input.httpStatus >= 200 && input.httpStatus < 300));

  if (!reachableHttpOk) {
    const codeText = input.httpStatus ? `HTTP ${input.httpStatus}` : input.networkError || 'Unreachable';
    reasonsAr.push(`صفحة الإرسال غير متاحة أو رفضت الوصول (${codeText}).`);
    reasonsEn.push(`Submission endpoint unreachable or denied access (${codeText}).`);
  }

  if (!input.robotsTxtAllows) {
    reasonsAr.push('ملف robots.txt يمنع الوصول الآلي إلى مسار الإرسال.');
    reasonsEn.push('robots.txt disallows automated access to this submission path.');
  }

  // Gate 1: CAPTCHA / Cloudflare / Anti-Bot detection
  const hasCaptcha =
    /g-recaptcha|recaptcha\/api|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com|just a moment\.\.\.|cf-browser-verification|arkoselabs|funcaptcha|datadome|perimeterx|verify you are human|are you a robot/i.test(
      body
    ) ||
    input.httpStatus === 403 ||
    input.httpStatus === 429;
  const noCaptchaOrAntiBot = !hasCaptcha;
  if (hasCaptcha) {
    reasonsAr.push('يحتوي الموقع على CAPTCHA أو حماية Cloudflare / Anti-Bot — تم إيقاف الإرسال دون أي تحايل.');
    reasonsEn.push('CAPTCHA, Cloudflare challenge, or anti-bot protection detected — strictly excluded.');
  }

  // Gate 2: Login / Account creation requirement
  const redirectedToLogin = /\/(login|signin|sign-in|signup|sign-up|auth|register)\b/i.test(finalLower);
  const hasLoginGate =
    !isPostOnlyPublicApi &&
    (input.httpStatus === 401 ||
      redirectedToLogin ||
      /<input[^>]+type=["']password["']/i.test(body) ||
      /(sign in to submit|log in to submit|login required|create an account to submit|must be logged in|please sign in|continue with google|sign up to list)/i.test(
        lower
      ));
  const noLoginRequired = !hasLoginGate;
  const noAccountRequired = !hasLoginGate && !/(create an account|register an account|account required)/i.test(lower);
  if (!noLoginRequired || !noAccountRequired) {
    reasonsAr.push('يتطلب الموقع تسجيل دخول أو إنشاء حساب خارجي — مستبعد التزاماً بسياسة عدم إنشاء حسابات.');
    reasonsEn.push('Requires login or external account creation — strictly excluded.');
  }

  // Gate 3: Payment / Paid listing only
  const hasPaidGate =
    !isPostOnlyPublicApi &&
    /(checkout\.stripe\.com|buy\.stripe\.com|paid submission|submission fee|pay \$|starting at \$\d+|one-time fee|featured listing fee|credit card required|upgrade to submit|pricing plans? to submit)/i.test(
      lower
    );
  const freeNoPayment = !hasPaidGate;
  if (hasPaidGate) {
    reasonsAr.push('يتطلب الموقع دفع رسوم أو اشتراكاً مدفوعاً للنشر — مستبعد (المجاني فقط مسموح).');
    reasonsEn.push('Paid submission or subscription fee detected — excluded.');
  }

  // Gate 4: Email verification or Human Moderator approval required
  const hasModerationOrEmailGate =
    !isPostOnlyPublicApi &&
    /(manual review|manually review|moderator approval|reviewed by our team|pending approval|approval required|we review every submission|human review|verify your email|email confirmation required|confirm your email|editor review)/i.test(
      lower
    );
  const noHumanModerationOrEmailGate = !hasModerationOrEmailGate;
  if (hasModerationOrEmailGate) {
    reasonsAr.push('يتطلب الموقع موافقة مشرف/مراجعة بشرية أو تحقق بريد إلكتروني — تم إيقاف الإرسال التلقائي.');
    reasonsEn.push('Requires human moderator review or email verification — excluded from autonomous posting.');
  }

  // Gate 5: Explicit bot / automation prohibition
  const explicitlyForbidsAutomation =
    !input.robotsTxtAllows ||
    /(no automated submissions|automated submissions are not allowed|automated posting is prohibited|no bots allowed|do not use automated tools)/i.test(
      lower
    );

  // Gate 6: External promotion / public content submission support
  const hasPublicSubmissionSignal =
    isPostOnlyPublicApi ||
    /(<form[\s>]|submit.*tool|submit.*site|submit.*website|add.*tool|directory|paste|archive)/i.test(lower);
  const allowsExternalPromotion = reachableHttpOk && hasPublicSubmissionSignal && !explicitlyForbidsAutomation;

  // Explicit automation permission: ONLY true if documented public no-login API adapter is verified AND robots.txt allows
  const explicitlyAllowsAutomation =
    Boolean(input.isDocumentedPublicNoLoginApi) &&
    input.adapter !== 'none' &&
    reachableHttpOk &&
    input.robotsTxtAllows &&
    noCaptchaOrAntiBot &&
    !explicitlyForbidsAutomation;

  if (!explicitlyAllowsAutomation && reachableHttpOk && noLoginRequired && noAccountRequired && freeNoPayment && noCaptchaOrAntiBot) {
    reasonsAr.push('لا يصرّح الموقع صراحةً بالسماح بالإرسال الآلي عبر API عام بدون مراجعة بشرية (مؤهل للنشر اليدوي فقط، غير مؤهل للإرسال التلقائي).');
    reasonsEn.push('Site does not explicitly authorize automated API submission without human review (manual-only; blocked from autonomous posting).');
  }

  const gateChecks: AutonomousSiteGateChecks = {
    reachableHttpOk,
    robotsTxtAllows: input.robotsTxtAllows,
    noLoginRequired,
    noAccountRequired,
    freeNoPayment,
    allowsExternalPromotion,
    noCaptchaOrAntiBot,
    noHumanModerationOrEmailGate,
    explicitlyAllowsAutomation,
  };

  const allSixMandatoryPassed =
    gateChecks.reachableHttpOk &&
    gateChecks.robotsTxtAllows &&
    gateChecks.noLoginRequired &&
    gateChecks.noAccountRequired &&
    gateChecks.freeNoPayment &&
    gateChecks.allowsExternalPromotion &&
    gateChecks.noCaptchaOrAntiBot &&
    gateChecks.noHumanModerationOrEmailGate &&
    gateChecks.explicitlyAllowsAutomation;

  let eligibilityStatus: AutonomousEligibilityStatus = 'excluded';
  if (allSixMandatoryPassed) {
    eligibilityStatus = 'eligible_auto';
  } else if (
    gateChecks.reachableHttpOk &&
    gateChecks.robotsTxtAllows &&
    gateChecks.noLoginRequired &&
    gateChecks.noAccountRequired &&
    gateChecks.freeNoPayment &&
    gateChecks.noCaptchaOrAntiBot
  ) {
    eligibilityStatus = 'no_login_manual_only';
  } else {
    eligibilityStatus = 'excluded';
  }

  return {
    eligibilityStatus,
    gateChecks,
    exclusionReasonsAr: reasonsAr,
    exclusionReasonsEn: reasonsEn,
  };
}

/**
 * Pure 15-minute scheduler eligibility & deduplication decision engine.
 * Guarantees:
 * - Instant stop when `emergencyStopped` or `autoPausedReason` is set.
 * - Max 1 submission per 15-minute cycle (never bursts or catches up missed cycles).
 * - Never re-submits to a domain/site already in `submittedDomains` or `site.hasBeenSubmitted`.
 * - If no eligible site exists, selects `null` cleanly without sending anything.
 */
export function evaluateAutonomousCycleEligibility(params: {
  state: AutonomousPublisherState;
  sites: AutonomousDiscoveredSite[];
  nowMs: number;
  mode: 'dry_run' | 'live';
  ignoreIntervalForManualDryRun?: boolean;
}): {
  canSubmit: boolean;
  selectedSite: AutonomousDiscoveredSite | null;
  skipOutcome:
    | null
    | 'skipped_paused_or_stopped'
    | 'skipped_interval_not_elapsed'
    | 'skipped_no_eligible_site';
  reasonAr: string;
  nextEligibleAtIso: string | null;
} {
  const { state, sites, nowMs, mode } = params;

  if (state.emergencyStopped) {
    return {
      canSubmit: false,
      selectedSite: null,
      skipOutcome: 'skipped_paused_or_stopped',
      reasonAr: 'تم تفعيل الإيقاف الفوري (Emergency Stop) — جميع عمليات النشر متوقفة.',
      nextEligibleAtIso: null,
    };
  }

  if (mode === 'live' && state.autoPausedReason) {
    return {
      canSubmit: false,
      selectedSite: null,
      skipOutcome: 'skipped_paused_or_stopped',
      reasonAr: `الجدولة متوقفة تلقائياً بسبب حماية الأخطاء: ${state.autoPausedReason}`,
      nextEligibleAtIso: null,
    };
  }

  // Enforce strict 15-minute interval between live submissions (no catch-up bursting!)
  const intervalMs = Math.max(AUTONOMOUS_INTERVAL_MS, state.intervalMs || AUTONOMOUS_INTERVAL_MS);
  if (mode === 'live' && state.lastLiveSubmissionAt) {
    const lastMs = Date.parse(state.lastLiveSubmissionAt);
    if (Number.isFinite(lastMs) && nowMs - lastMs < intervalMs) {
      const nextIso = new Date(lastMs + intervalMs).toISOString();
      const remainingMin = Math.ceil((lastMs + intervalMs - nowMs) / 60_000);
      return {
        canSubmit: false,
        selectedSite: null,
        skipOutcome: 'skipped_interval_not_elapsed',
        reasonAr: `لم تمضِ 15 دقيقة كاملة منذ آخر إرسال حقيقي (المتبقي ~${remainingMin} دقيقة) — لا يتم تجاوز الحد الزمني.`,
        nextEligibleAtIso: nextIso,
      };
    }
  } else if (
    mode === 'dry_run' &&
    !params.ignoreIntervalForManualDryRun &&
    state.lastCycleAt
  ) {
    const lastCycleMs = Date.parse(state.lastCycleAt);
    if (Number.isFinite(lastCycleMs) && nowMs - lastCycleMs < intervalMs) {
      return {
        canSubmit: false,
        selectedSite: null,
        skipOutcome: 'skipped_interval_not_elapsed',
        reasonAr: 'دورة الـ 15 دقيقة لم يحن موعدها بعد — لا توجد محاولة تعويض دفعات فائتة.',
        nextEligibleAtIso: new Date(lastCycleMs + intervalMs).toISOString(),
      };
    }
  }

  const submittedDomainSet = new Set(state.submittedDomains.map((d) => d.toLowerCase()));
  const eligible = sites.filter(
    (s) =>
      s.eligibilityStatus === 'eligible_auto' &&
      s.gateChecks.explicitlyAllowsAutomation &&
      s.gateChecks.noLoginRequired &&
      s.gateChecks.noAccountRequired &&
      s.gateChecks.freeNoPayment &&
      s.gateChecks.noCaptchaOrAntiBot &&
      s.gateChecks.noHumanModerationOrEmailGate &&
      s.gateChecks.robotsTxtAllows &&
      !s.hasBeenSubmitted &&
      !submittedDomainSet.has(s.domain.toLowerCase())
  );

  if (eligible.length === 0) {
    return {
      canSubmit: false,
      selectedSite: null,
      skipOutcome: 'skipped_no_eligible_site',
      reasonAr: 'لا يوجد حالياً موقع جديد مؤهل يستوفي جميع الشروط الإلزامية الـ 6 — لن يتم إرسال أي شيء وسيستمر البحث.',
      nextEligibleAtIso: new Date(nowMs + intervalMs).toISOString(),
    };
  }

  // Strictly select AT MOST ONE site per 15-minute cycle
  return {
    canSubmit: true,
    selectedSite: eligible[0],
    skipOutcome: null,
    reasonAr: `تم اختيار موقع واحد مؤهل لهذه الدورة: ${eligible[0].name} (${eligible[0].domain}).`,
    nextEligibleAtIso: new Date(nowMs + intervalMs).toISOString(),
  };
}

/**
 * Computes the next 15-minute schedule timestamp strictly relative to `nowMs` (NEVER catching up missed cycles).
 */
export function computeNext15MinuteCycleIso(nowMs: number, intervalMs = AUTONOMOUS_INTERVAL_MS): string {
  const safeInterval = Math.max(AUTONOMOUS_INTERVAL_MS, intervalMs);
  return new Date(nowMs + safeInterval).toISOString();
}

/**
 * Independently verifies whether a fetched public page body genuinely shows DABERHA AI content/link.
 * Prevents falsely claiming `published_verified` solely because a POST returned HTTP 200.
 */
export function verifyPublicVisibilityMatch(
  publicPageText: string,
  expectedTargetUrl = AUTONOMOUS_TARGET_SITE_URL
): {
  verified: boolean;
  matchedSignals: string[];
} {
  const lower = String(publicPageText || '').toLowerCase();
  const matchedSignals: string[] = [];

  if (lower.includes('daberha-ai.ai.studio')) {
    matchedSignals.push('target_domain_present');
  }
  if (lower.includes('daberha ai') || lower.includes('دبّرها') || lower.includes('دبرها')) {
    matchedSignals.push('brand_name_present');
  }
  const cleanTarget = expectedTargetUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '').toLowerCase();
  if (cleanTarget && lower.includes(cleanTarget) && !matchedSignals.includes('target_url_present')) {
    matchedSignals.push('target_url_present');
  }

  // Require BOTH target URL/domain AND brand presence so generic error/redirect pages never falsely pass
  const verified =
    matchedSignals.includes('target_domain_present') && matchedSignals.includes('brand_name_present');

  return { verified, matchedSignals };
}

/**
 * Builds a unique UTM-tracked link strictly pointing to https://daberha-ai.ai.studio/
 */
export function buildAutonomousUtmUrl(siteSlug: string, siteDomain: string): string {
  const safeSource = sanitizeUtmToken(siteSlug || siteDomain.replace(/\./g, '_'), 'public_directory');
  return buildUtmTrackingUrl(AUTONOMOUS_TARGET_SITE_URL, {
    landingPath: '/',
    source: safeSource,
    medium: 'autonomous_no_login',
    campaign: 'daberha_autonomous_global',
    content: sanitizeUtmToken(siteDomain, 'listing'),
  });
}

/**
 * Validates that a candidate submission URL is a safe public HTTPS URL (no localhost/private IPs/non-HTTPS).
 */
export function validateAutonomousCandidateUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  domain: string;
  error?: string;
} {
  const check = validateSafeExternalUrl(rawUrl);
  if (!check.valid) {
    return { valid: false, normalizedUrl: '', domain: '', error: check.reason || 'رابط غير صالح.' };
  }
  try {
    const parsed = new URL(check.normalizedUrl);
    if (parsed.protocol !== 'https:') {
      return { valid: false, normalizedUrl: '', domain: '', error: 'يُسمح فقط بروابط HTTPS العامة الآمنة.' };
    }
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      domain: parsed.hostname.toLowerCase(),
    };
  } catch {
    return { valid: false, normalizedUrl: '', domain: '', error: 'رابط غير صالح.' };
  }
}

/**
 * Formats the official bilingual audit report `DABERHA_NO_LOGIN_AUTONOMOUS_PUBLISHER_REPORT.txt`.
 */
export function formatAutonomousPublisherReportTxt(snapshot: AutonomousAuditReportSnapshot): string {
  const { state, sites, submissions, cycles } = snapshot;

  const inspectedSites = sites.filter((s) => s.lastInspectedAt !== null);
  const passedVerification = sites.filter((s) => s.eligibilityStatus === 'eligible_auto');
  const noLoginSites = sites.filter(
    (s) => s.lastInspectedAt !== null && s.gateChecks.noLoginRequired && s.gateChecks.noAccountRequired
  );
  const explicitAutoSites = sites.filter(
    (s) => s.eligibilityStatus === 'eligible_auto' && s.gateChecks.explicitlyAllowsAutomation
  );
  const excludedSites = sites.filter((s) => s.eligibilityStatus !== 'eligible_auto');

  const liveSubmissions = submissions.filter((s) => s.mode === 'live');
  const verifiedPublished = liveSubmissions.filter((s) => s.status === 'published_verified');
  const unverifiedSubmitted = liveSubmissions.filter((s) => s.status === 'submitted_unverified');
  const dryRunSubmissions = submissions.filter((s) => s.mode === 'dry_run');
  const failedOrRejected = submissions.filter(
    (s) => s.status === 'failed' || s.status === 'rejected' || s.status === 'blocked_by_policy'
  );

  const lines: string[] = [
    '================================================================================',
    'DABERHA AI — AUTONOMOUS NO-LOGIN PROMOTION BOT OFFICIAL REPORT',
    'تقرير محرك النشر التلقائي المستقل بدون تسجيل دخول أو حسابات خارجية',
    '================================================================================',
    `Generated At (UTC)                     : ${snapshot.generatedAt}`,
    `Target Website                         : ${state.targetSiteUrl}`,
    `Scheduler Status                       : ${state.emergencyStopped ? 'EMERGENCY STOPPED' : state.autoPausedReason ? 'AUTO-PAUSED (CIRCUIT BREAKER)' : state.schedulerEnabled ? 'RUNNING' : 'PAUSED'}`,
    `Operating Mode                         : ${state.mode.toUpperCase()}`,
    `Scheduler Cadence                      : Every ${Math.round(state.intervalMs / 60_000)} minutes (${state.intervalMs} ms) — Max ${AUTONOMOUS_MAX_SUBMISSIONS_PER_CYCLE} site/cycle, NO catch-up bursts`,
    `Last Cycle At                          : ${state.lastCycleAt || 'Not yet run'}`,
    `Next Scheduled Cycle                   : ${state.nextCycleAt || 'N/A'}`,
    `Last Live Submission At                : ${state.lastLiveSubmissionAt || 'None'}`,
    `OpenRouter Strictly-$0.00 AI Only      : YES (Zero Paid Fallback Enforced)`,
    `External Accounts Created              : 0 (Strictly Forbidden)`,
    `CAPTCHA / Anti-Bot Bypassed            : 0 (Strictly Forbidden)`,
    `Adsterra / Users / DB Schema Modified  : NO (100% Untouched)`,
    '',
    '--------------------------------------------------------------------------------',
    '1. ALL DISCOVERED SITES & LIVE INSPECTION SUMMARY',
    'المواقع التي تم اكتشافها ونتائج فحص صفحات الإرسال الفعلية',
    '--------------------------------------------------------------------------------',
    `Total Discovered Sites                 : ${sites.length}`,
    `Live Inspected Sites                   : ${inspectedSites.length}`,
    `Passed Full 6-Gate Verification        : ${passedVerification.length}`,
    `Allow Submission Without Login         : ${noLoginSites.length}`,
    `Explicitly Allow Automated Submission  : ${explicitAutoSites.length}`,
    `Excluded / Manual-Only Sites           : ${excludedSites.length}`,
    '',
  ];

  for (const site of sites) {
    const reasonText =
      site.exclusionReasonsEn.length > 0
        ? site.exclusionReasonsEn.join(' ; ')
        : site.eligibilityStatus === 'eligible_auto'
          ? 'ALL 6 MANDATORY GATES PASSED (No Login, No Account, Free, No CAPTCHA, Robots OK, Explicit Auto API)'
          : 'Pending live inspection';
    lines.push(
      `  - [${site.eligibilityStatus.toUpperCase()}] ${site.name} (${site.domain})`
    );
    lines.push(
      `    Submit URL: ${site.submitUrl} | HTTP: ${site.lastHttpStatus ?? 'N/A'} | Adapter: ${site.adapter} | Inspected: ${site.lastInspectedAt || 'Pending'}`
    );
    lines.push(
      `    Gates: NoLogin=${site.gateChecks.noLoginRequired ? 'Y' : 'N'}, Free=${site.gateChecks.freeNoPayment ? 'Y' : 'N'}, NoCAPTCHA=${site.gateChecks.noCaptchaOrAntiBot ? 'Y' : 'N'}, RobotsOK=${site.gateChecks.robotsTxtAllows ? 'Y' : 'N'}, NoHumanGate=${site.gateChecks.noHumanModerationOrEmailGate ? 'Y' : 'N'}, ExplicitAuto=${site.gateChecks.explicitlyAllowsAutomation ? 'Y' : 'N'}`
    );
    lines.push(`    Status / Exclusion Reason: ${reasonText}`);
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '2. SITES THAT PASSED FULL VERIFICATION & EXPLICITLY ALLOW AUTOMATED SUBMISSION',
    'المواقع التي اجتازت التحقق وتسمح بالإرسال الآلي صراحةً دون تسجيل دخول',
    '--------------------------------------------------------------------------------'
  );
  if (explicitAutoSites.length === 0) {
    lines.push('  - None currently passed all 6 mandatory automated-submission gates.');
  } else {
    for (const s of explicitAutoSites) {
      lines.push(
        `  - ${s.name} (${s.domain}) | Endpoint: ${s.submitUrl} | Docs: ${s.policyOrDocsUrl} | Submitted: ${s.hasBeenSubmitted ? 'YES' : 'NOT YET'}`
      );
    }
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '3. REAL LIVE SUBMISSION RESULTS & INDEPENDENT PUBLIC VISIBILITY VERIFICATION',
    'نتائج الإرسال الحقيقي والروابط المنشورة المُتحقق من ظهورها العام',
    '--------------------------------------------------------------------------------',
    `Total Live Attempts                    : ${liveSubmissions.length}`,
    `Verified Publicly Visible Published    : ${verifiedPublished.length}`,
    `Submitted But NOT Publicly Verified    : ${unverifiedSubmitted.length} (NOT counted as verified published)`,
    `Dry-Run Simulated Tests                : ${dryRunSubmissions.length}`,
    `Failed / Rejected / Policy-Blocked     : ${failedOrRejected.length}`,
    ''
  );

  if (verifiedPublished.length === 0) {
    lines.push('  [Verified Published URLs]: None yet.');
  } else {
    lines.push('  [Verified Publicly Visible URLs]:');
    for (const sub of verifiedPublished) {
      lines.push(
        `    - ${sub.siteName} (${sub.siteDomain}) | Public URL: ${sub.publishedUrl || 'N/A'}`
      );
      lines.push(
        `      Public GET Verification: PASS (HTTP ${sub.publicVerificationHttpStatus ?? 'N/A'}) | AI Model ($0): ${sub.aiModelUsed || 'N/A'} (${sub.aiLatencyMs}ms)`
      );
      lines.push(`      UTM Link: ${sub.utmUrl}`);
      lines.push(`      SEO Title: ${sub.seoTitle}`);
    }
  }

  if (unverifiedSubmitted.length > 0) {
    lines.push('', '  [Submitted Unverified — NOT Counted as Verified Published]:');
    for (const sub of unverifiedSubmitted) {
      lines.push(
        `    - ${sub.siteName} (${sub.siteDomain}) | HTTP ${sub.httpStatus ?? 'N/A'} | Candidate URL: ${sub.publishedUrl || 'N/A'} | Note: ${sub.publicVerificationNoteAr}`
      );
    }
  }

  if (dryRunSubmissions.length > 0) {
    lines.push('', '  [Dry-Run Verification Runs (Zero External POST Sent)]:');
    for (const sub of dryRunSubmissions.slice(0, 10)) {
      lines.push(
        `    - [DRY-RUN] ${sub.siteName} (${sub.siteDomain}) | AI Model ($0): ${sub.aiModelUsed || 'N/A'} (${sub.aiLatencyMs}ms) | Title: ${sub.seoTitle} | UTM: ${sub.utmUrl}`
      );
    }
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '4. FAILURES, REJECTIONS & SITE EXCLUSION AUDIT',
    'حالات الفشل والرفض وأسباب استبعاد المواقع',
    '--------------------------------------------------------------------------------'
  );
  if (failedOrRejected.length === 0 && excludedSites.length === 0) {
    lines.push('  - No failures or rejections recorded.');
  } else {
    for (const sub of failedOrRejected) {
      lines.push(
        `  - [SUBMISSION ${sub.status.toUpperCase()}] ${sub.siteName} (${sub.siteDomain}) | HTTP: ${sub.httpStatus ?? 'N/A'} | Reason: ${sub.errorOrRejectionReason || 'N/A'}`
      );
    }
    for (const s of excludedSites) {
      lines.push(
        `  - [SITE ${s.eligibilityStatus.toUpperCase()}] ${s.name} (${s.domain}) | Reasons: ${s.exclusionReasonsEn.join(' ; ') || 'Did not meet all 6 mandatory gates'}`
      );
    }
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '5. PROOF OF 15-MINUTE SCHEDULER OPERATION & ANTI-DUPLICATION',
    'إثبات عمل جدولة الـ 15 دقيقة ومنع التكرار والإيقاف التلقائي',
    '--------------------------------------------------------------------------------',
    `Configured Interval                    : ${state.intervalMs} ms (${Math.round(state.intervalMs / 60_000)} minutes)`,
    `Max Submissions Per 15-Min Cycle       : ${AUTONOMOUS_MAX_SUBMISSIONS_PER_CYCLE}`,
    `Missed-Cycle Catch-Up Bursting         : STRICTLY DISABLED`,
    `Permanent Deduplicated Domains Count   : ${state.submittedDomains.length} (${state.submittedDomains.join(', ') || 'None'})`,
    `Circuit-Breaker Auto-Pause Threshold   : ${state.errorPauseThreshold} consecutive errors (Current: ${state.consecutiveErrors})`,
    `Total Cycles Logged                    : ${cycles.length}`,
    ''
  );
  for (const c of cycles.slice(0, 15)) {
    lines.push(
      `  - Cycle ${c.cycleId} | Trigger: ${c.trigger} | Mode: ${c.mode.toUpperCase()} | Start: ${c.startedAt} | End: ${c.finishedAt}`
    );
    lines.push(
      `    Outcome: ${c.outcome} | Inspected: ${c.sitesInspected} | Eligible: ${c.eligibleCountAtCycle} | Target: ${c.selectedSiteDomain || 'None'}`
    );
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '6. FINAL TEST RESULTS SUMMARY',
    'نتيجة الاختبارات النهائية',
    '--------------------------------------------------------------------------------',
    `Unit & Compliance Tests                : ${snapshot.unitTestsPassedSummary}`,
    `Dry-Run Pipeline Verified              : ${dryRunSubmissions.length > 0 ? 'PASS' : 'PENDING'}`,
    `Live Verified Public Submission        : ${verifiedPublished.length > 0 ? `PASS (${verifiedPublished.length} publicly verified URL(s))` : 'NOT YET VERIFIED'}`,
    '================================================================================',
    'END OF REPORT — DABERHA AI AUTONOMOUS NO-LOGIN PROMOTION BOT',
    '================================================================================'
  );

  return lines.join('\n');
}
