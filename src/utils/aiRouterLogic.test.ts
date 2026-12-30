import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFastTranslationPrompt,
  FAST_FLASH_GEMINI_MODEL,
  FAST_LITE_GEMINI_MODEL,
  isAlreadyEnglishPrompt,
  isFailoverEligibleError,
  isShortDirectTranslation,
  pickGroqModelForTask,
  PRO_GEMINI_MODEL,
  resolveTaskModelSelection,
  TASK_ROUTING_TABLE,
} from './aiRouterLogic.ts';

test('simple text tasks have strict timeouts <= 30s and use fast models', () => {
  assert.ok(TASK_ROUTING_TABLE.translator.timeoutMs <= 25_000);
  assert.ok(TASK_ROUTING_TABLE.writing.timeoutMs <= 30_000);
  assert.ok(TASK_ROUTING_TABLE.content.timeoutMs <= 30_000);
  assert.ok(TASK_ROUTING_TABLE.prompts.timeoutMs <= 30_000);
  assert.ok(TASK_ROUTING_TABLE.chat.timeoutMs <= 30_000);
  assert.equal(TASK_ROUTING_TABLE.translator.defaultGeminiModel, FAST_LITE_GEMINI_MODEL);
  assert.equal(TASK_ROUTING_TABLE.translator.thinkingPreset, 'minimal');
});

test('resolveTaskModelSelection respects explicit manual model without silent provider switching', () => {
  const allowed = new Set([FAST_LITE_GEMINI_MODEL, FAST_FLASH_GEMINI_MODEL, PRO_GEMINI_MODEL]);
  const manual = resolveTaskModelSelection({
    task: 'chat',
    manualModel: PRO_GEMINI_MODEL,
    reasoningMode: 'balanced',
    allowedGeminiModels: allowed,
  });
  assert.equal(manual.model, PRO_GEMINI_MODEL);
  assert.equal(manual.isManualSelection, true);
  assert.equal(manual.allowGroqFailover, false);

  const autoFast = resolveTaskModelSelection({
    task: 'chat',
    manualModel: null,
    reasoningMode: 'fast',
    allowedGeminiModels: allowed,
  });
  assert.equal(autoFast.model, FAST_LITE_GEMINI_MODEL);
  assert.equal(autoFast.isManualSelection, false);
  assert.equal(autoFast.allowGroqFailover, true);
});

test('resolveTaskModelSelection keeps multimodal attachments on Gemini and disables text-only failover', () => {
  const withFile = resolveTaskModelSelection({
    task: 'translator',
    hasInlineAttachment: true,
  });
  assert.equal(withFile.model, FAST_FLASH_GEMINI_MODEL);
  assert.equal(withFile.allowGroqFailover, false);
});

test('isShortDirectTranslation and buildFastTranslationPrompt produce lean direct prompts for short phrases', () => {
  assert.equal(isShortDirectTranslation('hi'), true);
  assert.equal(isShortDirectTranslation('Hello, how are you?'), true);
  assert.equal(isShortDirectTranslation('صباح الخير'), true);
  assert.equal(isShortDirectTranslation('A'.repeat(250)), false);

  const shortBuilt = buildFastTranslationPrompt({
    text: 'hi',
    sourceLang: 'تلقائي',
    targetLang: 'العربية الفصحى',
    tone: 'احترافي طبيعي',
  });
  assert.equal(shortBuilt.isShort, true);
  assert.ok(shortBuilt.userPrompt.includes('Return ONLY the translation'));
  assert.equal(shortBuilt.userPrompt.includes('ملاحظات لغوية'), false);
});

test('pickGroqModelForTask picks crisp fast openai/gpt-oss-20b for translator and 120b for coding', () => {
  const live = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'allam-2-7b', 'qwen/qwen3.8-27b'];
  assert.equal(pickGroqModelForTask('translator', live), 'openai/gpt-oss-20b');
  assert.equal(pickGroqModelForTask('code', live), 'openai/gpt-oss-120b');
  assert.equal(pickGroqModelForTask('content', live), 'openai/gpt-oss-20b');
  assert.equal(pickGroqModelForTask('translator', []), null);
});

test('isFailoverEligibleError identifies 429/503/timeout but not 400 validation errors', () => {
  assert.equal(isFailoverEligibleError(429, 'RESOURCE_EXHAUSTED'), true);
  assert.equal(isFailoverEligibleError(504, 'REQUEST_TIMEOUT'), true);
  assert.equal(isFailoverEligibleError(503, 'service unavailable'), true);
  assert.equal(isFailoverEligibleError(400, 'safety blocked'), false);
});

test('isAlreadyEnglishPrompt detects English vs Arabic prompts accurately', () => {
  assert.equal(isAlreadyEnglishPrompt('A modern cyber cafe in neon lighting'), true);
  assert.equal(isAlreadyEnglishPrompt('فنجان قهوة عربية على طاولة رخام'), false);
});
