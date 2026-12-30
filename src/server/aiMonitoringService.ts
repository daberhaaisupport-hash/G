/**
 * DABERHA AI Site Intelligence Agent — Autonomous QA & Support Agent Service
 *
 * Strictly enforces:
 * - Runs on Backend every 15 minutes (survives browser close & server restarts via PostgreSQL state + lock)
 * - 10 real QA monitoring categories against local loopback (zero SSRF, zero AI Studio preview dependency)
 * - Uses ONLY verified $0.00 free AI engines (`executeFreeMultiEngineText`) — zero paid models or fallback
 * - Creates independent Support Tickets in `support_tickets` under `DABERHA AI Monitoring` (`userId: null`)
 *   with ZERO fake user accounts created and ZERO impersonation of real users
 * - Smart fingerprint + similarity deduplication (updates open ticket / reopens closed ticket if issue recurs)
 * - Aggressive secret/PII redaction on all logs, findings, and tickets
 * - Strict read-only safety boundary: NEVER modifies production files, deletes users, alters subscriptions/billing,
 *   alters API keys, or executes auto-fixes
 */

import crypto from 'crypto';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  adminLogs,
  aiMonitoringFindings,
  aiMonitoringIssues,
  aiMonitoringRuns,
  aiMonitoringSettings,
  apiRequestLogs,
  otpDeliveryLogs,
  pmProjectFiles,
  siteSettings,
  supportMessages,
  supportNotifications,
  supportTickets,
  users,
} from '../db/schema.ts';
import {
  buildMonitoringFollowUpMessage,
  buildStructuredMonitoringTicketBody,
  computeIssueFingerprint,
  computeNextScheduledRun,
  decideDuplicateAction,
  DEFAULT_MONITORING_INTERVAL_MINUTES,
  formatBaghdadTimestamp,
  isLockActive,
  isSuggestionIssueType,
  mapMonitoringTypeToSupportCategory,
  MAX_MONITORING_RETRIES,
  MONITORING_AGENT_KEY,
  MONITORING_AGENT_NAME,
  MONITORING_LOCK_TTL_MS,
  MONITORING_REPORTER_EMAIL,
  MONITORING_REPORTER_NAME,
  MONITORING_RETRY_DELAY_MS,
  normalizeAffectedPage,
  normalizeMonitoringText,
  parseAiMonitoringAnalysisJson,
  redactSensitiveTelemetry,
  type MonitoringCheckCategory,
  type MonitoringFindingCandidate,
  type TrackedIssueSnapshot,
} from '../utils/aiMonitoringLogic.ts';
import { formatTicketCode, validateSupportAttachment } from '../utils/supportLogic.ts';
import { getPublicAndroidReleaseStatus } from './androidReleaseService.ts';
import { discoverAllVerifiedFreeCandidates, executeFreeMultiEngineText } from './freeEngineHub.ts';
import { logSecurityEvent } from './security.ts';
import { getSupportEmailConfigStatus } from './supportEmail.ts';
import { emitSupportToAdmins, emitSupportToUser } from './supportRealtime.ts';

// =========================================================================
// 1. IN-MEMORY SERVER ERROR RING BUFFER (REDACTED)
// =========================================================================

export interface MonitoredServerError {
  id: number;
  timestampIso: string;
  method: string;
  path: string;
  statusCode: number;
  message: string;
}

const MAX_ERROR_BUFFER = 60;
const serverErrorRingBuffer: MonitoredServerError[] = [];
let serverErrorSeq = 1;

export function recordServerErrorForMonitoring(params: {
  method: string;
  path: string;
  statusCode: number;
  message: string;
}): void {
  const entry: MonitoredServerError = {
    id: serverErrorSeq++,
    timestampIso: new Date().toISOString(),
    method: String(params.method || 'UNKNOWN').toUpperCase().slice(0, 12),
    path: normalizeAffectedPage(params.path || '/'),
    statusCode: Number(params.statusCode) || 500,
    message: redactSensitiveTelemetry(params.message || 'Unhandled server error').slice(0, 320),
  };
  serverErrorRingBuffer.unshift(entry);
  if (serverErrorRingBuffer.length > MAX_ERROR_BUFFER) {
    serverErrorRingBuffer.length = MAX_ERROR_BUFFER;
  }
}

export function getRecentServerErrorsForMonitoring(windowMinutes = 60): MonitoredServerError[] {
  const cutoff = Date.now() - windowMinutes * 60 * 1000;
  return serverErrorRingBuffer.filter((e) => Date.parse(e.timestampIso) >= cutoff);
}

// =========================================================================
// 2. SETTINGS SEEDING & HELPERS
// =========================================================================

export async function ensureMonitoringSettingsSeeded(): Promise<typeof aiMonitoringSettings.$inferSelect> {
  const now = new Date();
  const initialNextRun = computeNextScheduledRun(now, DEFAULT_MONITORING_INTERVAL_MINUTES);

  await db
    .insert(aiMonitoringSettings)
    .values({
      agentKey: MONITORING_AGENT_KEY,
      agentName: MONITORING_AGENT_NAME,
      status: 'active',
      intervalMinutes: DEFAULT_MONITORING_INTERVAL_MINUTES,
      isRunning: false,
      nextRunAt: initialNextRun,
      updatedAt: now,
      createdAt: now,
    })
    .onConflictDoNothing({ target: aiMonitoringSettings.agentKey });

  const [row] = await db
    .select()
    .from(aiMonitoringSettings)
    .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY))
    .limit(1);

  return row;
}

function generateRunCode(): string {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MON-${stamp}-${rand}`;
}

interface ProbeCheckResult {
  category: MonitoringCheckCategory;
  name: string;
  target: string;
  passed: boolean;
  statusCode: number | null;
  latencyMs: number;
  detail: string;
}

async function localLoopbackFetch(
  baseUrl: string,
  routePath: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<{ ok: boolean; status: number; latencyMs: number; text: string; headers: Headers; error?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? 8000);
  try {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method: init?.method || 'GET',
      headers: init?.headers,
      body: init?.body,
      redirect: 'manual',
      signal: controller.signal,
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - started,
      text,
      headers: res.headers,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      text: '',
      headers: new Headers(),
      error: redactSensitiveTelemetry(err instanceof Error ? err.message : String(err)),
    };
  } finally {
    clearTimeout(timer);
  }
}

// =========================================================================
// 3. REAL 10-CATEGORY QA SITE INTELLIGENCE PROBE SUITE
// =========================================================================

interface QaProbeSuiteOutput {
  checks: ProbeCheckResult[];
  deterministicFindings: MonitoringFindingCandidate[];
  telemetrySummaryForAi: Record<string, unknown>;
}

async function runTenCategoryQaProbes(port: number): Promise<QaProbeSuiteOutput> {
  const baseUrl = `http://127.0.0.1:${port}`;
  const checks: ProbeCheckResult[] = [];
  const findings: MonitoringFindingCandidate[] = [];
  const detectedAtIso = new Date().toISOString();

  // ---- CATEGORY 1: CORE PAGES ----
  const corePages = [
    '/',
    '/tools/chat',
    '/pricing',
    '/api-center',
    '/support',
    '/giveaway',
    '/guides',
    '/download',
    '/free-ai',
  ];

  const pageHtmlMap = new Map<string, { status: number; html: string; latencyMs: number }>();

  for (const pagePath of corePages) {
    const res = await localLoopbackFetch(baseUrl, pagePath, {
      headers: { Accept: 'text/html' },
      timeoutMs: 9000,
    });
    pageHtmlMap.set(pagePath, { status: res.status, html: res.text, latencyMs: res.latencyMs });

    const hasTitle = /<title>[^<]+<\/title>/i.test(res.text);
    const hasRoot = /id=["']root["']/i.test(res.text);
    const passed = res.status === 200 && hasTitle && hasRoot;

    checks.push({
      category: 'pages',
      name: `Core Page ${pagePath}`,
      target: pagePath,
      passed,
      statusCode: res.status,
      latencyMs: res.latencyMs,
      detail: passed
        ? `HTTP 200 HTML (${res.latencyMs}ms)`
        : res.error || `HTTP ${res.status} (title=${hasTitle}, root=${hasRoot})`,
    });

    if (!passed) {
      findings.push({
        checkCategory: 'pages',
        issueType: 'Bug Report',
        priority: pagePath === '/' ? 'urgent' : 'high',
        affectedPage: pagePath,
        title: `فشل تحميل الصفحة الأساسية ${pagePath}`,
        description: `أظهر الفحص الآلي أن المسار ${pagePath} لم يُرجع استجابة HTML سليمة (HTTP ${res.status}) أو يفتقد عناصر التهيئة الأساسية (#root / <title>).`,
        reproductionSteps: `1. إرسال طلب GET إلى المسار ${pagePath}.\n2. ملاحظة رمز الاستجابة وبنية HTML المرجعة.`,
        evidence: `HTTP Status: ${res.status} | Latency: ${res.latencyMs}ms | hasTitle=${hasTitle} | hasRoot=${hasRoot}${res.error ? ` | Error: ${res.error}` : ''}`,
        proposedSolution: `مراجعة توجيه المسار ${pagePath} في الخادم (server.ts) وملف ssrSeoHtml.ts والتأكد من بناء dist/index.html بشكل سليم.`,
        detectedAtIso,
      });
    }
  }

  // ---- CATEGORY 2: LINKS & NAVIGATION / SEO ----
  const navTargets = [
    { path: '/robots.txt', validate: (t: string) => /User-agent:/i.test(t) && /Sitemap:/i.test(t) },
    { path: '/sitemap.xml', validate: (t: string) => /<urlset/i.test(t) && /\/api-center/i.test(t) },
    { path: '/ads.txt', validate: (t: string) => /google\.com/i.test(t) },
  ];

  for (const target of navTargets) {
    const res = await localLoopbackFetch(baseUrl, target.path, { timeoutMs: 6000 });
    const valid = res.status === 200 && target.validate(res.text);
    checks.push({
      category: 'navigation',
      name: `Navigation & Crawl Asset ${target.path}`,
      target: target.path,
      passed: valid,
      statusCode: res.status,
      latencyMs: res.latencyMs,
      detail: valid ? `HTTP 200 valid (${res.latencyMs}ms)` : `HTTP ${res.status} invalid or incomplete`,
    });
    if (!valid) {
      findings.push({
        checkCategory: 'navigation',
        issueType: 'Technical Issue',
        priority: 'medium',
        affectedPage: target.path,
        title: `خلل في ملف التوجيه والفهرسة ${target.path}`,
        description: `الملف ${target.path} لم يستجب بالحالة 200 أو محتواه لا يطابق الصيغة المطلوبة للروابط والتنقل والفهرسة.`,
        reproductionSteps: `1. إرسال طلب GET إلى ${target.path}.\n2. فحص رمز الحالة ومحتوى الملف.`,
        evidence: `HTTP Status: ${res.status} | Length: ${res.text.length} bytes | Latency: ${res.latencyMs}ms`,
        proposedSolution: `مراجعة معالج المسار ${target.path} في server.ts والتأكد من تضمين جميع الصفحات العامة مثل /api-center في sitemap.xml.`,
        detectedAtIso,
      });
    }
  }

  // ---- CATEGORY 3: AUTH & CHAT ENGINE READINESS ----
  const authMeRes = await localLoopbackFetch(baseUrl, '/api/auth/me', { timeoutMs: 6000 });
  let authMeJsonOk = false;
  try {
    JSON.parse(authMeRes.text);
    authMeJsonOk = true;
  } catch {
    authMeJsonOk = false;
  }
  const authMePassed = (authMeRes.status === 401 || authMeRes.status === 200) && authMeJsonOk;
  checks.push({
    category: 'auth_chat',
    name: 'Auth Session Endpoint (/api/auth/me)',
    target: '/api/auth/me',
    passed: authMePassed,
    statusCode: authMeRes.status,
    latencyMs: authMeRes.latencyMs,
    detail: authMePassed ? `HTTP ${authMeRes.status} JSON OK (${authMeRes.latencyMs}ms)` : `Unexpected HTTP ${authMeRes.status}`,
  });
  if (!authMePassed) {
    findings.push({
      checkCategory: 'auth_chat',
      issueType: 'Bug Report',
      priority: 'urgent',
      affectedPage: '/api/auth/me',
      title: 'خلل في استجابة نقطة التحقق من جلسة المستخدم (/api/auth/me)',
      description: `نقطة النهاية /api/auth/me أعادت حالة غير متوقعة (${authMeRes.status}) أو صيغة غير JSON مما يؤثر على تسجيل الدخول واستمرارية الجلسات.`,
      reproductionSteps: '1. إرسال طلب GET إلى /api/auth/me بدون كوكي جلسة.\n2. التحقق من عودة JSON بحالة 401.',
      evidence: `HTTP Status: ${authMeRes.status} | JSON Valid: ${authMeJsonOk} | Latency: ${authMeRes.latencyMs}ms`,
      proposedSolution: 'فحص authRoutes.ts و authMiddleware.ts والتأكد من اتصال قاعدة البيانات لجدول sessions.',
      detectedAtIso,
    });
  }

  const loginValRes = await localLoopbackFetch(baseUrl, '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
    timeoutMs: 6000,
  });
  const loginValPassed = loginValRes.status === 400;
  checks.push({
    category: 'auth_chat',
    name: 'Login Input Validation (/api/auth/login)',
    target: '/api/auth/login',
    passed: loginValPassed,
    statusCode: loginValRes.status,
    latencyMs: loginValRes.latencyMs,
    detail: loginValPassed ? `HTTP 400 validation enforced (${loginValRes.latencyMs}ms)` : `Unexpected HTTP ${loginValRes.status}`,
  });
  if (!loginValPassed) {
    findings.push({
      checkCategory: 'auth_chat',
      issueType: loginValRes.status >= 500 ? 'Bug Report' : 'Security Finding',
      priority: 'high',
      affectedPage: '/api/auth/login',
      title: 'استجابة غير متوقعة في التحقق من مدخلات تسجيل الدخول',
      description: `عند إرسال طلب فارغ إلى /api/auth/login، أعاد الخادم حالة ${loginValRes.status} بدلاً من 400.`,
      reproductionSteps: '1. إرسال POST /api/auth/login بجسم JSON فارغ {}.\n2. توقع استجابة 400 برسالة تحقق واضحة.',
      evidence: `HTTP Status: ${loginValRes.status} | Latency: ${loginValRes.latencyMs}ms`,
      proposedSolution: 'مراجعة مخطط التحقق Zod في src/server/routes/authRoutes.ts لمسار /login.',
      detectedAtIso,
    });
  }

  // Free AI Chat Engine Readiness (strictly $0 verified catalog)
  let verifiedFreeModelsCount = 0;
  let activeFreeProviders: string[] = [];
  try {
    const discovery = await discoverAllVerifiedFreeCandidates(false);
    const activeCandidates = discovery.candidates.filter(
      (c) => c.hasValidApiKey && c.providerEnabled && c.quotaAvailable && !c.onCooldown
    );
    verifiedFreeModelsCount = activeCandidates.length;
    activeFreeProviders = Array.from(new Set(activeCandidates.map((c) => c.provider)));
  } catch {
    verifiedFreeModelsCount = 0;
  }

  const chatEnginePassed = verifiedFreeModelsCount > 0;
  checks.push({
    category: 'auth_chat',
    name: 'Verified Free AI Chat Engines ($0)',
    target: '/tools/chat',
    passed: chatEnginePassed,
    statusCode: chatEnginePassed ? 200 : 503,
    latencyMs: 0,
    detail: chatEnginePassed
      ? `${verifiedFreeModelsCount} verified $0 models active (${activeFreeProviders.join(', ')})`
      : 'No active verified $0 AI models available',
  });
  if (!chatEnginePassed) {
    findings.push({
      checkCategory: 'auth_chat',
      issueType: 'Technical Issue',
      priority: 'urgent',
      affectedPage: '/tools/chat',
      title: 'توقف جميع محركات الذكاء الاصطناعي المجانية النشطة للمحادثات',
      description: 'لم يعثر نظام الفحص على أي نموذج ذكاء اصطناعي مجاني ($0) جاهز ونشط حالياً للرد على محادثات المستخدمين.',
      reproductionSteps: '1. فحص كتالوج المحركات المجانية عبر discoverAllVerifiedFreeCandidates().\n2. التحقق من مفاتيح Groq / Gemini / OpenRouter في Secrets.',
      evidence: `Active verified $0 models: 0 | Providers: none`,
      proposedSolution: 'التحقق من صلاحية مفاتيح GROQ_API_KEY و GEMINI_API_KE و OPENROUTER_API_KEY وتجديد الحصص المتاحة.',
      detectedAtIso,
    });
  }

  // ---- CATEGORY 4: API ENDPOINTS ----
  const healthRes = await localLoopbackFetch(baseUrl, '/api/health', { timeoutMs: 6000 });
  let healthJson: { ok?: boolean; db?: { ok?: boolean; latencyMs?: number } } | null = null;
  try {
    healthJson = JSON.parse(healthRes.text);
  } catch {
    healthJson = null;
  }
  const healthPassed = healthRes.status === 200 && Boolean(healthJson?.ok) && Boolean(healthJson?.db?.ok);
  checks.push({
    category: 'api_endpoints',
    name: 'Platform Health & Cloud SQL Ping (/api/health)',
    target: '/api/health',
    passed: healthPassed,
    statusCode: healthRes.status,
    latencyMs: healthRes.latencyMs,
    detail: healthPassed
      ? `Healthy (DB ${healthJson?.db?.latencyMs ?? '?'}ms)`
      : `Degraded HTTP ${healthRes.status}`,
  });
  if (!healthPassed) {
    findings.push({
      checkCategory: 'api_endpoints',
      issueType: 'Technical Issue',
      priority: 'urgent',
      affectedPage: '/api/health',
      title: 'فشل فحص صحة الخادم أو اتصال قاعدة البيانات (/api/health)',
      description: `أعاد المسار /api/health حالة ${healthRes.status} مما يشير إلى بطء أو تعذر اتصال قاعدة البيانات Cloud SQL.`,
      reproductionSteps: '1. إرسال طلب GET /api/health.\n2. التحقق من ok=true و db.ok=true.',
      evidence: `HTTP Status: ${healthRes.status} | Latency: ${healthRes.latencyMs}ms | Payload: ${redactSensitiveTelemetry(healthRes.text).slice(0, 260)}`,
      proposedSolution: 'فحص حالة Cloud SQL Instance واختبار تجمع الاتصالات (pool) في src/db/index.ts.',
      detectedAtIso,
    });
  }

  const modelsRes = await localLoopbackFetch(baseUrl, '/api/v1/models', { timeoutMs: 7000 });
  let modelsDataCount = 0;
  try {
    const parsed = JSON.parse(modelsRes.text) as { data?: unknown[] };
    modelsDataCount = Array.isArray(parsed.data) ? parsed.data.length : 0;
  } catch {
    modelsDataCount = 0;
  }
  const modelsCors = Boolean(modelsRes.headers.get('access-control-allow-origin'));
  const modelsPassed = modelsRes.status === 200 && modelsDataCount > 0 && modelsCors;
  checks.push({
    category: 'api_endpoints',
    name: 'Developer API Models Catalog (/api/v1/models)',
    target: '/api/v1/models',
    passed: modelsPassed,
    statusCode: modelsRes.status,
    latencyMs: modelsRes.latencyMs,
    detail: modelsPassed
      ? `${modelsDataCount} models, CORS OK (${modelsRes.latencyMs}ms)`
      : `HTTP ${modelsRes.status}, models=${modelsDataCount}, cors=${modelsCors}`,
  });
  if (!modelsPassed) {
    findings.push({
      checkCategory: 'api_endpoints',
      issueType: 'Bug Report',
      priority: 'high',
      affectedPage: '/api/v1/models',
      title: 'خلل في بوابة المطورين /api/v1/models أو ترويسات CORS',
      description: `فشل المسار /api/v1/models في إعادة قائمة النماذج المجانية مع ترويسات CORS السليمة.`,
      reproductionSteps: '1. إرسال GET /api/v1/models.\n2. التحقق من HTTP 200 ومصفوفة data وترويسة Access-Control-Allow-Origin.',
      evidence: `HTTP Status: ${modelsRes.status} | Models Count: ${modelsDataCount} | CORS Present: ${modelsCors} | Latency: ${modelsRes.latencyMs}ms`,
      proposedSolution: 'مراجعة src/server/routes/apiGatewayRoutes.ts وجدول api_model_configs.',
      detectedAtIso,
    });
  }

  // Unauthenticated POST /api/v1/chat/completions must strictly return 401 JSON (never 200 or 302 HTML!)
  const unauthApiRes = await localLoopbackFetch(baseUrl, '/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'daberha-auto', messages: [{ role: 'user', content: 'ping' }] }),
    timeoutMs: 6000,
  });
  let unauthApiIsJson = false;
  try {
    const parsed = JSON.parse(unauthApiRes.text) as { error?: { code?: string } };
    unauthApiIsJson = Boolean(parsed?.error);
  } catch {
    unauthApiIsJson = false;
  }
  const unauthApiPassed = unauthApiRes.status === 401 && unauthApiIsJson;
  checks.push({
    category: 'api_endpoints',
    name: 'Developer API Auth Gate (/api/v1/chat/completions)',
    target: '/api/v1/chat/completions',
    passed: unauthApiPassed,
    statusCode: unauthApiRes.status,
    latencyMs: unauthApiRes.latencyMs,
    detail: unauthApiPassed ? `401 OpenAI JSON enforced (${unauthApiRes.latencyMs}ms)` : `Unexpected HTTP ${unauthApiRes.status}`,
  });
  if (!unauthApiPassed) {
    findings.push({
      checkCategory: 'api_endpoints',
      issueType: 'Security Finding',
      priority: 'urgent',
      affectedPage: '/api/v1/chat/completions',
      title: 'خلل في بوابة المصادقة لطلبات API بدون مفتاح Bearer',
      description: `لم تُرجع بوابة المطورين /api/v1/chat/completions استجابة 401 بصيغة JSON عند إرسال طلب غير مصادق عليه.`,
      reproductionSteps: '1. إرسال POST /api/v1/chat/completions بدون ترويسة Authorization.\n2. التحقق من رفض الطلب بحالة 401 JSON.',
      evidence: `HTTP Status: ${unauthApiRes.status} | JSON Error: ${unauthApiIsJson} | Latency: ${unauthApiRes.latencyMs}ms`,
      proposedSolution: 'فحص وسيط التحقق من مفتاح API في src/server/routes/apiGatewayRoutes.ts والتأكد من عدم تسرب الطلبات.',
      detectedAtIso,
    });
  }

  // Public API Center Catalog, Giveaway Current, and API 404 JSON Guard
  const auxApiChecks = [
    { path: '/api/api-center/public-catalog', expectedStatus: 200 },
    { path: '/api/giveaway/current', expectedStatus: 200 },
    { path: '/api/nonexistent-monitoring-probe', expectedStatus: 404 },
  ];
  for (const aux of auxApiChecks) {
    const res = await localLoopbackFetch(baseUrl, aux.path, { timeoutMs: 6000 });
    let isJson = false;
    try {
      JSON.parse(res.text);
      isJson = true;
    } catch {
      isJson = false;
    }
    const passed = res.status === aux.expectedStatus && isJson;
    checks.push({
      category: 'api_endpoints',
      name: `API Contract ${aux.path}`,
      target: aux.path,
      passed,
      statusCode: res.status,
      latencyMs: res.latencyMs,
      detail: passed ? `HTTP ${res.status} JSON OK (${res.latencyMs}ms)` : `Expected ${aux.expectedStatus} JSON, got ${res.status}`,
    });
    if (!passed) {
      findings.push({
        checkCategory: 'api_endpoints',
        issueType: 'Bug Report',
        priority: 'high',
        affectedPage: aux.path,
        title: `فشل عقد استجابة نقطة النهاية ${aux.path}`,
        description: `نقطة النهاية ${aux.path} أعادت HTTP ${res.status} (JSON=${isJson}) بدلاً من ${aux.expectedStatus} JSON.`,
        reproductionSteps: `1. إرسال طلب GET إلى ${aux.path}.\n2. التحقق من رمز الاستجابة وصيغة JSON.`,
        evidence: `HTTP Status: ${res.status} | Expected: ${aux.expectedStatus} | JSON Valid: ${isJson} | Latency: ${res.latencyMs}ms`,
        proposedSolution: `مراجعة معالج المسار ${aux.path} ووسيط API 404 في server.ts.`,
        detectedAtIso,
      });
    }
  }

  // ---- CATEGORY 5: JAVASCRIPT & SERVER ERROR LOGS ----
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentBufferedErrors = getRecentServerErrorsForMonitoring(60);

  const [api5xxRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(apiRequestLogs)
    .where(and(gte(apiRequestLogs.httpStatus, 500), gte(apiRequestLogs.createdAt, oneHourAgo)));
  const api5xxCount = api5xxRow?.count ?? 0;

  const [otpFailedRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(otpDeliveryLogs)
    .where(
      and(
        inArray(otpDeliveryLogs.status, ['failed', 'not_configured']),
        gte(otpDeliveryLogs.createdAt, oneHourAgo)
      )
    );
  const otpFailedCount = otpFailedRow?.count ?? 0;

  const [secAlertRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(adminLogs)
    .where(and(eq(adminLogs.severity, 'security'), gte(adminLogs.createdAt, oneHourAgo)));
  const recentSecurityAlertsCount = secAlertRow?.count ?? 0;

  const logsHealthy = recentBufferedErrors.length === 0 && api5xxCount === 0 && otpFailedCount === 0 && recentSecurityAlertsCount < 15;
  checks.push({
    category: 'js_server_logs',
    name: 'Server Logs, 5xx API Errors & OTP Delivery Audit',
    target: '/admin',
    passed: logsHealthy,
    statusCode: logsHealthy ? 200 : 500,
    latencyMs: 0,
    detail: `5xxExpress=${recentBufferedErrors.length}, api5xx(1h)=${api5xxCount}, otpFailures(1h)=${otpFailedCount}, secEvents(1h)=${recentSecurityAlertsCount}`,
  });

  if (recentBufferedErrors.length > 0) {
    const sample = recentBufferedErrors
      .slice(0, 3)
      .map((e) => `[${e.timestampIso}] ${e.method} ${e.path} -> HTTP ${e.statusCode}: ${e.message}`)
      .join('\n');
    findings.push({
      checkCategory: 'js_server_logs',
      issueType: 'Bug Report',
      priority: 'high',
      affectedPage: recentBufferedErrors[0].path,
      title: `رصد أخطاء خادم غير معالجة (${recentBufferedErrors.length} خلال الساعة الماضية)`,
      description: `سجّل معالج الأخطاء العام في الخادم ${recentBufferedErrors.length} خطأ خلال آخر 60 دقيقة مما قد يؤثر على استقرار بعض الطلبات.`,
      reproductionSteps: `1. مراجعة المسار ${recentBufferedErrors[0].path}.\n2. تتبّع الطلبات المشابهة وفحص سجلات الخادم.`,
      evidence: redactSensitiveTelemetry(sample),
      proposedSolution: 'إضافة معالجة صريحة للأخطاء والتحقق من المدخلات في المسار المتأثر لمنع وصول استثناءات غير معالجة إلى المعالج العام.',
      detectedAtIso,
    });
  }

  if (api5xxCount > 0) {
    findings.push({
      checkCategory: 'js_server_logs',
      issueType: 'Technical Issue',
      priority: 'high',
      affectedPage: '/api/v1/chat/completions',
      title: `رصد أخطاء 5xx في بوابة DABERHA API خلال الساعة الأخيرة`,
      description: `سجّل جدول api_request_logs عدد ${api5xxCount} استجابة بحالة 5xx خلال آخر 60 دقيقة.`,
      reproductionSteps: '1. مراجعة سجل طلبات API في تبويب DABERHA API CENTER.\n2. فحص حالة المزودين المجانيين المرتبطين.',
      evidence: `api_request_logs (http_status >= 500 in last 60m): ${api5xxCount}`,
      proposedSolution: 'فحص مهلة الاتصال بالمزودين المجانيين وتفعيل التحويل التلقائي لمحرك بديل في apiGatewayRoutes.ts.',
      detectedAtIso,
    });
  }

  if (otpFailedCount > 0) {
    findings.push({
      checkCategory: 'js_server_logs',
      issueType: 'Technical Issue',
      priority: 'high',
      affectedPage: '/verify-otp',
      title: 'فشل إرسال رموز التحقق البريدية (OTP) خلال الساعة الأخيرة',
      description: `سجّل نظام البريد ${otpFailedCount} محاولة إرسال OTP فاشلة أو غير مهيأة خلال آخر 60 دقيقة.`,
      reproductionSteps: '1. الانتقال إلى لوحة الإدارة > أمان OTP.\n2. مراجعة سجل تسليم OTP وحالة إعدادات SMTP.',
      evidence: `otp_delivery_logs failed/not_configured (last 60m): ${otpFailedCount}`,
      proposedSolution: 'التحقق من متغيرات SMTP_HOST و SMTP_USER و SMTP_PASS في إعدادات Secrets وإجراء اختبار إرسال فوري.',
      detectedAtIso,
    });
  }

  if (recentSecurityAlertsCount >= 15) {
    findings.push({
      checkCategory: 'js_server_logs',
      issueType: 'Security Finding',
      priority: 'high',
      affectedPage: '/admin',
      title: 'ارتفاع غير اعتيادي في التنبيهات الأمنية خلال الساعة الأخيرة',
      description: `تم تسجيل ${recentSecurityAlertsCount} حدثاً أمنياً في جدول admin_logs خلال آخر 60 دقيقة.`,
      reproductionSteps: '1. فتح لوحة الإدارة > السجلات الأمنية.\n2. تصفية الأحداث ذات الخطورة security ومراجعة الأنماط المتكررة.',
      evidence: `admin_logs severity=security (last 60m): ${recentSecurityAlertsCount}`,
      proposedSolution: 'مراجعة عناوين IP المتكررة والتأكد من فاعلية حدود المعدل (Rate Limiting) وسياسات حظر المحاولات المتكررة.',
      detectedAtIso,
    });
  }

  // ---- CATEGORY 6: FILE UPLOAD & ANALYSIS VALIDATION ----
  const validPngBase64 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const spoofedPngBase64 = 'data:image/png;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==';
  const validCheck = validateSupportAttachment({ dataUrl: validPngBase64, fileName: 'probe.png' });
  const spoofedCheck = validateSupportAttachment({ dataUrl: spoofedPngBase64, fileName: 'evil.png' });

  let pmFilesQueryable = true;
  try {
    await db.select({ count: sql<number>`count(*)::int` }).from(pmProjectFiles);
  } catch {
    pmFilesQueryable = false;
  }

  const uploadPassed = validCheck.ok && !spoofedCheck.ok && pmFilesQueryable;
  checks.push({
    category: 'file_upload',
    name: 'File Upload Magic-Byte Validation & Analysis Storage',
    target: '/support',
    passed: uploadPassed,
    statusCode: uploadPassed ? 200 : 500,
    latencyMs: 0,
    detail: uploadPassed
      ? 'Valid PNG accepted, spoofed payload blocked, pm_project_files OK'
      : `valid=${validCheck.ok}, spoofBlocked=${!spoofedCheck.ok}, storageOk=${pmFilesQueryable}`,
  });

  if (!uploadPassed) {
    findings.push({
      checkCategory: 'file_upload',
      issueType: !spoofedCheck.ok ? 'Technical Issue' : 'Security Finding',
      priority: 'urgent',
      affectedPage: '/support',
      title: 'خلل في فحص أمان رفع الملفات أو تخزين ملفات التحليل',
      description: 'فشل اختبار التحقق من بصمة الملفات (Magic Bytes) أو الوصول إلى جدول ملفات التحليل pm_project_files.',
      reproductionSteps: '1. تشغيل validateSupportAttachment على صورة PNG صالحة ثم على محتوى مموه.\n2. التحقق من استعلام pm_project_files.',
      evidence: `validAccepted=${validCheck.ok} | spoofedRejected=${!spoofedCheck.ok} | pmFilesQueryable=${pmFilesQueryable}`,
      proposedSolution: 'مراجعة دالة validateSupportAttachment في src/utils/supportLogic.ts وفحص صلاحيات جدول pm_project_files.',
      detectedAtIso,
    });
  }

  // ---- CATEGORY 7: PERFORMANCE & RESPONSE SPEED ----
  const slowPages: Array<{ path: string; latencyMs: number }> = [];
  for (const [p, info] of pageHtmlMap.entries()) {
    if (info.latencyMs > 1500) {
      slowPages.push({ path: p, latencyMs: info.latencyMs });
    }
  }
  const dbPingMs = healthJson?.db?.latencyMs ?? 0;
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [avgApiRow] = await db
    .select({ avgMs: sql<number>`coalesce(round(avg(${apiRequestLogs.latencyMs})), 0)::int` })
    .from(apiRequestLogs)
    .where(gte(apiRequestLogs.createdAt, dayAgo));
  const avgApiLatencyMs = avgApiRow?.avgMs ?? 0;

  const perfPassed = slowPages.length === 0 && dbPingMs <= 500 && modelsRes.latencyMs <= 1000 && avgApiLatencyMs <= 6000;
  checks.push({
    category: 'performance',
    name: 'Response Latency & DB Ping Budget',
    target: '/',
    passed: perfPassed,
    statusCode: 200,
    latencyMs: dbPingMs,
    detail: `DB=${dbPingMs}ms, /api/v1/models=${modelsRes.latencyMs}ms, slowPages=${slowPages.length}, apiAvg24h=${avgApiLatencyMs}ms`,
  });

  if (!perfPassed) {
    findings.push({
      checkCategory: 'performance',
      issueType: 'Performance Issue',
      priority: dbPingMs > 800 || slowPages.length >= 3 ? 'high' : 'medium',
      affectedPage: slowPages[0]?.path || '/api/health',
      title: 'تباطؤ ملحوظ في زمن الاستجابة أو استعلام قاعدة البيانات',
      description: `تجاوز زمن الاستجابة الحدود المستهدفة أثناء دورة الفحص (DB Ping: ${dbPingMs}ms، صفحات بطيئة: ${slowPages.length}، /api/v1/models: ${modelsRes.latencyMs}ms).`,
      reproductionSteps: '1. قياس زمن الاستجابة لصفحات الموقع الرئيسية و /api/health.\n2. مقارنة القيم بالحد المستهدف (< 500ms للقاعدة و < 1500ms للصفحات).',
      evidence: `dbPingMs=${dbPingMs} | modelsLatencyMs=${modelsRes.latencyMs} | slowPages=${JSON.stringify(slowPages)} | apiAvg24hMs=${avgApiLatencyMs}`,
      proposedSolution: 'تفعيل التخزين المؤقت للاستعلامات المتكررة ومراجعة فهارس PostgreSQL وتقليل حجم حزم البداية.',
      detectedAtIso,
    });
  }

  // ---- CATEGORY 8: MOBILE & DESKTOP RESPONSIVE COMPATIBILITY ----
  const responsiveAuditPages = ['/', '/api-center', '/support', '/pricing'];
  const responsiveGaps: string[] = [];
  for (const p of responsiveAuditPages) {
    const html = pageHtmlMap.get(p)?.html || '';
    const hasViewport = /<meta[^>]+name=["']viewport["'][^>]+width=device-width/i.test(html);
    const hasRtl = /dir=["']rtl["']/i.test(html);
    const hasLangAr = /lang=["']ar["']/i.test(html);
    if (!hasViewport || !hasRtl || !hasLangAr) {
      responsiveGaps.push(`${p}(viewport=${hasViewport},rtl=${hasRtl},langAr=${hasLangAr})`);
    }
  }
  const responsivePassed = responsiveGaps.length === 0;
  checks.push({
    category: 'responsive_ui',
    name: 'Mobile Viewport & Arabic RTL Compatibility',
    target: '/',
    passed: responsivePassed,
    statusCode: 200,
    latencyMs: 0,
    detail: responsivePassed ? 'Viewport, RTL, and Arabic lang verified across desktop/mobile HTML' : `Gaps: ${responsiveGaps.join(', ')}`,
  });

  if (!responsivePassed) {
    findings.push({
      checkCategory: 'responsive_ui',
      issueType: 'UI/UX Improvement',
      priority: 'high',
      affectedPage: responsiveAuditPages[0],
      title: 'نقص في وسوم توافق الهاتف والاتجاه العربي RTL في صفحات الموقع',
      description: `اكتشف الفحص نقصاً في وسم viewport أو dir="rtl" أو lang="ar" في إحدى الصفحات الأساسية: ${responsiveGaps.join('، ')}.`,
      reproductionSteps: '1. فحص كود HTML المرجع للصفحات الأساسية.\n2. التحقق من وجود <meta name="viewport" content="width=device-width, initial-scale=1.0"> و dir="rtl".',
      evidence: `Responsive gaps detected: ${responsiveGaps.join('; ')}`,
      proposedSolution: 'تثبيت وسوم viewport و dir="rtl" و lang="ar" في index.html وضمان عدم إزالتها أثناء حقن SEO في ssrSeoHtml.ts.',
      detectedAtIso,
    });
  }

  // ---- CATEGORY 9: UX & OPERATIONAL READINESS ANALYSIS (EVIDENCE-BASED) ----
  const uxObservations: string[] = [];

  // 9a. Support email notification readiness
  const supportEmailStatus = getSupportEmailConfigStatus();
  if (!supportEmailStatus.configured) {
    uxObservations.push('support_email_not_configured');
    findings.push({
      checkCategory: 'ux_analysis',
      issueType: 'UI/UX Improvement',
      priority: 'medium',
      affectedPage: '/support',
      title: 'تعطّل إشعارات البريد الإلكتروني لردود الدعم الفني (RESEND_API_KEY غير مهيأ)',
      description:
        'أظهر فحص جاهزية مركز الدعم أن خدمة إرسال رسائل البريد للردود على التذاكر غير مهيأة حالياً، مما يعني أن المستخدمين يرون الرد داخل المنصة فقط دون إشعار بريدي.',
      reproductionSteps:
        '1. فتح لوحة الإدارة > مركز الدعم.\n2. ملاحظة حالة إعداد البريد الإلكتروني لردود التذاكر.',
      evidence: `Support Email Configured: false | Missing Env Vars: ${supportEmailStatus.missingEnvVars.join(', ')}`,
      proposedSolution:
        'إضافة متغير RESEND_API_KEY و SUPPORT_FROM_EMAIL في إعدادات البيئة (Secrets) لتفعيل إرسال إشعارات فورية للمستخدمين عند الرد على تذاكرهم.',
      detectedAtIso,
    });
  }

  // 9b. Stale unanswered user support tickets (> 24 hours)
  const dayAgoCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [staleTicketsRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.source, 'user'),
        eq(supportTickets.status, 'new'),
        eq(supportTickets.isArchived, false),
        lt(supportTickets.createdAt, dayAgoCutoff)
      )
    );
  const staleUserTicketsCount = staleTicketsRow?.count ?? 0;
  if (staleUserTicketsCount > 0) {
    uxObservations.push(`stale_new_tickets=${staleUserTicketsCount}`);
    findings.push({
      checkCategory: 'ux_analysis',
      issueType: 'UI/UX Improvement',
      priority: staleUserTicketsCount >= 5 ? 'high' : 'medium',
      affectedPage: '/support',
      title: `تراكم تذاكر دعم فني جديدة بدون رد لأكثر من 24 ساعة`,
      description: `يوجد حالياً ${staleUserTicketsCount} تذكرة دعم مفتوحة من المستخدمين بحالة "جديدة" مضى عليها أكثر من 24 ساعة دون رد إداري.`,
      reproductionSteps: '1. الدخول إلى لوحة الإدارة > مركز الدعم.\n2. تصفية التذاكر حسب الحالة "جديدة" والترتيب من الأقدم.',
      evidence: `Unanswered user support tickets older than 24h: ${staleUserTicketsCount}`,
      proposedSolution: 'مراجعة التذاكر المتأخرة والرد عليها أو تعيين أولويات واضحة مع تفعيل تنبيهات البريد للرد السريع.',
      detectedAtIso,
    });
  }

  // 9c. Android APK release readiness on /download (check hosted signed APK manifest + site_settings + env)
  const [apkSetting] = await db
    .select()
    .from(siteSettings)
    .where(eq(siteSettings.key, 'android_apk_download_url'))
    .limit(1);
  const publicAndroidRelease = await getPublicAndroidReleaseStatus();
  const hasHostedSignedApk = Boolean(publicAndroidRelease.available && publicAndroidRelease.status === 'ready');
  const hasApkConfigured = Boolean(
    hasHostedSignedApk ||
      (apkSetting?.value && apkSetting.value.trim()) ||
      (process.env.ANDROID_APK_DOWNLOAD_URL && process.env.ANDROID_APK_DOWNLOAD_URL.trim())
  );
  if (!hasApkConfigured) {
    uxObservations.push('android_apk_pending');
    findings.push({
      checkCategory: 'ux_analysis',
      issueType: 'Feature Request',
      priority: 'low',
      affectedPage: '/download',
      title: 'إكمال تجهيز رابط تحميل تطبيق أندرويد (APK) في صفحة التحميل',
      description:
        'صفحة /download متاحة وتعمل بشكل سليم، لكن لم يتم ربط ملف APK رسمي بعد، مما يجعل الزوار يرون حالة "التطبيق قيد التجهيز".',
      reproductionSteps: '1. زيارة صفحة /download.\n2. ملاحظة غياب رابط التحميل المباشر لتطبيق أندرويد.',
      evidence: `android_apk_download_url in site_settings & env & server-releases manifest: empty (placeholder state active)`,
      proposedSolution:
        'رفع نسخة APK موقّعة أو ربط رابط HTTPS مباشر (مثل Cloudflare R2 أو GitHub Releases) من تبويب إعدادات الإدارة لتفعيل التحميل المباشر للمستخدمين.',
      detectedAtIso,
    });
  }

  // 9d. Multi-provider resilience check (single-provider dependency warning)
  if (activeFreeProviders.length === 1) {
    uxObservations.push(`single_free_provider=${activeFreeProviders[0]}`);
    findings.push({
      checkCategory: 'ux_analysis',
      issueType: 'Technical Issue',
      priority: 'medium',
      affectedPage: '/api-center',
      title: `الاعتماد على مزود ذكاء اصطناعي مجاني واحد فقط (${activeFreeProviders[0]})`,
      description: `تعتمد المنصة وبوابة المطورين حالياً على مزود مجاني واحد نشط فقط (${activeFreeProviders[0]})، مما يزيد خطر التوقف المؤقت عند وصول حد الطلبات اليومي.`,
      reproductionSteps: '1. فتح لوحة الإدارة > مركز المحركات.\n2. ملاحظة عدد المزودين المجانيين النشطين.',
      evidence: `Active verified $0 providers count: 1 (${activeFreeProviders[0]}) | Active models: ${verifiedFreeModelsCount}`,
      proposedSolution:
        'تفعيل مزود مجاني ثانٍ (مثل إضافة OPENROUTER_API_KEY أو GEMINI_API_KE إلى جانب GROQ_API_KEY) لضمان استمرارية التحويل التلقائي (Auto-Fallback) دون انقطاع.',
      detectedAtIso,
    });
  }

  checks.push({
    category: 'ux_analysis',
    name: 'UX & Platform Operational Readiness Audit',
    target: '/support',
    passed: uxObservations.length === 0,
    statusCode: 200,
    latencyMs: 0,
    detail:
      uxObservations.length === 0
        ? 'All operational UX checks healthy'
        : `Observed opportunities: ${uxObservations.join(', ')}`,
  });

  const telemetrySummaryForAi = {
    baghdadTime: formatBaghdadTimestamp(),
    corePagesProbed: corePages.length,
    corePagesHealthy: checks.filter((c) => c.category === 'pages' && c.passed).length,
    avgPageLatencyMs: Math.round(
      Array.from(pageHtmlMap.values()).reduce((sum, x) => sum + x.latencyMs, 0) /
        Math.max(1, pageHtmlMap.size)
    ),
    dbPingMs,
    apiModelsCount: modelsDataCount,
    activeFreeProviders,
    verifiedFreeModelsCount,
    expressErrorsLastHour: recentBufferedErrors.length,
    api5xxLastHour: api5xxCount,
    otpFailuresLastHour: otpFailedCount,
    securityEventsLastHour: recentSecurityAlertsCount,
    supportEmailConfigured: supportEmailStatus.configured,
    staleUserSupportTickets24h: staleUserTicketsCount,
    androidApkConfigured: hasApkConfigured,
    deterministicIssuesAlreadyFlagged: findings.map((f) => ({
      issueType: f.issueType,
      affectedPage: f.affectedPage,
      title: f.title,
    })),
  };

  return {
    checks,
    deterministicFindings: findings,
    telemetrySummaryForAi,
  };
}

// =========================================================================
// 4. CATEGORY 10: VERIFIED $0 FREE AI INTELLIGENCE ANALYSIS
// =========================================================================

async function runFreeAiSiteAnalysis(params: {
  telemetry: Record<string, unknown>;
  existingOpenIssueTitles: string[];
  allowNewSuggestions: boolean;
}): Promise<{
  succeeded: boolean;
  modelUsed: string | null;
  providerUsed: string | null;
  summaryAr: string;
  aiFindings: MonitoringFindingCandidate[];
  errorDetail: string | null;
}> {
  const suggestionPolicyRule = params.allowNewSuggestions
    ? '3. اقترح بحد أقصى (1 إلى 2) من التحسينات العملية عالية القيمة (Feature Request أو UI/UX Improvement) المستندة فعلياً إلى حالة المنصة المقاسة دون تكرار أي عنوان مفتوح.'
    : '3. يوجد حالياً عدد كافٍ من اقتراحات التحسين المفتوحة قيد المراجعة؛ أرجع مصفوفة "items": [] فارغة واكتفِ بكتابة ملخص تحليلي دقيق في "summaryAr" عن حالة الفحص الحالية.';

  const systemInstruction = [
    'أنت وكيل الجودة ومحلل المنصة الرسمي (DABERHA AI Site Intelligence Agent) لمنصة DABERHA AI.',
    'مهمتك تحليل نتائج الفحص التقني الحقيقية المرفقة فقط بصيغة JSON صارمة.',
    'قواعد صارمة:',
    '1. ممنوع اختراع أخطاء وهمية غير مدعومة ببيانات الفحص المرفقة.',
    '2. ممنوع تكرار أي مشكلة موجودة مسبقاً في deterministicIssuesAlreadyFlagged أو existingOpenIssueTitles.',
    suggestionPolicyRule,
    '4. اكتب جميع الحقول باللغة العربية الاحترافية الواضحة، واجعل issueType واحداً من القيم الإنجليزية الدقيقة فقط:',
    '   "Bug Report" | "Technical Issue" | "Feature Request" | "UI/UX Improvement" | "Performance Issue" | "Security Finding"',
    '5. اجعل checkCategory واحداً من: "feature_opportunity" | "ux_analysis" | "performance" | "api_endpoints" | "pages".',
    '6. اجعل priority واحداً من: "low" | "medium" | "high" | "urgent".',
    'أرجع JSON فقط بهذا الشكل دون أي نص خارج JSON:',
    '{"summaryAr":"ملخص عربي موجز لحالة المنصة في هذه الدورة","items":[{"checkCategory":"feature_opportunity","issueType":"Feature Request","priority":"medium","affectedPage":"/api-center","title":"عنوان واضح ومختصر","description":"وصف عملي تفصيلي","reproductionSteps":"خطوات المراجعة والتحقق","evidence":"الأدلة من بيانات الفحص","proposedSolution":"الحل العملي المقترح خطوة بخطوة"}]}',
  ].join('\n');

  const prompt = JSON.stringify(
    {
      scanTelemetry: params.telemetry,
      existingOpenIssueTitles: params.existingOpenIssueTitles.slice(0, 25),
      allowNewSuggestions: params.allowNewSuggestions,
    },
    null,
    2
  );

  try {
    const aiRes = await executeFreeMultiEngineText({
      engine: 'auto',
      mode: 'auto',
      jsonMode: true,
      toolSlug: 'site_intelligence_agent',
      systemInstruction,
      prompt,
      timeoutMs: 22_000,
    });

    const parsed = parseAiMonitoringAnalysisJson(aiRes.text);
    if (!parsed) {
      return {
        succeeded: false,
        modelUsed: aiRes.actualModelId,
        providerUsed: aiRes.backingProvider,
        summaryAr: `اكتمل الفحص الآلي وتواصل الوكيل مع النموذج المجاني (${aiRes.actualModelId}) لكن تعذّر تحليل مخرجات JSON.`,
        aiFindings: [],
        errorDetail: 'AI response could not be parsed as valid structured JSON.',
      };
    }

    const aiFindings: MonitoringFindingCandidate[] = params.allowNewSuggestions
      ? parsed.enrichedIssues.slice(0, 2).map((item) => ({
          ...item,
          aiGenerated: true,
          detectedAtIso: new Date().toISOString(),
        }))
      : [];

    return {
      succeeded: true,
      modelUsed: aiRes.actualModelId,
      providerUsed: aiRes.backingProvider,
      summaryAr: parsed.summaryAr,
      aiFindings,
      errorDetail: null,
    };
  } catch (err) {
    const errMsg = redactSensitiveTelemetry(err instanceof Error ? err.message : String(err));
    return {
      succeeded: false,
      modelUsed: null,
      providerUsed: null,
      summaryAr: 'تم إتمام فحوصات المنصة المباشرة؛ تعذّر تشغيل التحليل الذكي عبر المحرك المجاني مؤقتاً.',
      aiFindings: [],
      errorDetail: errMsg,
    };
  }
}

// =========================================================================
// 5. DEDUPLICATED SUPPORT TICKET INTEGRATION (ZERO FAKE USERS)
// =========================================================================

async function notifyAllActiveAdmins(params: {
  ticketId: number;
  notificationType: 'new_ticket' | 'user_reply';
  titleAr: string;
  bodyAr: string;
}): Promise<void> {
  const adminUsers = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));

  if (adminUsers.length === 0) return;

  const inserted = await db
    .insert(supportNotifications)
    .values(
      adminUsers.map((admin) => ({
        recipientId: admin.id,
        ticketId: params.ticketId,
        notificationType: params.notificationType,
        titleAr: params.titleAr,
        bodyAr: params.bodyAr,
        isRead: false,
      }))
    )
    .returning();

  for (const notif of inserted) {
    emitSupportToUser(notif.recipientId, 'support:notification', notif);
  }
}

async function loadTrackedIssuesWithTicketStatus(): Promise<TrackedIssueSnapshot[]> {
  const rows = await db
    .select({
      id: aiMonitoringIssues.id,
      fingerprint: aiMonitoringIssues.fingerprint,
      issueType: aiMonitoringIssues.issueType,
      checkCategory: aiMonitoringIssues.checkCategory,
      affectedPage: aiMonitoringIssues.affectedPage,
      title: aiMonitoringIssues.title,
      normalizedTitle: aiMonitoringIssues.normalizedTitle,
      supportTicketId: aiMonitoringIssues.supportTicketId,
      supportTicketCode: aiMonitoringIssues.supportTicketCode,
      ticketStatus: supportTickets.status,
      ticketArchived: supportTickets.isArchived,
    })
    .from(aiMonitoringIssues)
    .leftJoin(supportTickets, eq(aiMonitoringIssues.supportTicketId, supportTickets.id));

  return rows.map((r) => ({
    ...r,
    ticketArchived: Boolean(r.ticketArchived),
  }));
}

interface UpsertFindingOutcome {
  actionTaken: 'ticket_created' | 'ticket_updated' | 'ticket_reopened';
  ticketId: number;
  ticketCode: string;
  issueId: number;
  fingerprint: string;
}

async function upsertMonitoringFindingIntoSupport(params: {
  runId: number;
  runCode: string;
  finding: MonitoringFindingCandidate;
  existingIssues: TrackedIssueSnapshot[];
}): Promise<UpsertFindingOutcome> {
  const now = new Date();
  const safeFinding: MonitoringFindingCandidate = {
    ...params.finding,
    affectedPage: normalizeAffectedPage(params.finding.affectedPage),
    title: redactSensitiveTelemetry(params.finding.title).slice(0, 175),
    description: redactSensitiveTelemetry(params.finding.description),
    reproductionSteps: redactSensitiveTelemetry(params.finding.reproductionSteps),
    evidence: redactSensitiveTelemetry(params.finding.evidence),
    proposedSolution: redactSensitiveTelemetry(params.finding.proposedSolution),
  };

  const fingerprint = computeIssueFingerprint({
    issueType: safeFinding.issueType,
    checkCategory: safeFinding.checkCategory,
    affectedPage: safeFinding.affectedPage,
    title: safeFinding.title,
  });

  const decision = decideDuplicateAction({
    candidate: safeFinding,
    fingerprint,
    existingIssues: params.existingIssues,
  });

  // CASE A: CREATE NEW INDEPENDENT SUPPORT TICKET UNDER "DABERHA AI Monitoring" (userId: null)
  if (decision.action === 'create_new') {
    const tempCode = `TMP-MON-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const supportCategory = mapMonitoringTypeToSupportCategory(
      safeFinding.issueType,
      safeFinding.checkCategory
    );

    const [createdTicket] = await db
      .insert(supportTickets)
      .values({
        ticketCode: tempCode,
        userId: null, // Strictly NULL — zero fake user accounts created
        userEmail: MONITORING_REPORTER_EMAIL,
        source: 'ai_monitoring',
        reporterName: MONITORING_REPORTER_NAME,
        subject: `[${safeFinding.issueType}] ${safeFinding.title}`.slice(0, 180),
        category: supportCategory,
        status: 'new',
        priority: safeFinding.priority,
        isArchived: false,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const ticketCode = formatTicketCode(createdTicket.id);
    const [ticket] = await db
      .update(supportTickets)
      .set({ ticketCode })
      .where(eq(supportTickets.id, createdTicket.id))
      .returning();

    const ticketBody = buildStructuredMonitoringTicketBody({
      finding: safeFinding,
      fingerprint,
      runCode: params.runCode,
      detectedAt: now,
    });

    await db.insert(supportMessages).values({
      ticketId: ticket.id,
      senderId: null, // Automated monitoring reporter (no fake user ID)
      senderRole: 'user',
      messageContent: ticketBody,
      readAt: null,
      createdAt: now,
    });

    // Upsert canonical issue row
    const [existingByFp] = await db
      .select()
      .from(aiMonitoringIssues)
      .where(eq(aiMonitoringIssues.fingerprint, fingerprint))
      .limit(1);

    let issueRow: typeof aiMonitoringIssues.$inferSelect;
    if (existingByFp) {
      const [updatedIssue] = await db
        .update(aiMonitoringIssues)
        .set({
          priority: safeFinding.priority,
          title: safeFinding.title,
          normalizedTitle: normalizeMonitoringText(safeFinding.title),
          description: safeFinding.description,
          lastEvidence: safeFinding.evidence,
          proposedSolution: safeFinding.proposedSolution,
          supportTicketId: ticket.id,
          supportTicketCode: ticket.ticketCode,
          occurrences: existingByFp.occurrences + 1,
          status: 'open',
          lastDetectedAt: now,
          lastRunId: params.runId,
          updatedAt: now,
        })
        .where(eq(aiMonitoringIssues.id, existingByFp.id))
        .returning();
      issueRow = updatedIssue;
    } else {
      const [insertedIssue] = await db
        .insert(aiMonitoringIssues)
        .values({
          fingerprint,
          issueType: safeFinding.issueType,
          checkCategory: safeFinding.checkCategory,
          priority: safeFinding.priority,
          affectedPage: safeFinding.affectedPage,
          title: safeFinding.title,
          normalizedTitle: normalizeMonitoringText(safeFinding.title),
          description: safeFinding.description,
          lastEvidence: safeFinding.evidence,
          proposedSolution: safeFinding.proposedSolution,
          supportTicketId: ticket.id,
          supportTicketCode: ticket.ticketCode,
          occurrences: 1,
          reopenCount: 0,
          status: 'open',
          firstDetectedAt: now,
          lastDetectedAt: now,
          lastRunId: params.runId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      issueRow = insertedIssue;
    }

    // Add to in-memory snapshot so no duplicate is created within the same cycle
    params.existingIssues.push({
      id: issueRow.id,
      fingerprint,
      issueType: safeFinding.issueType,
      checkCategory: safeFinding.checkCategory,
      affectedPage: safeFinding.affectedPage,
      title: safeFinding.title,
      normalizedTitle: normalizeMonitoringText(safeFinding.title),
      supportTicketId: ticket.id,
      supportTicketCode: ticket.ticketCode,
      ticketStatus: ticket.status,
      ticketArchived: false,
    });

    await db.insert(aiMonitoringFindings).values({
      runId: params.runId,
      issueId: issueRow.id,
      checkCategory: safeFinding.checkCategory,
      issueType: safeFinding.issueType,
      severity: safeFinding.priority,
      affectedPage: safeFinding.affectedPage,
      title: safeFinding.title,
      description: safeFinding.description,
      reproductionSteps: safeFinding.reproductionSteps,
      evidence: safeFinding.evidence,
      proposedSolution: safeFinding.proposedSolution,
      fingerprint,
      actionTaken: 'ticket_created',
      supportTicketId: ticket.id,
      aiGenerated: Boolean(safeFinding.aiGenerated),
      createdAt: now,
    });

    // Notify admins in real-time (SSE + persistent support_notifications)
    emitSupportToAdmins('support:ticket_created', {
      ...ticket,
      userName: MONITORING_REPORTER_NAME,
      unreadUserMessages: 1,
      messageCount: 1,
    });
    await notifyAllActiveAdmins({
      ticketId: ticket.id,
      notificationType: 'new_ticket',
      titleAr: `تذكرة مراقبة ذكية (${ticket.ticketCode})`,
      bodyAr: `${MONITORING_REPORTER_NAME}: ${safeFinding.title}`.slice(0, 140),
    });

    return {
      actionTaken: 'ticket_created',
      ticketId: ticket.id,
      ticketCode: ticket.ticketCode,
      issueId: issueRow.id,
      fingerprint,
    };
  }

  // CASE B & C: UPDATE OPEN TICKET (PREVENT DUPLICATE) OR REOPEN CLOSED/RESOLVED TICKET
  const matched = decision.matchedIssue;
  const ticketId = matched.supportTicketId!;
  const ticketCode = matched.supportTicketCode || formatTicketCode(ticketId);
  const isReopen = decision.action === 'reopen_closed';

  const [issueCurrent] = await db
    .select()
    .from(aiMonitoringIssues)
    .where(eq(aiMonitoringIssues.id, matched.id))
    .limit(1);

  const nextOccurrences = (issueCurrent?.occurrences ?? 1) + 1;
  const nextReopenCount = (issueCurrent?.reopenCount ?? 0) + (isReopen ? 1 : 0);

  const followUpText = buildMonitoringFollowUpMessage({
    mode: isReopen ? 'reopen_closed' : 'update_open',
    finding: safeFinding,
    fingerprint: matched.fingerprint,
    runCode: params.runCode,
    occurrenceNumber: nextOccurrences,
    detectedAt: now,
  });

  const [savedMsg] = await db
    .insert(supportMessages)
    .values({
      ticketId,
      senderId: null,
      senderRole: 'user',
      messageContent: followUpText,
      readAt: null,
      createdAt: now,
    })
    .returning();

  const [updatedTicket] = await db
    .update(supportTickets)
    .set({
      ...(isReopen ? { status: 'new', isArchived: false } : {}),
      lastMessageAt: now,
      updatedAt: now,
    })
    .where(eq(supportTickets.id, ticketId))
    .returning();

  await db
    .update(aiMonitoringIssues)
    .set({
      lastEvidence: safeFinding.evidence,
      proposedSolution: safeFinding.proposedSolution,
      occurrences: nextOccurrences,
      reopenCount: nextReopenCount,
      status: 'open',
      lastDetectedAt: now,
      lastRunId: params.runId,
      updatedAt: now,
    })
    .where(eq(aiMonitoringIssues.id, matched.id));

  // Keep in-memory snapshot current for remaining findings in the same cycle
  matched.ticketStatus = updatedTicket?.status ?? 'new';
  matched.ticketArchived = false;

  const actionTaken = isReopen ? 'ticket_reopened' : 'ticket_updated';

  await db.insert(aiMonitoringFindings).values({
    runId: params.runId,
    issueId: matched.id,
    checkCategory: safeFinding.checkCategory,
    issueType: safeFinding.issueType,
    severity: safeFinding.priority,
    affectedPage: safeFinding.affectedPage,
    title: safeFinding.title,
    description: safeFinding.description,
    reproductionSteps: safeFinding.reproductionSteps,
    evidence: safeFinding.evidence,
    proposedSolution: safeFinding.proposedSolution,
    fingerprint: matched.fingerprint,
    actionTaken,
    supportTicketId: ticketId,
    aiGenerated: Boolean(safeFinding.aiGenerated),
    createdAt: now,
  });

  if (savedMsg) {
    emitSupportToAdmins('support:message', {
      ...savedMsg,
      senderDisplayName: MONITORING_REPORTER_NAME,
    });
  }
  if (updatedTicket) {
    emitSupportToAdmins('support:ticket_updated', updatedTicket);
  }
  if (isReopen) {
    await notifyAllActiveAdmins({
      ticketId,
      notificationType: 'user_reply',
      titleAr: `إعادة فتح تذكرة مراقبة (${ticketCode})`,
      bodyAr: `عادت المشكلة للظهور: ${safeFinding.title}`.slice(0, 140),
    });
  }

  return {
    actionTaken,
    ticketId,
    ticketCode,
    issueId: matched.id,
    fingerprint: matched.fingerprint,
  };
}

// =========================================================================
// 6. RELIABLE 15-MINUTE BACKEND SCHEDULER (DB-LOCKED & RESTART-SAFE)
// =========================================================================

export interface RunCycleResult {
  skipped: boolean;
  reason?: string;
  runId?: number;
  runCode?: string;
  status?: 'completed' | 'failed';
  checksTotal?: number;
  checksPassed?: number;
  checksFailed?: number;
  errorsDetected?: number;
  ticketsCreated?: number;
  suggestionsCreated?: number;
  duplicatesPrevented?: number;
  ticketsReopened?: number;
  aiModelUsed?: string | null;
  aiProviderUsed?: string | null;
  aiAnalysisSucceeded?: boolean;
  summaryAr?: string;
  durationMs?: number;
}

class SiteIntelligenceScheduler {
  private timer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private serverPort = Number(process.env.PORT) || 3000;
  private readonly instanceId = `pid-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  private isShuttingDown = false;

  private clearTimers(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleNextTimer(targetDate: Date): void {
    if (this.isShuttingDown) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const rawDelay = targetDate.getTime() - Date.now();
    // Clamp between 15s and 24h so timer never triggers immediately in a tight loop
    const delayMs = Math.max(15_000, Math.min(24 * 60 * 60 * 1000, rawDelay));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runCycle({ triggerSource: 'scheduler' }).catch((err) => {
        console.error('[AI Monitoring] Scheduled cycle error:', err);
      });
    }, delayMs);
    this.timer.unref();
  }

  public async bootstrapOnServerStart(port: number): Promise<void> {
    this.isShuttingDown = false;
    this.serverPort = port;
    try {
      const settings = await ensureMonitoringSettingsSeeded();
      const now = new Date();

      // Clear any stale lock left over from an unexpected process crash/restart
      if (settings.isRunning && !isLockActive(settings.isRunning, settings.lockExpiresAt, now)) {
        await db
          .update(aiMonitoringSettings)
          .set({
            isRunning: false,
            lockOwner: null,
            lockExpiresAt: null,
            updatedAt: now,
          })
          .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY));
      }

      if (settings.status === 'paused') {
        console.log('[AI Monitoring] Site Intelligence Agent is paused (persisted state).');
        return;
      }

      const nextTarget =
        settings.nextRunAt && settings.nextRunAt.getTime() > now.getTime()
          ? settings.nextRunAt
          : new Date(now.getTime() + 30_000); // If overdue across restart, run cleanly 30s after boot

      if (!settings.nextRunAt || settings.nextRunAt.getTime() <= now.getTime()) {
        await db
          .update(aiMonitoringSettings)
          .set({ nextRunAt: nextTarget, updatedAt: now })
          .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY));
      }

      this.scheduleNextTimer(nextTarget);
      console.log(
        `[AI Monitoring] ${MONITORING_AGENT_NAME} active (every ${settings.intervalMinutes}m). Next scan at ${nextTarget.toISOString()}`
      );
    } catch (err) {
      console.error('[AI Monitoring] Bootstrap warning:', err);
    }
  }

  public shutdown(): void {
    this.isShuttingDown = true;
    this.clearTimers();
  }

  public async start(adminEmail: string, adminUserId?: number, ipAddress?: string): Promise<typeof aiMonitoringSettings.$inferSelect> {
    const settings = await ensureMonitoringSettingsSeeded();
    const now = new Date();
    const nextRunAt = computeNextScheduledRun(now, settings.intervalMinutes || DEFAULT_MONITORING_INTERVAL_MINUTES);

    const [updated] = await db
      .update(aiMonitoringSettings)
      .set({
        status: 'active',
        consecutiveFailures: 0,
        lastError: null,
        nextRunAt,
        updatedByAdminEmail: adminEmail,
        updatedAt: now,
      })
      .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY))
      .returning();

    this.scheduleNextTimer(nextRunAt);

    await logSecurityEvent({
      actorUserId: adminUserId ?? null,
      actorEmail: adminEmail,
      action: 'AI_MONITORING_STARTED',
      targetType: 'ai_monitoring',
      targetId: MONITORING_AGENT_KEY,
      ipAddress: ipAddress || undefined,
      details: `تشغيل وكيل المراقبة الذكية (دورة كل ${updated.intervalMinutes} دقيقة).`,
    });

    return updated;
  }

  public async pause(adminEmail: string, adminUserId?: number, ipAddress?: string): Promise<typeof aiMonitoringSettings.$inferSelect> {
    await ensureMonitoringSettingsSeeded();
    this.clearTimers();
    const now = new Date();

    const [updated] = await db
      .update(aiMonitoringSettings)
      .set({
        status: 'paused',
        updatedByAdminEmail: adminEmail,
        updatedAt: now,
      })
      .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY))
      .returning();

    await logSecurityEvent({
      actorUserId: adminUserId ?? null,
      actorEmail: adminEmail,
      action: 'AI_MONITORING_PAUSED',
      targetType: 'ai_monitoring',
      targetId: MONITORING_AGENT_KEY,
      ipAddress: ipAddress || undefined,
      details: 'إيقاف مؤقت لجدولة وكيل المراقبة الذكية من لوحة الإدارة.',
    });

    return updated;
  }

  /**
   * Acquires an atomic PostgreSQL row-level lock (`SELECT ... FOR UPDATE`) to strictly prevent overlapping runs.
   */
  private async tryAcquireRunLock(forceWhenPaused: boolean): Promise<{
    acquired: boolean;
    reason?: string;
    intervalMinutes: number;
    currentStatus: string;
  }> {
    await ensureMonitoringSettingsSeeded();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query<{
        status: string;
        interval_minutes: number;
        is_running: boolean;
        lock_expires_at: Date | null;
      }>(
        `SELECT status, interval_minutes, is_running, lock_expires_at
         FROM ai_monitoring_settings
         WHERE agent_key = $1
         FOR UPDATE`,
        [MONITORING_AGENT_KEY]
      );

      if (res.rows.length === 0) {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'settings_missing', intervalMinutes: 15, currentStatus: 'error' };
      }

      const row = res.rows[0];
      const now = new Date();

      if (isLockActive(row.is_running, row.lock_expires_at, now)) {
        await client.query('ROLLBACK');
        return {
          acquired: false,
          reason: 'already_running',
          intervalMinutes: row.interval_minutes,
          currentStatus: row.status,
        };
      }

      if (row.status === 'paused' && !forceWhenPaused) {
        await client.query('ROLLBACK');
        return {
          acquired: false,
          reason: 'paused',
          intervalMinutes: row.interval_minutes,
          currentStatus: row.status,
        };
      }

      const lockExpires = new Date(now.getTime() + MONITORING_LOCK_TTL_MS);
      await client.query(
        `UPDATE ai_monitoring_settings
         SET is_running = true,
             lock_owner = $1,
             lock_expires_at = $2,
             updated_at = $3
         WHERE agent_key = $4`,
        [this.instanceId, lockExpires, now, MONITORING_AGENT_KEY]
      );
      await client.query('COMMIT');
      return {
        acquired: true,
        intervalMinutes: row.interval_minutes || DEFAULT_MONITORING_INTERVAL_MINUTES,
        currentStatus: row.status,
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  public async runCycle(options: {
    triggerSource: 'scheduler' | 'cloud_scheduler' | 'manual_admin' | 'retry';
    triggeredByEmail?: string | null;
    forceWhenPaused?: boolean;
    port?: number;
  }): Promise<RunCycleResult> {
    const lock = await this.tryAcquireRunLock(Boolean(options.forceWhenPaused));
    if (!lock.acquired) {
      return { skipped: true, reason: lock.reason };
    }

    const startedAt = new Date();
    const runCode = generateRunCode();
    const targetPort = options.port || this.serverPort;

    const [runRow] = await db
      .insert(aiMonitoringRuns)
      .values({
        runCode,
        triggerSource: options.triggerSource,
        triggeredByEmail: options.triggeredByEmail ?? null,
        status: 'running',
        startedAt,
      })
      .returning();

    try {
      // Step 1: Execute real 9-category technical & UX probes
      const probeSuite = await runTenCategoryQaProbes(targetPort);

      // Step 2: Load tracked issues for context & deduplication
      const existingIssues = await loadTrackedIssuesWithTicketStatus();
      const openIssueTitles = existingIssues
        .filter((i) => i.ticketStatus && i.ticketStatus !== 'closed' && i.ticketStatus !== 'resolved' && !i.ticketArchived)
        .map((i) => i.title);

      // Smart anti-spam throttle for proactive AI suggestions across 15-min cycles:
      // Always allow full AI analysis summary, but only create new proactive AI suggestions if < 2 open AI tickets exist
      // AND none was created in the last 6 hours.
      const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000);
      const [recentAiTicketsRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(aiMonitoringFindings)
        .where(
          and(
            eq(aiMonitoringFindings.aiGenerated, true),
            eq(aiMonitoringFindings.actionTaken, 'ticket_created'),
            gte(aiMonitoringFindings.createdAt, sixHoursAgo)
          )
        );
      const allowNewSuggestions = (recentAiTicketsRow?.count ?? 0) < 2;

      // Step 3: Category 10 — Verified $0 Free AI Analysis
      const aiAnalysis = await runFreeAiSiteAnalysis({
        telemetry: probeSuite.telemetrySummaryForAi,
        existingOpenIssueTitles: openIssueTitles,
        allowNewSuggestions,
      });

      const allChecks: ProbeCheckResult[] = [
        ...probeSuite.checks,
        {
          category: 'feature_opportunity',
          name: 'Verified $0 Free AI Intelligence Analysis',
          target: '/',
          passed: aiAnalysis.succeeded,
          statusCode: aiAnalysis.succeeded ? 200 : 503,
          latencyMs: 0,
          detail: aiAnalysis.succeeded
            ? `Analyzed via ${aiAnalysis.providerUsed}/${aiAnalysis.modelUsed} ($0.00)`
            : aiAnalysis.errorDetail || 'Free AI temporarily unavailable',
        },
      ];

      // Combine deterministic evidence findings + free AI grounded findings (each becomes its own independent ticket!)
      const allFindings: MonitoringFindingCandidate[] = [
        ...probeSuite.deterministicFindings,
        ...aiAnalysis.aiFindings,
      ];

      let ticketsCreated = 0;
      let suggestionsCreated = 0;
      let duplicatesPrevented = 0;
      let ticketsReopened = 0;
      let errorsDetected = 0;

      for (const finding of allFindings) {
        if (!isSuggestionIssueType(finding.issueType)) {
          errorsDetected += 1;
        }
        const outcome = await upsertMonitoringFindingIntoSupport({
          runId: runRow.id,
          runCode,
          finding,
          existingIssues,
        });

        if (outcome.actionTaken === 'ticket_created') {
          ticketsCreated += 1;
          if (isSuggestionIssueType(finding.issueType)) {
            suggestionsCreated += 1;
          }
        } else if (outcome.actionTaken === 'ticket_updated') {
          duplicatesPrevented += 1;
        } else if (outcome.actionTaken === 'ticket_reopened') {
          ticketsReopened += 1;
        }
      }

      const completedAt = new Date();
      const durationMs = completedAt.getTime() - startedAt.getTime();
      const checksTotal = allChecks.length;
      const checksPassed = allChecks.filter((c) => c.passed).length;
      const checksFailed = checksTotal - checksPassed;

      const summaryAr = redactSensitiveTelemetry(
        aiAnalysis.summaryAr ||
          `اكتملت دورة الفحص (${checksPassed}/${checksTotal} ناجح): ${ticketsCreated} تذكرة جديدة، ${duplicatesPrevented} تكرار تم منعه، ${ticketsReopened} إعادة فتح.`
      );

      await db
        .update(aiMonitoringRuns)
        .set({
          status: 'completed',
          completedAt,
          durationMs,
          checksTotal,
          checksPassed,
          checksFailed,
          aiModelUsed: aiAnalysis.modelUsed,
          aiProviderUsed: aiAnalysis.providerUsed,
          aiAnalysisSucceeded: aiAnalysis.succeeded,
          errorsDetected,
          ticketsCreated,
          suggestionsCreated,
          duplicatesPrevented,
          ticketsReopened,
          summaryAr,
          metricsJson: redactSensitiveTelemetry(JSON.stringify({ checks: allChecks })),
          errorMessage: aiAnalysis.errorDetail,
        })
        .where(eq(aiMonitoringRuns.id, runRow.id));

      const nextRunAt = computeNextScheduledRun(completedAt, lock.intervalMinutes);
      const keepPaused = lock.currentStatus === 'paused';

      await db
        .update(aiMonitoringSettings)
        .set({
          status: keepPaused ? 'paused' : 'active',
          isRunning: false,
          lockOwner: null,
          lockExpiresAt: null,
          lastRunAt: completedAt,
          nextRunAt,
          lastRunStatus: 'completed',
          lastError: null,
          consecutiveFailures: 0,
          totalRuns: sql`${aiMonitoringSettings.totalRuns} + 1`,
          totalErrorsDetected: sql`${aiMonitoringSettings.totalErrorsDetected} + ${errorsDetected}`,
          totalTicketsCreated: sql`${aiMonitoringSettings.totalTicketsCreated} + ${ticketsCreated}`,
          totalSuggestionsCreated: sql`${aiMonitoringSettings.totalSuggestionsCreated} + ${suggestionsCreated}`,
          totalDuplicatesPrevented: sql`${aiMonitoringSettings.totalDuplicatesPrevented} + ${duplicatesPrevented}`,
          totalTicketsReopened: sql`${aiMonitoringSettings.totalTicketsReopened} + ${ticketsReopened}`,
          updatedAt: completedAt,
        })
        .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY));

      if (!keepPaused) {
        this.scheduleNextTimer(nextRunAt);
      }

      return {
        skipped: false,
        runId: runRow.id,
        runCode,
        status: 'completed',
        checksTotal,
        checksPassed,
        checksFailed,
        errorsDetected,
        ticketsCreated,
        suggestionsCreated,
        duplicatesPrevented,
        ticketsReopened,
        aiModelUsed: aiAnalysis.modelUsed,
        aiProviderUsed: aiAnalysis.providerUsed,
        aiAnalysisSucceeded: aiAnalysis.succeeded,
        summaryAr,
        durationMs,
      };
    } catch (err) {
      const failedAt = new Date();
      const durationMs = failedAt.getTime() - startedAt.getTime();
      const safeErr = redactSensitiveTelemetry(err instanceof Error ? err.message : String(err)).slice(0, 500);

      await db
        .update(aiMonitoringRuns)
        .set({
          status: 'failed',
          completedAt: failedAt,
          durationMs,
          errorMessage: safeErr,
          summaryAr: `فشلت دورة الفحص بسبب خطأ تقني: ${safeErr.slice(0, 180)}`,
        })
        .where(eq(aiMonitoringRuns.id, runRow.id));

      const [currentSettings] = await db
        .select()
        .from(aiMonitoringSettings)
        .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY))
        .limit(1);

      const nextFailures = (currentSettings?.consecutiveFailures ?? 0) + 1;
      const shouldRetrySoon = nextFailures <= MAX_MONITORING_RETRIES && lock.currentStatus !== 'paused';
      const nextRunAt = shouldRetrySoon
        ? new Date(failedAt.getTime() + MONITORING_RETRY_DELAY_MS)
        : computeNextScheduledRun(failedAt, lock.intervalMinutes);

      await db
        .update(aiMonitoringSettings)
        .set({
          status: lock.currentStatus === 'paused' ? 'paused' : nextFailures > MAX_MONITORING_RETRIES ? 'error' : 'active',
          isRunning: false,
          lockOwner: null,
          lockExpiresAt: null,
          lastRunAt: failedAt,
          nextRunAt,
          lastRunStatus: 'failed',
          lastError: safeErr,
          consecutiveFailures: nextFailures,
          totalRuns: sql`${aiMonitoringSettings.totalRuns} + 1`,
          updatedAt: failedAt,
        })
        .where(eq(aiMonitoringSettings.agentKey, MONITORING_AGENT_KEY));

      if (shouldRetrySoon && !this.isShuttingDown) {
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          void this.runCycle({ triggerSource: 'retry' }).catch(() => {});
        }, MONITORING_RETRY_DELAY_MS);
        this.retryTimer.unref();
      } else if (lock.currentStatus !== 'paused') {
        this.scheduleNextTimer(nextRunAt);
      }

      return {
        skipped: false,
        runId: runRow.id,
        runCode,
        status: 'failed',
        durationMs,
        summaryAr: safeErr,
      };
    }
  }

  public async getAdminOverview() {
    const settings = await ensureMonitoringSettingsSeeded();

    const [recentRuns, trackedIssues, recentFindings, createdTickets] = await Promise.all([
      db.select().from(aiMonitoringRuns).orderBy(desc(aiMonitoringRuns.id)).limit(25),
      db
        .select({
          id: aiMonitoringIssues.id,
          fingerprint: aiMonitoringIssues.fingerprint,
          issueType: aiMonitoringIssues.issueType,
          checkCategory: aiMonitoringIssues.checkCategory,
          priority: aiMonitoringIssues.priority,
          affectedPage: aiMonitoringIssues.affectedPage,
          title: aiMonitoringIssues.title,
          description: aiMonitoringIssues.description,
          lastEvidence: aiMonitoringIssues.lastEvidence,
          proposedSolution: aiMonitoringIssues.proposedSolution,
          supportTicketId: aiMonitoringIssues.supportTicketId,
          supportTicketCode: aiMonitoringIssues.supportTicketCode,
          occurrences: aiMonitoringIssues.occurrences,
          reopenCount: aiMonitoringIssues.reopenCount,
          status: aiMonitoringIssues.status,
          firstDetectedAt: aiMonitoringIssues.firstDetectedAt,
          lastDetectedAt: aiMonitoringIssues.lastDetectedAt,
          ticketStatus: supportTickets.status,
          ticketArchived: supportTickets.isArchived,
        })
        .from(aiMonitoringIssues)
        .leftJoin(supportTickets, eq(aiMonitoringIssues.supportTicketId, supportTickets.id))
        .orderBy(desc(aiMonitoringIssues.lastDetectedAt))
        .limit(40),
      db
        .select({
          id: aiMonitoringFindings.id,
          runId: aiMonitoringFindings.runId,
          issueId: aiMonitoringFindings.issueId,
          checkCategory: aiMonitoringFindings.checkCategory,
          issueType: aiMonitoringFindings.issueType,
          severity: aiMonitoringFindings.severity,
          affectedPage: aiMonitoringFindings.affectedPage,
          title: aiMonitoringFindings.title,
          description: aiMonitoringFindings.description,
          reproductionSteps: aiMonitoringFindings.reproductionSteps,
          evidence: aiMonitoringFindings.evidence,
          proposedSolution: aiMonitoringFindings.proposedSolution,
          fingerprint: aiMonitoringFindings.fingerprint,
          actionTaken: aiMonitoringFindings.actionTaken,
          supportTicketId: aiMonitoringFindings.supportTicketId,
          aiGenerated: aiMonitoringFindings.aiGenerated,
          createdAt: aiMonitoringFindings.createdAt,
        })
        .from(aiMonitoringFindings)
        .orderBy(desc(aiMonitoringFindings.id))
        .limit(40),
      db
        .select({
          id: supportTickets.id,
          ticketCode: supportTickets.ticketCode,
          subject: supportTickets.subject,
          category: supportTickets.category,
          status: supportTickets.status,
          priority: supportTickets.priority,
          isArchived: supportTickets.isArchived,
          reporterName: supportTickets.reporterName,
          createdAt: supportTickets.createdAt,
          updatedAt: supportTickets.updatedAt,
          lastMessageAt: supportTickets.lastMessageAt,
        })
        .from(supportTickets)
        .where(eq(supportTickets.source, 'ai_monitoring'))
        .orderBy(desc(supportTickets.lastMessageAt))
        .limit(40),
    ]);

    return {
      agent: {
        ...settings,
        lockActive: isLockActive(settings.isRunning, settings.lockExpiresAt),
        baghdadNow: formatBaghdadTimestamp(),
        cronSecretConfigured: Boolean(process.env.MONITORING_CRON_SECRET?.trim()),
        cronEndpoint: '/api/monitoring/cron',
      },
      recentRuns,
      trackedIssues,
      recentFindings,
      createdTickets,
      recentServerErrorsCount: getRecentServerErrorsForMonitoring(60).length,
    };
  }

  public async getRunDetail(runId: number) {
    const [run] = await db
      .select()
      .from(aiMonitoringRuns)
      .where(eq(aiMonitoringRuns.id, runId))
      .limit(1);

    if (!run) return null;

    const findings = await db
      .select()
      .from(aiMonitoringFindings)
      .where(eq(aiMonitoringFindings.runId, runId))
      .orderBy(desc(aiMonitoringFindings.id));

    let checks: ProbeCheckResult[] = [];
    if (run.metricsJson) {
      try {
        const parsed = JSON.parse(run.metricsJson) as { checks?: ProbeCheckResult[] };
        if (Array.isArray(parsed.checks)) checks = parsed.checks;
      } catch {
        checks = [];
      }
    }

    return { run, checks, findings };
  }
}

export const aiMonitoringScheduler = new SiteIntelligenceScheduler();
