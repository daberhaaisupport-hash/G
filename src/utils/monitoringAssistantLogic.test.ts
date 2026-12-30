import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonitoringAssistantSystemPrompt,
  buildMonitoringDataBrief,
  formatMonitoringAssistantPrompt,
  rankHighestPriorityIssues,
  sanitizeMonitoringAssistantReply,
  type MonitoringSnapshotForAssistant,
} from './monitoringAssistantLogic.ts';

function makeSampleSnapshot(): MonitoringSnapshotForAssistant {
  return {
    agent: {
      agentName: 'DABERHA AI Site Intelligence Agent',
      status: 'active',
      intervalMinutes: 15,
      isRunning: false,
      lastRunAt: '2026-12-14T09:30:00.000Z',
      nextRunAt: '2026-12-14T09:45:00.000Z',
      lastRunStatus: 'completed',
      lastError: null,
      consecutiveFailures: 0,
      totalRuns: 8,
      totalErrorsDetected: 3,
      totalTicketsCreated: 4,
      totalSuggestionsCreated: 2,
      totalDuplicatesPrevented: 5,
      totalTicketsReopened: 1,
      baghdadNow: '2026-12-14 12:35 (بغداد)',
    },
    recentRuns: [
      {
        id: 10,
        runCode: 'MON-20261214-0010',
        triggerSource: 'scheduler',
        status: 'completed',
        startedAt: '2026-12-14T09:29:50.000Z',
        completedAt: '2026-12-14T09:30:00.000Z',
        durationMs: 4200,
        checksTotal: 14,
        checksPassed: 13,
        checksFailed: 1,
        aiModelUsed: 'openai/gpt-oss-120b',
        aiProviderUsed: 'groq',
        aiAnalysisSucceeded: true,
        errorsDetected: 1,
        ticketsCreated: 1,
        suggestionsCreated: 1,
        duplicatesPrevented: 2,
        ticketsReopened: 0,
        summaryAr: 'اكتملت الدورة بنجاح مع رصد بطء طفيف في مسار واحد ومنع تكرارين.',
      },
    ],
    latestRunChecks: [
      {
        category: 'core_pages',
        name: 'الصفحة الرئيسية',
        target: '/',
        passed: true,
        statusCode: 200,
        latencyMs: 32,
      },
      {
        category: 'api_endpoints',
        name: 'فحص أداة الصور',
        target: '/api/images/health',
        passed: false,
        statusCode: 503,
        latencyMs: 640,
        detail: 'استجابة 503 مؤقتة',
      },
    ],
    trackedIssues: [
      {
        id: 1,
        fingerprint: 'fp_low_sug',
        issueType: 'Feature Request',
        checkCategory: 'ux_analysis',
        priority: 'medium',
        affectedPage: '/workspace',
        title: 'إضافة اختصارات لوحة المفاتيح لمساحة العمل',
        description: 'تسهيل التنقل للمستخدمين المحترفين عبر اختصارات سريعة.',
        proposedSolution: 'إضافة نافذة اختصارات عند الضغط على Ctrl+K',
        supportTicketId: 101,
        supportTicketCode: 'DBR-000101',
        occurrences: 3,
        reopenCount: 0,
        status: 'open',
        ticketStatus: 'new',
        ticketArchived: false,
        firstDetectedAt: '2026-12-14T08:00:00.000Z',
        lastDetectedAt: '2026-12-14T09:30:00.000Z',
      },
      {
        id: 2,
        fingerprint: 'fp_high_bug',
        issueType: 'Bug Report',
        checkCategory: 'api_endpoints',
        priority: 'high',
        affectedPage: '/api/images/health',
        title: 'استجابة 503 في مسار فحص الصور',
        description: 'فشل فحص مسار الصور برمز 503',
        proposedSolution: 'التحقق من مهلة الاتصال وإعادة التوجيه',
        supportTicketId: 102,
        supportTicketCode: 'DBR-000102',
        occurrences: 4,
        reopenCount: 0,
        status: 'open',
        ticketStatus: 'in_progress',
        ticketArchived: false,
        firstDetectedAt: '2026-12-14T08:30:00.000Z',
        lastDetectedAt: '2026-12-14T09:30:00.000Z',
      },
      {
        id: 3,
        fingerprint: 'fp_closed_bug',
        issueType: 'Bug Report',
        checkCategory: 'core_pages',
        priority: 'urgent',
        affectedPage: '/pricing',
        title: 'مشكلة مغلقة سابقاً',
        description: 'تم حلها',
        supportTicketId: 103,
        supportTicketCode: 'DBR-000103',
        occurrences: 2,
        reopenCount: 0,
        status: 'closed',
        ticketStatus: 'closed',
        ticketArchived: false,
        firstDetectedAt: '2026-12-13T08:00:00.000Z',
        lastDetectedAt: '2026-12-13T09:00:00.000Z',
      },
    ],
    recentFindings: [
      {
        id: 50,
        runId: 10,
        checkCategory: 'api_endpoints',
        issueType: 'Bug Report',
        severity: 'high',
        affectedPage: '/api/images/health',
        title: 'استجابة 503 في مسار فحص الصور',
        description: 'تكرار نفس الخطأ',
        actionTaken: 'duplicate_prevented',
        supportTicketId: 102,
        aiGenerated: false,
        createdAt: '2026-12-14T09:30:00.000Z',
      },
    ],
    createdTickets: [
      {
        id: 102,
        ticketCode: 'DBR-000102',
        subject: 'استجابة 503 في مسار فحص الصور',
        category: 'technical',
        status: 'in_progress',
        priority: 'high',
        isArchived: false,
        createdAt: '2026-12-14T08:30:00.000Z',
        updatedAt: '2026-12-14T09:30:00.000Z',
        lastMessageAt: '2026-12-14T09:30:00.000Z',
      },
    ],
    recentServerErrorsCount: 2,
  };
}

test('rankHighestPriorityIssues prioritizes open technical errors above suggestions and excludes closed tickets', () => {
  const ranked = rankHighestPriorityIssues(makeSampleSnapshot().trackedIssues);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 2);
  assert.equal(ranked[1].id, 1);
});

test('buildMonitoringDataBrief includes real runs, failed checks, tickets, suggestions, and duplicate prevention facts', () => {
  const brief = buildMonitoringDataBrief(makeSampleSnapshot());
  assert.ok(brief.includes('MON-20261214-0010'));
  assert.ok(brief.includes('DBR-000102'));
  assert.ok(brief.includes('إضافة اختصارات لوحة المفاتيح لمساحة العمل'));
  assert.ok(brief.includes('SHA-256'));
  assert.ok(brief.includes('التكرارات التي تم منعها=5'));
  assert.ok(brief.includes('تم منع التكرار'));
});

test('buildMonitoringDataBrief explicitly reports empty monitoring state without inventing data', () => {
  const emptySnapshot: MonitoringSnapshotForAssistant = {
    agent: {
      agentName: 'DABERHA AI Site Intelligence Agent',
      status: 'active',
      intervalMinutes: 15,
      isRunning: false,
      consecutiveFailures: 0,
      totalRuns: 0,
      totalErrorsDetected: 0,
      totalTicketsCreated: 0,
      totalSuggestionsCreated: 0,
      totalDuplicatesPrevented: 0,
      totalTicketsReopened: 0,
    },
    recentRuns: [],
    latestRunChecks: [],
    trackedIssues: [],
    recentFindings: [],
    createdTickets: [],
    recentServerErrorsCount: 0,
  };
  const brief = buildMonitoringDataBrief(emptySnapshot);
  assert.ok(brief.includes('لم تُنفَّذ أي دورة مراقبة'));
  assert.ok(brief.includes('لا توجد أخطاء تقنية مسجّلة'));
  assert.ok(brief.includes('لم ينشئ وكيل المراقبة أي تذاكر دعم'));
});

test('formatMonitoringAssistantPrompt preserves multi-turn conversation history and system prompt enforces honesty', () => {
  const sys = buildMonitoringAssistantSystemPrompt('أحمد');
  assert.ok(sys.includes('مساعد المراقبة الذكي'));
  assert.ok(sys.includes('أحمد'));
  assert.ok(sys.includes('ممنوع منعاً باتاً اختراع'));

  const prompt = formatMonitoringAssistantPrompt({
    dataBrief: '=== بيانات ===',
    history: [
      { id: '1', role: 'admin', content: 'شنو سويت بآخر فحص؟', createdAt: '2026-12-14T09:31:00Z' },
      { id: '2', role: 'assistant', content: 'نفذت 14 فحصاً...', createdAt: '2026-12-14T09:31:02Z' },
    ],
    latestQuestion: 'ليش ما أنشأت تذكرة للمشكلة المكررة؟',
  });
  assert.ok(prompt.includes('[المشرف]: شنو سويت بآخر فحص؟'));
  assert.ok(prompt.includes('[مساعد المراقبة الذكي]: نفذت 14 فحصاً...'));
  assert.ok(prompt.includes('ليش ما أنشأت تذكرة للمشكلة المكررة؟'));
});

test('sanitizeMonitoringAssistantReply removes speaker prefixes and raw Markdown tokens', () => {
  assert.equal(
    sanitizeMonitoringAssistantReply('[مساعد المراقبة الذكي]: **المؤكد من السجلات:** تم فحص 14 مساراً.'),
    'المؤكد من السجلات: تم فحص 14 مساراً.'
  );
  assert.equal(
    sanitizeMonitoringAssistantReply('### ملخص الحالة\nالموقع مستقر.'),
    'ملخص الحالة\nالموقع مستقر.'
  );
});
