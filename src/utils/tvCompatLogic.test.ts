import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectAndroidTvEnvironment,
  extractChromiumMajorVersion,
  findNextSpatialFocusTarget,
  isChunkLoadFailure,
} from './tvCompatLogic.ts';

test('extractChromiumMajorVersion parses Chrome, Chromium, and Android WebView UAs accurately', () => {
  assert.equal(
    extractChromiumMajorVersion(
      'Mozilla/5.0 (Linux; Android 9; AFTMM Build/NS6281; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/74.0.3729.185 Mobile Safari/537.36'
    ),
    74
  );
  assert.equal(
    extractChromiumMajorVersion(
      'Mozilla/5.0 (Linux; Android 11; SHIELD Android TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.164 Safari/537.36'
    ),
    91
  );
  assert.equal(
    extractChromiumMajorVersion(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    ),
    131
  );
  assert.equal(extractChromiumMajorVersion('Safari/605.1.15'), null);
});

test('detectAndroidTvEnvironment identifies Downloader WebView, Android TV, TV Box 720p/1080p, and legacy Chromium', () => {
  const fireTvDownloader = detectAndroidTvEnvironment({
    userAgent:
      'Mozilla/5.0 (Linux; Android 9; AFTMM Build/NS6281; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/79.0.3945.136 Safari/537.36 Downloader/1.4',
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.equal(fireTvDownloader.isTvDevice, true);
  assert.equal(fireTvDownloader.isDownloaderWebView, true);
  assert.equal(fireTvDownloader.isAndroidWebView, true);
  assert.equal(fireTvDownloader.chromiumMajor, 79);
  assert.equal(fireTvDownloader.isLegacyChromium, true);
  assert.equal(fireTvDownloader.needsLiteGraphics, true);
  assert.equal(fireTvDownloader.viewportClass, 'tv-720p');

  const tvBoxChrome = detectAndroidTvEnvironment({
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; X96Max_Plus2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/104.0.5112.97 Safari/537.36',
    viewportWidth: 1920,
    viewportHeight: 1080,
  });
  assert.equal(tvBoxChrome.isTvDevice, true);
  assert.equal(tvBoxChrome.isLegacyChromium, true);
  assert.equal(tvBoxChrome.needsLiteGraphics, true);
  assert.equal(tvBoxChrome.viewportClass, 'tv-1080p');

  const modernDesktop = detectAndroidTvEnvironment({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewportWidth: 1440,
    viewportHeight: 900,
  });
  assert.equal(modernDesktop.isTvDevice, false);
  assert.equal(modernDesktop.isLegacyChromium, false);
  assert.equal(modernDesktop.needsLiteGraphics, false);
  assert.equal(modernDesktop.viewportClass, 'desktop');
});

test('findNextSpatialFocusTarget navigates intuitively with TV Remote D-Pad arrows', () => {
  const origin = { left: 100, top: 100, right: 220, bottom: 148, width: 120, height: 48 };
  const candidates = [
    { item: 'right-aligned', rect: { left: 260, top: 102, right: 380, bottom: 150, width: 120, height: 48 } },
    { item: 'right-far-below', rect: { left: 260, top: 320, right: 380, bottom: 368, width: 120, height: 48 } },
    { item: 'below-aligned', rect: { left: 100, top: 190, right: 220, bottom: 238, width: 120, height: 48 } },
    { item: 'above-aligned', rect: { left: 100, top: 20, right: 220, bottom: 68, width: 120, height: 48 } },
    { item: 'left-aligned', rect: { left: 10, top: 100, right: 80, bottom: 148, width: 70, height: 48 } },
  ];

  assert.equal(findNextSpatialFocusTarget(origin, candidates, 'right'), 'right-aligned');
  assert.equal(findNextSpatialFocusTarget(origin, candidates, 'down'), 'below-aligned');
  assert.equal(findNextSpatialFocusTarget(origin, candidates, 'up'), 'above-aligned');
  assert.equal(findNextSpatialFocusTarget(origin, candidates, 'left'), 'left-aligned');
});

test('isChunkLoadFailure detects dynamic import and chunk fetch errors', () => {
  assert.equal(
    isChunkLoadFailure(new Error('Failed to fetch dynamically imported module: /assets/foo.js')),
    true
  );
  assert.equal(isChunkLoadFailure(new Error('ChunkLoadError: Loading chunk 12 failed')), true);
  assert.equal(isChunkLoadFailure(new Error('Regular validation error')), false);
});
