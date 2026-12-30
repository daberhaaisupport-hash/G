import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_REQUIRED_AI_MESSAGE_AR,
  createDefaultCentralModelPermissionsConfig,
  evaluateModelAccess,
  mergeCentralModelPermissionsConfig,
  MODEL_LOCKED_MESSAGE_AR,
  normalizePolicyTier,
  SUBSCRIPTION_EXPIRED_MESSAGE_AR,
} from './modelAccessPolicy';

test('normalizePolicyTier maps aliases accurately', () => {
  assert.equal(normalizePolicyTier('free'), 'free');
  assert.equal(normalizePolicyTier('basic'), 'basic');
  assert.equal(normalizePolicyTier('pro'), 'pro');
  assert.equal(normalizePolicyTier('advanced'), 'pro');
  assert.equal(normalizePolicyTier('ultra'), 'ultra');
  assert.equal(normalizePolicyTier('premium'), 'ultra');
  assert.equal(normalizePolicyTier('unknown-plan'), 'free');
  assert.equal(normalizePolicyTier(null), 'free');
});

test('Free tier accesses verified free engines and is blocked from paid/subscriber engines', () => {
  const config = createDefaultCentralModelPermissionsConfig();

  const groqRes = evaluateModelAccess({
    config,
    modelId: 'groq',
    effectiveTier: 'free',
    providerAvailable: true,
  });
  assert.equal(groqRes.allowed, true);
  assert.equal(groqRes.httpStatus, 200);

  const ultraRes = evaluateModelAccess({
    config,
    modelId: 'daberha-ultra',
    effectiveTier: 'free',
    providerAvailable: true,
  });
  assert.equal(ultraRes.allowed, false);
  assert.equal(ultraRes.httpStatus, 403);
  assert.equal(ultraRes.messageAr, MODEL_LOCKED_MESSAGE_AR);
  assert.equal(ultraRes.upgradeRequired, true);

  const gptRes = evaluateModelAccess({
    config,
    modelId: 'gpt',
    effectiveTier: 'free',
    providerAvailable: true,
  });
  assert.equal(gptRes.allowed, false);
  assert.equal(gptRes.httpStatus, 403);
  assert.equal(gptRes.requiredMinTier, 'basic');
});

test('Paid subscribers (Basic / Pro / Ultra) unlock models included in their tier', () => {
  const config = createDefaultCentralModelPermissionsConfig();

  assert.equal(
    evaluateModelAccess({ config, modelId: 'gpt', effectiveTier: 'basic', providerAvailable: true }).allowed,
    true
  );
  assert.equal(
    evaluateModelAccess({ config, modelId: 'daberha-ultra', effectiveTier: 'basic', providerAvailable: true }).allowed,
    false
  );
  assert.equal(
    evaluateModelAccess({ config, modelId: 'daberha-ultra', effectiveTier: 'pro', providerAvailable: true }).allowed,
    true
  );
  assert.equal(
    evaluateModelAccess({ config, modelId: 'daberha-ultra', effectiveTier: 'ultra', providerAvailable: true }).allowed,
    true
  );
});

test('Hard financial safeguard prevents free tier from ever accessing paid-cost models even if admin flag is toggled', () => {
  const base = createDefaultCentralModelPermissionsConfig();
  const merged = mergeCentralModelPermissionsConfig(
    {
      models: [
        {
          id: 'daberha-ultra',
          enabled: true,
          isPaidCostModel: true,
          allowedPlans: { free: true, basic: true, pro: true, ultra: true },
        },
      ],
    },
    base
  );

  const ultraEntry = merged.models.find((m) => m.id === 'daberha-ultra');
  assert.equal(ultraEntry?.allowedPlans.free, false);

  const evalRes = evaluateModelAccess({
    config: merged,
    modelId: 'daberha-ultra',
    effectiveTier: 'free',
    providerAvailable: true,
  });
  assert.equal(evalRes.allowed, false);
  assert.equal(evalRes.httpStatus, 403);
});

test('Disabled model or offline provider is cleanly blocked with HTTP 503', () => {
  const config = createDefaultCentralModelPermissionsConfig();

  const disabledRes = evaluateModelAccess({
    config,
    modelId: 'claude',
    effectiveTier: 'ultra',
    providerAvailable: true,
  });
  assert.equal(disabledRes.allowed, false);
  assert.equal(disabledRes.httpStatus, 503);
  assert.equal(disabledRes.reasonCode, 'model_disabled');

  const offlineRes = evaluateModelAccess({
    config,
    modelId: 'gemini',
    effectiveTier: 'ultra',
    providerAvailable: false,
  });
  assert.equal(offlineRes.allowed, false);
  assert.equal(offlineRes.httpStatus, 503);
  assert.equal(offlineRes.reasonCode, 'provider_unavailable');
});

test('API slugs resolve cleanly and respect per-plan permissions', () => {
  const config = createDefaultCentralModelPermissionsConfig();
  assert.equal(
    evaluateModelAccess({ config, modelId: 'daberha-gpt-free', effectiveTier: 'free', providerAvailable: true }).allowed,
    false
  );
  assert.equal(
    evaluateModelAccess({ config, modelId: 'daberha-gpt-free', effectiveTier: 'basic', providerAvailable: true }).allowed,
    true
  );
  assert.equal(
    evaluateModelAccess({ config, modelId: 'daberha-ultra-free', effectiveTier: 'pro', providerAvailable: true }).allowed,
    true
  );
  assert.equal(AUTH_REQUIRED_AI_MESSAGE_AR.length > 0, true);
  assert.equal(SUBSCRIPTION_EXPIRED_MESSAGE_AR.length > 0, true);
});
