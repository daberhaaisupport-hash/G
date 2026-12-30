/**
 * Pure domain logic for DABERHA AI «مساعد المراقبة الذكي» (Admin-Only Monitoring Assistant).
 * Formats real PostgreSQL monitoring data into a factual brief, ranks priority issues,
 * builds strictly honest Arabic prompts, and sanitizes LLM responses.
 */

export const MONITORING_ASSISTANT_NAME = 'مساعد المراقبة الذكي';

export const MONITORING_ASSISTANT_QUICK_QUESTIONS: readonly string[] = [
  'شنو سويت بآخر فحص؟',
  'شنو الأخطاء اللي اكتشفتها؟',
  'شنو الإضافات اللي تقترحها؟',
  'شكد طلب دعم أنشأت؟',
  'شنو حالة الموقع حالياً؟',
  'ليش ما أنشأت تذكرة للمشاكل المكررة؟',
  'شنو أكثر مشكلة تحتاج معالجة؟',
] as const;

export interface MonitoringAssistantChatMessage {
  id: string;
  role: 'admin' | 'assistant';
  content: string;
  createdAt: string;
  modelUsed?: string | null;
  providerUsed?: string | null;
}

export interface MonitoringRunSnapshot {
  id: number;
  runCode: string;
  triggerSource: string;
  status: string;
  startedAt: string | Date;
  completedAt?: string | Date | null;
  durationMs: number;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  aiModelUsed?: string | null;
  aiProviderUsed?: string | null;
  aiAnalysisSucceeded: boolean;
  errorsDetected: number;
  ticketsCreated: number;
  suggestionsCreated: number;
  duplicatesPrevented: number;
  ticketsReopened: number;
  summaryAr?: string | null;
  errorMessage?: string | null;
}

export interface MonitoringCheckSnapshot {
  category: string;
  name: string;
  target: string;
  passed: boolean;
  statusCode?: number | null;
  latencyMs?: number | null;
  detail?: string | null;
}

export interface MonitoringIssueSnapshot {
  id: number;
  fingerprint: string;
  issueType: string;
  checkCategory: string;
  priority: string;
  affectedPage: string;
  title: string;
  description: string;
  lastEvidence?: string | null;
  proposedSolution?: string | null;
  supportTicketId?: number | null;
  supportTicketCode?: string | null;
  occurrences: number;
  reopenCount: number;
  status: string;
  ticketStatus?: string | null;
  ticketArchived?: boolean | null;
  firstDetectedAt: string | Date;
  lastDetectedAt: string | Date;
}

export interface MonitoringFindingSnapshot {
  id: number;
  runId: number;
  checkCategory: string;
  issueType: string;
  severity: string;
  affectedPage: string;
  title: string;
  description: string;
  evidence?: string | null;
  proposedSolution?: string | null;
  actionTaken: string;
  supportTicketId?: number | null;
  aiGenerated: boolean;
  createdAt: string | Date;
}

export interface MonitoringTicketSnapshot {
  id: number;
  ticketCode: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  isArchived: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
  lastMessageAt: string | Date;
}

export interface MonitoringSnapshotForAssistant {
  agent: {
    agentName: string;
    status: string;
    intervalMinutes: number;
    isRunning: boolean;
    lastRunAt?: string | Date | null;
    nextRunAt?: string | Date | null;
    lastRunStatus?: string | null;
    lastError?: string | null;
    consecutiveFailures: number;
    totalRuns: number;
    totalErrorsDetected: number;
    totalTicketsCreated: number;
    totalSuggestionsCreated: number;
    totalDuplicatesPrevented: number;
    totalTicketsReopened: number;
    baghdadNow?: string;
  };
  recentRuns: MonitoringRunSnapshot[];
  latestRunChecks: MonitoringCheckSnapshot[];
  trackedIssues: MonitoringIssueSnapshot[];
  recentFindings: MonitoringFindingSnapshot[];
  createdTickets: MonitoringTicketSnapshot[];
  recentServerErrorsCount: number;
}

const PRIORITY_WEIGHT: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function isSuggestionIssueType(issueType: string): boolean {
  const normalized = String(issueType || '').trim().toLowerCase();
  return normalized === 'feature request' || normalized === 'ui/ux improvement';
}

export function formatIsoShort(value: string | Date | null | undefined): string {
  if (!value) return 'غير مسجّل';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      timeZone: 'Asia/Baghdad',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function getAgentStatusLabelAr(status: string): string {
  switch (String(status || '').toLowerCase()) {
    case 'active':
      return 'نشط ويعمل تلقائياً';
    case 'paused':
      return 'متوقف مؤقتاً (Paused)';
    case 'error':
      return 'يواجه خطأ يحتاج مراجعة';
    default:
      return status || 'غير معروف';
  }
}

export function getActionTakenLabelAr(action: string): string {
  switch (String(action || '').toLowerCase()) {
    case 'ticket_created':
      return 'تم إنشاء تذكرة دعم جديدة';
    case 'ticket_updated':
      return 'تم تحديث التذكرة المفتوحة الحالية (لم تُنشأ تذكرة مكررة)';
    case 'ticket_reopened':
      return 'تمت إعادة فتح تذكرة مغلقة بعد تكرار المشكلة';
    case 'duplicate_prevented':
      return 'تم منع التكرار (المشكلة مسجّلة مسبقاً ببصمة مطابقة)';
    case 'logged_only':
      return 'تم التسجيل في السجل فقط بدون إنشاء تذكرة';
    default:
      return action || 'غير محدد';
  }
}

export function rankHighestPriorityIssues(
  issues: MonitoringIssueSnapshot[]
): MonitoringIssueSnapshot[] {
  return [...issues]
    .filter((i) => {
      const effectiveStatus = String(i.ticketStatus || i.status || '').toLowerCase();
      return effectiveStatus !== 'closed' && effectiveStatus !== 'resolved' && !i.ticketArchived;
    })
    .sort((a, b) => {
      const aSuggestion = isSuggestionIssueType(a.issueType) ? 0 : 1;
      const bSuggestion = isSuggestionIssueType(b.issueType) ? 0 : 1;
      if (bSuggestion !== aSuggestion) return bSuggestion - aSuggestion;

      const pa = PRIORITY_WEIGHT[String(a.priority || '').toLowerCase()] ?? 0;
      const pb = PRIORITY_WEIGHT[String(b.priority || '').toLowerCase()] ?? 0;
      if (pb !== pa) return pb - pa;

      if (b.occurrences !== a.occurrences) return b.occurrences - a.occurrences;
      return b.id - a.id;
    });
}

export function buildMonitoringDataBrief(snapshot: MonitoringSnapshotForAssistant): string {
  const { agent, recentRuns, latestRunChecks, trackedIssues, recentFindings, createdTickets } =
    snapshot;

  const lines: string[] = [];
  lines.push('=== بيانات المراقبة الحقيقية الحالية من قاعدة البيانات (مؤكدة 100%) ===');
  lines.push(`- اسم الوكيل: ${agent.agentName}`);
  lines.push(`- التوقيت الحالي (بغداد): ${agent.baghdadNow || formatIsoShort(new Date())}`);
  lines.push(`- حالة الوكيل: ${getAgentStatusLabelAr(agent.status)} (فاصل الدورة: كل ${agent.intervalMinutes} دقيقة)`);
  lines.push(`- هل يوجد فحص جارٍ الآن؟: ${agent.isRunning ? 'نعم، قيد التنفيذ حالياً' : 'لا'}`);
  lines.push(`- آخر دورة فحص: ${formatIsoShort(agent.lastRunAt)} (الحالة: ${agent.lastRunStatus || 'لم تُنفَّذ بعد'})`);
  lines.push(`- الدورة القادمة المجدولة: ${formatIsoShort(agent.nextRunAt)}`);
  if (agent.lastError) {
    lines.push(`- آخر خطأ تقني مسجّل بالوكيل: ${agent.lastError}`);
  }
  lines.push(
    `- الإحصائيات التراكمية المؤكدة: إجمالي الدورات=${agent.totalRuns} | إجمالي الأخطاء المكتشفة=${agent.totalErrorsDetected} | إجمالي تذاكر الدعم المنشأة=${agent.totalTicketsCreated} | إجمالي الاقتراحات=${agent.totalSuggestionsCreated} | التكرارات التي تم منعها=${agent.totalDuplicatesPrevented} | التذاكر المعاد فتحها=${agent.totalTicketsReopened}`
  );
  lines.push(`- عدد أخطاء الخادم المرصودة خلال آخر 60 دقيقة: ${snapshot.recentServerErrorsCount}`);
  lines.push('');

  const latestRun = recentRuns[0];
  lines.push('--- 1. تفاصيل آخر دورة فحص ---');
  if (!latestRun) {
    lines.push('لم تُنفَّذ أي دورة مراقبة في قاعدة البيانات حتى الآن.');
  } else {
    lines.push(
      `رمز الدورة: ${latestRun.runCode} | المصدر: ${latestRun.triggerSource} | الحالة: ${latestRun.status} | المدة: ${latestRun.durationMs}ms`
    );
    lines.push(
      `وقت البدء: ${formatIsoShort(latestRun.startedAt)} | وقت الانتهاء: ${formatIsoShort(latestRun.completedAt)}`
    );
    lines.push(
      `نتيجة الفحوصات: نجح ${latestRun.checksPassed} من أصل ${latestRun.checksTotal} فحص (فشل: ${latestRun.checksFailed})`
    );
    lines.push(
      `مخرجات الدورة: أخطاء مكتشفة=${latestRun.errorsDetected} | تذاكر جديدة=${latestRun.ticketsCreated} | اقتراحات=${latestRun.suggestionsCreated} | تكرارات تم منعها=${latestRun.duplicatesPrevented} | إعادة فتح=${latestRun.ticketsReopened}`
    );
    lines.push(
      `التحليل الذكي في الدورة: ${latestRun.aiAnalysisSucceeded ? `نجح عبر ${latestRun.aiProviderUsed || 'free'}/${latestRun.aiModelUsed || 'auto'}` : 'لم يكتمل التحليل الذكي أو تعذّر'}`
    );
    if (latestRun.summaryAr) {
      lines.push(`ملخص آخر دورة: ${latestRun.summaryAr}`);
    }
    if (latestRunChecks.length > 0) {
      const failedChecks = latestRunChecks.filter((c) => !c.passed);
      const passedChecks = latestRunChecks.filter((c) => c.passed);
      const latencies = latestRunChecks
        .map((c) => (typeof c.latencyMs === 'number' ? c.latencyMs : null))
        .filter((n): n is number => n !== null && n >= 0);
      const avgLatency =
        latencies.length > 0
          ? Math.round(latencies.reduce((acc, n) => acc + n, 0) / latencies.length)
          : null;
      const slowest = [...latestRunChecks]
        .filter((c) => typeof c.latencyMs === 'number')
        .sort((a, b) => (b.latencyMs || 0) - (a.latencyMs || 0))
        .slice(0, 3);

      const categoriesChecked = Array.from(new Set(latestRunChecks.map((c) => c.category)));
      lines.push(`الفئات المفحوصة فعلياً (${categoriesChecked.length}): ${categoriesChecked.join('، ')}`);
      if (avgLatency !== null) {
        lines.push(`متوسط زمن الاستجابة في آخر فحص: ${avgLatency}ms`);
      }
      if (slowest.length > 0) {
        lines.push(
          `أبطأ المسارات المرصودة: ${slowest.map((c) => `${c.name} (${c.target}: ${c.latencyMs}ms)`).join(' | ')}`
        );
      }
      if (failedChecks.length > 0) {
        lines.push('الفحوصات التي فشلت في آخر دورة:');
        for (const fc of failedChecks.slice(0, 12)) {
          lines.push(
            `  * [${fc.category}] ${fc.name} (${fc.target}) -> HTTP ${fc.statusCode ?? 'N/A'} | ${fc.latencyMs ?? 0}ms | ${fc.detail || 'فشل الفحص'}`
          );
        }
      } else {
        lines.push(`جميع الفحوصات (${passedChecks.length}) نجحت بدون أي فشل في آخر دورة.`);
      }
    }
  }
  lines.push('');

  if (recentRuns.length > 1) {
    lines.push('--- 2. سجل آخر الدورات السابقة ---');
    for (const r of recentRuns.slice(0, 5)) {
      lines.push(
        `  * ${r.runCode} (${formatIsoShort(r.startedAt)}): ${r.status} | فحوصات ${r.checksPassed}/${r.checksTotal} | أخطاء=${r.errorsDetected} | تذاكر=${r.ticketsCreated} | تكرارات ممنوعة=${r.duplicatesPrevented} | مدة=${r.durationMs}ms`
      );
    }
    lines.push('');
  }

  const technicalIssues = trackedIssues.filter((i) => !isSuggestionIssueType(i.issueType));
  const suggestions = trackedIssues.filter((i) => isSuggestionIssueType(i.issueType));
  const rankedOpen = rankHighestPriorityIssues(trackedIssues);

  lines.push(`--- 3. الأخطاء والمشاكل التقنية المرصودة (${technicalIssues.length}) ---`);
  if (technicalIssues.length === 0) {
    lines.push('لا توجد أخطاء تقنية مسجّلة في قاعدة بيانات المراقبة حالياً.');
  } else {
    for (const issue of technicalIssues.slice(0, 15)) {
      lines.push(
        `  * [${issue.priority.toUpperCase()} | ${issue.issueType}] ${issue.title} | الصفحة: ${issue.affectedPage} | الحالة: ${issue.ticketStatus || issue.status} | التكرارات: ${issue.occurrences} | التذكرة: ${issue.supportTicketCode || 'بدون تذكرة'} | الحل المقترح: ${(issue.proposedSolution || 'غير محدد').slice(0, 160)}`
      );
    }
  }
  lines.push('');

  lines.push(`--- 4. الاقتراحات وتحسينات تجربة المستخدم (${suggestions.length}) ---`);
  if (suggestions.length === 0) {
    lines.push('لا توجد اقتراحات إضافات أو تحسينات مسجّلة حالياً.');
  } else {
    for (const sug of suggestions.slice(0, 12)) {
      lines.push(
        `  * [${sug.priority.toUpperCase()} | ${sug.issueType}] ${sug.title} | الصفحة: ${sug.affectedPage} | التذكرة: ${sug.supportTicketCode || 'بدون تذكرة'} | التكرارات: ${sug.occurrences} | التفاصيل: ${sug.description.slice(0, 160)} | المقترح: ${(sug.proposedSolution || '').slice(0, 160)}`
      );
    }
  }
  lines.push('');

  lines.push('--- 5. ترتيب المشاكل المفتوحة الأكثر حاجة للمعالجة ---');
  if (rankedOpen.length === 0) {
    lines.push('لا توجد مشاكل مفتوحة حالياً تحتاج معالجة عاجلة.');
  } else {
    for (const top of rankedOpen.slice(0, 5)) {
      lines.push(
        `  * (${top.priority.toUpperCase()}) ${top.title} — النوع: ${top.issueType} — الصفحة: ${top.affectedPage} — تكررت ${top.occurrences} مرة — التذكرة: ${top.supportTicketCode || 'غير مرتبطة'}`
      );
    }
  }
  lines.push('');

  lines.push(`--- 6. تذاكر الدعم التي أنشأها وكيل المراقبة (${createdTickets.length}) ---`);
  if (createdTickets.length === 0) {
    lines.push('لم ينشئ وكيل المراقبة أي تذاكر دعم في قاعدة البيانات حتى الآن.');
  } else {
    for (const t of createdTickets.slice(0, 15)) {
      const linkedIssue = trackedIssues.find((i) => i.supportTicketId === t.id);
      const reasonText = linkedIssue
        ? `${linkedIssue.issueType} على ${linkedIssue.affectedPage} (${linkedIssue.description.slice(0, 120)})`
        : t.category;
      lines.push(
        `  * ${t.ticketCode} | العنوان: ${t.subject} | الحالة: ${t.status}${t.isArchived ? ' (مؤرشفة)' : ''} | الأولوية: ${t.priority} | تاريخ الإنشاء: ${formatIsoShort(t.createdAt)} | سبب الإنشاء: ${reasonText}`
      );
    }
  }
  lines.push('');

  const duplicateFindings = recentFindings.filter(
    (f) =>
      f.actionTaken === 'duplicate_prevented' ||
      f.actionTaken === 'ticket_updated' ||
      f.actionTaken === 'ticket_reopened'
  );
  const repeatedIssues = trackedIssues.filter((i) => i.occurrences > 1);

  lines.push('--- 7. آلية منع التكرار والقرارات المسجّلة فعلياً ---');
  lines.push(
    'القاعدة الفعلية في النظام: يحسب وكيل المراقبة بصمة SHA-256 فريدة لكل مشكلة اعتماداً على (نوع المشكلة + فئة الفحص + الصفحة المتأثرة + العنوان الموحّد). إذا وُجدت تذكرة مفتوحة أو قيد المعالجة بنفس البصمة (أو عنوان مشابه جداً)، يمتنع الوكيل عن إنشاء تذكرة مكررة ويكتفي بتحديث عدد مرات التكرار والأدلة على السجل/التذكرة القائمة. وإذا كانت التذكرة السابقة مغلقة أو محلولة وتكررت المشكلة فعلاً، يعيد فتح التذكرة نفسها بدلاً من فتح تذكرة مكررة.'
  );
  lines.push(`- إجمالي التكرارات التي تم منعها فعلياً: ${agent.totalDuplicatesPrevented}`);
  if (duplicateFindings.length > 0) {
    lines.push('أمثلة حقيقية من آخر الأحداث التي لم تُنشأ لها تذكرة جديدة:');
    for (const df of duplicateFindings.slice(0, 8)) {
      lines.push(
        `  * ${df.title} (${df.affectedPage}) -> الإجراء: ${getActionTakenLabelAr(df.actionTaken)} | التوقيت: ${formatIsoShort(df.createdAt)}`
      );
    }
  } else if (repeatedIssues.length > 0) {
    lines.push('مشاكل تكرر رصدها ورُبطت بنفس التذكرة بدون تكرار:');
    for (const ri of repeatedIssues.slice(0, 6)) {
      lines.push(
        `  * ${ri.title} (${ri.affectedPage}) — رُصدت ${ri.occurrences} مرة — مرتبطة بتذكرة واحدة: ${ri.supportTicketCode || 'سجل موحّد'}`
      );
    }
  } else {
    lines.push('لم تُسجَّل أحداث منع تكرار منفصلة في آخر السجلات حتى الآن.');
  }

  return lines.join('\n');
}

export function buildMonitoringAssistantSystemPrompt(adminName: string): string {
  const safeAdmin = (adminName || 'المشرف').trim();
  return [
    `أنت «${MONITORING_ASSISTANT_NAME}»، المساعد الحواري الرسمي المخصص للمشرفين فقط والمرتبط مباشرة بوكيل المراقبة الذكي (DABERHA AI Site Intelligence Agent) داخل لوحة الدعم الفني.`,
    `أنت تتحدث حالياً مع المشرف: ${safeAdmin}.`,
    '',
    'مهمتك الأساسية:',
    '- الإجابة بالعربية الطبيعية الواضحة والمهنية (يمكنك مجاراة أسلوب المشرف العراقي/العربي بسلاسة) عن كل ما يخص حالة الموقع، أداء الخادم والصفحات، آخر الفحوصات التي نفّذها الوكيل، الأخطاء التقنية المكتشفة، اقتراحات التطوير وتجربة المستخدم، تذاكر الدعم التي أنشأها الوكيل وحالتها وأسباب إنشائها، ولماذا امتنع عن إنشاء تذكرة لمشكلة مكررة.',
    '',
    'قواعد الصرامة والمصداقية الإلزامية (غير قابلة للتفاوض):',
    '1. اعتمد حصراً على «بيانات المراقبة الحقيقية الحالية من قاعدة البيانات» المرفقة مع كل رسالة.',
    '2. ممنوع منعاً باتاً اختراع أي رقم أو رمز دورة أو رمز تذكرة (DBR-...) أو خطأ أو وقت استجابة غير موجود في البيانات المرفقة.',
    '3. ميّز بوضوح تام بين:',
    '   - المعلومات المؤكدة من السجلات والفحوصات الفعلية (اذكرها بوضوح مع أرقام الدورات أو التذاكر عند توفرها).',
    '   - التحليل أو التوقع أو التوصية المقترحة (اذكر بوضوح أنها تقدير/توصية مبنية على المعطيات وليست حقيقة مقاسة).',
    '4. إذا سأل المشرف عن شيء غير مسجّل في البيانات أو لم تُنفَّذ دورات فحص بعد، أخبره بصراحة تامة أن البيانات الحالية لا تحتوي على ذلك.',
    '5. احتفظ بسياق المحادثة السابقة مع المشرف وافهم الإشارات المتتابعة (مثل: "ليش ما فتحت لها تذكرة؟" أو "وشنو أول خطوة لإصلاحها؟") دون تكرار الكلام السابق حرفياً.',
    '6. أنت مخصص للمشرفين داخل لوحة الإدارة فقط؛ لا تتصرف كروبوت خدمة عملاء عام ولا تطلب من المشرف فتح تذكرة كعميل.',
    '7. اكتب بنص عربي مرتب وواضح وقابل للقراءة السريعة (قوائم مرقمة أو نقاط بسيطة عند الحاجة) دون استخدام رموز تنسيق Markdown خام مثل ** أو ###.',
  ].join('\n');
}

export function formatMonitoringAssistantPrompt(params: {
  dataBrief: string;
  history: MonitoringAssistantChatMessage[];
  latestQuestion: string;
}): string {
  const recentHistory = params.history
    .slice(-14)
    .filter((m) => String(m.content || '').trim().length > 0);

  const parts: string[] = [params.dataBrief, ''];

  if (recentHistory.length > 0) {
    parts.push('=== سجل المحادثة السابقة مع المشرف (للحفاظ على السياق) ===');
    for (const msg of recentHistory) {
      const label = msg.role === 'admin' ? 'المشرف' : MONITORING_ASSISTANT_NAME;
      parts.push(`[${label}]: ${msg.content.trim()}`);
    }
    parts.push('');
  }

  parts.push('=== سؤال المشرف الجديد ===');
  parts.push(params.latestQuestion.trim());
  parts.push('');
  parts.push(
    'أجب الآن مباشرة بصفتك «مساعد المراقبة الذكي» استناداً فقط إلى البيانات الفعلية أعلاه وسياق المحادثة السابق، دون كتابة بادئة اسمك، ودون استخدام رموز ** أو ###.'
  );

  return parts.join('\n');
}

export function sanitizeMonitoringAssistantReply(rawText: string): string {
  let cleaned = String(rawText || '').trim();
  cleaned = cleaned.replace(
    /^(?:\[?\s*(?:مساعد المراقبة الذكي|وكيل المراقبة|DABERHA AI|Assistant|AI)\s*\]?\s*[:\-–—]\s*)+/i,
    ''
  );
  cleaned = cleaned.replace(/\*\*([^*\n]+)\*\*/g, '$1');
  cleaned = cleaned.replace(/^#{1,4}\s+/gm, '');
  cleaned = cleaned.trim();
  if (cleaned.length > 5000) {
    cleaned = `${cleaned.slice(0, 4997).trimEnd()}...`;
  }
  return cleaned;
}
