import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGroqSystemPrompt,
  computeEffectiveGroqQuota,
  filterGroqChatModels,
  getNextUtcMidnightIso,
  getUtcDayKey,
  getUtcDayStart,
  GROQ_DAILY_TARGET,
  parseGroqRateLimitHeaders,
  translateGroqHttpError,
} from './groqLogic.ts';

describe('Groq UTC day reset helpers', () => {
  it('computes exact UTC day start, key, and next UTC midnight', () => {
    const sample = new Date('2026-12-02T19:45:30.123Z');
    assert.equal(getUtcDayStart(sample).toISOString(), '2026-12-02T00:00:00.000Z');
    assert.equal(getUtcDayKey(sample), '2026-12-02');
    assert.equal(getNextUtcMidnightIso(sample), '2026-12-03T00:00:00.000Z');
  });
});

describe('filterGroqChatModels', () => {
  it('excludes audio, whisper, TTS, guard, and inactive models and prioritizes chat models', () => {
    const models = filterGroqChatModels([
      { id: 'whisper-large-v3', owned_by: 'OpenAI', active: true },
      { id: 'whisper-large-v3-turbo', owned_by: 'OpenAI', active: true },
      { id: 'meta-llama/llama-guard-4-12b', owned_by: 'Meta', active: true },
      { id: 'playai-tts', owned_by: 'PlayAI', active: true },
      { id: 'llama-3.1-8b-instant', owned_by: 'Meta', active: true, context_window: 131072 },
      { id: 'llama-3.3-70b-versatile', owned_by: 'Meta', active: true, context_window: 131072 },
      { id: 'decommissioned-chat', owned_by: 'Test', active: false },
    ]);

    assert.deepEqual(
      models.map((m) => m.id),
      ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']
    );
    assert.equal(models[0].contextWindow, 131072);
  });
});

describe('parseGroqRateLimitHeaders & computeEffectiveGroqQuota', () => {
  it('parses official Groq x-ratelimit headers cleanly', () => {
    const map: Record<string, string> = {
      'x-ratelimit-limit-requests': '1000',
      'x-ratelimit-remaining-requests': '997',
      'x-ratelimit-reset-requests': '1m20s',
      'x-ratelimit-limit-tokens': '12000',
      'x-ratelimit-remaining-tokens': '11450',
      'retry-after': '15',
    };
    const parsed = parseGroqRateLimitHeaders((name) => map[name.toLowerCase()] ?? null);
    assert.ok(parsed);
    assert.equal(parsed.limitRequests, 1000);
    assert.equal(parsed.remainingRequests, 997);
    assert.equal(parsed.resetRequests, '1m20s');
    assert.equal(parsed.limitTokens, 12000);
    assert.equal(parsed.retryAfterSeconds, 15);
  });

  it('caps effectiveDailyLimit honestly when Groq real limit is lower than 1000', () => {
    const quota = computeEffectiveGroqQuota({
      internalUsedToday: 10,
      providerLimits: {
        limitRequests: 500,
        remainingRequests: 490,
        resetRequests: '12h',
        limitTokens: 6000,
        remainingTokens: 5800,
        resetTokens: '1m',
        retryAfterSeconds: null,
        updatedAt: '2026-12-02T10:00:00Z',
      },
      now: new Date('2026-12-02T10:00:00Z'),
    });

    assert.equal(quota.targetDailyLimit, GROQ_DAILY_TARGET);
    assert.equal(quota.effectiveDailyLimit, 500);
    assert.equal(quota.cappedByProvider, true);
    assert.equal(quota.remainingToday, 490);
    assert.equal(quota.canSend, true);
    assert.equal(quota.quotaSource, 'provider_and_internal');
  });

  it('blocks sending when provider remaining reaches 0 even if internal count < 1000', () => {
    const quota = computeEffectiveGroqQuota({
      internalUsedToday: 5,
      providerLimits: {
        limitRequests: 1000,
        remainingRequests: 0,
        resetRequests: '2h',
        limitTokens: 6000,
        remainingTokens: 6000,
        resetTokens: '1m',
        retryAfterSeconds: 60,
        updatedAt: '2026-12-02T10:00:00Z',
      },
    });
    assert.equal(quota.remainingToday, 0);
    assert.equal(quota.canSend, false);
  });

  it('caps effectiveDailyLimit at 1000 even when Groq allows 14400 requests/day', () => {
    const quota = computeEffectiveGroqQuota({
      internalUsedToday: 25,
      providerLimits: {
        limitRequests: 14400,
        remainingRequests: 14375,
        resetRequests: '2s',
        limitTokens: 6000,
        remainingTokens: 5900,
        resetTokens: '1s',
        retryAfterSeconds: null,
        updatedAt: '2026-12-02T10:00:00Z',
      },
    });
    assert.equal(quota.effectiveDailyLimit, 1000);
    assert.equal(quota.cappedByProvider, false);
    assert.equal(quota.usedToday, 25);
    assert.equal(quota.remainingToday, 975);
    assert.equal(quota.providerLimitRequests, 14400);
  });
});

describe('Groq system prompts & error translation', () => {
  it('supports Iraqi Arabic, MSA Arabic, and English prompts', () => {
    assert.ok(buildGroqSystemPrompt('iraqi').includes('العراقية'));
    assert.ok(buildGroqSystemPrompt('msa').includes('الفصحى'));
    assert.ok(buildGroqSystemPrompt('english').includes('English'));
  });

  it('translates 401, 429, and 500 safely in Arabic', () => {
    const e401 = translateGroqHttpError(401, 'Invalid API Key');
    assert.equal(e401.statusCode, 401);
    assert.ok(e401.errorAr.includes('401'));

    const e429 = translateGroqHttpError(429, 'Rate limit exceeded', 30);
    assert.equal(e429.statusCode, 429);
    assert.ok(e429.errorAr.includes('30'));
    assert.ok(e429.errorAr.includes('لم يُحتسب'));

    const e500 = translateGroqHttpError(500, 'Internal error');
    assert.equal(e500.statusCode, 502);
    assert.ok(e500.errorAr.includes('500'));
  });
});
