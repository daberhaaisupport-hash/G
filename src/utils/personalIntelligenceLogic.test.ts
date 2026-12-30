import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePlatformPerformanceForImprovements,
  analyzeUserIntent,
  computeNextResumableStep,
  decomposeComplexTaskSteps,
  extractPersonalMemoryCandidates,
  resolveIntelligentModelRoute,
  reviewAnswerQuality,
  selectRelevantPersonalMemories,
  type PersonalMemoryItem,
} from './personalIntelligenceLogic';

test('Personal Memory: enforces strict userId isolation, active flag, memoryEnabled toggle, and project scoping', () => {
  const memories: PersonalMemoryItem[] = [
    {
      id: 1,
      userId: 10,
      projectId: 100,
      scope: 'project',
      category: 'decision',
      title: 'قرار قاعدة البيانات',
      content: 'نستخدم PostgreSQL مع Drizzle ORM لمشروع المتجر',
      isActive: true,
      importance: 5,
    },
    {
      id: 2,
      userId: 20, // DIFFERENT USER — MUST NEVER LEAK!
      projectId: 100,
      scope: 'project',
      category: 'decision',
      title: 'بيانات مستخدم آخر',
      content: 'نستخدم PostgreSQL مع Drizzle ORM لمشروع المتجر السري',
      isActive: true,
      importance: 5,
    },
    {
      id: 3,
      userId: 10,
      projectId: null,
      scope: 'user',
      category: 'preference',
      title: 'أسلوب الرد',
      content: 'يفضل الرد باللهجة العراقية وبشكل عملي مباشر',
      isActive: false, // DISABLED — MUST BE IGNORED
      importance: 5,
    },
    {
      id: 4,
      userId: 10,
      projectId: null,
      scope: 'user',
      category: 'preference',
      title: 'لغة الكود',
      content: 'يفضل TypeScript الصارم مع اختبارات وحدة',
      isActive: true,
      importance: 4,
    },
  ];

  // Disabled globally -> returns zero memories
  const disabled = selectRelevantPersonalMemories({
    userId: 10,
    query: 'شلون نرتب قاعدة البيانات PostgreSQL',
    memories,
    memoryEnabled: false,
    activeProjectId: 100,
  });
  assert.equal(disabled.length, 0);

  // Enabled -> returns ONLY user 10's active memories, NEVER user 20's memory!
  const selected = selectRelevantPersonalMemories({
    userId: 10,
    query: 'كمل شغلة قاعدة البيانات PostgreSQL',
    memories,
    memoryEnabled: true,
    activeProjectId: 100,
  });
  assert.ok(selected.length >= 1);
  assert.ok(selected.every((m) => m.userId === 10), 'Strictly isolated to userId=10');
  assert.ok(selected.every((m) => m.isActive !== false), 'Disabled memories excluded');
  assert.equal(selected[0].id, 1, 'Project decision memory ranked #1 for activeProjectId=100');
});

test('Personal Memory Auto-Extraction: saves preferences/decisions and strictly blocks secrets/API keys', () => {
  const safe = extractPersonalMemoryCandidates({
    userMessage: 'أفضل دايماً ترد عليّ باللهجة العراقية، وقررنا نستخدم React و PostgreSQL بمشروعي.',
    activeProjectId: 5,
  });
  assert.ok(safe.length >= 1);
  assert.ok(safe.some((c) => c.category === 'preference'));
  assert.ok(safe.some((c) => c.category === 'decision' && c.scope === 'project'));

  const secret = extractPersonalMemoryCandidates({
    userMessage: 'تذكر أن مفتاح الـ API مالتي هو sk-1234567890abcdef1234567890abcdef',
  });
  assert.equal(secret.length, 0, 'API key / secret content MUST be blocked from memory');
});

test('Intent Understanding: accurately detects Iraqi Arabic, MSA, English, mixed language, and follow-up context', () => {
  const iraqi = analyzeUserIntent({
    message: 'هسه اريدك تسويلي جدول مقارنة بين React و Vue',
  });
  assert.equal(iraqi.detectedLanguage, 'iraqi');
  assert.equal(iraqi.primaryGoal, 'compare');
  assert.equal(iraqi.requestedFormat, 'table');
  assert.equal(iraqi.needsClarification, false);

  const english = analyzeUserIntent({
    message: 'Debug this TypeScript API error step by step',
  });
  assert.equal(english.detectedLanguage, 'en');
  assert.equal(english.primaryGoal, 'debug');
  assert.equal(english.requestedFormat, 'steps');

  const followUpWithHistory = analyzeUserIntent({
    message: 'كمل عليه',
    historyCount: 4,
    hasRelevantMemories: true,
  });
  assert.equal(followUpWithHistory.referencesPriorContext, true);
  assert.equal(followUpWithHistory.isShortFollowUp, true);
  assert.equal(followUpWithHistory.needsClarification, false, 'Must NOT ask unnecessary clarification when context exists');

  const ambiguousNoContext = analyzeUserIntent({
    message: 'كمل عليه',
    historyCount: 0,
    hasRelevantMemories: false,
  });
  assert.equal(ambiguousNoContext.needsClarification, true, 'Asks clarification ONLY when truly ambiguous with zero context');
});

test('Answer Quality Review Engine: detects fabricated execution claims, language mismatch, and broken code fences', () => {
  const intent = analyzeUserIntent({ message: 'قارن في جدول بين PostgreSQL و MySQL' });

  const fabricated = reviewAnswerQuality({
    userMessage: 'قارن في جدول بين PostgreSQL و MySQL',
    answer: 'قمت بتشغيل الاختبارات ونجحت جميعها على خادمك، وهذه نظرة عامة بدون جدول.',
    intent,
    hadToolExecution: false,
  });
  assert.equal(fabricated.passed, false);
  assert.equal(fabricated.needsRepair, true);
  assert.ok(fabricated.issues.some((i) => i.code === 'fabricated_execution_claim'));
  assert.ok(fabricated.issues.some((i) => i.code === 'format_mismatch'));

  const clean = reviewAnswerQuality({
    userMessage: 'قارن في جدول بين PostgreSQL و MySQL',
    answer: '| المعيار | PostgreSQL | MySQL |\n|---|---|---|\n| الاستعلامات | متقدم جداً | سريع وبسيط |',
    intent,
    hadToolExecution: false,
  });
  assert.equal(clean.passed, true);
  assert.equal(clean.score, 100);
});

test('Smart Model Router: enforces verified free models for free/strictFreeMode and NEVER silently switches to paid', () => {
  const intent = analyzeUserIntent({ message: 'اكتب خطة معمارية متكاملة لمشروع' });
  const candidates = [
    {
      modelId: 'paid-ultra-model',
      provider: 'nvidia' as const,
      engineBucket: 'daberha-ultra' as const,
      verifiedFree: false,
      available: true,
      qualityScore: 99,
      speedScore: 90,
      avgLatencyMs: 1200,
    },
    {
      modelId: 'llama-3.3-70b-versatile',
      provider: 'groq' as const,
      engineBucket: 'groq' as const,
      verifiedFree: true,
      available: true,
      qualityScore: 88,
      speedScore: 96,
      avgLatencyMs: 850,
    },
  ];

  // Free user requesting auto -> gets verified free Groq model, never paid model
  const freeRoute = resolveIntelligentModelRoute({
    userTier: 'free',
    strictFreeMode: false,
    requestedMode: 'auto',
    requestedEngine: 'auto',
    intent,
    candidates,
  });
  assert.equal(freeRoute.allowed, true);
  assert.equal(freeRoute.selectedModelId, 'llama-3.3-70b-versatile');
  assert.equal(freeRoute.strictFreeEnforced, true);

  // Free user explicitly requesting paid-only engine -> BLOCKED with silentPaidSwitchBlocked=true!
  const blockedPaid = resolveIntelligentModelRoute({
    userTier: 'free',
    strictFreeMode: true,
    requestedMode: 'ultra',
    requestedEngine: 'daberha-ultra',
    intent,
    candidates,
  });
  assert.equal(blockedPaid.allowed, false);
  assert.equal(blockedPaid.silentPaidSwitchBlocked, true);

  // Paid Ultra user without strictFreeMode -> allowed to use best model
  const ultraRoute = resolveIntelligentModelRoute({
    userTier: 'ultra',
    strictFreeMode: false,
    requestedMode: 'auto',
    requestedEngine: 'auto',
    intent,
    candidates,
  });
  assert.equal(ultraRoute.allowed, true);
  assert.equal(ultraRoute.selectedModelId, 'paid-ultra-model');
});

test('Task Continuity: splits complex tasks, flags sensitive operations for approval, and resumes without repeating completed steps', () => {
  const decomposed = decomposeComplexTaskSteps({
    goal: 'خطة هجرة وحذف الجداول القديمة وتعديل قاعدة البيانات الإنتاجية',
    language: 'ar',
  });
  assert.equal(decomposed.steps.length, 4);
  assert.equal(decomposed.requiresApproval, true);
  assert.ok(decomposed.steps.some((s) => s.requiresApproval));

  // Simulate completing steps 0 and 1 before interruption
  decomposed.steps[0].status = 'completed';
  decomposed.steps[0].verified = true;
  decomposed.steps[1].status = 'completed';
  decomposed.steps[1].verified = true;

  const resumeState = computeNextResumableStep(decomposed.steps);
  assert.equal(resumeState.completedCount, 2);
  assert.equal(resumeState.nextStepIndex, 2, 'Resumes at step 2 without repeating completed steps 0 & 1');
  assert.equal(resumeState.blockedByApproval, true, 'Step 2 requires explicit user approval before executing sensitive action');
});

test('Self-Improvement Engine: detects slow models and recurring errors with autoApplyForbidden=true', () => {
  const proposals = analyzePlatformPerformanceForImprovements({
    models: [
      { modelName: 'slow-model-x', totalRequests: 10, errorCount: 3, avgLatencyMs: 6200 },
      { modelName: 'healthy-model-y', totalRequests: 25, errorCount: 0, avgLatencyMs: 900 },
    ],
    tools: [
      { toolSlug: 'builder', totalRequests: 8, errorCount: 3, avgLatencyMs: 2200 },
    ],
    failedTasksCount: 2,
    totalTasksCount: 5,
  });

  assert.ok(proposals.some((p) => p.category === 'slow_model' && p.affectedTarget === 'slow-model-x'));
  assert.ok(proposals.some((p) => p.category === 'recurring_error' && p.affectedTarget === 'slow-model-x'));
  assert.ok(proposals.some((p) => p.category === 'unstable_workflow' && p.affectedTarget === 'builder'));
  assert.ok(proposals.every((p) => p.autoApplyForbidden === true), 'Auto-modifying production is strictly forbidden');
});
