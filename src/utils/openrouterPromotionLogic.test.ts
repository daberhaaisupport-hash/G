import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  filterAndRankOpenRouterPromotionModels,
  formatOpenRouterConnectionReportTxt,
  verifyStrictZeroCostOpenRouterModel,
  type RawOpenRouterCatalogEntry,
} from './openrouterPromotionLogic.ts';
import { containsUnredactedSecrets } from './issueExporterLogic.ts';

describe('DABERHA AI OpenRouter Strict Free Promotion Logic', () => {
  it('rejects :free models with non-zero pricing or missing pricing metadata', () => {
    const sneakyPaidFreeTag: RawOpenRouterCatalogEntry = {
      id: 'vendor/sneaky-model:free',
      name: 'Sneaky Model (free)',
      pricing: { prompt: '0.000001', completion: '0' },
    };
    const missingPricing: RawOpenRouterCatalogEntry = {
      id: 'vendor/no-price:free',
      name: 'No Price Model',
    };
    const hiddenExtraFee: RawOpenRouterCatalogEntry = {
      id: 'vendor/hidden-fee:free',
      name: 'Hidden Fee',
      pricing: { prompt: '0', completion: '0', request: '0.001' },
    };
    const trueZeroCost: RawOpenRouterCatalogEntry = {
      id: 'meta-llama/llama-3.3-70b-instruct:free',
      name: 'Llama 3.3 70B Instruct (free)',
      context_length: 131072,
      pricing: { prompt: '0', completion: '0', request: '0', image: '0' },
      architecture: { output_modalities: ['text'] },
    };

    assert.equal(verifyStrictZeroCostOpenRouterModel(sneakyPaidFreeTag).allowed, false);
    assert.equal(verifyStrictZeroCostOpenRouterModel(missingPricing).allowed, false);
    assert.equal(verifyStrictZeroCostOpenRouterModel(hiddenExtraFee).allowed, false);
    assert.equal(verifyStrictZeroCostOpenRouterModel(trueZeroCost).allowed, true);
  });

  it('filters and ranks verified $0.00 models across the 4 Global Promotion capabilities', () => {
    const sampleCatalog: RawOpenRouterCatalogEntry[] = [
      {
        id: 'openai/gpt-4o',
        name: 'GPT-4o (Paid)',
        context_length: 128000,
        pricing: { prompt: '0.0000025', completion: '0.00001' },
      },
      {
        id: 'vendor/fake:free',
        name: 'Fake Free',
        pricing: { prompt: '0', completion: '0.000002' },
      },
      {
        id: 'qwen/qwen-2.5-72b-instruct:free',
        name: 'Qwen 2.5 72B Instruct (free)',
        context_length: 131072,
        pricing: { prompt: '0', completion: '0' },
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct:free',
        name: 'Llama 3.3 70B Instruct (free)',
        context_length: 131072,
        pricing: { prompt: '0', completion: '0' },
      },
      {
        id: 'openrouter/free',
        name: 'OpenRouter Free Auto',
        context_length: 131072,
        pricing: { prompt: '0', completion: '0' },
      },
    ];

    const res = filterAndRankOpenRouterPromotionModels(sampleCatalog);
    assert.equal(res.rejectedPaidOrNonZeroCount, 2);
    assert.equal(res.rejectedFreeSuffixWithNonZeroPriceCount, 1);
    assert.equal(res.verifiedZeroCostModels.length, 3);
    assert.equal(res.shortlistedPromotionModels[0]?.id !== 'openrouter/free', true);
    assert.equal(res.shortlistedPromotionModels[0]?.capabilities.length, 4);
  });

  it('generates DABERHA_OPENROUTER_CONNECTION_REPORT.txt with zero unredacted secrets', () => {
    const txt = formatOpenRouterConnectionReportTxt({
      generatedAt: '2026-12-21T12:00:00.000Z',
      keyPresentInBackendEnv: true,
      keyValid: true,
      keyCheckHttpStatus: 200,
      modelsEndpointHttpStatus: 200,
      connectionStatus: 'connected',
      isFreeTierKey: true,
      creditUsageUsd: 0,
      creditLimitUsd: null,
      rateLimitInfo: '20 req/min',
      totalCatalogModelsScanned: 300,
      rejectedPaidOrNonZeroCount: 285,
      rejectedFreeSuffixWithNonZeroPriceCount: 0,
      verifiedZeroCostModelsCount: 15,
      verifiedZeroCostModels: [],
      shortlistedPromotionModels: [],
      modelProbes: [
        {
          modelId: 'meta-llama/llama-3.3-70b-instruct:free',
          modelName: 'Llama 3.3 70B',
          passed: true,
          httpStatus: 200,
          durationMs: 840,
          rateLimited: false,
          errorCode: null,
          errorSummary: null,
          respondedModelId: 'meta-llama/llama-3.3-70b-instruct:free',
        },
      ],
      dryRunPostTest: {
        executed: true,
        passed: true,
        externalPublished: false,
        modelId: 'meta-llama/llama-3.3-70b-instruct:free',
        durationMs: 920,
        title: 'DABERHA AI Free Tools',
        bodyPreview: 'Discover DABERHA AI multilingual workspace.',
        hashtags: ['DaberhaAI', 'AI'],
        languagesChecked: ['ar', 'en'],
        error: null,
      },
      dryRunCommunityAnalysisTest: {
        executed: true,
        passed: true,
        externalPublished: false,
        modelId: 'meta-llama/llama-3.3-70b-instruct:free',
        durationMs: 780,
        communityTested: 'r/technology (Strict No Self-Promo)',
        detectedPolicy: 'prohibited',
        summaryAr: 'الترويج ممنوع تماماً في هذا المجتمع.',
        complianceGuardVerified: true,
        error: null,
      },
      paidFallbackBlockedGuarantee: true,
      errorsAndLimits: [],
    });

    assert.ok(txt.includes('OPENROUTER_API_KEY Present in Backend   : YES'));
    assert.ok(txt.includes('Zero-Paid-Fallback Hard Guard           : ENFORCED'));
    assert.ok(txt.includes('External Published  : NO (Dry-Run Only'));
    assert.equal(containsUnredactedSecrets(txt), false);
  });
});
