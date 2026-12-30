import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMultiTurnPromptParts,
  buildOpenAiChatCompletionResponse,
  buildOpenAiErrorPayload,
  buildOpenAiSseChunk,
  DEFAULT_API_MODELS,
  DEFAULT_API_PLAN_LIMITS,
  evaluateDailyQuota,
  evaluateKeyCreationEligibility,
  generateDaberhaApiKey,
  getBaghdadDateKey,
  getNextBaghdadResetIso,
  hashDaberhaApiKey,
  isAiStudioPreviewOrigin,
  isValidApiKeyFormat,
  maskApiKey,
  normalizeApiPlanTier,
  resolveApiPlanTierFromSubscription,
  resolveGatewayCorsOrigin,
  resolvePublicApiBaseUrl,
  sanitizeApiKeyName,
  timingSafeHashEqual,
  validateChatCompletionRequest,
} from './apiCenterLogic.ts';

test('default plan limits match exact DABERHA AI API Center specification', () => {
  assert.deepEqual(
    {
      free: [DEFAULT_API_PLAN_LIMITS.free.maxKeys, DEFAULT_API_PLAN_LIMITS.free.dailyRequestLimit],
      basic: [DEFAULT_API_PLAN_LIMITS.basic.maxKeys, DEFAULT_API_PLAN_LIMITS.basic.dailyRequestLimit],
      advanced: [DEFAULT_API_PLAN_LIMITS.advanced.maxKeys, DEFAULT_API_PLAN_LIMITS.advanced.dailyRequestLimit],
      pro: [DEFAULT_API_PLAN_LIMITS.pro.maxKeys, DEFAULT_API_PLAN_LIMITS.pro.dailyRequestLimit],
      ultra: [DEFAULT_API_PLAN_LIMITS.ultra.maxKeys, DEFAULT_API_PLAN_LIMITS.ultra.dailyRequestLimit],
    },
    {
      free: [1, 100],
      basic: [3, 500],
      advanced: [5, 1500],
      pro: [10, 5000],
      ultra: [20, 15000],
    }
  );
});

test('CSPRNG API key generation produces unique high-entropy keys and SHA-256 hashes', () => {
  const k1 = generateDaberhaApiKey();
  const k2 = generateDaberhaApiKey();
  assert.notEqual(k1.rawKey, k2.rawKey);
  assert.notEqual(k1.keyHash, k2.keyHash);
  assert.equal(isValidApiKeyFormat(k1.rawKey), true);
  assert.equal(isValidApiKeyFormat('invalid-key'), false);
  assert.equal(k1.keyHash, hashDaberhaApiKey(k1.rawKey));
  assert.equal(timingSafeHashEqual(k1.keyHash, hashDaberhaApiKey(k1.rawKey)), true);
  assert.equal(timingSafeHashEqual(k1.keyHash, k2.keyHash), false);
  const masked = maskApiKey(k1.keyPrefix, k1.keyLast4);
  assert.ok(masked.startsWith('dbr_live_'));
  assert.ok(masked.includes('...'));
  assert.ok(!masked.includes(k1.rawKey));
});

test('Baghdad timezone daily reset rolls over strictly at 00:00 Asia/Baghdad (21:00 UTC)', () => {
  // 2026-12-13 20:59:59Z == 2026-12-13 23:59:59 Asia/Baghdad
  const beforeMidnight = new Date('2026-12-13T20:59:59.000Z');
  // 2026-12-13 21:00:00Z == 2026-12-14 00:00:00 Asia/Baghdad
  const atMidnight = new Date('2026-12-13T21:00:00.000Z');

  assert.equal(getBaghdadDateKey(beforeMidnight), '2026-12-13');
  assert.equal(getBaghdadDateKey(atMidnight), '2026-12-14');
  assert.equal(getNextBaghdadResetIso(beforeMidnight), '2026-12-13T21:00:00.000Z');
  assert.equal(getNextBaghdadResetIso(atMidnight), '2026-12-14T21:00:00.000Z');
});

test('plan tier resolution handles upgrade, advanced tier, downgrade, and expiration cleanly', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');
  const future = new Date('2027-01-13T12:00:00.000Z');
  const past = new Date('2026-12-01T12:00:00.000Z');

  assert.equal(normalizeApiPlanTier('professional'), 'pro');
  assert.equal(normalizeApiPlanTier('advanced'), 'advanced');
  assert.equal(
    resolveApiPlanTierFromSubscription({
      effectiveTier: 'basic',
      rawSubscriptionTier: 'advanced',
      subscriptionStatus: 'active',
      subscriptionExpiresAt: future,
      now,
    }),
    'advanced'
  );
  // Expired advanced subscription falls back to effectiveTier ('free')
  assert.equal(
    resolveApiPlanTierFromSubscription({
      effectiveTier: 'free',
      rawSubscriptionTier: 'advanced',
      subscriptionStatus: 'expired',
      subscriptionExpiresAt: past,
      now,
    }),
    'free'
  );
});

test('downgrade keeps existing keys while blocking new key creation until within limit', () => {
  // User had 5 keys on Advanced, downgraded to Free (max 1)
  const downgraded = evaluateKeyCreationEligibility({ activeKeyCount: 5, maxKeys: 1 });
  assert.equal(downgraded.allowed, false);
  assert.equal(downgraded.overLimitBy, 4);
  assert.equal(downgraded.remainingSlots, 0);

  // User with 2 keys on Basic (max 3) can create 1 more
  const basicOk = evaluateKeyCreationEligibility({ activeKeyCount: 2, maxKeys: 3 });
  assert.equal(basicOk.allowed, true);
  assert.equal(basicOk.remainingSlots, 1);

  // Suspended account cannot create keys
  const suspended = evaluateKeyCreationEligibility({
    activeKeyCount: 0,
    maxKeys: 20,
    isApiSuspended: true,
  });
  assert.equal(suspended.allowed, false);
});

test('shared daily quota enforcement blocks requests once account limit is reached', () => {
  const ok = evaluateDailyQuota({ usedRequests: 99, dailyLimit: 100 });
  assert.equal(ok.allowed, true);
  assert.equal(ok.remaining, 1);

  const exhausted = evaluateDailyQuota({ usedRequests: 100, dailyLimit: 100 });
  assert.equal(exhausted.allowed, false);
  assert.equal(exhausted.remaining, 0);
  assert.equal(exhausted.percentUsed, 100);
});

test('validateChatCompletionRequest supports Arabic UTF-8, multi-turn, streaming, and rejects invalid payloads', () => {
  const valid = validateChatCompletionRequest({
    model: 'auto',
    messages: [
      { role: 'system', content: 'أنت مساعد تسويقي.' },
      { role: 'user', content: 'اكتب إعلاناً تسويقياً قصيراً.' },
    ],
    stream: true,
    temperature: 0.7,
    max_tokens: 512,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.model, 'auto');
    assert.equal(valid.data.stream, true);
    assert.equal(valid.data.messages.length, 2);
    const parts = buildMultiTurnPromptParts(valid.data.messages);
    assert.ok(parts.systemInstruction.includes('تسويقي'));
    assert.ok(parts.prompt.includes('إعلاناً'));
  }

  // Empty messages rejected
  const empty = validateChatCompletionRequest({ model: 'auto', messages: [] });
  assert.equal(empty.ok, false);

  // Invalid role rejected
  const badRole = validateChatCompletionRequest({
    model: 'auto',
    messages: [{ role: 'admin', content: 'hi' }],
  });
  assert.equal(badRole.ok, false);

  // Missing user message rejected
  const noUser = validateChatCompletionRequest({
    model: 'auto',
    messages: [{ role: 'system', content: 'only system' }],
  });
  assert.equal(noUser.ok, false);

  // Sanitize API key name
  assert.equal(sanitizeApiKeyName('  My Store Bot  ').ok, true);
  assert.equal(sanitizeApiKeyName('a').ok, false);
});

test('OpenAI-compatible response, SSE chunk, and error builders include verified zero-cost metadata', () => {
  const resp = buildOpenAiChatCompletionResponse({
    requestId: 'chatcmpl-test123',
    model: 'llama-3.3-70b-versatile',
    requestedModel: 'auto',
    provider: 'groq',
    content: 'أهلاً بك في دبّرها AI!',
    promptTokens: 12,
    completionTokens: 9,
    latencyMs: 320,
    createdUnix: 1797160000,
  });
  assert.equal(resp.object, 'chat.completion');
  assert.equal(resp.choices[0].message.role, 'assistant');
  assert.equal(resp.usage.total_tokens, 21);
  assert.equal(resp.daberha.cost_usd, 0);
  assert.equal(resp.daberha.free_tier_verified, true);

  const sse = buildOpenAiSseChunk({
    requestId: 'chatcmpl-test123',
    model: 'llama-3.3-70b-versatile',
    createdUnix: 1797160000,
    delta: { content: 'مرحباً' },
  });
  assert.ok(sse.startsWith('data: '));
  assert.ok(sse.endsWith('\n\n'));
  const parsed = JSON.parse(sse.slice(6).trim());
  assert.equal(parsed.object, 'chat.completion.chunk');
  assert.equal(parsed.choices[0].delta.content, 'مرحباً');

  const err = buildOpenAiErrorPayload({
    message: 'Quota exceeded',
    type: 'rate_limit_error',
    code: 'daily_quota_exceeded',
  });
  assert.equal(err.error.code, 'daily_quota_exceeded');
});

test('DABERHA ULTRA is strictly disabled by default until explicit free policy verification', () => {
  const ultra = DEFAULT_API_MODELS.find((m) => m.modelSlug === 'daberha-ultra');
  assert.ok(ultra);
  assert.equal(ultra.isEnabled, false);
  assert.equal(ultra.isFreeVerified, false);
});

test('Detects AI Studio preview proxy hosts vs public Cloud Run / custom domains accurately', () => {
  assert.equal(
    isAiStudioPreviewOrigin('https://ais-dev-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app'),
    true
  );
  assert.equal(
    isAiStudioPreviewOrigin('https://ais-pre-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app'),
    true
  );
  assert.equal(isAiStudioPreviewOrigin('https://daberha-ai-113543558412.europe-west2.run.app'), false);
  assert.equal(isAiStudioPreviewOrigin('https://api.daberha.ai'), false);

  const previewRes = resolvePublicApiBaseUrl({
    configuredPublicApiUrl: '',
    currentOrigin: 'https://ais-dev-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
  });
  assert.equal(previewRes.isPreviewProxy, true);
  assert.equal(previewRes.isPublicReady, false);

  const publicRes = resolvePublicApiBaseUrl({
    configuredPublicApiUrl: 'https://api.daberha.ai/',
    currentOrigin: 'https://ais-dev-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
  });
  assert.equal(publicRes.baseUrl, 'https://api.daberha.ai');
  assert.equal(publicRes.isPreviewProxy, false);
  assert.equal(publicRes.isPublicReady, true);
});

test('Token-only CORS policy supports default * and explicit allowlists without credentials', () => {
  assert.deepEqual(resolveGatewayCorsOrigin('https://hoppscotch.io', ''), {
    allowOrigin: '*',
    varyOrigin: false,
  });
  assert.deepEqual(
    resolveGatewayCorsOrigin('https://hoppscotch.io', 'https://hoppscotch.io, https://daberha.ai'),
    {
      allowOrigin: 'https://hoppscotch.io',
      varyOrigin: true,
    }
  );
  assert.deepEqual(
    resolveGatewayCorsOrigin('https://evil.example', 'https://hoppscotch.io, https://daberha.ai'),
    {
      allowOrigin: null,
      varyOrigin: true,
    }
  );
});

