import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPlaySoundEffect,
  DEFAULT_BRAND_EXPERIENCE_PREFS,
  sanitizeBrandExperiencePrefs,
  SOUND_PROFILES,
} from './brandExperienceLogic';

test('Sound effects are strictly disabled by default and sanitized safely', () => {
  assert.equal(DEFAULT_BRAND_EXPERIENCE_PREFS.soundEnabled, false);

  assert.deepEqual(sanitizeBrandExperiencePrefs(null), {
    soundEnabled: false,
  });
  assert.deepEqual(sanitizeBrandExperiencePrefs({ soundEnabled: true }), {
    soundEnabled: true,
  });
  assert.deepEqual(sanitizeBrandExperiencePrefs({ soundEnabled: 123, introEnabled: true }), {
    soundEnabled: false,
  });
});

test('Sound playback requires explicit user opt-in and respects reduced motion', () => {
  assert.equal(canPlaySoundEffect({ soundEnabled: false, prefersReducedMotion: false }), false);
  assert.equal(canPlaySoundEffect({ soundEnabled: true, prefersReducedMotion: true }), false);
  assert.equal(canPlaySoundEffect({ soundEnabled: true, prefersReducedMotion: false }), true);
});

test('All three sound profiles remain subtle and lightweight', () => {
  for (const kind of ['click', 'success', 'alert'] as const) {
    const profile = SOUND_PROFILES[kind];
    assert.ok(profile.peakGain > 0 && profile.peakGain <= 0.05);
    assert.ok(profile.durationSec > 0 && profile.durationSec <= 0.2);
    assert.ok(profile.frequenciesHz.length >= 1);
  }
});
