import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonitoringFollowUpMessage,
  buildStructuredMonitoringTicketBody,
  computeIssueFingerprint,
  computeNextScheduledRun,
  computeTextSimilarity,
  decideDuplicateAction,
  DEFAULT_MONITORING_INTERVAL_MINUTES,
  isLockActive,
  mapMonitoringTypeToSupportCategory,
  MONITORING_REPORTER_NAME,
  parseAiMonitoringAnalysisJson,
  redactSensitiveTelemetry,
  type MonitoringFindingCandidate,
  type TrackedIssueSnapshot,
} from './aiMonitoringLogic.ts';

test('redactSensitiveTelemetry strips API keys, Bearer tokens, cookies, passwords, DB URLs, and private emails while keeping system emails', () => {
  const leaky = [
    'Authorization: Bearer dbr_live_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'GEMINI_API_KEY=AIzaSyA1234567890abcdefghijk1234567890',
    'GROQ=gsk_1234567890abcdef1234567890abcdef',
    'Cookie: daberha_session=secret_cookie_value_999',
    'password="MySuperPassword123!"',
    'db=postgresql://admin:secretpass@127.0.0.1:5432/daberha',
    'user=customer.private@gmail.com',
    'reporter=monitoring@daberha.ai',
  ].join('\n');

  const clean = redactSensitiveTelemetry(leaky);
  assert.equal(clean.includes('dbr_live_'), false);
  assert.equal(clean.includes('AIzaSyA'), false);
  assert.equal(clean.includes('gsk_1234'), false);
  assert.equal(clean.includes('secret_cookie_value_999'), false);
  assert.equal(clean.includes('MySuperPassword123'), false);
  assert.equal(clean.includes('secretpass'), false);
  assert.equal(clean.includes('customer.private@gmail.com'), false);
  assert.equal(clean.includes('monitoring@daberha.ai'), true);
});

test('computeIssueFingerprint produces identical fingerprints across volatile numbers and timestamps', () => {
  const fp1 = computeIssueFingerprint({
    issueType: 'Performance Issue',
    checkCategory: 'performance',
    affectedPage: '/tools/chat?ref=1',
    title: 'بطء استجابة صفحة /tools/chat بمقدار 2450ms في 2026-12-13T10:15:00Z',
  });
  const fp2 = computeIssueFingerprint({
    issueType: 'Performance Issue',
    checkCategory: 'performance',
    affectedPage: '/tools/chat/',
    title: 'بطء استجابة صفحة /tools/chat بمقدار 3180ms في 2026-12-13T10:30:00Z',
  });
  assert.equal(fp1, fp2);
  assert.equal(fp1.length, 32);
});

test('decideDuplicateAction prevents duplicates on open tickets, reopens closed tickets, and creates new tickets for distinct issues', () => {
  const baseCandidate: MonitoringFindingCandidate = {
    checkCategory: 'api_endpoints',
    issueType: 'Technical Issue',
    priority: 'high',
    affectedPage: '/api/v1/models',
    title: 'تأخر استجابة نقطة /api/v1/models عن الحد المطلوب',
    description: 'استغرقت النقطة أكثر من 1800ms.',
    reproductionSteps: 'إرسال GET إلى /api/v1/models',
    evidence: 'HTTP 200 in 1840ms',
    proposedSolution: 'تحسين التخزين المؤقت لكتالوج النماذج المجانية.',
  };
  const fp = computeIssueFingerprint(baseCandidate);

  const openIssue: TrackedIssueSnapshot = {
    id: 10,
    fingerprint: fp,
    issueType: 'Technical Issue',
    checkCategory: 'api_endpoints',
    affectedPage: '/api/v1/models',
    title: baseCandidate.title,
    normalizedTitle: 'تأخر استجابة نقطة',
    supportTicketId: 55,
    supportTicketCode: 'DBR-10055',
    ticketStatus: 'in_progress',
    ticketArchived: false,
  };

  const dOpen = decideDuplicateAction({
    candidate: baseCandidate,
    fingerprint: fp,
    existingIssues: [openIssue],
  });
  assert.equal(dOpen.action, 'update_open');

  const closedIssue: TrackedIssueSnapshot = {
    ...openIssue,
    ticketStatus: 'closed',
  };
  const dClosed = decideDuplicateAction({
    candidate: baseCandidate,
    fingerprint: fp,
    existingIssues: [closedIssue],
  });
  assert.equal(dClosed.action, 'reopen_closed');

  const distinctCandidate: MonitoringFindingCandidate = {
    ...baseCandidate,
    affectedPage: '/pricing',
    title: 'انقطاع رابط الباقات في صفحة الأسعار',
  };
  const dNew = decideDuplicateAction({
    candidate: distinctCandidate,
    fingerprint: computeIssueFingerprint(distinctCandidate),
    existingIssues: [openIssue],
  });
  assert.equal(dNew.action, 'create_new');
});

test('computeTextSimilarity detects paraphrased duplicate titles on the same page', () => {
  const sim = computeTextSimilarity(
    'بطء ملحوظ في تحميل صفحة مساحة العمل الذكية',
    'بطء ملحوظ في تحميل صفحه مساحه العمل الذكيه'
  );
  assert.ok(sim >= 0.9, `expected similarity >= 0.9, got ${sim}`);
});

test('15-minute scheduler interval math and stale lock detection work accurately', () => {
  const start = new Date('2026-12-13T10:00:00.000Z');
  const next = computeNextScheduledRun(start, DEFAULT_MONITORING_INTERVAL_MINUTES);
  assert.equal(next.toISOString(), '2026-12-13T10:15:00.000Z');

  assert.equal(isLockActive(true, new Date('2026-12-13T10:10:00.000Z'), start), true);
  assert.equal(isLockActive(true, new Date('2026-12-13T09:59:59.000Z'), start), false);
  assert.equal(isLockActive(false, new Date('2026-12-13T10:10:00.000Z'), start), false);
});

test('buildStructuredMonitoringTicketBody & follow-up include DABERHA AI Monitoring identity and all required sections', () => {
  const finding: MonitoringFindingCandidate = {
    checkCategory: 'pages',
    issueType: 'Bug Report',
    priority: 'high',
    affectedPage: '/api-center',
    title: 'خطأ في تحميل صفحة مركز المطورين',
    description: 'أعادت الصفحة رمز 500 أثناء الفحص الدوري.',
    reproductionSteps: '1. افتح /api-center',
    evidence: 'HTTP 500 with token dbr_live_secretsecretsecretsecret123456',
    proposedSolution: 'مراجعة معالج المسار في server.ts.',
  };
  const fp = computeIssueFingerprint(finding);
  const body = buildStructuredMonitoringTicketBody({
    finding,
    fingerprint: fp,
    runCode: 'MON-TEST-001',
  });
  assert.ok(body.includes(MONITORING_REPORTER_NAME));
  assert.ok(body.includes('/api-center'));
  assert.ok(body.includes(fp));
  assert.equal(body.includes('dbr_live_secret'), false);
  assert.equal(mapMonitoringTypeToSupportCategory('Feature Request'), 'suggestion');
  assert.equal(mapMonitoringTypeToSupportCategory('Bug Report'), 'technical');

  const follow = buildMonitoringFollowUpMessage({
    mode: 'reopen_closed',
    finding,
    fingerprint: fp,
    runCode: 'MON-TEST-002',
    occurrenceNumber: 2,
  });
  assert.ok(follow.includes('إعادة فتح تلقائية'));
});

test('parseAiMonitoringAnalysisJson safely extracts structured JSON from fenced LLM output', () => {
  const raw = `Here is the analysis:
\`\`\`json
{
  "summaryAr": "الفحص العام سليم مع فرصة تحسين في التوثيق.",
  "items": [
    {
      "checkCategory": "feature_opportunity",
      "issueType": "Feature Request",
      "priority": "medium",
      "affectedPage": "/api-center",
      "title": "إضافة أداة اختبار تفاعلية لمفاتيح API داخل المركز",
      "description": "تمكين المطورين من اختبار طلب chat/completions مباشرة من لوحة API Center.",
      "reproductionSteps": "فتح /api-center والانتقال لتبويب التوثيق والأمثلة.",
      "evidence": "التوثيق الحالي يعرض أمثلة نسخ فقط بدون زر تجربة فورية.",
      "proposedSolution": "إضافة لوحة Try-It آمنة داخل ApiCenterDocsTab."
    }
  ]
}
\`\`\``;
  const parsed = parseAiMonitoringAnalysisJson(raw);
  assert.ok(parsed);
  assert.equal(parsed.enrichedIssues.length, 1);
  assert.equal(parsed.enrichedIssues[0].issueType, 'Feature Request');
  assert.equal(parsed.enrichedIssues[0].affectedPage, '/api-center');
  assert.equal(parseAiMonitoringAnalysisJson('not json at all'), null);
});
