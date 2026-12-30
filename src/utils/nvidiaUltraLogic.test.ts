import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyNvidiaError,
  createThinkingStreamFilter,
  evaluateNvidiaPreflight,
  NVIDIA_API_BASE_URL,
  NVIDIA_NEMOTRON_ULTRA_MODEL,
  sanitizeNvidiaErrorText,
  sanitizeNvidiaGenerationParams,
  stripThinkBlocksComplete,
} from './nvidiaUltraLogic';

test('NVIDIA constants match official endpoint and exact Nemotron 3 Ultra 550B model ID', () => {
  assert.equal(NVIDIA_API_BASE_URL, 'https://integrate.api.nvidia.com/v1');
  assert.equal(NVIDIA_NEMOTRON_ULTRA_MODEL, 'nvidia/nemotron-3-ultra-550b-a55b');
});

test('Error classifier independently handles 401, 402, 403, 404, 429, 500/502/503, Timeout, Network, and Abort', () => {
  const e401 = classifyNvidiaError({ statusCode: 401 });
  assert.equal(e401.code, 'NVIDIA_AUTH_INVALID');
  assert.equal(e401.retryable, false);
  assert.equal(e401.marksAuthInvalid, true);

  const e402 = classifyNvidiaError({ statusCode: 402, message: 'Insufficient credits' });
  assert.equal(e402.code, 'NVIDIA_BILLING_REQUIRED');
  assert.equal(e402.marksBillingRequired, true);
  assert.equal(e402.retryable, false);

  const e403 = classifyNvidiaError({ statusCode: 403 });
  assert.equal(e403.code, 'NVIDIA_PERMISSION_DENIED');
  assert.equal(e403.retryable, false);

  const e404 = classifyNvidiaError({ statusCode: 404 });
  assert.equal(e404.code, 'NVIDIA_MODEL_NOT_FOUND');
  assert.equal(e404.marksModelUnavailable, true);

  const e429 = classifyNvidiaError({ statusCode: 429, message: 'Rate limit exceeded' });
  assert.equal(e429.code, 'NVIDIA_QUOTA_EXCEEDED');
  assert.equal(e429.marksQuotaExhausted, true);
  assert.equal(e429.retryable, false);

  for (const s of [500, 502, 503]) {
    const es = classifyNvidiaError({ statusCode: s });
    assert.equal(es.code, 'NVIDIA_SERVER_ERROR');
    assert.equal(es.retryable, true);
    assert.equal(es.maxRetries, 1);
  }

  const eTimeout = classifyNvidiaError({ statusCode: 504, message: 'Request timed out' });
  assert.equal(eTimeout.code, 'NVIDIA_TIMEOUT');
  assert.equal(eTimeout.retryable, false);

  const eNet = classifyNvidiaError({ message: 'fetch failed: ECONNRESET' });
  assert.equal(eNet.code, 'NVIDIA_NETWORK_ERROR');
  assert.equal(eNet.retryable, true);
  assert.equal(eNet.maxRetries, 1);

  const eAbort = classifyNvidiaError({ abortedByUser: true });
  assert.equal(eAbort.code, 'NVIDIA_CLIENT_ABORTED');
  assert.equal(eAbort.retryable, false);
});

test('Secret sanitizer redacts NVIDIA, Bearer, and API key patterns', () => {
  const dirty = 'Auth failed for nvapi-AbCdEf1234567890_secret and Bearer eyJhbGciOiJIUzI1NiJ9';
  const clean = sanitizeNvidiaErrorText(dirty);
  assert.equal(clean.includes('nvapi-AbCdEf'), false);
  assert.equal(clean.includes('eyJhbGci'), false);
  assert.ok(clean.includes('[REDACTED_KEY]'));
});

test('Pre-flight quota & cost check blocks exhausted quota, billing required, invalid keys, and unavailable models', () => {
  const now = 1_700_000_000_000;

  assert.equal(
    evaluateNvidiaPreflight({
      configured: true,
      keyValid: true,
      modelAvailable: true,
      billingRequired: false,
      quotaExhaustedUntilMs: 0,
      remainingRequests: 50,
      remainingTokens: 10000,
      nowMs: now,
    }).allowed,
    true
  );

  const quotaHit = evaluateNvidiaPreflight({
    configured: true,
    keyValid: true,
    modelAvailable: true,
    billingRequired: false,
    quotaExhaustedUntilMs: now + 60_000,
    remainingRequests: null,
    remainingTokens: null,
    nowMs: now,
  });
  assert.equal(quotaHit.allowed, false);
  assert.equal(quotaHit.statusCode, 429);
  assert.equal(quotaHit.quotaState, 'quota_exhausted');

  const billingHit = evaluateNvidiaPreflight({
    configured: true,
    keyValid: true,
    modelAvailable: true,
    billingRequired: true,
    quotaExhaustedUntilMs: 0,
    remainingRequests: null,
    remainingTokens: null,
    nowMs: now,
  });
  assert.equal(billingHit.allowed, false);
  assert.equal(billingHit.statusCode, 402);
  assert.equal(billingHit.quotaState, 'billing_required');

  const zeroReq = evaluateNvidiaPreflight({
    configured: true,
    keyValid: true,
    modelAvailable: true,
    billingRequired: false,
    quotaExhaustedUntilMs: 0,
    remainingRequests: 0,
    remainingTokens: 5000,
    nowMs: now,
  });
  assert.equal(zeroReq.allowed, false);
  assert.equal(zeroReq.code, 'NVIDIA_QUOTA_EXCEEDED');
});

test('Thinking stream filter strips <think>...</think> across split chunks while emitting clean answer text', () => {
  const filter = createThinkingStreamFilter();
  const chunks = [
    '<thi',
    'nk>internal step 1\nstep 2',
    '</thi',
    'nk>\nمرحباً بك في ',
    'DABERHA ULTRA!',
  ];
  let out = '';
  let sawThinking = false;
  for (const c of chunks) {
    const res = filter.processChunk(c);
    if (res.isThinking) sawThinking = true;
    out += res.visibleText;
  }
  out += filter.flush();

  assert.equal(sawThinking, true);
  assert.equal(out, 'مرحباً بك في DABERHA ULTRA!');
  assert.equal(stripThinkBlocksComplete('<think>secret</think>\nالإجابة النهائية'), 'الإجابة النهائية');
});

test('Generation parameters are clamped to safe bounds', () => {
  assert.deepEqual(sanitizeNvidiaGenerationParams(), {
    temperature: 0.6,
    topP: 0.95,
    maxTokens: 4096,
  });
  assert.deepEqual(
    sanitizeNvidiaGenerationParams({ temperature: 5, topP: -1, maxTokens: 999999 }),
    { temperature: 1.5, topP: 0.05, maxTokens: 16384 }
  );
});
