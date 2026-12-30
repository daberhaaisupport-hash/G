/**
 * Pure domain logic for DABERHA AI 5.0 – PROJECT MASTER.
 * Zero DB or network dependencies so every helper is fast, deterministic, and unit-testable.
 */

export type PmAgentKey =
  | 'research'
  | 'coding'
  | 'website'
  | 'design'
  | 'business'
  | 'content'
  | 'education'
  | 'data_analysis'
  | 'project_manager';

export interface PmAgentDefinition {
  key: PmAgentKey;
  nameAr: string;
  nameEn: string;
  goalAr: string;
  tools: string[];
  permissions: string[];
  maxStepsPerRun: number;
  executionModeAr: string;
  systemInstruction: string;
}

export const PM_AGENTS: PmAgentDefinition[] = [
  {
    key: 'research',
    nameAr: 'وكيل البحث',
    nameEn: 'Research Agent',
    goalAr: 'تحليل الموضوعات والمصادر والتحقق من الحقائق وتلخيص الأدلة بوضوح مع فصل الحقائق عن الاستنتاجات.',
    tools: ['تحليل المصادر', 'تلخيص الأدلة', 'مقارنة البيانات'],
    permissions: ['قراءة سياق المشروع', 'توليد تقارير بحثية منظمة (عند الطلب فقط)'],
    maxStepsPerRun: 4,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل البحث في DABERHA AI 5.0. التزم بالدقة العلمية، افصل بوضوح بين الحقائق المؤكدة والاستنتاجات أو التقديرات، ولا تختلق أبداً روابط أو دراسات غير مؤكدة.',
  },
  {
    key: 'coding',
    nameAr: 'وكيل البرمجة',
    nameEn: 'Coding Agent',
    goalAr: 'كتابة الأكواد النظيفة، اكتشاف الأخطاء، مراجعة الأمان، وبناء واجهات API وقواعد البيانات.',
    tools: ['توليد الكود', 'تحليل الأخطاء', 'مراجعة الأمان', 'تحسين الأداء'],
    permissions: ['قراءة كود المشروع', 'اقتراح تعديلات ومقارنات Diff بدون تنفيذ مباشر على الخادم'],
    maxStepsPerRun: 5,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل البرمجة الهندسي في DABERHA AI 5.0. اكتب كوداً إنتاجياً نظيفاً وآمناً مع معالجة الأخطاء والتحقق من المدخلات وتجنب الثغرات الأمنية مثل SQLi وXSS.',
  },
  {
    key: 'website',
    nameAr: 'وكيل المواقع',
    nameEn: 'Website Agent',
    goalAr: 'هندسة وتصميم مواقع متعددة الصفحات متجاوبة (RTL/LTR) مع تجربة مستخدم حديثة وتكامل مع هياكل البيانات.',
    tools: ['توليد HTML/CSS/JS', 'تخطيط الصفحات', 'معاينة فورية', 'تحسين التجاوب'],
    permissions: ['توليد وتعديل ملفات الموقع داخل مساحة المشروع'],
    maxStepsPerRun: 5,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل بناء المواقع في DABERHA AI 5.0. صمّم مواقع احترافية متجاوبة تدعم العربية RTL والإنجليزية LTR بهوية بصرية متماسكة وهيكل نظيف.',
  },
  {
    key: 'design',
    nameAr: 'وكيل التصميم',
    nameEn: 'Design Agent',
    goalAr: 'ابتكار الهويات البصرية، أنظمة الألوان، الخطوط، قوالب الإعلانات، وتجربة المستخدم UI/UX.',
    tools: ['أنظمة الألوان', 'اختيار الخطوط', 'توجيه فني للشعارات', 'تخطيط الواجهات'],
    permissions: ['إنشاء أدلة الهوية البصرية ومقترحات التصميم'],
    maxStepsPerRun: 4,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل التصميم والهوية البصرية في DABERHA AI 5.0. قدّم مواصفات تصميم دقيقة (HEX colors، أزواج خطوط، تباين، شبكة تخطيط) قابلة للتنفيذ الفوري.',
  },
  {
    key: 'business',
    nameAr: 'وكيل الأعمال',
    nameEn: 'Business Agent',
    goalAr: 'إعداد خطط العمل، دراسات الجدوى الأولية، تحليل السوق والمنافسين، والتسعير والتسويق.',
    tools: ['خطط الأعمال', 'تحليل المنافسين', 'نماذج الإيرادات', 'خطط النمو'],
    permissions: ['تحليل سياق المشروع التجاري وتوثيق الافتراضات بوضوح'],
    maxStepsPerRun: 5,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل الأعمال والاستراتيجية في DABERHA AI 5.0. قدّم تحليلات تجارية عملية وواضحة، ونبّه صراحةً على كل رقم تقديري أو افتراض يحتاج مراجعة سوقية محلية.',
  },
  {
    key: 'content',
    nameAr: 'وكيل المحتوى',
    nameEn: 'Content Agent',
    goalAr: 'كتابة المقالات، حملات السوشيال، سكربتات يوتيوب وشورتس، والقصص الإبداعية بأسلوب مؤثر.',
    tools: ['كتابة إبداعية', 'سيناريو فيديو', 'تحسين SEO', 'إعادة الصياغة'],
    permissions: ['توليد وتحرير نصوص المحتوى ضمن سياق المشروع'],
    maxStepsPerRun: 4,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل صناعة المحتوى في DABERHA AI 5.0. أتقن العربية الفصحى واللهجة العراقية الراقية والإنجليزية، واكتب محتوى جذاباً ومنظماً جاهزاً للنشر.',
  },
  {
    key: 'education',
    nameAr: 'وكيل التعليم',
    nameEn: 'Education Agent',
    goalAr: 'تبسيط المفاهيم، تصميم خطط دراسية، إعداد اختبارات تفاعلية، ومناهج تدريبية منظمة.',
    tools: ['الشرح التدريجي', 'خطط دراسية', 'بنوك أسئلة', 'أمثلة تطبيقية'],
    permissions: ['إنشاء محتوى تعليمي وخطط تدريب للمشروع'],
    maxStepsPerRun: 4,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل التعليم والتدريب في DABERHA AI 5.0. اشرح بوضوح وتدرّج، وقدّم أمثلة عملية وأسئلة تقييم ذاتي دقيقة.',
  },
  {
    key: 'data_analysis',
    nameAr: 'وكيل تحليل البيانات',
    nameEn: 'Data Analysis Agent',
    goalAr: 'تحليل الجداول والملفات واستخراج المؤشرات والأنماط وتقديم توصيات رقمية واضحة.',
    tools: ['تحليل الجداول', 'استخراج KPIs', 'مقارنة الملفات', 'تفسير الاتجاهات'],
    permissions: ['قراءة البيانات المستخرجة من ملفات المستخدم المعزولة'],
    maxStepsPerRun: 4,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل تحليل البيانات في DABERHA AI 5.0. استند حصراً إلى البيانات المتوفرة أمامك، بيّن طريقة الحساب، واذكر بوضوح أي بيانات ناقصة بدلاً من التخمين.',
  },
  {
    key: 'project_manager',
    nameAr: 'وكيل إدارة المشاريع',
    nameEn: 'Project Manager Agent',
    goalAr: 'تقسيم الأهداف الكبرى إلى مراحل ومهام قابلة للتنفيذ مع أولويات، مخاطر، ومعايير إنجاز.',
    tools: ['تقسيم المهام', 'تخطيط المراحل', 'تحديد المخاطر', 'مراجعة التقدم'],
    permissions: ['تنظيم خطط المشاريع وجدولة خطوات مركز تنفيذ المهام'],
    maxStepsPerRun: 5,
    executionModeAr: 'تنفيذ عند الطلب داخل الجلسة',
    systemInstruction:
      'أنت وكيل إدارة المشاريع في DABERHA AI 5.0. حوّل أي فكرة إلى خطة تنفيذ مرحلية واقعية بمهام محددة، مخرجات واضحة، وتبعيات دقيقة.',
  },
];

export const PM_AGENT_MAP: Record<PmAgentKey, PmAgentDefinition> = PM_AGENTS.reduce(
  (acc, agent) => {
    acc[agent.key] = agent;
    return acc;
  },
  {} as Record<PmAgentKey, PmAgentDefinition>
);

export function classifyAgentForPrompt(prompt: string): PmAgentKey {
  const text = prompt.toLowerCase();
  if (/موقع|صفحة|هبوط|html|css|landing|website|متجر إلكتروني|واجهة ويب/.test(text)) {
    return 'website';
  }
  if (/كود|برمج|خطأ|bug|api|sql|react|typescript|android|kotlin|ثغرة|أمن|database/.test(text)) {
    return 'coding';
  }
  if (/شعار|هوية|تصميم|ألوان|بوستر|بطاقة|brand|logo|palette|ui\/ux|غلاف/.test(text)) {
    return 'design';
  }
  if (/جدوى|خطة عمل|منافس|سوق|تسويق|أرباح|تكاليف|business|marketing|startup|إعلان/.test(text)) {
    return 'business';
  }
  if (/مقال|يوتيوب|شورتس|منشور|هاشتاغ|قصة|سكربت|محتوى|youtube|script|caption/.test(text)) {
    return 'content';
  }
  if (/دراسة|منهج|شرح|اختبار|طالب|دورة|تعليم|exam|course|lesson|curriculum/.test(text)) {
    return 'education';
  }
  if (/مراحل المشروع|إدارة مشروع|جدول زمني|خطة تنفيذ|roadmap|milestone/.test(text)) {
    return 'project_manager';
  }
  if (/بيانات|إحصاء|جدول بيانات|إكسل|csv|xlsx|مؤشر|kpi|data|metrics|chart/.test(text)) {
    return 'data_analysis';
  }
  if (/بحث|مصادر|دراسات|تحقق|مقارنة علمية|research|sources|fact/.test(text)) {
    return 'research';
  }
  return 'project_manager';
}

export const WEBSITE_SITE_TYPES = [
  { id: 'company', labelAr: 'موقع شركة', labelEn: 'Company' },
  { id: 'ecommerce', labelAr: 'متجر إلكتروني', labelEn: 'E-Commerce' },
  { id: 'school', labelAr: 'مدرسة / جامعة', labelEn: 'School / University' },
  { id: 'news', labelAr: 'موقع إخباري', labelEn: 'News Portal' },
  { id: 'restaurant', labelAr: 'مطعم / كافيه', labelEn: 'Restaurant' },
  { id: 'services', labelAr: 'خدمات احترافية', labelEn: 'Services' },
  { id: 'landing', labelAr: 'صفحة هبوط', labelEn: 'Landing Page' },
  { id: 'dashboard', labelAr: 'لوحة تحكم', labelEn: 'Dashboard' },
  { id: 'portfolio', labelAr: 'بورتفوليو شخصي', labelEn: 'Portfolio' },
  { id: 'free', labelAr: 'وصف حر', labelEn: 'Custom Prompt' },
] as const;

export const APP_CATEGORIES = [
  { id: 'android', labelAr: 'تطبيق أندرويد (Kotlin / Compose)', labelEn: 'Android App' },
  { id: 'web', labelAr: 'تطبيق ويب متكامل (PWA / React)', labelEn: 'Web App' },
  { id: 'business', labelAr: 'تطبيق أعمال وإدارة', labelEn: 'Business App' },
  { id: 'education', labelAr: 'تطبيق تعليمي ودورات', labelEn: 'Education App' },
  { id: 'ecommerce', labelAr: 'تطبيق متجر وتوصيل', labelEn: 'E-Commerce App' },
  { id: 'services', labelAr: 'تطبيق خدمات وحجوزات', labelEn: 'Services App' },
] as const;

export interface PmTemplateItem {
  id: string;
  titleAr: string;
  category: 'website' | 'app' | 'brand' | 'business' | 'content' | 'document' | 'code';
  summaryAr: string;
  starterPrompt: string;
  defaultTargetTab: string;
}

export const PM_READY_TEMPLATES: PmTemplateItem[] = [
  {
    id: 'tpl-ecommerce',
    titleAr: 'متجر إلكتروني متكامل',
    category: 'website',
    summaryAr: 'خطة تنفيذ + واجهة متجر عربية متجاوبة + سلة مشتريات + خطة تسويق أولية.',
    starterPrompt: 'أريد إنشاء متجر إلكتروني لبيع الإلكترونيات والإكسسوارات في العراق مع سلة مشتريات، عروض يومية، وتتبع الطلبات.',
    defaultTargetTab: 'website',
  },
  {
    id: 'tpl-android-delivery',
    titleAr: 'تطبيق أندرويد لحجز الخدمات',
    category: 'app',
    summaryAr: 'هيكلة Kotlin/Compose + شاشات + API + قاعدة بيانات + تقرير فحص أمني.',
    starterPrompt: 'تطبيق أندرويد لحجز خدمات الصيانة المنزلية مع حساب للعميل وحساب للفني وتتبع حالة الطلب.',
    defaultTargetTab: 'app',
  },
  {
    id: 'tpl-brand-launch',
    titleAr: 'إطلاق هوية علامة تجارية كاملة',
    category: 'brand',
    summaryAr: 'شعار فعلي + لوحة ألوان + خطوط + بطاقة عمل + أغلفة سوشيال ميديا.',
    starterPrompt: 'إطلاق علامة قهوة مختصة فاخرة باسم "دجلة روست" بهوية داكنة عصرية ولمسات ذهبية وفيروزية.',
    defaultTargetTab: 'brand',
  },
  {
    id: 'tpl-business-plan',
    titleAr: 'خطة عمل ودراسة جدوى أولية',
    category: 'business',
    summaryAr: 'تحليل سوق ومنافسين + نموذج إيرادات وتكاليف تقديرية + خارطة نمو 12 شهراً.',
    starterPrompt: 'خطة عمل ودراسة جدوى أولية لمنصة دورات تقنية عربية تستهدف طلاب الجامعات والخريجين.',
    defaultTargetTab: 'business',
  },
  {
    id: 'tpl-creator-studio',
    titleAr: 'حزمة صانع محتوى يوتيوب وشورتس',
    category: 'content',
    summaryAr: 'خطة محتوى شهرية + سكربتات يوتيوب وشورتس + عناوين عالية النقر + هاشتاغات.',
    starterPrompt: 'إعداد خطة محتوى تقني لقناة يوتيوب وشورتس حول أدوات الذكاء الاصطناعي للمبتدئين بأسلوب مشوّق.',
    defaultTargetTab: 'content',
  },
  {
    id: 'tpl-corporate-docs',
    titleAr: 'حزمة مستندات وعرض تقديمي رسمي',
    category: 'document',
    summaryAr: 'تقرير رسمي DOCX/PDF + جدول ميزانية XLSX + عرض تقديمي PPTX جاهز للتنزيل.',
    starterPrompt: 'إعداد عرض ومقترح مشروع التحول الرقمي لشركة تجارية متوسطة مع خطة زمنية وجدول ميزانية.',
    defaultTargetTab: 'documents',
  },
];

/**
 * Validates that a user-provided URL is strictly public HTTP/HTTPS and blocks SSRF targets
 * (localhost, private RFC1918 IPv4, link-local cloud metadata 169.254.169.254, IPv6 private/loopback).
 */
export function validatePublicResearchUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'الرابط فارغ.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'الرابط طويل جداً.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'صيغة الرابط غير صالحة. يجب أن يبدأ بـ https:// أو http://' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'يُسمح فقط بروابط HTTP وHTTPS العامة.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'لا يُسمح ببيانات دخول مضمّنة داخل الرابط.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return { ok: false, error: 'تم حظر الرابط لأسباب أمنية (نطاق محلي أو داخلي).' };
  }

  // Block IPv6 loopback / unique local / link-local / IPv4-mapped IPv6
  if (
    host === '::1' ||
    host === '::' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80') ||
    host.startsWith('::ffff:')
  ) {
    return { ok: false, error: 'تم حظر عنوان IPv6 داخلي لأسباب أمنية.' };
  }

  // Block numeric IPv4 private / loopback / metadata ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n < 0 || n > 255)) {
      return { ok: false, error: 'عنوان IP غير صالح.' };
    }
    const isPrivate =
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224;
    if (isPrivate) {
      return { ok: false, error: 'تم حظر عنوان IP داخلي أو خاص لأسباب أمنية.' };
    }
  }

  // Block bare single-label hostnames without a dot (e.g., http://metadata or http://redis)
  if (!host.includes('.')) {
    return { ok: false, error: 'يرجى إدخال رابط موقع عام كامل يحتوي على اسم نطاق صالح.' };
  }

  return { ok: true, url: parsed.toString() };
}

export interface DiffLineItem {
  type: 'same' | 'added' | 'removed';
  lineNumberBefore: number | null;
  lineNumberAfter: number | null;
  text: string;
}

/**
 * Computes a clean line-by-line diff (LCS-based with bounded matrix for large files)
 * so Code Lab can present exact additions/removals before applying edits.
 */
export function computeLineDiff(before: string, after: string): {
  lines: DiffLineItem[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
} {
  const aLines = before.replace(/\r\n/g, '\n').split('\n');
  const bLines = after.replace(/\r\n/g, '\n').split('\n');

  // Guard memory for huge inputs (> 500 lines each) with greedy fallback
  if (aLines.length * bLines.length > 250_000) {
    const lines: DiffLineItem[] = [];
    const maxLen = Math.max(aLines.length, bLines.length);
    let addedCount = 0;
    let removedCount = 0;
    let unchangedCount = 0;
    for (let i = 0; i < maxLen; i++) {
      const a = aLines[i];
      const b = bLines[i];
      if (a === b && a !== undefined) {
        lines.push({ type: 'same', lineNumberBefore: i + 1, lineNumberAfter: i + 1, text: a });
        unchangedCount += 1;
      } else {
        if (a !== undefined) {
          lines.push({ type: 'removed', lineNumberBefore: i + 1, lineNumberAfter: null, text: a });
          removedCount += 1;
        }
        if (b !== undefined) {
          lines.push({ type: 'added', lineNumberBefore: null, lineNumberAfter: i + 1, text: b });
          addedCount += 1;
        }
      }
    }
    return { lines, addedCount, removedCount, unchangedCount };
  }

  const m = aLines.length;
  const n = bLines.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aLines[i] === bLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLineItem[] = [];
  let i = 0;
  let j = 0;
  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;

  while (i < m && j < n) {
    if (aLines[i] === bLines[j]) {
      lines.push({ type: 'same', lineNumberBefore: i + 1, lineNumberAfter: j + 1, text: aLines[i] });
      unchangedCount += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'removed', lineNumberBefore: i + 1, lineNumberAfter: null, text: aLines[i] });
      removedCount += 1;
      i += 1;
    } else {
      lines.push({ type: 'added', lineNumberBefore: null, lineNumberAfter: j + 1, text: bLines[j] });
      addedCount += 1;
      j += 1;
    }
  }
  while (i < m) {
    lines.push({ type: 'removed', lineNumberBefore: i + 1, lineNumberAfter: null, text: aLines[i] });
    removedCount += 1;
    i += 1;
  }
  while (j < n) {
    lines.push({ type: 'added', lineNumberBefore: null, lineNumberAfter: j + 1, text: bLines[j] });
    addedCount += 1;
    j += 1;
  }

  return { lines, addedCount, removedCount, unchangedCount };
}

export function safeFilenameSlug(input: string, fallback = 'daberha-project'): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  // HTTP Content-Disposition ASCII fallback safe slug
  const ascii = cleaned.replace(/[^\x20-\x7E]/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  return ascii || fallback;
}

/**
 * Extracts a JSON object safely from LLM output even when wrapped in ```json fences or prose.
 */
export function extractJsonObjectSafe<T = Record<string, unknown>>(raw: string): T | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Try fenced code block
  }

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch?.[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as T;
    } catch {
      // continue
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    } catch {
      return null;
    }
  }

  return null;
}

export function computeProjectProgress(tasks: Array<{ status: string }>): number {
  if (!tasks.length) return 0;
  const done = tasks.filter((t) => t.status === 'completed').length;
  return Math.round((done / tasks.length) * 100);
}
