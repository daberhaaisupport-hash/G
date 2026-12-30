import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyIntelligentTask,
  classifyProviderErrorForFallback,
  DABERHA_ENGINES,
  DABERHA_MODES,
  isStrictlyZeroCostOpenRouterEntry,
  rankFreeModelCandidates,
  shouldUseMultiModelCollaboration,
  verifyFreeModelCandidate,
  type FreeModelCandidate,
} from './freeMultiEngineLogic.ts';

function makeCandidate(overrides: Partial<FreeModelCandidate> = {}): FreeModelCandidate {
  return {
    id: 'openai/gpt-oss-20b',
    provider: 'groq',
    engineBuckets: ['groq', 'gpt'],
    displayLabel: 'GPT-OSS 20B',
    pricing: {
      inputPerTokenUsd: 0,
      outputPerTokenUsd: 0,
      requestFeeUsd: 0,
      toolFeeUsd: 0,
      imageFeeUsd: 0,
      requiresCreditPurchase: false,
      pricingVerified: true,
      verifiedAtMs: Date.now(),
    },
    hasValidApiKey: true,
    providerEnabled: true,
    quotaAvailable: true,
    supportsText: true,
    supportsVision: false,
    supportsJson: true,
    supportsCoding: true,
    supportsDeepReasoning: false,
    supportsStreaming: true,
    qualityScore: 80,
    speedScore: 95,
    ...overrides,
  };
}

test('DABERHA defines all 5 required modes and 7 engines including DABERHA ULTRA', () => {
  assert.deepEqual(
    DABERHA_MODES.map((m) => m.id),
    ['flash', 'smart', 'pro', 'ultra', 'auto']
  );
  assert.deepEqual(
    DABERHA_ENGINES.map((e) => e.id),
    ['auto', 'daberha-ultra', 'gpt', 'gemini', 'groq', 'openrouter', 'claude']
  );
});

test('Free Model Verification Engine blocks paid models, credit-required models, and unverified FREE labels', () => {
  // 1. Valid $0 model passes all 8 checks
  const ok = verifyFreeModelCandidate(makeCandidate());
  assert.equal(ok.allowed, true);
  assert.equal(ok.reasons.length, 0);

  // 2. Model named "FREE" with non-zero output pricing MUST be blocked
  const fakeFree = verifyFreeModelCandidate(
    makeCandidate({
      id: 'vendor/super-model:free',
      displayLabel: 'Super FREE Model',
      pricing: {
        inputPerTokenUsd: 0,
        outputPerTokenUsd: 0.000001,
        pricingVerified: true,
        verifiedAtMs: Date.now(),
      },
    })
  );
  assert.equal(fakeFree.allowed, false);
  assert.equal(fakeFree.checks.outputPriceZero, false);

  // 3. Unverified pricing MUST be blocked
  const unverified = verifyFreeModelCandidate(
    makeCandidate({
      pricing: {
        inputPerTokenUsd: 0,
        outputPerTokenUsd: 0,
        pricingVerified: false,
      },
    })
  );
  assert.equal(unverified.allowed, false);

  // 4. Paid OpenAI / paid Gemini pattern blocked even if pricing misreported
  const paidPattern = verifyFreeModelCandidate(makeCandidate({ id: 'openai/gpt-4o-mini', provider: 'openrouter' }));
  assert.equal(paidPattern.allowed, false);
  assert.equal(paidPattern.checks.validModelId, false);

  // 5. Credit purchase required blocked
  const creditReq = verifyFreeModelCandidate(
    makeCandidate({
      pricing: {
        inputPerTokenUsd: 0,
        outputPerTokenUsd: 0,
        requiresCreditPurchase: true,
        pricingVerified: true,
        verifiedAtMs: Date.now(),
      },
    })
  );
  assert.equal(creditReq.allowed, false);

  // 6. Missing API key blocked
  const noKey = verifyFreeModelCandidate(makeCandidate({ hasValidApiKey: false }));
  assert.equal(noKey.allowed, false);
  assert.equal(noKey.checks.validApiKey, false);

  // 7. Vision requirement rejected on text-only model
  const noVision = verifyFreeModelCandidate(makeCandidate({ supportsVision: false }), { requiresVision: true });
  assert.equal(noVision.allowed, false);
  assert.equal(noVision.checks.supportsTask, false);
});

test('OpenRouter strict zero-cost catalog validator rejects any non-zero or missing fee', () => {
  assert.equal(
    isStrictlyZeroCostOpenRouterEntry({
      id: 'meta-llama/llama-3.3-70b-instruct:free',
      pricing: { prompt: '0', completion: '0', request: '0', image: '0' },
    }).zeroCost,
    true
  );

  assert.equal(
    isStrictlyZeroCostOpenRouterEntry({
      id: 'openrouter/free',
      pricing: { prompt: '0', completion: '0' },
    }).zeroCost,
    true
  );

  assert.equal(
    isStrictlyZeroCostOpenRouterEntry({
      id: 'fake/model:free',
      pricing: { prompt: '0', completion: '0', request: '0.001' },
    }).zeroCost,
    false
  );

  assert.equal(
    isStrictlyZeroCostOpenRouterEntry({
      id: 'mystery/model:free',
    }).zeroCost,
    false
  );
});

test('Intelligent Router classifies all 8 task categories and avoids heavy models on Flash simple queries', () => {
  assert.equal(classifyIntelligentTask({ prompt: 'مرحبا كيف حالك؟' }), 'general');
  assert.equal(classifyIntelligentTask({ prompt: 'ترجم هذا النص إلى الإنجليزية' }), 'translation');
  assert.equal(classifyIntelligentTask({ prompt: 'اكتب مقالة عن التجارة الإلكترونية' }), 'writing');
  assert.equal(classifyIntelligentTask({ prompt: 'اكتب كود TypeScript لفرز مصفوفة' }), 'coding');
  assert.equal(classifyIntelligentTask({ prompt: 'قارن وحلّل هذه النتائج' }), 'analysis');
  assert.equal(classifyIntelligentTask({ prompt: 'أعد خطة مشروع متكامل خطوة بخطوة' }), 'multi_step');
  assert.equal(classifyIntelligentTask({ prompt: 'قم بتحليل عميق والسبب الجذري للمشكلة' }), 'deep_reasoning');
  assert.equal(classifyIntelligentTask({ prompt: 'اشرح هذا الملف', hasAttachment: true }), 'file_analysis');

  const fast20b = makeCandidate({ id: 'openai/gpt-oss-20b', qualityScore: 78, speedScore: 98 });
  const heavy120b = makeCandidate({
    id: 'openai/gpt-oss-120b',
    qualityScore: 95,
    speedScore: 76,
    supportsDeepReasoning: true,
  });

  const flashRank = rankFreeModelCandidates({
    candidates: [heavy120b, fast20b],
    mode: 'flash',
    engine: 'auto',
    taskCategory: 'general',
  });
  assert.equal(flashRank.ranked[0].id, 'openai/gpt-oss-20b');

  const ultraRank = rankFreeModelCandidates({
    candidates: [fast20b, heavy120b],
    mode: 'ultra',
    engine: 'auto',
    taskCategory: 'coding',
  });
  assert.equal(ultraRank.ranked[0].id, 'openai/gpt-oss-120b');

  // DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B) participates in Ultra mode or explicit manual selection, NOT default Flash/Auto
  const nvidiaUltra = makeCandidate({
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    provider: 'nvidia',
    engineBuckets: ['daberha-ultra'],
    displayLabel: 'DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B)',
    qualityScore: 98,
    speedScore: 78,
    supportsCoding: true,
    supportsDeepReasoning: true,
  });

  const autoFlashWithNvidia = rankFreeModelCandidates({
    candidates: [nvidiaUltra, fast20b],
    mode: 'flash',
    engine: 'auto',
    taskCategory: 'general',
  });
  assert.equal(autoFlashWithNvidia.ranked.some((c) => c.provider === 'nvidia'), false);

  const ultraWithNvidia = rankFreeModelCandidates({
    candidates: [fast20b, heavy120b, nvidiaUltra],
    mode: 'ultra',
    engine: 'auto',
    taskCategory: 'deep_reasoning',
  });
  assert.equal(ultraWithNvidia.ranked[0].id, 'nvidia/nemotron-3-ultra-550b-a55b');

  const manualNvidia = rankFreeModelCandidates({
    candidates: [fast20b, nvidiaUltra],
    mode: 'smart',
    engine: 'daberha-ultra',
    taskCategory: 'general',
  });
  assert.equal(manualNvidia.ranked.length, 1);
  assert.equal(manualNvidia.ranked[0].id, 'nvidia/nemotron-3-ultra-550b-a55b');
});

test('Universal Auto Fallback Engine differentiates 429, 401, 403, 503, timeout, and 499 accurately', () => {
  const quota = classifyProviderErrorForFallback({ statusCode: 429 });
  assert.equal(quota.category, 'quota_exceeded');
  assert.equal(quota.shouldSwitchEngine, true);
  assert.equal(quota.shouldRetrySameModel, false);

  const auth = classifyProviderErrorForFallback({ statusCode: 401 });
  assert.equal(auth.category, 'auth_key_error');
  assert.equal(auth.notifyAdmin, true);
  assert.equal(auth.shouldRetrySameModel, false);
  assert.equal(auth.shouldSwitchEngine, true);

  const perm = classifyProviderErrorForFallback({ statusCode: 403 });
  assert.equal(perm.category, 'permission_denied');
  assert.equal(perm.shouldRetrySameModel, false);

  const transient = classifyProviderErrorForFallback({ statusCode: 503 });
  assert.equal(transient.category, 'transient_provider');
  assert.equal(transient.shouldRetrySameModel, true);
  assert.equal(transient.maxSameModelRetries, 1);

  const abort = classifyProviderErrorForFallback({ statusCode: 499 });
  assert.equal(abort.category, 'client_aborted');
  assert.equal(abort.shouldSwitchEngine, false);
});

test('Multi-Model Collaboration only activates when genuinely beneficial and >=2 engines exist', () => {
  assert.equal(
    shouldUseMultiModelCollaboration({
      taskCategory: 'general',
      stageCount: 1,
      distinctVerifiedEngineCount: 3,
    }).enabled,
    false
  );
  assert.equal(
    shouldUseMultiModelCollaboration({
      taskCategory: 'multi_step',
      stageCount: 3,
      distinctVerifiedEngineCount: 2,
    }).enabled,
    true
  );
  assert.equal(
    shouldUseMultiModelCollaboration({
      taskCategory: 'multi_step',
      stageCount: 3,
      distinctVerifiedEngineCount: 1,
    }).enabled,
    false
  );
});
