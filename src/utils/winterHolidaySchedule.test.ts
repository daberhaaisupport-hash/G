import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WINTER_AUDIO_PREFS,
  getBaghdadDateParts,
  getSnowflakeBudget,
  getWinterHolidayStatus,
  isWinterHolidayActive,
  parseSeasonalPreviewOverride,
  sanitizeWinterAudioPrefs,
} from './winterHolidaySchedule';

test('inactive 1 second before 2026-12-29 00:00:00 Asia/Baghdad', () => {
  // 2026-12-28 23:59:59 Asia/Baghdad === 2026-12-28T20:59:59.000Z
  const beforeStart = new Date('2026-12-28T20:59:59.000Z');
  const status = getWinterHolidayStatus(beforeStart);
  assert.equal(status.active, false);
  assert.equal(status.phase, 'before');
  assert.equal(status.msUntilStart, 1000);
  assert.equal(isWinterHolidayActive(beforeStart), false);
});

test('active at exact start 2026-12-29 00:00:00 Asia/Baghdad', () => {
  const exactStart = new Date('2026-12-28T21:00:00.000Z');
  const parts = getBaghdadDateParts(exactStart);
  assert.deepEqual(parts, {
    year: 2026,
    month: 12,
    day: 29,
    hour: 0,
    minute: 0,
    second: 0,
  });
  const status = getWinterHolidayStatus(exactStart);
  assert.equal(status.active, true);
  assert.equal(status.phase, 'active');
  assert.equal(isWinterHolidayActive(exactStart), true);
});

test('active on New Year midnight 2027-01-01 00:00:00 Asia/Baghdad', () => {
  const newYearBaghdad = new Date('2026-12-31T21:00:00.000Z');
  const status = getWinterHolidayStatus(newYearBaghdad);
  assert.equal(status.active, true);
  assert.equal(status.phase, 'active');
  assert.equal(status.baghdadNowFormatted, '2027-01-01 00:00:00 Asia/Baghdad');
});

test('still active at final second 2027-01-04 23:59:59 Asia/Baghdad', () => {
  // 2027-01-04 23:59:59 Asia/Baghdad === 2027-01-04T20:59:59.000Z
  const finalSecond = new Date('2027-01-04T20:59:59.000Z');
  const status = getWinterHolidayStatus(finalSecond);
  assert.equal(status.active, true);
  assert.equal(status.phase, 'active');
  assert.equal(status.msUntilEnd, 999);
});

test('automatically reverts at 2027-01-05 00:00:00 Asia/Baghdad (1 second after 11:59:59 PM Jan 4)', () => {
  // 2027-01-05 00:00:00 Asia/Baghdad === 2027-01-04T21:00:00.000Z
  const afterEnd = new Date('2027-01-04T21:00:00.000Z');
  const status = getWinterHolidayStatus(afterEnd);
  assert.equal(status.active, false);
  assert.equal(status.phase, 'ended');
  assert.equal(status.msUntilEnd, 0);
  assert.equal(isWinterHolidayActive(afterEnd), false);
});

test('preview query override parses cleanly and toggles active state without mutating schedule', () => {
  assert.equal(parseSeasonalPreviewOverride('?seasonal_preview=off'), 'off');
  assert.equal(parseSeasonalPreviewOverride('?foo=1&seasonal_preview=on'), 'on');
  assert.equal(parseSeasonalPreviewOverride('?foo=1'), null);

  const midWindow = new Date('2026-12-30T12:00:00.000Z');
  assert.equal(isWinterHolidayActive(midWindow, 'off'), false);
  const afterEnd = new Date('2027-02-01T12:00:00.000Z');
  assert.equal(isWinterHolidayActive(afterEnd, 'on'), true);
});

test('snowflake budget respects reduced motion, lite graphics TV mode, and viewport size', () => {
  assert.equal(getSnowflakeBudget({ viewportWidth: 1440, reducedMotion: true, liteGraphics: false }), 0);
  assert.equal(getSnowflakeBudget({ viewportWidth: 1440, reducedMotion: false, liteGraphics: true }), 0);
  assert.equal(getSnowflakeBudget({ viewportWidth: 390, reducedMotion: false, liteGraphics: false }), 14);
  assert.equal(getSnowflakeBudget({ viewportWidth: 768, reducedMotion: false, liteGraphics: false }), 20);
  assert.equal(getSnowflakeBudget({ viewportWidth: 1440, reducedMotion: false, liteGraphics: false }), 26);
});

test('audio preferences sanitize invalid inputs safely', () => {
  assert.deepEqual(sanitizeWinterAudioPrefs(null), DEFAULT_WINTER_AUDIO_PREFS);
  assert.deepEqual(sanitizeWinterAudioPrefs({ volume: 9, muted: true, effectsEnabled: false }), {
    volume: 1,
    muted: true,
    effectsEnabled: false,
  });
  assert.deepEqual(sanitizeWinterAudioPrefs({ volume: -0.5, muted: 'yes' }), {
    volume: 0,
    muted: false,
    effectsEnabled: true,
  });
});
