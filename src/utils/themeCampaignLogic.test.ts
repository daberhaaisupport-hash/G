import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canActivateThemeChoice,
  getGtaCampaignStatus,
  GTA_CAMPAIGN_EXPIRY_ISO,
  resolveEffectiveTheme,
  sanitizeThemePreference,
} from './themeCampaignLogic.ts';

test('GTA VI campaign is active on 2026-12-06 Baghdad time', () => {
  const dec6Baghdad = Date.parse('2026-12-06T18:30:00+03:00');
  const status = getGtaCampaignStatus(dec6Baghdad);
  assert.equal(status.active, true);
  assert.equal(status.expired, false);
  assert.equal(status.timezone, 'Asia/Baghdad');
  assert.equal(status.expiresDate, '2026-12-10');
  assert.equal(status.remainingDays, 4);
});

test('GTA VI campaign remains active through the final second of 2026-12-10 Baghdad time', () => {
  const lastSecondBaghdad = Date.parse('2026-12-10T23:59:59+03:00');
  const status = getGtaCampaignStatus(lastSecondBaghdad);
  assert.equal(status.active, true);
  assert.equal(status.expired, false);

  const resolved = resolveEffectiveTheme({
    userChoice: 'gta-vi',
    serverNowMs: lastSecondBaghdad,
  });
  assert.equal(resolved.effectiveTheme, 'gta-vi');
  assert.equal(resolved.forcedFallback, false);
});

test('GTA VI campaign expires immediately at 2026-12-11 00:00:00 Asia/Baghdad (2026-12-10 21:00:00Z)', () => {
  // 2026-12-10T21:00:00Z === 2026-12-11T00:00:00+03:00 (Baghdad midnight after Dec 10)
  const baghdadMidnightDec11 = Date.parse('2026-12-10T21:00:00.000Z');
  const status = getGtaCampaignStatus(baghdadMidnightDec11);
  assert.equal(status.active, false);
  assert.equal(status.expired, true);
  assert.equal(status.remainingMs, 0);

  const resolved = resolveEffectiveTheme({
    userChoice: 'gta-vi',
    serverNowMs: baghdadMidnightDec11,
  });
  assert.equal(resolved.effectiveTheme, 'default');
  assert.equal(resolved.forcedFallback, true);
});

test('Activating GTA VI is blocked after expiry while original dark and light themes remain allowed', () => {
  const afterExpiry = Date.parse(GTA_CAMPAIGN_EXPIRY_ISO) + 1000;

  const tryGta = canActivateThemeChoice({ requestedTheme: 'gta-vi', serverNowMs: afterExpiry });
  assert.equal(tryGta.allowed, false);
  assert.equal(tryGta.sanitizedTheme, 'default');
  assert.ok(tryGta.reasonAr && tryGta.reasonAr.includes('10 ديسمبر 2026'));

  const tryDefault = canActivateThemeChoice({ requestedTheme: 'default', serverNowMs: afterExpiry });
  assert.equal(tryDefault.allowed, true);
  assert.equal(tryDefault.sanitizedTheme, 'default');

  const tryLight = canActivateThemeChoice({ requestedTheme: 'light', serverNowMs: afterExpiry });
  assert.equal(tryLight.allowed, true);
  assert.equal(tryLight.sanitizedTheme, 'light');
});

test('sanitizeThemePreference safely rejects unknown theme identifiers', () => {
  assert.equal(sanitizeThemePreference('gta-vi'), 'gta-vi');
  assert.equal(sanitizeThemePreference('light'), 'light');
  assert.equal(sanitizeThemePreference('default'), 'default');
  assert.equal(sanitizeThemePreference('malicious-theme'), 'default');
  assert.equal(sanitizeThemePreference(null), 'default');
});
