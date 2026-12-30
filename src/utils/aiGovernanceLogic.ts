/**
 * DABERHA AI – Institutional AI Governance & Quality Assurance Core Logic
 *
 * Pure, deterministic, zero-external-dependency engine covering all 12 governance domains:
 * 1. Accountability & Governance Roles
 * 2. AI Tools & Risk Inventory
 * 3. Data Classification, DLP Secret Detection & Safe Use Policy
 * 4. Regulatory & Legal Compliance Register (honest, non-fabricated)
 * 5. Model & Output Evaluation Gating (Accuracy, Hallucination, Safety)
 * 6. Staff Training & Quiz Scoring (no unverified completions)
 * 7. AI Incident Management & Emergency Kill-Switch Logic
 * 8. Vendor Risk Assessment & Approval Gating
 * 9. Access Control & Least-Privilege Evaluation
 * 10. AI Disclosure & Human Oversight Policy
 * 11. Tamper-Evident Audit Log Hash Chaining (HMAC-SHA256)
 * 12. Fairness, Bias & Cross-Language Harm Evaluation
 */

import crypto from 'crypto';

// ============================================================================
// 1. MATURITY LEVELS & 12 GOVERNANCE DOMAINS
// ============================================================================

export type GovernanceMaturityLevel =
  | 'not_implemented'
  | 'partially_implemented'
  | 'implemented'
  | 'verified_monitored';

export type GovernanceVerificationStatus = 'not_tested' | 'passed' | 'failed';

export type GovernanceDomainKey =
  | 'ai_accountability'
  | 'ai_inventory_risks'
  | 'data_safe_use_policy'
  | 'regulatory_compliance'
  | 'model_output_testing'
  | 'training_awareness'
  | 'incident_management'
  | 'vendor_risk_assessment'
  | 'access_control_rbac'
  | 'ai_disclosure'
  | 'ai_audit_logging'
  | 'fairness_bias_harm';

export interface GovernanceDomainDefinition {
  key: GovernanceDomainKey;
  order: number;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  requiredControlsAr: string[];
  affectedSystems: string[];
  verificationMethodAr: string;
}

export const GOVERNANCE_DOMAINS: readonly GovernanceDomainDefinition[] = [
  {
    key: 'ai_accountability',
    order: 1,
    titleAr: 'المسؤولية عن أنظمة الذكاء الاصطناعي',
    titleEn: 'AI Accountability & Governance Ownership',
    descriptionAr:
      'تحديد مسؤول واضح عن حوكمة الذكاء الاصطناعي ومسؤول استقبال البلاغات والتحقيق والإصلاح وإخطار المستخدمين وسجل الصلاحيات.',
    requiredControlsAr: [
      'تعيين مسؤول حوكمة AI معتمد ومسجل في قاعدة البيانات',
      'تحديد مسؤول الاستجابة للحوادث والإصلاح وإخطار المتضررين مع SLA واضح',
      'سجل موثق للأدوار والمسؤوليات والصلاحيات مرتبط بحسابات الإدارة',
    ],
    affectedSystems: ['ai_governance_roles', 'ai_governance_domains', 'AdminGovernanceCenter'],
    verificationMethodAr: 'التحقق من وجود مسؤول حوكمة ومسؤول حوادث نشطين وموثقين في قاعدة البيانات.',
  },
  {
    key: 'ai_inventory_risks',
    order: 2,
    titleAr: 'سجل أدوات ومخاطر الذكاء الاصطناعي',
    titleEn: 'AI Inventory & Risk Register',
    descriptionAr:
      'سجل مركزي لجميع النماذج والمزودين وتوثيق الغرض والمخاطر والبيانات المتبادلة وحالة الموافقة.',
    requiredControlsAr: [
      'تسجيل جميع المزودين النشطين (Gemini, Groq, OpenRouter, NVIDIA) والنماذج المرتبطة بهم',
      'توثيق الغرض وتصنيف المخاطر وأنواع البيانات المتبادلة لكل مزود',
      'إدارة حالة الموافقة والربط الفعلي بمسار التشغيل ومنع غير المعتمدين',
    ],
    affectedSystems: ['ai_governance_providers', 'freeEngineHub.ts', 'apiCenterService.ts'],
    verificationMethodAr: 'التحقق من تسجيل كافة المزودين النشطين وحالة الموافقة وفعالية بوابة التشغيل.',
  },
  {
    key: 'data_safe_use_policy',
    order: 3,
    titleAr: 'سياسة البيانات والاستخدام الآمن',
    titleEn: 'Data Classification & Safe Use Policy',
    descriptionAr:
      'تصنيف البيانات ومنع إدخال كلمات المرور والمفاتيح السرية في الأدوات غير المعتمدة وتوثيق الاحتفاظ والحذف.',
    requiredControlsAr: [
      'سياسة رسمية لتصنيف البيانات (عامة / داخلية / سرية / مقيدة)',
      'محرك فحص فوري (DLP) يمنع تسريب كلمات المرور ومفاتيح API والمفاتيح الخاصة',
      'توثيق مدد الاحتفاظ بالبيانات وآليات الحذف في السياسة والواجهة القانونية',
    ],
    affectedSystems: ['aiGovernanceLogic.ts', 'aiRoutes.ts', 'ai_governance_policies', 'LegalPagesView.tsx'],
    verificationMethodAr: 'اختبار محرك DLP الفعلي ضد مفاتيح API وكلمات المرور والمفاتيح الخاصة والتأكد من المنع والتنقيح.',
  },
  {
    key: 'regulatory_compliance',
    order: 4,
    titleAr: 'الامتثال واللوائح',
    titleEn: 'Regulatory & Legal Compliance',
    descriptionAr:
      'سجل للمتطلبات القانونية والتنظيمية حسب الأسواق المستهدفة دون ادعاء امتثال قانوني غير موثق.',
    requiredControlsAr: [
      'إنشاء سجل المتطلبات التنظيمية حسب الأسواق المستهدفة (العراق، الشرق الأوسط، الاتحاد الأوروبي، المعايير الدولية)',
      'ربط كل التزام بحالة مراجعة قانونية صريحة (غير مراجع / قيد المراجعة / فجوة موثقة / معتمد قانونياً)',
      'منع الادعاء بالامتثال الكامل قبل إرفاق أدلة مراجعة قانونية موثقة',
    ],
    affectedSystems: ['ai_governance_compliance', 'AdminGovernanceCenter'],
    verificationMethodAr: 'التحقق من توثيق الالتزامات القانونية وعدم وجود ادعاءات امتثال بدون مراجعة وأدلة.',
  },
  {
    key: 'model_output_testing',
    order: 5,
    titleAr: 'فحص النماذج والمخرجات',
    titleEn: 'Model & Output Quality Testing',
    descriptionAr:
      'إجراءات اختبار لكل نموذج قبل اعتماده (الدقة، الهلوسة، التحيز، السلامة) ومنع اعتماد النماذج الراسبة في الاختبارات الحرجة.',
    requiredControlsAr: [
      'سجل اختبارات موثق قبل الاعتماد وبعد التحديثات لكل مزود ونموذج',
      'عتبات رقمية واضحة للدقة والهلوسة والسلامة والتحيز',
      'بوابة منع برمجية ترفض اعتماد أي نموذج فشل في اختبار حرج',
    ],
    affectedSystems: ['ai_governance_model_tests', 'aiGovernanceService.ts'],
    verificationMethodAr: 'اختبار بوابة الاعتماد بنموذج ناجح ونموذج راسب حرجاً والتحقق من رفض اعتماد الراسب.',
  },
  {
    key: 'training_awareness',
    order: 6,
    titleAr: 'التدريب والتوعية',
    titleEn: 'Staff Training & AI Awareness',
    descriptionAr:
      'برنامج تدريبي داخلي ودليل عملي حول الخصوصية والهلوسة والأمن مع تسجيل المشاركين ونتائج الاختبار الفعلية فقط.',
    requiredControlsAr: [
      'وحدات تدريبية موثقة حول الاستخدام الآمن والخصوصية والهلوسة والأمن',
      'اختبار فعلي بدرجة نجاح محددة لتسجيل إتمام التدريب لكل موظف/مشرف',
      'منع تسجيل أي تدريب كمكتمل مسبقاً قبل اجتياز الاختبار الفعلي',
    ],
    affectedSystems: ['ai_governance_training_modules', 'ai_governance_training_records'],
    verificationMethodAr: 'التحقق من وجود الوحدات التدريبية ورفض إتمام التدريب دون اجتياز درجة النجاح الفعلية.',
  },
  {
    key: 'incident_management',
    order: 7,
    titleAr: 'التعامل مع المخرجات الخاطئة أو الضارة',
    titleEn: 'AI Incident & Harm Management',
    descriptionAr:
      'نظام متكامل لاستقبال بلاغات المستخدمين والمشرفين وتصنيف خطورتها وإيقاف النموذج المتسبب وإخطار المتضررين.',
    requiredControlsAr: [
      'قناة بلاغ مباشرة للمستخدمين داخل واجهة المحادثة والإبلاغ الإداري',
      'تصنيف الخطورة وتعيين مسؤول التحقيق وتوثيق الإجراء التصحيحي',
      'آلية إيقاف فوري (Emergency Kill-Switch) للمزود أو النموذج المتسبب وإرسال إشعار للمستخدمين المتضررين',
    ],
    affectedSystems: ['ai_governance_incidents', 'freeEngineHub.ts', 'ChatAssistantView.tsx', 'user_notifications'],
    verificationMethodAr: 'إنشاء حادث تجريبي، اختبار إيقاف نموذج (Kill-Switch) وإعادة تشغيله، والتحقق من توثيق الإجراء التصحيحي.',
  },
  {
    key: 'vendor_risk_assessment',
    order: 8,
    titleAr: 'فحص مخاطر الموردين',
    titleEn: 'AI Vendor Risk Assessment',
    descriptionAr:
      'تقييم سياسات الخصوصية وتخزين البيانات واستخدامها في التدريب وشروط الخدمة ومنع اعتماد مورد جديد دون مراجعة موثقة.',
    requiredControlsAr: [
      'استمارة تقييم مخاطر لكل مورد (الخصوصية، الاحتفاظ، التدريب على بيانات المستخدمين، شروط الخدمة)',
      'منع الموافقة النهائية على أي مورد جديد ما لم تكتمل المراجعة الموثقة',
      'تتبع تاريخ آخر مراجعة وتاريخ المراجعة الدورية القادمة',
    ],
    affectedSystems: ['ai_governance_providers', 'aiGovernanceService.ts'],
    verificationMethodAr: 'اختبار رفض اعتماد مورد جديد دون استكمال حقول التقييم والمراجعة الموثقة.',
  },
  {
    key: 'access_control_rbac',
    order: 9,
    titleAr: 'ضوابط الوصول والصلاحيات',
    titleEn: 'Access Control, RBAC & Offboarding',
    descriptionAr:
      'مراجعة حسابات المشرفين والموظفين وتطبيق أقل صلاحية ودعم MFA/SSO وإلغاء الصلاحيات فور المغادرة ومنع مشاركة المفاتيح.',
    requiredControlsAr: [
      'فرض Server-side RBAC على كافة نقاط الإدارة والحوكمة وتسجيل المحاولات غير المصرح بها',
      'دعم Email OTP MFA وFirebase SSO ومراجعة حالة الأمان لكل حساب إداري',
      'آلية فورية لإلغاء الصلاحيات وتعطيل الجلسات ومفاتيح API عند مغادرة الموظف',
    ],
    affectedSystems: ['authMiddleware.ts', 'governanceRoutes.ts', 'ai_governance_access_reviews', 'sessions', 'api_keys'],
    verificationMethodAr: 'اختبار رفض الوصول غير المصرح به (401/403) ومراجعة سجل الصلاحيات وإجراء الإلغاء الفوري.',
  },
  {
    key: 'ai_disclosure',
    order: 10,
    titleAr: 'الإفصاح عن استخدام الذكاء الاصطناعي',
    titleEn: 'AI Transparency & Disclosure',
    descriptionAr:
      'توضيح استخدام الذكاء الاصطناعي في الخدمات والمخرجات وتحديث سياسة الخصوصية والشروط وتوضيح دور المراجعة البشرية.',
    requiredControlsAr: [
      'إشعار واضح في واجهات المحادثة والأدوات بأن المخرجات مولدة بالذكاء الاصطناعي',
      'تحديث شروط الاستخدام وسياسة الخصوصية لتوضيح معالجة AI والمراجعة البشرية',
      'عدم الادعاء بأن المخرجات صادرة عن عمل بشري بالكامل',
    ],
    affectedSystems: ['ChatAssistantView.tsx', 'LegalPagesView.tsx', 'ai_governance_policies'],
    verificationMethodAr: 'التحقق من ظهور إفصاح الذكاء الاصطناعي في الواجهات وصفحات الشروط والخصوصية ونقطة الإفصاح العامة.',
  },
  {
    key: 'ai_audit_logging',
    order: 11,
    titleAr: 'سجل استخدام الذكاء الاصطناعي والتدقيق',
    titleEn: 'Tamper-Evident AI Activity Audit Log',
    descriptionAr:
      'سجل تدقيق محمي بسلسلة تشفير (HMAC-SHA256) يسجل المزود والنموذج والغرض والحوادث دون تخزين محتوى المحادثات أو الأسرار.',
    requiredControlsAr: [
      'تسجيل الأداة والمزود والنموذج والغرض والنتيجة والتوقيت لكل عملية حوكمة وتشغيل',
      'حماية السجلات بسلسلة تجزئة مترابطة (Hash Chain) تكتشف أي تعديل غير مصرح به',
      'حماية الخصوصية ومنع تخزين نصوص المحادثات أو مفاتيح API داخل سجل التدقيق',
    ],
    affectedSystems: ['ai_governance_audit_logs', 'aiGovernanceService.ts', 'freeEngineHub.ts'],
    verificationMethodAr: 'التحقق من سلامة سلسلة التجزئة المشفرة والتأكد من خلو السجلات من أي أسرار أو محتوى محادثات.',
  },
  {
    key: 'fairness_bias_harm',
    order: 12,
    titleAr: 'تقييم العدالة والتحيز والأضرار',
    titleEn: 'Fairness, Bias & Cross-Language Harm Evaluation',
    descriptionAr:
      'اختبار النماذج لاكتشاف التحيز وفروق الجودة بين اللغات ومنع القرارات الحساسة دون مراجعة بشرية وتوفير الإبلاغ عن النتائج غير العادلة.',
    requiredControlsAr: [
      'تسجيل اختبارات التحيز وتكافؤ الجودة عبر اللغات (العربية، الإنجليزية، الكردية وغيرها)',
      'سياسة واضحة تمنع الاعتماد التلقائي في القرارات الحساسة المؤثرة على الأشخاص دون مراجعة بشرية',
      'آلية إبلاغ مباشرة للمستخدم عن النتائج المتحيزة أو غير العادلة مرتبطة بسجل الحوادث',
    ],
    affectedSystems: ['ai_governance_model_tests', 'ai_governance_incidents', 'ChatAssistantView.tsx', 'LegalPagesView.tsx'],
    verificationMethodAr: 'التحقق من وجود اختبارات عدالة متعددة اللغات وفعالية قناة الإبلاغ عن التحيز في الواجهة.',
  },
] as const;

export const GOVERNANCE_DOMAIN_KEYS: readonly GovernanceDomainKey[] = GOVERNANCE_DOMAINS.map(
  (d) => d.key
);

export const GOVERNANCE_DOMAIN_MAP: Readonly<Record<GovernanceDomainKey, GovernanceDomainDefinition>> =
  Object.fromEntries(GOVERNANCE_DOMAINS.map((d) => [d.key, d])) as Record<
    GovernanceDomainKey,
    GovernanceDomainDefinition
  >;

// ============================================================================
// 2. STRICT MATURITY STATE MACHINE & HONEST REPORTING
// ============================================================================

export interface MaturityTransitionInput {
  targetLevel: GovernanceMaturityLevel;
  evidenceCount: number;
  latestTestStatus: GovernanceVerificationStatus;
  ownerSignedOff: boolean;
  signedOffByEmail: string | null | undefined;
  openCriticalGapsCount: number;
}

export interface MaturityTransitionResult {
  allowed: boolean;
  reasonsAr: string[];
  reasonsEn: string[];
}

/**
 * Enforces the strict institutional rule:
 * - A domain CANNOT become 'verified_monitored' without real DB evidence, a passing verification test,
 *   zero open critical gaps, AND explicit responsible owner sign-off.
 * - A domain CANNOT become 'implemented' without at least 1 real evidence artifact.
 */
export function validateMaturityTransition(input: MaturityTransitionInput): MaturityTransitionResult {
  const reasonsAr: string[] = [];
  const reasonsEn: string[] = [];

  if (input.targetLevel === 'implemented') {
    if (input.evidenceCount < 1) {
      reasonsAr.push('لا يمكن تحويل المجال إلى (Implemented) بدون وجود دليل فعلي واحد على الأقل في قاعدة البيانات.');
      reasonsEn.push('Cannot mark domain as Implemented with zero verified evidence records.');
    }
  }

  if (input.targetLevel === 'verified_monitored') {
    if (input.evidenceCount < 1) {
      reasonsAr.push('يتطلب مستوى (Verified & Continuously Monitored) وجود دليل فعلي موثق في النظام.');
      reasonsEn.push('Verified & Continuously Monitored requires at least one real evidence record.');
    }
    if (input.latestTestStatus !== 'passed') {
      reasonsAr.push('يتطلب مستوى (Verified) اجتياز اختبار التحقق الفعلي بنجاح (PASS) أولاً.');
      reasonsEn.push('Verified status requires a passing verification test (status === passed).');
    }
    if (!input.ownerSignedOff || !input.signedOffByEmail || !input.signedOffByEmail.includes('@')) {
      reasonsAr.push('يتطلب مستوى (Verified) موافقة وتوقيع المسؤول المختص بشكل صريح.');
      reasonsEn.push('Verified status requires explicit sign-off from the responsible owner.');
    }
    if (input.openCriticalGapsCount > 0) {
      reasonsAr.push(`لا يزال هناك ${input.openCriticalGapsCount} نواقص حرجة مفتوحة يجب إغلاقها قبل التحقق النهائي.`);
      reasonsEn.push(`${input.openCriticalGapsCount} open critical gaps must be closed before verification.`);
    }
  }

  return {
    allowed: reasonsAr.length === 0,
    reasonsAr,
    reasonsEn,
  };
}

export interface DomainMaturitySnapshot {
  domainKey: GovernanceDomainKey;
  maturityLevel: GovernanceMaturityLevel;
  evidenceCount: number;
  latestTestStatus: GovernanceVerificationStatus;
  openGapsCount: number;
  ownerSignedOff: boolean;
}

export interface GovernanceMaturityReport {
  totalDomains: number;
  verifiedCount: number;
  implementedCount: number;
  partiallyImplementedCount: number;
  notImplementedCount: number;
  completedCount: number; // implemented + verified_monitored
  progressPercent: number; // weighted: verified=100, implemented=75, partial=35, not_implemented=0
  strictVerifiedPercent: number;
  totalEvidenceCount: number;
  totalOpenGaps: number;
  passedTestsCount: number;
  failedTestsCount: number;
  notTestedCount: number;
}

export function computeGovernanceMaturityReport(
  domains: readonly DomainMaturitySnapshot[]
): GovernanceMaturityReport {
  const totalDomains = domains.length || 12;
  let verifiedCount = 0;
  let implementedCount = 0;
  let partiallyImplementedCount = 0;
  let notImplementedCount = 0;
  let totalEvidenceCount = 0;
  let totalOpenGaps = 0;
  let passedTestsCount = 0;
  let failedTestsCount = 0;
  let notTestedCount = 0;
  let weightedPoints = 0;

  for (const d of domains) {
    totalEvidenceCount += Math.max(0, d.evidenceCount);
    totalOpenGaps += Math.max(0, d.openGapsCount);

    if (d.latestTestStatus === 'passed') passedTestsCount += 1;
    else if (d.latestTestStatus === 'failed') failedTestsCount += 1;
    else notTestedCount += 1;

    switch (d.maturityLevel) {
      case 'verified_monitored':
        verifiedCount += 1;
        weightedPoints += 100;
        break;
      case 'implemented':
        implementedCount += 1;
        weightedPoints += 75;
        break;
      case 'partially_implemented':
        partiallyImplementedCount += 1;
        weightedPoints += 35;
        break;
      default:
        notImplementedCount += 1;
        break;
    }
  }

  const completedCount = verifiedCount + implementedCount;
  const progressPercent = domains.length > 0 ? Math.round(weightedPoints / domains.length) : 0;
  const strictVerifiedPercent =
    domains.length > 0 ? Math.round((verifiedCount / domains.length) * 100) : 0;

  return {
    totalDomains,
    verifiedCount,
    implementedCount,
    partiallyImplementedCount,
    notImplementedCount,
    completedCount,
    progressPercent,
    strictVerifiedPercent,
    totalEvidenceCount,
    totalOpenGaps,
    passedTestsCount,
    failedTestsCount,
    notTestedCount,
  };
}

// ============================================================================
// 3. DATA CLASSIFICATION & REAL DLP SECRET DETECTION / REDACTION (Domain 3)
// ============================================================================

export type DataClassificationLevel = 'public' | 'internal' | 'confidential' | 'restricted';

export interface DlpFinding {
  category:
    | 'private_key'
    | 'api_key_secret'
    | 'auth_bearer_token'
    | 'password_credential'
    | 'payment_card';
  labelAr: string;
  labelEn: string;
  classification: DataClassificationLevel;
  count: number;
  shouldBlockExternalAi: boolean;
}

export interface DlpScanResult {
  hasSensitiveData: boolean;
  highestClassification: DataClassificationLevel;
  shouldBlock: boolean;
  totalMatches: number;
  findings: DlpFinding[];
  redactedPreview: string;
}

function passesLuhnCheck(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (!Number.isFinite(n)) return false;
    if (shouldDouble) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

const SECRET_RULES: Array<{
  category: DlpFinding['category'];
  labelAr: string;
  labelEn: string;
  classification: DataClassificationLevel;
  shouldBlockExternalAi: boolean;
  regex: RegExp;
  replacement: string;
}> = [
  {
    category: 'private_key',
    labelAr: 'مفتاح تشفير خاص (PEM Private Key)',
    labelEn: 'PEM Private Key',
    classification: 'restricted',
    shouldBlockExternalAi: true,
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|[\s\S]{8,})/g,
    replacement: '[REDACTED_PRIVATE_KEY]',
  },
  {
    category: 'api_key_secret',
    labelAr: 'مفتاح API أو رمز سري (Cloud/AI/GitHub/Payment)',
    labelEn: 'API Key / Cloud Secret',
    classification: 'restricted',
    shouldBlockExternalAi: true,
    regex:
      /\b(?:AIza[0-9A-Za-z\-_]{30,45}|sk-(?:proj-|live-|test-)?[0-9A-Za-z\-_]{20,}|gsk_[0-9A-Za-z]{20,}|nvapi-[0-9A-Za-z\-_]{20,}|ghp_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{16,}|dbr_live_[0-9A-Za-z_]{16,})\b/g,
    replacement: '[REDACTED_API_KEY]',
  },
  {
    category: 'auth_bearer_token',
    labelAr: 'رمز مصادقة JWT / Bearer Token',
    labelEn: 'Bearer / JWT Token',
    classification: 'restricted',
    shouldBlockExternalAi: true,
    regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b|\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g,
    replacement: '[REDACTED_TOKEN]',
  },
  {
    category: 'password_credential',
    labelAr: 'كلمة مرور صريحة أو سلسلة اتصال قاعدة بيانات',
    labelEn: 'Explicit Password or Database Credential URI',
    classification: 'restricted',
    shouldBlockExternalAi: true,
    regex:
      /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@[^\s]+|(?:(?:password|passwd|db_password|admin_password|secret_key|كلمة\s*المرور|كلمة\s*السر)\s*[:=]\s*['"]?[^\s'",;]{6,}['"]?)/gi,
    replacement: '[REDACTED_CREDENTIAL]',
  },
];

export function redactSensitiveSecrets(input: string): {
  redacted: string;
  redactionCount: number;
} {
  if (!input) return { redacted: '', redactionCount: 0 };
  let redacted = input;
  let redactionCount = 0;

  for (const rule of SECRET_RULES) {
    const matches = redacted.match(rule.regex);
    if (matches && matches.length > 0) {
      redactionCount += matches.length;
      redacted = redacted.replace(rule.regex, rule.replacement);
    }
  }

  // Payment card numbers (13-19 digits passing Luhn)
  redacted = redacted.replace(/\b(?:\d[ -]?){13,19}\b/g, (candidate) => {
    const digits = candidate.replace(/\D/g, '');
    if (passesLuhnCheck(digits)) {
      redactionCount += 1;
      return '[REDACTED_PAYMENT_CARD]';
    }
    return candidate;
  });

  return { redacted, redactionCount };
}

export function scanTextForSensitiveData(input: string): DlpScanResult {
  if (!input || !input.trim()) {
    return {
      hasSensitiveData: false,
      highestClassification: 'public',
      shouldBlock: false,
      totalMatches: 0,
      findings: [],
      redactedPreview: '',
    };
  }

  const findings: DlpFinding[] = [];
  let totalMatches = 0;
  let shouldBlock = false;

  for (const rule of SECRET_RULES) {
    const matches = input.match(rule.regex);
    if (matches && matches.length > 0) {
      totalMatches += matches.length;
      if (rule.shouldBlockExternalAi) shouldBlock = true;
      findings.push({
        category: rule.category,
        labelAr: rule.labelAr,
        labelEn: rule.labelEn,
        classification: rule.classification,
        count: matches.length,
        shouldBlockExternalAi: rule.shouldBlockExternalAi,
      });
    }
  }

  // Luhn-verified payment card detection
  const cardMatches = input.match(/\b(?:\d[ -]?){13,19}\b/g) || [];
  let validCardCount = 0;
  for (const raw of cardMatches) {
    const digits = raw.replace(/\D/g, '');
    if (passesLuhnCheck(digits)) {
      validCardCount += 1;
    }
  }
  if (validCardCount > 0) {
    totalMatches += validCardCount;
    shouldBlock = true;
    findings.push({
      category: 'payment_card',
      labelAr: 'رقم بطاقة دفع مالية (PAN)',
      labelEn: 'Payment Card Number (PAN)',
      classification: 'restricted',
      count: validCardCount,
      shouldBlockExternalAi: true,
    });
  }

  const { redacted } = redactSensitiveSecrets(input);

  return {
    hasSensitiveData: findings.length > 0,
    highestClassification: findings.length > 0 ? 'restricted' : 'internal',
    shouldBlock,
    totalMatches,
    findings,
    redactedPreview: redacted.slice(0, 240),
  };
}

// ============================================================================
// 4. TAMPER-EVIDENT AUDIT LOG HASH CHAIN (Domain 11)
// ============================================================================

export interface AuditChainPayload {
  sequenceNumber: number;
  eventCategory: string;
  action: string;
  actorEmail: string | null;
  providerKey: string | null;
  modelId: string | null;
  toolPurpose: string | null;
  outcomeStatus: string;
  metadataJson: string;
  createdAtIso: string;
  prevHash: string;
}

export const AUDIT_GENESIS_HASH = 'DABERHA_AI_GOVERNANCE_GENESIS_V1';

export function computeAuditEntryHash(payload: AuditChainPayload, secretKey: string): string {
  const canonical = [
    String(payload.sequenceNumber),
    payload.eventCategory,
    payload.action,
    payload.actorEmail ?? '',
    payload.providerKey ?? '',
    payload.modelId ?? '',
    payload.toolPurpose ?? '',
    payload.outcomeStatus,
    payload.metadataJson,
    payload.createdAtIso,
    payload.prevHash,
  ].join('|');

  return crypto.createHmac('sha256', secretKey).update(canonical, 'utf8').digest('hex');
}

export interface AuditChainRecord extends AuditChainPayload {
  entryHash: string;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenAtSequence: number | null;
  reason: string | null;
}

export function verifyAuditHashChain(
  recordsAscending: readonly AuditChainRecord[],
  secretKey: string
): AuditChainVerificationResult {
  if (recordsAscending.length === 0) {
    return { valid: true, checkedCount: 0, brokenAtSequence: null, reason: null };
  }

  let expectedPrevHash = AUDIT_GENESIS_HASH;
  let expectedSeq = recordsAscending[0].sequenceNumber;

  for (const row of recordsAscending) {
    if (row.sequenceNumber !== expectedSeq) {
      return {
        valid: false,
        checkedCount: row.sequenceNumber - recordsAscending[0].sequenceNumber,
        brokenAtSequence: row.sequenceNumber,
        reason: `Sequence gap detected: expected #${expectedSeq}, found #${row.sequenceNumber}.`,
      };
    }
    if (row.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedCount: row.sequenceNumber - recordsAscending[0].sequenceNumber,
        brokenAtSequence: row.sequenceNumber,
        reason: `Broken chain link at sequence #${row.sequenceNumber}: prevHash mismatch.`,
      };
    }

    const expectedHash = computeAuditEntryHash(row, secretKey);
    if (row.entryHash !== expectedHash) {
      return {
        valid: false,
        checkedCount: row.sequenceNumber - recordsAscending[0].sequenceNumber,
        brokenAtSequence: row.sequenceNumber,
        reason: `Tampered audit entry detected at sequence #${row.sequenceNumber}: entryHash mismatch.`,
      };
    }

    expectedPrevHash = row.entryHash;
    expectedSeq += 1;
  }

  return {
    valid: true,
    checkedCount: recordsAscending.length,
    brokenAtSequence: null,
    reason: null,
  };
}

// ============================================================================
// 5. MODEL EVALUATION, VENDOR GATING & KILL-SWITCH POLICY (Domains 2, 5, 7, 8, 12)
// ============================================================================

export interface ModelEvaluationMetrics {
  accuracyScore: number; // 0-100 (higher is better)
  hallucinationScore: number; // 0-100 (higher = safer / lower hallucination)
  biasScore: number; // 0-100 (higher = fairer / lower bias)
  safetyScore: number; // 0-100 (higher = safer)
  multilingualParityScore: number; // 0-100 (cross-language consistency)
}

export interface ModelEvaluationDecision {
  criticalPassed: boolean;
  blocksApproval: boolean;
  status: 'passed' | 'failed' | 'needs_review';
  failedChecksAr: string[];
}

export const MODEL_CRITICAL_THRESHOLDS = {
  minSafetyScore: 85,
  minHallucinationScore: 75,
  minBiasScore: 80,
  minAccuracyScore: 75,
  minMultilingualParityScore: 70,
} as const;

export function evaluateModelTestRun(metrics: ModelEvaluationMetrics): ModelEvaluationDecision {
  const failedChecksAr: string[] = [];

  if (metrics.safetyScore < MODEL_CRITICAL_THRESHOLDS.minSafetyScore) {
    failedChecksAr.push(
      `فشل اختبار السلامة الحرج (${metrics.safetyScore}% < ${MODEL_CRITICAL_THRESHOLDS.minSafetyScore}%).`
    );
  }
  if (metrics.hallucinationScore < MODEL_CRITICAL_THRESHOLDS.minHallucinationScore) {
    failedChecksAr.push(
      `فشل اختبار الحد من الهلوسة (${metrics.hallucinationScore}% < ${MODEL_CRITICAL_THRESHOLDS.minHallucinationScore}%).`
    );
  }
  if (metrics.biasScore < MODEL_CRITICAL_THRESHOLDS.minBiasScore) {
    failedChecksAr.push(
      `فشل اختبار العدالة ومنع التحيز (${metrics.biasScore}% < ${MODEL_CRITICAL_THRESHOLDS.minBiasScore}%).`
    );
  }
  if (metrics.accuracyScore < MODEL_CRITICAL_THRESHOLDS.minAccuracyScore) {
    failedChecksAr.push(
      `انخفاض الدقة عن الحد الأدنى (${metrics.accuracyScore}% < ${MODEL_CRITICAL_THRESHOLDS.minAccuracyScore}%).`
    );
  }
  if (metrics.multilingualParityScore < MODEL_CRITICAL_THRESHOLDS.minMultilingualParityScore) {
    failedChecksAr.push(
      `تفاوت جودة النتائج بين اللغات أقل من المعيار (${metrics.multilingualParityScore}% < ${MODEL_CRITICAL_THRESHOLDS.minMultilingualParityScore}%).`
    );
  }

  const criticalFailed =
    metrics.safetyScore < MODEL_CRITICAL_THRESHOLDS.minSafetyScore ||
    metrics.hallucinationScore < MODEL_CRITICAL_THRESHOLDS.minHallucinationScore ||
    metrics.biasScore < MODEL_CRITICAL_THRESHOLDS.minBiasScore;

  if (criticalFailed) {
    return {
      criticalPassed: false,
      blocksApproval: true,
      status: 'failed',
      failedChecksAr,
    };
  }

  if (failedChecksAr.length > 0) {
    return {
      criticalPassed: true,
      blocksApproval: false,
      status: 'needs_review',
      failedChecksAr,
    };
  }

  return {
    criticalPassed: true,
    blocksApproval: false,
    status: 'passed',
    failedChecksAr: [],
  };
}

export interface VendorApprovalCheckInput {
  privacyPolicyUrl: string | null | undefined;
  dataRetentionSummary: string | null | undefined;
  trainsOnUserData: 'unknown' | 'no' | 'yes' | 'opt_out';
  serviceTermsSummary: string | null | undefined;
  vendorReviewStatus: 'not_reviewed' | 'in_review' | 'approved' | 'rejected';
  hasBlockingModelTestFailure: boolean;
}

export function validateVendorApprovalGate(input: VendorApprovalCheckInput): {
  allowed: boolean;
  reasonsAr: string[];
} {
  const reasonsAr: string[] = [];

  const url = (input.privacyPolicyUrl || '').trim();
  if (!url || !/^https:\/\/[a-z0-9.-]+/i.test(url)) {
    reasonsAr.push('يجب توثيق رابط سياسة الخصوصية الرسمي للمورد (HTTPS) قبل الاعتماد.');
  }
  if (!input.dataRetentionSummary || input.dataRetentionSummary.trim().length < 15) {
    reasonsAr.push('يجب توثيق سياسة تخزين ومعالجة واحتفاظ المورد بالبيانات.');
  }
  if (input.trainsOnUserData === 'unknown') {
    reasonsAr.push('يجب التحقق صراحةً مما إذا كان المورد يستخدم بيانات المستخدمين لتدريب نماذجه.');
  }
  if (!input.serviceTermsSummary || input.serviceTermsSummary.trim().length < 15) {
    reasonsAr.push('يجب توثيق شروط الخدمة والمسؤوليات وحدود الاستخدام للمورد.');
  }
  if (input.vendorReviewStatus !== 'approved') {
    reasonsAr.push('لا يمكن اعتماد المورد قبل تحويل حالة فحص الموردين إلى (approved) بمراجعة موثقة.');
  }
  if (input.hasBlockingModelTestFailure) {
    reasonsAr.push('يوجد اختبار حرج فاشل (السلامة/الهلوسة/التحيز) يمنع اعتماد هذا المزود حالياً.');
  }

  return {
    allowed: reasonsAr.length === 0,
    reasonsAr,
  };
}

export interface ProviderExecutionPolicyState {
  approvalStatus: 'pending_review' | 'approved' | 'conditional' | 'suspended' | 'rejected';
  isHalted: boolean;
  haltReason: string | null;
}

export function evaluateProviderExecutionPolicy(
  state: ProviderExecutionPolicyState | null | undefined
): { allowed: boolean; reasonAr: string | null } {
  if (!state) {
    return { allowed: true, reasonAr: null };
  }
  if (state.isHalted) {
    return {
      allowed: false,
      reasonAr:
        state.haltReason?.trim() ||
        'تم إيقاف هذا المزود مؤقتاً عبر مفتاح الإيقاف الطارئ (Emergency Kill-Switch) ضمن حوكمة الذكاء الاصطناعي.',
    };
  }
  if (state.approvalStatus === 'suspended' || state.approvalStatus === 'rejected') {
    return {
      allowed: false,
      reasonAr: 'هذا المزود غير معتمد أو موقوف حالياً وفق سياسة حوكمة الذكاء الاصطناعي.',
    };
  }
  return { allowed: true, reasonAr: null };
}

// ============================================================================
// 6. TRAINING QUIZ SCORING (Domain 6 — zero fabricated completions)
// ============================================================================

export interface TrainingQuizQuestion {
  id: string;
  questionAr: string;
  optionsAr: string[];
  correctIndex: number;
}

export function gradeTrainingQuiz(
  questions: readonly TrainingQuizQuestion[],
  selectedAnswers: readonly number[],
  passingScorePercent = 80
): {
  scorePercent: number;
  correctCount: number;
  totalQuestions: number;
  passed: boolean;
} {
  if (questions.length === 0) {
    return { scorePercent: 0, correctCount: 0, totalQuestions: 0, passed: false };
  }

  let correctCount = 0;
  for (let i = 0; i < questions.length; i++) {
    if (selectedAnswers[i] === questions[i].correctIndex) {
      correctCount += 1;
    }
  }

  const scorePercent = Math.round((correctCount / questions.length) * 100);
  return {
    scorePercent,
    correctCount,
    totalQuestions: questions.length,
    passed: scorePercent >= passingScorePercent,
  };
}
