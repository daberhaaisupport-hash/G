import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeTextCacheKey,
  classifyTextComplexity,
  computeTierSpeedAggregates,
  diagnoseLatencyViolation,
  selectFastestGroqModelForTier,
  SPEED_TIER_SLAS,
} from './speedEnforcementLogic.ts';

test('classifyTextComplexity maps all 5 mandatory SLA tiers accurately', () => {
  // 1. Very simple (0.10 - 0.30s)
  const verySimple1 = classifyTextComplexity({ prompt: 'مرحبا', task: 'chat' });
  assert.equal(verySimple1.tier, 'very_simple');
  assert.equal(verySimple1.targetMinMs, 100);
  assert.equal(verySimple1.targetMaxMs, 300);

  const verySimple2 = classifyTextComplexity({ prompt: 'Hello', task: 'translator' });
  assert.equal(verySimple2.tier, 'very_simple');

  const verySimpleMath = classifyTextComplexity({ prompt: '12 + 8 = ?', task: 'chat' });
  assert.equal(verySimpleMath.tier, 'very_simple');

  // 2. Easy (0.5 - 1.0s)
  const easy = classifyTextComplexity({
    prompt: 'ما هي عاصمة العراق وما اسم النهر الذي يمر بها؟',
    task: 'chat',
  });
  assert.equal(easy.tier, 'easy');
  assert.equal(easy.targetMaxMs, 1000);

  // 3. Medium (1 - 3s)
  const medium = classifyTextComplexity({
    prompt: 'قارن بين React و Vue من حيث الأداء وسهولة التعلم في 4 نقاط',
    task: 'writing',
  });
  assert.equal(medium.tier, 'medium');
  assert.equal(medium.targetMaxMs, 3000);

  // 4. Hard (3 - 7s)
  const hard = classifyTextComplexity({
    prompt: 'اكتب دالة TypeScript للتحقق من صحة البريد الإلكتروني مع اختبارات',
    task: 'code',
  });
  assert.equal(hard.tier, 'hard');
  assert.equal(hard.targetMaxMs, 7000);

  // 5. Complex (7 - 10s)
  const complex = classifyTextComplexity({
    prompt: 'منصة SaaS متكاملة لحجز المواعيد الطبية مع قاعدة بيانات',
    task: 'builder',
  });
  assert.equal(complex.tier, 'complex');
  assert.equal(complex.targetMaxMs, 10000);
});

test('diagnoseLatencyViolation passes within-SLA calls and identifies real root causes on violation', () => {
  const ok = diagnoseLatencyViolation({
    tier: 'very_simple',
    durationMs: 180,
    internalOverheadMs: 5,
    providerMs: 175,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
  });
  assert.equal(ok.violated, false);
  assert.equal(ok.rootCause, 'within_sla');
  assert.equal(ok.recommendedRepair, 'none');

  const internalBottleneck = diagnoseLatencyViolation({
    tier: 'easy',
    durationMs: 1300,
    internalOverheadMs: 420,
    providerMs: 880,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
  });
  assert.equal(internalBottleneck.violated, true);
  assert.equal(internalBottleneck.rootCause, 'internal_overhead');
  assert.equal(internalBottleneck.softwareFixable, true);
  assert.equal(internalBottleneck.recommendedRepair, 'bypass_blocking_db_reads');

  const slowModel = diagnoseLatencyViolation({
    tier: 'very_simple',
    durationMs: 900,
    internalOverheadMs: 4,
    providerMs: 896,
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    hasFasterAlternativeModel: true,
  });
  assert.equal(slowModel.violated, true);
  assert.equal(slowModel.rootCause, 'slow_model_selection');
  assert.equal(slowModel.recommendedRepair, 'demote_slow_model_for_tier');

  const externalLimit = diagnoseLatencyViolation({
    tier: 'hard',
    durationMs: 8200,
    internalOverheadMs: 10,
    providerMs: 8190,
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    hasFasterAlternativeModel: false,
  });
  assert.equal(externalLimit.violated, true);
  assert.equal(externalLimit.rootCause, 'external_provider_latency');
  assert.equal(externalLimit.softwareFixable, false);
  assert.equal(externalLimit.recommendedRepair, 'record_external_provider_limit');
});

test('selectFastestGroqModelForTier respects demotions and prefers fastest measured model', () => {
  const models = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'allam-2-7b'];
  const fastPick = selectFastestGroqModelForTier({
    tier: 'very_simple',
    task: 'chat',
    availableModels: models,
  });
  assert.equal(fastPick, 'openai/gpt-oss-20b');

  // If 20b is demoted, falls back to next healthy fast model
  const afterDemotion = selectFastestGroqModelForTier({
    tier: 'very_simple',
    task: 'chat',
    availableModels: models,
    demotedModels: new Set(['openai/gpt-oss-20b']),
  });
  assert.equal(afterDemotion, 'openai/gpt-oss-120b');

  // Measured averages override static ordering on fast tiers
  const observed = new Map<string, number>([
    ['openai/gpt-oss-120b', 180],
    ['openai/gpt-oss-20b', 410],
  ]);
  const measuredPick = selectFastestGroqModelForTier({
    tier: 'very_simple',
    task: 'chat',
    availableModels: models,
    observedAvgMsByModel: observed,
  });
  assert.equal(measuredPick, 'openai/gpt-oss-120b');
});

test('buildSafeTextCacheKey prevents private/history/attachment leakage while normalizing safe prompts', () => {
  const k1 = buildSafeTextCacheKey({
    task: 'chat',
    prompt: '  مرحباً  ',
    dialect: 'iraqi',
    tier: 'very_simple',
  });
  const k2 = buildSafeTextCacheKey({
    task: 'chat',
    prompt: 'مرحبا',
    dialect: 'iraqi',
    tier: 'very_simple',
  });
  assert.ok(k1);
  assert.equal(k1, k2);

  // Never caches multi-turn history
  assert.equal(
    buildSafeTextCacheKey({ task: 'chat', prompt: 'مرحبا', hasHistory: true, tier: 'very_simple' }),
    null
  );
  // Never caches attachments
  assert.equal(
    buildSafeTextCacheKey({ task: 'chat', prompt: 'حلل الصورة', hasInlineAttachment: true, tier: 'hard' }),
    null
  );
  // Never caches personal/email/dynamic time prompts
  assert.equal(
    buildSafeTextCacheKey({ task: 'chat', prompt: 'بريدي user@example.com', tier: 'easy' }),
    null
  );
  assert.equal(
    buildSafeTextCacheKey({ task: 'chat', prompt: 'ما هو طقس اليوم في بغداد؟', tier: 'easy' }),
    null
  );
});

test('computeTierSpeedAggregates summarizes all 5 tiers accurately', () => {
  const agg = computeTierSpeedAggregates([
    { tier: 'very_simple', durationMs: 120, ttftMs: 90, violated: false, success: true, cacheHit: false, rootCause: 'within_sla' },
    { tier: 'very_simple', durationMs: 20, ttftMs: 5, violated: false, success: true, cacheHit: true, rootCause: 'within_sla' },
    { tier: 'easy', durationMs: 1200, ttftMs: 400, violated: true, success: true, cacheHit: false, rootCause: 'external_provider_latency' },
  ]);
  assert.equal(agg.length, 5);
  const vs = agg.find((a) => a.tier === 'very_simple')!;
  assert.equal(vs.totalCount, 2);
  assert.equal(vs.avgDurationMs, 70);
  assert.equal(vs.cacheHitCount, 1);
  assert.equal(vs.complianceRate, 100);

  const easy = agg.find((a) => a.tier === 'easy')!;
  assert.equal(easy.violationCount, 1);
  assert.equal(easy.externalLatencyViolations, 1);
  assert.equal(easy.complianceRate, 0);
  assert.equal(SPEED_TIER_SLAS.complex.targetMaxMs, 10000);
});
