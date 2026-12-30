import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NEW_SMARTLINK_URL,
  EXTENDED_AD_ENTRY_IDS,
  buildIsolatedBannerSrcDoc,
  createDefaultExtendedAdNetworkConfig,
  evaluateExtendedAdEligibility,
  getExtendedAdEntryStatus,
  isDuplicateExtendedEvent,
  isExtendedAdHardBlockedRoute,
  validateExtendedBannerScriptUrl,
  validateExtendedSmartLinkUrl,
  validateHexAdKey,
} from './adNetworkExtensionPolicy';

test('all 4 new advertising entries exist with exact configured keys/URLs and are DISABLED by default', () => {
  const cfg = createDefaultExtendedAdNetworkConfig();
  assert.deepEqual(Object.keys(cfg.entries).sort(), [...EXTENDED_AD_ENTRY_IDS].sort());

  for (const id of EXTENDED_AD_ENTRY_IDS) {
    assert.equal(cfg.entries[id].enabled, false, `${id} must be disabled by default`);
    assert.equal(cfg.entries[id].emergencyDisabled, false);
    assert.equal(getExtendedAdEntryStatus(cfg.entries[id]), 'disabled');
  }

  assert.equal(cfg.entries.smartlink_araplhn.smartLinkUrl, DEFAULT_NEW_SMARTLINK_URL);
  assert.equal(cfg.entries.banner_160x300.placementKey, '86be170ee1a9205198101460900a9a75');
  assert.equal(cfg.entries.banner_160x300.width, 160);
  assert.equal(cfg.entries.banner_160x300.height, 300);

  assert.equal(cfg.entries.banner_468x60.placementKey, 'af860d1e81a59dcb1fa09075327d9802');
  assert.equal(cfg.entries.banner_468x60.width, 468);
  assert.equal(cfg.entries.banner_468x60.height, 60);

  assert.equal(cfg.entries.banner_320x50.placementKey, '0036ec0407048e8db98ea2954f239136');
  assert.equal(cfg.entries.banner_320x50.width, 320);
  assert.equal(cfg.entries.banner_320x50.height, 50);
});

test('URL and placement key validators enforce configured advertising domains and block script injection', () => {
  assert.equal(validateExtendedSmartLinkUrl(DEFAULT_NEW_SMARTLINK_URL).valid, true);
  assert.equal(
    validateExtendedBannerScriptUrl('https://bauval.org/22/86be170ee1a9205198101460900a9a75').valid,
    true
  );
  assert.equal(validateHexAdKey('86be170ee1a9205198101460900a9a75').valid, true);

  // Reject unapproved domains, non-HTTPS, XSS, local/private IPs
  const badBannerUrls = [
    'https://evil-attacker.example/ad.js',
    'http://bauval.org/22/86be170ee1a9205198101460900a9a75',
    'javascript:alert(1)',
    'data:text/javascript,alert(1)',
    'https://127.0.0.1/ad.js',
    'https://bauval.org/22/<script>alert(1)</script>',
  ];
  for (const u of badBannerUrls) {
    assert.equal(validateExtendedBannerScriptUrl(u).valid, false, `Expected rejected banner URL: ${u}`);
  }

  assert.equal(validateExtendedSmartLinkUrl('https://evil-phishing.example/redirect').valid, false);
  assert.equal(validateExtendedSmartLinkUrl('javascript:alert(1)').valid, false);
  assert.equal(validateHexAdKey("';alert(1);//").valid, false);
  assert.equal(validateHexAdKey('short').valid, false);
});

test('buildIsolatedBannerSrcDoc creates unique isolated atOptions per ad unit without cross-unit leakage', () => {
  const cfg = createDefaultExtendedAdNetworkConfig();
  const doc160 = buildIsolatedBannerSrcDoc(cfg.entries.banner_160x300);
  const doc468 = buildIsolatedBannerSrcDoc(cfg.entries.banner_468x60);
  const doc320 = buildIsolatedBannerSrcDoc(cfg.entries.banner_320x50);

  assert.ok(doc160 && doc160.includes('86be170ee1a9205198101460900a9a75') && doc160.includes("'height':300,'width':160"));
  assert.ok(doc468 && doc468.includes('af860d1e81a59dcb1fa09075327d9802') && doc468.includes("'height':60,'width':468"));
  assert.ok(doc320 && doc320.includes('0036ec0407048e8db98ea2954f239136') && doc320.includes("'height':50,'width':320"));

  // Tampered key or untrusted host returns null (never executes arbitrary scripts)
  assert.equal(
    buildIsolatedBannerSrcDoc({
      ...cfg.entries.banner_320x50,
      placementKey: "bad'key",
    }),
    null
  );
  assert.equal(
    buildIsolatedBannerSrcDoc({
      ...cfg.entries.banner_320x50,
      scriptSrc: 'https://untrusted.example/xss.js',
    }),
    null
  );
});

test('eligibility enforces responsive rules (160x300 desktop sidebar, 468x60 desktop, 320x50 mobile), exclusions, and emergency disable', () => {
  const cfg = createDefaultExtendedAdNetworkConfig();

  // Disabled by default
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: cfg.entries.banner_468x60,
      placementKey: 'guides_directory',
      pathname: '/guides',
      viewportWidth: 1440,
    }).allowed,
    false
  );

  // Banner 468x60 enabled -> allowed on desktop, blocked on mobile 390px
  const active468 = { ...cfg.entries.banner_468x60, enabled: true };
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active468,
      placementKey: 'guides_directory',
      pathname: '/guides',
      viewportWidth: 1440,
    }).allowed,
    true
  );
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active468,
      placementKey: 'guides_directory',
      pathname: '/guides',
      viewportWidth: 390,
    }).allowed,
    false
  );

  // Banner 320x50 enabled -> allowed on mobile 390px, blocked on desktop 1440px
  const active320 = { ...cfg.entries.banner_320x50, enabled: true };
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active320,
      placementKey: 'guides_directory',
      pathname: '/guides',
      viewportWidth: 390,
    }).allowed,
    true
  );
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active320,
      placementKey: 'guides_directory',
      pathname: '/guides',
      viewportWidth: 1440,
    }).allowed,
    false
  );

  // Banner 160x300 enabled -> allowed on desktop >= 1024px sidebar, blocked on tablet 820px and Android TV
  const active160 = { ...cfg.entries.banner_160x300, enabled: true };
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active160,
      placementKey: 'guides_sidebar',
      pathname: '/guides',
      viewportWidth: 1440,
    }).allowed,
    true
  );
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active160,
      placementKey: 'guides_sidebar',
      pathname: '/guides',
      viewportWidth: 820,
    }).allowed,
    false
  );
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: active160,
      placementKey: 'guides_sidebar',
      pathname: '/guides',
      viewportWidth: 1280,
      isAndroidTv: true,
    }).allowed,
    false
  );

  // Emergency disable blocks immediately
  assert.equal(
    evaluateExtendedAdEligibility({
      entry: { ...active468, emergencyDisabled: true },
      placementKey: 'guides_directory',
      pathname: '/guides',
      viewportWidth: 1440,
    }).reason,
    'emergency_disabled'
  );

  // Hard-blocked sensitive & AI routes
  for (const blocked of ['/tools/chat', '/api-center', '/pricing', '/subscription', '/admin', '/verify-otp', '/login', '/dashboard']) {
    assert.equal(isExtendedAdHardBlockedRoute(blocked), true, `Expected blocked: ${blocked}`);
  }
  assert.equal(isExtendedAdHardBlockedRoute('/', { chatActive: true }), true);
  assert.equal(isExtendedAdHardBlockedRoute('/guides', { authModalOpen: true }), true);

  // Duplicate suppression window
  assert.equal(isDuplicateExtendedEvent(1000, 15_000, 60_000), true);
  assert.equal(isDuplicateExtendedEvent(1000, 70_000, 60_000), false);
});
