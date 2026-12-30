import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_NAME,
  containsLeakedAiProviderName,
  DABERHA_IDENTITY_SYSTEM_RULE_AR,
  DABERHA_IDENTITY_SYSTEM_RULE_EN,
  DABERHA_TRANSPARENCY_NOTE_AR,
  formatBrandedFreeAiOptionLabel,
  getBrandedModeDescriptionAr,
  getBrandedModeLabel,
  getBrandedProviderLabel,
  getBrandedProviderSubtitleAr,
} from './brandIdentity.ts';

describe('DABERHA AI Brand Identity Engine', () => {
  it('maps primary text models cleanly to Fast / Smart / Pro / Ultra modes', () => {
    assert.equal(getBrandedModeLabel('gemini-3.1-flash-lite'), 'DABERHA AI Fast');
    assert.equal(getBrandedModeLabel('gemini-4-hydrogen'), 'DABERHA AI Smart');
    assert.equal(getBrandedModeLabel('gemini-4-neon'), 'DABERHA AI Pro');
    assert.equal(getBrandedModeLabel('gemini-4-carbon'), 'DABERHA AI Ultra');
  });

  it('maps image models cleanly without leaking Gemini, Nano Banana, Pollinations, or AI Horde', () => {
    const samples = [
      'free-ai-image',
      'free-ai-image (Pollinations)',
      'free-ai-image (AI Horde)',
      'gemini-3.1-flash-lite-image',
      'gemini-nano-banana-2.1',
      'gemini-3-pro-image',
      'gemini-image',
    ];
    for (const raw of samples) {
      const label = getBrandedModeLabel(raw);
      assert.ok(label.startsWith(BRAND_NAME), `Expected ${label} to start with ${BRAND_NAME}`);
      assert.equal(containsLeakedAiProviderName(label), false, `Leaked vendor in ${label}`);
    }
    assert.equal(getBrandedModeLabel('free-ai-image (Pollinations)'), 'DABERHA AI Fast Vision');
    assert.equal(getBrandedModeLabel('gemini-nano-banana-2.1'), 'DABERHA AI Pro Vision');
  });

  it('maps Groq and OpenRouter upstream slugs to clean branded modes', () => {
    assert.equal(getBrandedModeLabel('llama-3.1-8b-instant'), 'DABERHA AI Fast');
    assert.equal(getBrandedModeLabel('openai/gpt-oss-20b'), 'DABERHA AI Fast');
    assert.equal(getBrandedModeLabel('llama-3.3-70b-versatile'), 'DABERHA AI Smart');
    assert.equal(getBrandedModeLabel('meta-llama/llama-4-maverick-17b-128e-instruct'), 'DABERHA AI Pro');
    assert.equal(getBrandedModeLabel('qwen/qwen3-32b'), 'DABERHA AI Pro');
    assert.equal(getBrandedModeLabel('openai/gpt-oss-120b'), 'DABERHA AI Ultra');
    assert.equal(getBrandedModeLabel('deepseek/deepseek-chat-v3-0324'), 'DABERHA AI Ultra');
    assert.equal(getBrandedModeLabel('unknown-vendor/future-model-x'), 'DABERHA AI Smart');
  });

  it('produces clean, leak-free labels for Project Master providers and FREE AI dropdown options', () => {
    for (const p of ['auto', 'gemini', 'groq', 'openrouter'] as const) {
      const label = getBrandedProviderLabel(p);
      const sub = getBrandedProviderSubtitleAr(p);
      assert.ok(label.includes(BRAND_NAME));
      assert.equal(containsLeakedAiProviderName(label), false);
      assert.equal(containsLeakedAiProviderName(sub), false);
    }

    const freeModels = [
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'qwen/qwen3-32b',
      'allam-2-7b',
      'meta-llama/llama-4-maverick-17b',
      'moonshotai/kimi-k2-instruct',
    ];
    for (const id of freeModels) {
      const opt = formatBrandedFreeAiOptionLabel(id);
      assert.ok(opt.startsWith(BRAND_NAME));
      assert.equal(containsLeakedAiProviderName(opt), false, `Leaked vendor in option: ${opt}`);
      assert.equal(containsLeakedAiProviderName(getBrandedModeDescriptionAr(id)), false);
    }
  });

  it('preserves strict honesty and transparency rules (never claims standalone independent model)', () => {
    assert.ok(DABERHA_IDENTITY_SYSTEM_RULE_AR.includes('DABERHA AI'));
    assert.ok(DABERHA_IDENTITY_SYSTEM_RULE_AR.includes('لا تدّعِ'));
    assert.ok(DABERHA_IDENTITY_SYSTEM_RULE_AR.includes('مزوّدات ذكاء اصطناعي خارجية'));
    assert.ok(DABERHA_IDENTITY_SYSTEM_RULE_EN.includes('never claim'));
    assert.ok(DABERHA_TRANSPARENCY_NOTE_AR.includes('أنماط تشغيل داخلية'));
    assert.equal(containsLeakedAiProviderName(DABERHA_TRANSPARENCY_NOTE_AR), false);
  });

  it('detects leaked external provider names accurately', () => {
    assert.equal(containsLeakedAiProviderName('DABERHA AI Smart'), false);
    assert.equal(containsLeakedAiProviderName('محرك Gemini 4'), true);
    assert.equal(containsLeakedAiProviderName('مدعوم عبر Groq'), true);
    assert.equal(containsLeakedAiProviderName('عبر OpenRouter'), true);
    assert.equal(containsLeakedAiProviderName('Pollinations + AI Horde'), true);
    assert.equal(containsLeakedAiProviderName('Google Search Grounding'), true);
  });
});
