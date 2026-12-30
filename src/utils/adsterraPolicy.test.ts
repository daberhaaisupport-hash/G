import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeIframeBannerSrcDoc,
  createDefaultAdsterraConfig,
  evaluateAdUnitEligibility,
  isSensitiveAdBlockedRoute,
  sanitizeTelemetryText,
  validateAdsterraScriptUrl,
  validateContainerId,
  validatePlacementKey,
} from './adsterraPolicy';

test('Default Adsterra configuration uses verified codes and keeps Popunder & Social Bar DISABLED', () => {
  const cfg = createDefaultAdsterraConfig();
  assert.equal(cfg.masterEnabled, true);
  assert.equal(cfg.units.native_banner.enabled, true);
  assert.equal(cfg.units.banner_300x250.enabled, true);
  assert.equal(cfg.units.banner_728x90.enabled, true);
  assert.equal(cfg.units.popunder.enabled, false);
  assert.equal(cfg.units.social_bar.enabled, false);

  assert.equal(
    cfg.units.native_banner.scriptSrc,
    'https://bauval.org/21/b359a3912b2ede26e6086873e9f35e62'
  );
  assert.equal(cfg.units.native_banner.containerId, 'container-b359a3912b2ede26e6086873e9f35e62');
  assert.equal(cfg.units.banner_300x250.placementKey, '0a63a85dda56358656dfbfa1f3a5de0b');
  assert.equal(cfg.units.banner_728x90.placementKey, '0a59a8d5945af725382a77c76df8c85f');
  assert.equal(cfg.units.popunder.scriptSrc, 'https://abscloud.org/1/6c16409644a8053c730e316f1e284b22');
  assert.equal(
    cfg.units.social_bar.scriptSrc,
    'https://bauval.org/14/ea373c446039c06cd374fca3c93d9bd1'
  );
});

test('Sensitive routes and active auth modals ALWAYS block ads', () => {
  const sensitiveRoutes = [
    '/login',
    '/register',
    '/verify-otp',
    '/pricing',
    '/subscription',
    '/checkout',
    '/payment/callback',
    '/dashboard',
    '/admin',
    '/admin/settings',
    '/support',
    '/api-center',
    '/status',
  ];
  for (const path of sensitiveRoutes) {
    assert.equal(isSensitiveAdBlockedRoute(path), true, `Expected ${path} to block ads`);
  }

  // Public routes allow ads unless authModalOpen is true
  assert.equal(isSensitiveAdBlockedRoute('/'), false);
  assert.equal(isSensitiveAdBlockedRoute('/guides'), false);
  assert.equal(isSensitiveAdBlockedRoute('/guides/prompt-engineering-arabic-guide'), false);
  assert.equal(isSensitiveAdBlockedRoute('/', { authModalOpen: true }), true);
  assert.equal(isSensitiveAdBlockedRoute('/custom-private', { extraExcludedPaths: ['/custom-private'] }), true);
});

test('Script URL, placement key, and container ID validators block XSS, non-HTTPS, and unverified hosts', () => {
  // Valid Adsterra URLs
  assert.equal(
    validateAdsterraScriptUrl('https://bauval.org/21/b359a3912b2ede26e6086873e9f35e62').valid,
    true
  );
  assert.equal(
    validateAdsterraScriptUrl('https://abscloud.org/1/6c16409644a8053c730e316f1e284b22').valid,
    true
  );

  // Blocked malicious or insecure URLs
  assert.equal(validateAdsterraScriptUrl('javascript:alert(1)').valid, false);
  assert.equal(validateAdsterraScriptUrl('data:text/javascript,alert(1)').valid, false);
  assert.equal(validateAdsterraScriptUrl('http://bauval.org/21/abc').valid, false);
  assert.equal(validateAdsterraScriptUrl('https://evil.example.com/payload.js').valid, false);
  assert.equal(validateAdsterraScriptUrl('https://127.0.0.1/script.js').valid, false);
  assert.equal(validateAdsterraScriptUrl('https://bauval.org/21/abc"><script>alert(1)</script>').valid, false);

  // Keys & container IDs
  assert.equal(validatePlacementKey('0a63a85dda56358656dfbfa1f3a5de0b').valid, true);
  assert.equal(validatePlacementKey("0a63a85dda563586';alert(1);//").valid, false);
  assert.equal(validateContainerId('container-b359a3912b2ede26e6086873e9f35e62').valid, true);
  assert.equal(validateContainerId('container"><img src=x onerror=alert(1)>').valid, false);
});

test('Eligibility enforces frequency caps, cooldowns, viewport rules, and paid plan opt-out', () => {
  const cfg = createDefaultAdsterraConfig();

  // Desktop 728x90 blocked on 390px mobile, allowed on 1440px desktop
  assert.equal(
    evaluateAdUnitEligibility({ config: cfg, unitId: 'banner_728x90', pathname: '/', viewportWidth: 390 })
      .allowed,
    false
  );
  assert.equal(
    evaluateAdUnitEligibility({ config: cfg, unitId: 'banner_728x90', pathname: '/', viewportWidth: 1440 })
      .allowed,
    true
  );

  // Popunder disabled by default
  assert.equal(
    evaluateAdUnitEligibility({ config: cfg, unitId: 'popunder', pathname: '/', viewportWidth: 1440 })
      .reason,
    'unit_disabled'
  );

  // When admin enables popunder, cooldown & session cap still protect users
  cfg.units.popunder.enabled = true;
  const now = 1_700_000_000_000;
  assert.equal(
    evaluateAdUnitEligibility({
      config: cfg,
      unitId: 'popunder',
      pathname: '/',
      nowMs: now,
      lastTriggeredMs: now - 5 * 60_000, // 5 min ago < 60 min cooldown
      sessionCount: 0,
    }).reason,
    'cooldown_active'
  );
  assert.equal(
    evaluateAdUnitEligibility({
      config: cfg,
      unitId: 'popunder',
      pathname: '/',
      nowMs: now,
      lastTriggeredMs: null,
      sessionCount: 1,
    }).reason,
    'session_frequency_cap'
  );

  // Paid plan ad-free rule
  assert.equal(
    evaluateAdUnitEligibility({
      config: cfg,
      unitId: 'native_banner',
      pathname: '/',
      userPlanTier: 'pro',
    }).reason,
    'paid_plan_ad_free'
  );
});

test('Sandboxed iframe srcDoc builder rejects tampered keys and sanitizes telemetry text', () => {
  const cfg = createDefaultAdsterraConfig();
  const validHtml = buildSafeIframeBannerSrcDoc(cfg.units.banner_300x250);
  assert.ok(validHtml && validHtml.includes('0a63a85dda56358656dfbfa1f3a5de0b'));
  assert.ok(validHtml.includes('https://bauval.org/22/0a63a85dda56358656dfbfa1f3a5de0b'));

  const tampered = { ...cfg.units.banner_300x250, placementKey: "bad';alert(1)//" };
  assert.equal(buildSafeIframeBannerSrcDoc(tampered), null);

  assert.equal(
    sanitizeTelemetryText('<script>alert(1)</script> Script load failed\n\t on banner'),
    'alert(1) Script load failed on banner'
  );
});
