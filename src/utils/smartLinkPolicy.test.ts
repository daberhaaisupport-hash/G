import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SMARTLINK_URL,
  createDefaultSmartLinkConfig,
  evaluateSmartLinkEligibility,
  getSmartLinkIntegrationStatus,
  isDuplicateClickWithinWindow,
  isSmartLinkHardBlockedRoute,
  isValidSmartLinkPageKey,
  sanitizeSmartLinkText,
  validateSmartLinkUrl,
} from './smartLinkPolicy';

test('default Smart Link config is strictly disabled by default with provided URL', () => {
  const cfg = createDefaultSmartLinkConfig();
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.emergencyDisabled, false);
  assert.equal(cfg.smartLinkUrl, DEFAULT_SMARTLINK_URL);
  assert.equal(getSmartLinkIntegrationStatus(cfg), 'disabled');
});

test('validateSmartLinkUrl accepts the provided HTTPS Smart Link URL and rejects unsafe URLs', () => {
  const ok = validateSmartLinkUrl(DEFAULT_SMARTLINK_URL);
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, DEFAULT_SMARTLINK_URL);

  const unsafeUrls = [
    '',
    'http://asiafilm.org/4/c7c564aa2b3823609009c537c0515740',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://localhost:3000/test',
    'https://127.0.0.1/test',
    'https://192.168.1.10/promo',
    'https://169.254.169.254/latest/meta-data/',
    'https://user:pass@asiafilm.org/offer',
    'https://asiafilm.org/4/<script>alert(1)</script>',
    'https://asiafilm.org/4/test?next=javascript:alert(1)',
    'not-a-url',
  ];

  for (const url of unsafeUrls) {
    const res = validateSmartLinkUrl(url);
    assert.equal(res.valid, false, `Expected URL to be rejected: ${url}`);
  }
});

test('protected AI, Auth, Payment, API Center, and Admin routes are always hard-blocked', () => {
  const blockedPaths = [
    '/tools/chat',
    '/tools/code',
    '/tools/images',
    '/super',
    '/project-master',
    '/api-center',
    '/login',
    '/register',
    '/verify-otp',
    '/pricing',
    '/subscription',
    '/dashboard',
    '/settings',
    '/admin',
    '/support',
    '/download',
  ];

  for (const p of blockedPaths) {
    assert.equal(isSmartLinkHardBlockedRoute(p), true, `Expected ${p} to be blocked`);
  }

  assert.equal(isSmartLinkHardBlockedRoute('/', { chatActive: true }), true);
  assert.equal(isSmartLinkHardBlockedRoute('/guides', { authModalOpen: true }), true);
  assert.equal(isSmartLinkHardBlockedRoute('/guides'), false);
  assert.equal(isSmartLinkHardBlockedRoute('/discover'), false);
});

test('evaluateSmartLinkEligibility enforces disabled default, emergency disable, eligible pages, frequency, paid plan, and Android TV', () => {
  const base = createDefaultSmartLinkConfig();

  // Disabled by default
  assert.deepEqual(
    evaluateSmartLinkEligibility({ config: base, pageKey: 'guides_directory', pathname: '/guides' }),
    { allowed: false, reason: 'provider_disabled' }
  );

  const activeCfg = { ...base, enabled: true };

  // Eligible page works
  assert.deepEqual(
    evaluateSmartLinkEligibility({ config: activeCfg, pageKey: 'guides_directory', pathname: '/guides' }),
    { allowed: true, reason: 'ok' }
  );

  // Emergency disable overrides enabled
  assert.deepEqual(
    evaluateSmartLinkEligibility({
      config: { ...activeCfg, emergencyDisabled: true },
      pageKey: 'guides_directory',
      pathname: '/guides',
    }),
    { allowed: false, reason: 'emergency_disabled' }
  );

  // Page not selected by admin
  assert.deepEqual(
    evaluateSmartLinkEligibility({ config: activeCfg, pageKey: 'about', pathname: '/about' }),
    { allowed: false, reason: 'page_not_eligible' }
  );

  // Protected route blocked even if home_below_fold selected
  assert.deepEqual(
    evaluateSmartLinkEligibility({
      config: { ...activeCfg, eligiblePages: ['home_below_fold'] },
      pageKey: 'home_below_fold',
      pathname: '/',
      chatActive: true,
    }),
    { allowed: false, reason: 'protected_route_blocked' }
  );

  // Paid plan ad-free respected
  assert.deepEqual(
    evaluateSmartLinkEligibility({
      config: activeCfg,
      pageKey: 'guides_directory',
      pathname: '/guides',
      userPlanTier: 'pro',
    }),
    { allowed: false, reason: 'paid_plan_ad_free' }
  );

  // Android TV disabled by default
  assert.deepEqual(
    evaluateSmartLinkEligibility({
      config: activeCfg,
      pageKey: 'guides_directory',
      pathname: '/guides',
      isAndroidTv: true,
    }),
    { allowed: false, reason: 'android_tv_disabled' }
  );

  // Session frequency cap
  assert.deepEqual(
    evaluateSmartLinkEligibility({
      config: activeCfg,
      pageKey: 'guides_directory',
      pathname: '/guides',
      sessionClicks: 2,
    }),
    { allowed: false, reason: 'session_cap_reached' }
  );

  // Cooldown active
  const now = 1_700_000_000_000;
  assert.deepEqual(
    evaluateSmartLinkEligibility({
      config: activeCfg,
      pageKey: 'guides_directory',
      pathname: '/guides',
      lastClickMs: now - 5 * 60_000,
      nowMs: now,
    }),
    { allowed: false, reason: 'cooldown_active' }
  );
});

test('duplicate click window and page key sanitization helpers work reliably', () => {
  const now = 1_700_000_100_000;
  assert.equal(isDuplicateClickWithinWindow(now - 10_000, now, 60_000), true);
  assert.equal(isDuplicateClickWithinWindow(now - 65_000, now, 60_000), false);
  assert.equal(isDuplicateClickWithinWindow(null, now, 60_000), false);

  assert.equal(isValidSmartLinkPageKey('guides_directory'), true);
  assert.equal(isValidSmartLinkPageKey('/tools/chat'), false);

  assert.equal(
    sanitizeSmartLinkText('<b>Offer</b>   link\n\tnow', 50, 'fallback'),
    'Offer link now'
  );
});
