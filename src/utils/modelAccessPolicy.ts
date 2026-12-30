/**
 * DABERHA AI — Central AI Model Permissions & Plan Usage Policy (Pure Logic)
 *
 * Single source of truth used across:
 * - Website Chat, Tools, Agents & Free AI
 * - Android APK WebView (same API endpoints)
 * - Developer API Center (/api/v1/*)
 * - Admin Panel -> AI Model Permissions Management
 */

export type PolicyPlanTier = 'free' | 'basic' | 'pro' | 'ultra';

export const POLICY_PLAN_TIERS: readonly PolicyPlanTier[] = ['free', 'basic', 'pro', 'ultra'] as const;

export const AUTH_REQUIRED_AI_MESSAGE_AR =
  'سجّل الدخول حتى تتمكن من استخدام الذكاء الاصطناعي.';

export const MODEL_LOCKED_MESSAGE_AR =
  'هذا النموذج غير متاح ضمن اشتراكك الحالي. يرجى ترقية اشتراكك للوصول إليه.';

export const SUBSCRIPTION_EXPIRED_MESSAGE_AR =
  'انتهت مدة اشتراكك. يمكنك تجديد الاشتراك للاستمرار في استخدام النماذج المدفوعة.';

export type ModelCategory = 'engine' | 'mode' | 'media' | 'agent' | 'api';

export interface PlanMembershipFlags {
  free: boolean;
  basic: boolean;
  pro: boolean;
  ultra: boolean;
}

export interface ModelPermissionEntry {
  id: string;
  displayName: string;
  displayNameAr: string;
  provider: 'auto' | 'gemini' | 'groq' | 'openrouter' | 'nvidia' | 'anthropic';
  category: ModelCategory;
  enabled: boolean;
  priority: number;
  isPaidCostModel: boolean;
  isAdvancedModel: boolean;
  allowedPlans: PlanMembershipFlags;
  descriptionAr: string;
}

export interface PlanUsageLimitPolicy {
  tier: PolicyPlanTier;
  dailyMessages: number;
  rpmLimit: number;
  monthlyLimit: number;
  advancedModelDailyLimit: number;
  apiDailyLimit: number;
  apiRpmLimit: number;
}

export interface CentralModelPermissionsConfig {
  version: number;
  updatedAtIso: string;
  models: ModelPermissionEntry[];
  planLimits: Record<PolicyPlanTier, PlanUsageLimitPolicy>;
}

export function normalizePolicyTier(raw?: string | null): PolicyPlanTier {
  const cleaned = String(raw || 'free').trim().toLowerCase();
  if (cleaned === 'ultra' || cleaned === 'premium' || cleaned === 'enterprise') return 'ultra';
  if (cleaned === 'pro' || cleaned === 'advanced') return 'pro';
  if (cleaned === 'basic' || cleaned === 'starter') return 'basic';
  return 'free';
}

export const DEFAULT_PLAN_USAGE_LIMITS: Record<PolicyPlanTier, PlanUsageLimitPolicy> = {
  free: {
    tier: 'free',
    dailyMessages: 25,
    rpmLimit: 8,
    monthlyLimit: 500,
    advancedModelDailyLimit: 0,
    apiDailyLimit: 100,
    apiRpmLimit: 10,
  },
  basic: {
    tier: 'basic',
    dailyMessages: 150,
    rpmLimit: 20,
    monthlyLimit: 3500,
    advancedModelDailyLimit: 30,
    apiDailyLimit: 500,
    apiRpmLimit: 25,
  },
  pro: {
    tier: 'pro',
    dailyMessages: 500,
    rpmLimit: 40,
    monthlyLimit: 12000,
    advancedModelDailyLimit: 150,
    apiDailyLimit: 2000,
    apiRpmLimit: 45,
  },
  ultra: {
    tier: 'ultra',
    dailyMessages: 2000,
    rpmLimit: 80,
    monthlyLimit: 50000,
    advancedModelDailyLimit: 1000,
    apiDailyLimit: 10000,
    apiRpmLimit: 90,
  },
};

export const DEFAULT_MODEL_PERMISSIONS: ModelPermissionEntry[] = [
  {
    id: 'auto',
    displayName: 'DABERHA AI Auto',
    displayNameAr: 'التوجيه الذكي التلقائي',
    provider: 'auto',
    category: 'engine',
    enabled: true,
    priority: 1,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'يختار تلقائياً أفضل نموذج متاح ومسموح ضمن باقتك مع تبديل فوري عند الضغط.',
  },
  {
    id: 'groq',
    displayName: 'DABERHA AI Groq Fast',
    displayNameAr: 'محرك Groq فائق السرعة',
    provider: 'groq',
    category: 'engine',
    enabled: true,
    priority: 2,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'نماذج Groq المجانية الموثّقة فائقة السرعة للردود اليومية الفورية.',
  },
  {
    id: 'gemini',
    displayName: 'DABERHA AI Gemini',
    displayNameAr: 'محرك Gemini متعدد الوسائط',
    provider: 'gemini',
    category: 'engine',
    enabled: true,
    priority: 3,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'يدعم المحادثات الذكية، تحليل الصور والملفات، واللغة العربية بدقة عالية.',
  },
  {
    id: 'openrouter',
    displayName: 'DABERHA AI OpenRouter Free',
    displayNameAr: 'محرك OpenRouter المجاني',
    provider: 'openrouter',
    category: 'engine',
    enabled: true,
    priority: 4,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'نماذج OpenRouter المفتوحة والموثّقة بتكلفة صفرية.',
  },
  {
    id: 'gpt',
    displayName: 'DABERHA AI GPT-OSS',
    displayNameAr: 'محرك GPT-OSS للبرمجة والتحليل',
    provider: 'groq',
    category: 'engine',
    enabled: true,
    priority: 5,
    isPaidCostModel: false,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: true, pro: true, ultra: true },
    descriptionAr: 'محرك متقدم للبرمجة والتحليل المعماري العميق متاح للمشتركين.',
  },
  {
    id: 'daberha-ultra',
    displayName: 'DABERHA ULTRA (Deep Reasoning)',
    displayNameAr: 'محرك DABERHA ULTRA المتقدم',
    provider: 'nvidia',
    category: 'engine',
    enabled: true,
    priority: 6,
    isPaidCostModel: true,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: false, pro: true, ultra: true },
    descriptionAr: 'محرك التفكير العميق للمهام المعقدة والبرمجة المتقدمة — حصري لباقات Pro وUltra.',
  },
  {
    id: 'claude',
    displayName: 'DABERHA AI Claude',
    displayNameAr: 'محرك Claude المتقدم',
    provider: 'anthropic',
    category: 'engine',
    enabled: false,
    priority: 7,
    isPaidCostModel: true,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: false, pro: true, ultra: true },
    descriptionAr: 'محرك مخصص للمشتركين عند توفر مزوّد Anthropic مهيأ على الخادم.',
  },
  {
    id: 'mode:flash',
    displayName: 'Mode: Flash',
    displayNameAr: 'وضع السرعة الفائقة (Flash)',
    provider: 'auto',
    category: 'mode',
    enabled: true,
    priority: 10,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'ردود فورية وخفيفة لجميع الخطط.',
  },
  {
    id: 'mode:smart',
    displayName: 'Mode: Smart',
    displayNameAr: 'الوضع الذكي المتوازن (Smart)',
    provider: 'auto',
    category: 'mode',
    enabled: true,
    priority: 11,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'توازن مثالي بين السرعة وجودة التحليل.',
  },
  {
    id: 'mode:pro',
    displayName: 'Mode: Pro Reasoning',
    displayNameAr: 'وضع الاحتراف والتحليل (Pro)',
    provider: 'auto',
    category: 'mode',
    enabled: true,
    priority: 12,
    isPaidCostModel: false,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: true, pro: true, ultra: true },
    descriptionAr: 'تحليل احترافي معمّق للبرمجة والكتابة الهندسية.',
  },
  {
    id: 'mode:ultra',
    displayName: 'Mode: Ultra Deep',
    displayNameAr: 'وضع التفكير العميق (Ultra)',
    provider: 'nvidia',
    category: 'mode',
    enabled: true,
    priority: 13,
    isPaidCostModel: true,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: false, pro: true, ultra: true },
    descriptionAr: 'أقصى قدرة تحليلية للمشتركين في Pro وUltra.',
  },
  {
    id: 'media:image',
    displayName: 'AI Image Generation',
    displayNameAr: 'توليد الصور بالذكاء الاصطناعي',
    provider: 'gemini',
    category: 'media',
    enabled: true,
    priority: 20,
    isPaidCostModel: false,
    isAdvancedModel: true,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'توليد الصور الذكية وفق الحصة اليومية لكل باقة.',
  },
  {
    id: 'agent:super',
    displayName: 'Super AI Agents & Research',
    displayNameAr: 'وكلاء الذكاء الاصطناعي والبحث العميق',
    provider: 'auto',
    category: 'agent',
    enabled: true,
    priority: 21,
    isPaidCostModel: false,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: true, pro: true, ultra: true },
    descriptionAr: 'تشغيل الوكلاء متعددي الخطوات، متصفح الذكاء الاصطناعي، وسير العمل الآلي.',
  },
  {
    id: 'api:daberha-auto',
    displayName: 'API: auto / daberha-auto',
    displayNameAr: 'واجهة API: التوجيه التلقائي',
    provider: 'auto',
    category: 'api',
    enabled: true,
    priority: 30,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'نموذج API الموحّد عبر /api/v1/chat/completions.',
  },
  {
    id: 'api:daberha-groq-free',
    displayName: 'API: daberha-groq-free',
    displayNameAr: 'واجهة API: Groq السريع',
    provider: 'groq',
    category: 'api',
    enabled: true,
    priority: 31,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'نموذج Groq عبر API Center.',
  },
  {
    id: 'api:daberha-gemini-free',
    displayName: 'API: daberha-gemini-free',
    displayNameAr: 'واجهة API: Gemini',
    provider: 'gemini',
    category: 'api',
    enabled: true,
    priority: 32,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'نموذج Gemini عبر API Center.',
  },
  {
    id: 'api:daberha-openrouter-free',
    displayName: 'API: daberha-openrouter-free',
    displayNameAr: 'واجهة API: OpenRouter',
    provider: 'openrouter',
    category: 'api',
    enabled: true,
    priority: 33,
    isPaidCostModel: false,
    isAdvancedModel: false,
    allowedPlans: { free: true, basic: true, pro: true, ultra: true },
    descriptionAr: 'نموذج OpenRouter المجاني عبر API Center.',
  },
  {
    id: 'api:daberha-gpt-free',
    displayName: 'API: daberha-gpt-free',
    displayNameAr: 'واجهة API: GPT-OSS المتقدم',
    provider: 'groq',
    category: 'api',
    enabled: true,
    priority: 34,
    isPaidCostModel: false,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: true, pro: true, ultra: true },
    descriptionAr: 'نموذج GPT-OSS للبرمجة عبر API Center — للمشتركين.',
  },
  {
    id: 'api:daberha-ultra-free',
    displayName: 'API: daberha-ultra',
    displayNameAr: 'واجهة API: DABERHA ULTRA',
    provider: 'nvidia',
    category: 'api',
    enabled: true,
    priority: 35,
    isPaidCostModel: true,
    isAdvancedModel: true,
    allowedPlans: { free: false, basic: false, pro: true, ultra: true },
    descriptionAr: 'نموذج DABERHA ULTRA عبر API Center — حصري لباقات Pro وUltra.',
  },
];

export function createDefaultCentralModelPermissionsConfig(): CentralModelPermissionsConfig {
  return {
    version: 1,
    updatedAtIso: new Date().toISOString(),
    models: DEFAULT_MODEL_PERMISSIONS.map((m) => ({
      ...m,
      allowedPlans: { ...m.allowedPlans },
    })),
    planLimits: {
      free: { ...DEFAULT_PLAN_USAGE_LIMITS.free },
      basic: { ...DEFAULT_PLAN_USAGE_LIMITS.basic },
      pro: { ...DEFAULT_PLAN_USAGE_LIMITS.pro },
      ultra: { ...DEFAULT_PLAN_USAGE_LIMITS.ultra },
    },
  };
}

export interface ModelAccessEvaluation {
  allowed: boolean;
  httpStatus: number;
  reasonCode:
    | 'allowed'
    | 'model_not_found'
    | 'model_disabled'
    | 'provider_unavailable'
    | 'free_paid_model_blocked'
    | 'plan_upgrade_required';
  messageAr: string;
  upgradeRequired: boolean;
  requiredMinTier: PolicyPlanTier | null;
  entry: ModelPermissionEntry | null;
}

export function getMinimumAllowedTier(flags: PlanMembershipFlags): PolicyPlanTier | null {
  for (const tier of POLICY_PLAN_TIERS) {
    if (flags[tier]) return tier;
  }
  return null;
}

/**
 * Resolves an incoming model/engine/API slug to its canonical registry ID.
 */
export function resolveCanonicalModelPermissionId(rawId: string): string {
  const clean = String(rawId || 'auto').trim().toLowerCase();
  if (clean === 'daberha-auto' || clean === 'api:auto') return 'api:daberha-auto';
  if (clean === 'daberha-groq-free') return 'api:daberha-groq-free';
  if (clean === 'daberha-gemini-free') return 'api:daberha-gemini-free';
  if (clean === 'daberha-openrouter-free') return 'api:daberha-openrouter-free';
  if (clean === 'daberha-gpt-free') return 'api:daberha-gpt-free';
  if (clean === 'daberha-ultra-free' || clean === 'daberha-ultra-api') return 'api:daberha-ultra-free';
  return clean;
}

/**
 * Pure server-side entitlement decision for any model/engine/mode/API model.
 * Guarantees:
 * 1. Disabled models are blocked for everyone.
 * 2. Free users NEVER access paid-cost models (`isPaidCostModel === true`).
 * 3. Plan membership flags from the Admin Panel are strictly enforced.
 * 4. Offline/unconfigured providers return honest 503 unavailability.
 */
export function evaluateModelAccess(params: {
  config: CentralModelPermissionsConfig;
  modelId: string;
  effectiveTier: string;
  providerAvailable?: boolean;
}): ModelAccessEvaluation {
  const tier = normalizePolicyTier(params.effectiveTier);
  const canonicalId = resolveCanonicalModelPermissionId(params.modelId);
  const entry =
    params.config.models.find((m) => m.id.toLowerCase() === canonicalId) ||
    params.config.models.find((m) => m.id.toLowerCase() === params.modelId.trim().toLowerCase()) ||
    null;

  if (!entry) {
    return {
      allowed: false,
      httpStatus: 400,
      reasonCode: 'model_not_found',
      messageAr: 'النموذج المطلوب غير مسجّل في نظام صلاحيات DABERHA AI.',
      upgradeRequired: false,
      requiredMinTier: null,
      entry: null,
    };
  }

  if (!entry.enabled) {
    return {
      allowed: false,
      httpStatus: 503,
      reasonCode: 'model_disabled',
      messageAr: `النموذج "${entry.displayNameAr}" متوقف مؤقتاً من لوحة الإدارة.`,
      upgradeRequired: false,
      requiredMinTier: getMinimumAllowedTier(entry.allowedPlans),
      entry,
    };
  }

  // Hard financial safeguard: Free tier can NEVER execute a paid-cost model, even if misconfigured
  if (tier === 'free' && entry.isPaidCostModel) {
    return {
      allowed: false,
      httpStatus: 403,
      reasonCode: 'free_paid_model_blocked',
      messageAr: MODEL_LOCKED_MESSAGE_AR,
      upgradeRequired: true,
      requiredMinTier: getMinimumAllowedTier({ ...entry.allowedPlans, free: false }) || 'pro',
      entry,
    };
  }

  if (!entry.allowedPlans[tier]) {
    return {
      allowed: false,
      httpStatus: 403,
      reasonCode: 'plan_upgrade_required',
      messageAr: MODEL_LOCKED_MESSAGE_AR,
      upgradeRequired: true,
      requiredMinTier: getMinimumAllowedTier(entry.allowedPlans),
      entry,
    };
  }

  if (params.providerAvailable === false) {
    return {
      allowed: false,
      httpStatus: 503,
      reasonCode: 'provider_unavailable',
      messageAr: `مزوّد النموذج "${entry.displayNameAr}" غير متاح أو غير مهيأ حالياً على الخادم.`,
      upgradeRequired: false,
      requiredMinTier: getMinimumAllowedTier(entry.allowedPlans),
      entry,
    };
  }

  return {
    allowed: true,
    httpStatus: 200,
    reasonCode: 'allowed',
    messageAr: '',
    upgradeRequired: false,
    requiredMinTier: getMinimumAllowedTier(entry.allowedPlans),
    entry,
  };
}

/**
 * Safely merges partial admin updates onto an existing/default config while enforcing
 * bounds and preserving all registered models.
 */
export function mergeCentralModelPermissionsConfig(
  stored: unknown,
  base: CentralModelPermissionsConfig = createDefaultCentralModelPermissionsConfig()
): CentralModelPermissionsConfig {
  const result: CentralModelPermissionsConfig = {
    version: base.version,
    updatedAtIso: base.updatedAtIso,
    models: base.models.map((m) => ({ ...m, allowedPlans: { ...m.allowedPlans } })),
    planLimits: {
      free: { ...base.planLimits.free },
      basic: { ...base.planLimits.basic },
      pro: { ...base.planLimits.pro },
      ultra: { ...base.planLimits.ultra },
    },
  };

  if (!stored || typeof stored !== 'object') return result;
  const obj = stored as Record<string, unknown>;

  if (typeof obj.updatedAtIso === 'string' && obj.updatedAtIso.trim()) {
    result.updatedAtIso = obj.updatedAtIso.trim();
  }

  if (Array.isArray(obj.models)) {
    const incomingById = new Map<string, Record<string, unknown>>();
    for (const item of obj.models) {
      if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string') {
        incomingById.set(
          String((item as Record<string, unknown>).id).trim().toLowerCase(),
          item as Record<string, unknown>
        );
      }
    }

    result.models = result.models.map((entry) => {
      const inc = incomingById.get(entry.id.toLowerCase());
      if (!inc) return entry;
      const incPlans =
        inc.allowedPlans && typeof inc.allowedPlans === 'object'
          ? (inc.allowedPlans as Record<string, unknown>)
          : {};
      const isPaidCost =
        typeof inc.isPaidCostModel === 'boolean' ? inc.isPaidCostModel : entry.isPaidCostModel;
      const nextFreeAllowed = isPaidCost
        ? false
        : typeof incPlans.free === 'boolean'
          ? incPlans.free
          : entry.allowedPlans.free;
      const priorityRaw = Number(inc.priority);
      const priority =
        Number.isFinite(priorityRaw) && priorityRaw >= 1 && priorityRaw <= 999
          ? Math.round(priorityRaw)
          : entry.priority;

      return {
        ...entry,
        enabled: typeof inc.enabled === 'boolean' ? inc.enabled : entry.enabled,
        priority,
        isPaidCostModel: isPaidCost,
        isAdvancedModel:
          typeof inc.isAdvancedModel === 'boolean' ? inc.isAdvancedModel : entry.isAdvancedModel,
        allowedPlans: {
          free: nextFreeAllowed,
          basic: typeof incPlans.basic === 'boolean' ? incPlans.basic : entry.allowedPlans.basic,
          pro: typeof incPlans.pro === 'boolean' ? incPlans.pro : entry.allowedPlans.pro,
          ultra: typeof incPlans.ultra === 'boolean' ? incPlans.ultra : entry.allowedPlans.ultra,
        },
      };
    });

    result.models.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  }

  if (obj.planLimits && typeof obj.planLimits === 'object') {
    const incomingLimits = obj.planLimits as Record<string, unknown>;
    const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, Math.round(n)));
    };

    for (const tier of POLICY_PLAN_TIERS) {
      const inc = incomingLimits[tier];
      if (!inc || typeof inc !== 'object') continue;
      const rec = inc as Record<string, unknown>;
      const def = result.planLimits[tier];
      result.planLimits[tier] = {
        tier,
        dailyMessages: clamp(rec.dailyMessages, 1, 100_000, def.dailyMessages),
        rpmLimit: clamp(rec.rpmLimit, 1, 600, def.rpmLimit),
        monthlyLimit: clamp(rec.monthlyLimit, 10, 3_000_000, def.monthlyLimit),
        advancedModelDailyLimit: clamp(
          rec.advancedModelDailyLimit,
          0,
          100_000,
          def.advancedModelDailyLimit
        ),
        apiDailyLimit: clamp(rec.apiDailyLimit, 1, 500_000, def.apiDailyLimit),
        apiRpmLimit: clamp(rec.apiRpmLimit, 1, 600, def.apiRpmLimit),
      };
    }
  }

  return result;
}
