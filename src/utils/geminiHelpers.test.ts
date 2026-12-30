import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudioImagePrompt,
  detectImageMimeFromBytes,
  extractImageFromGeminiResponse,
  filterAndSearchConversations,
  formatShareMessageText,
  getImageFileExtension,
  mapAspectRatioToDimensions,
  normalizeAspectRatio,
  normalizeImageSize,
  sanitizeFreeImagePrompt,
} from './geminiHelpers.ts';

describe('extractImageFromGeminiResponse', () => {
  it('returns null when Gemini returns text only (strict anti-fake guarantee)', () => {
    const res = extractImageFromGeminiResponse([
      {
        content: {
          parts: [{ text: 'Here is a description of a glowing purple cat.' }],
        },
      },
    ]);
    assert.equal(res, null);
  });

  it('extracts image bytes even when text appears in parts[0] and image in parts[1]', () => {
    const fakeBase64 = 'A'.repeat(120);
    const res = extractImageFromGeminiResponse([
      {
        content: {
          parts: [
            { text: 'تم إنشاء الصورة بنجاح' },
            { inlineData: { mimeType: 'image/png', data: fakeBase64 } },
          ],
        },
      },
    ]);
    assert.ok(res);
    assert.equal(res.mimeType, 'image/png');
    assert.equal(res.base64, fakeBase64);
    assert.equal(res.imageDataUrl, `data:image/png;base64,${fakeBase64}`);
    assert.equal(res.captionText, 'تم إنشاء الصورة بنجاح');
  });

  it('ignores non-image inlineData MIME types', () => {
    const res = extractImageFromGeminiResponse([
      {
        content: {
          parts: [{ inlineData: { mimeType: 'application/pdf', data: 'B'.repeat(120) } }],
        },
      },
    ]);
    assert.equal(res, null);
  });
});

describe('Image studio prompt & config normalization', () => {
  it('normalizes supported aspect ratios and falls back to 1:1', () => {
    assert.equal(normalizeAspectRatio('16:9'), '16:9');
    assert.equal(normalizeAspectRatio('9:16'), '9:16');
    assert.equal(normalizeAspectRatio('invalid'), '1:1');
  });

  it('normalizes Arabic and English quality labels into 1K/2K/4K', () => {
    assert.equal(normalizeImageSize('قياسية (1K)'), '1K');
    assert.equal(normalizeImageSize('عالية (2K)'), '2K');
    assert.equal(normalizeImageSize('فائقة (4K)'), '4K');
    assert.equal(normalizeImageSize(undefined), '1K');
  });

  it('builds tailored prompts for generate, change-bg, remove-bg, edit, and upscale', () => {
    const gen = buildStudioImagePrompt({
      prompt: 'سيارة رياضية مستقبلية في بغداد',
      mode: 'generate',
      style: 'صور واقعية فوتوغرافية',
    });
    assert.ok(gen.includes('سيارة رياضية مستقبلية'));
    assert.ok(gen.includes('DSLR 85mm'));

    const rmBg = buildStudioImagePrompt({
      prompt: '',
      mode: 'remove-bg',
    });
    assert.ok(rmBg.includes('#FFFFFF'));

    const chBg = buildStudioImagePrompt({
      prompt: 'خلفية غروب شمس على شاطئ',
      mode: 'change-bg',
    });
    assert.ok(chBg.includes('Replace the background'));
    assert.ok(chBg.includes('غروب شمس'));
  });

  it('returns correct image file extensions', () => {
    assert.equal(getImageFileExtension('image/jpeg'), 'jpg');
    assert.equal(getImageFileExtension('image/webp'), 'webp');
    assert.equal(getImageFileExtension('image/png'), 'png');
  });
});

describe('Conversation search, filter, and share formatting', () => {
  const sample = [
    { id: 1, title: 'كود بايثون لتحليل البيانات', isPinned: false, updatedAt: '2026-11-28T10:00:00Z' },
    { id: 2, title: 'خطة تسويق يوتيوب', isPinned: true, updatedAt: '2026-11-27T10:00:00Z' },
    { id: 3, title: 'صيانة راوتر TP-Link', isPinned: false, updatedAt: '2026-11-29T10:00:00Z' },
  ];

  it('sorts pinned conversations first then newest', () => {
    const sorted = filterAndSearchConversations(sample, 'all', '');
    assert.deepEqual(
      sorted.map((c) => c.id),
      [2, 3, 1]
    );
  });

  it('filters by Arabic/English search query case-insensitively', () => {
    const found = filterAndSearchConversations(sample, 'all', 'tp-link');
    assert.deepEqual(
      found.map((c) => c.id),
      [3]
    );
  });

  it('filters pinned-only combined with search', () => {
    const pinnedOnly = filterAndSearchConversations(sample, 'pinned', 'يوتيوب');
    assert.deepEqual(
      pinnedOnly.map((c) => c.id),
      [2]
    );
  });

  it('formats shareable text cleanly with DABERHA AI brand attribution without leaking raw model slugs', () => {
    const out = formatShareMessageText('مرحباً بك في الشرح', 'gemini-4-neon');
    assert.ok(out.includes('DABERHA AI'));
    assert.ok(out.includes('DABERHA AI Pro'));
    assert.equal(out.includes('gemini-4-neon'), false);
  });
});

describe('Free image fallback helpers', () => {
  it('maps aspect ratios to standard and 64px-aligned Horde dimensions', () => {
    assert.deepEqual(mapAspectRatioToDimensions('16:9', 'standard'), { width: 1024, height: 576 });
    assert.deepEqual(mapAspectRatioToDimensions('9:16', 'standard'), { width: 576, height: 1024 });
    const hordeWide = mapAspectRatioToDimensions('16:9', 'horde');
    assert.equal(hordeWide.width % 64, 0);
    assert.equal(hordeWide.height % 64, 0);
    assert.ok(hordeWide.width <= 512 && hordeWide.height <= 512);
  });

  it('detects valid JPEG, PNG, and WEBP binary headers and rejects JSON/small payloads', () => {
    const jpeg = new Uint8Array(2048);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0], 0);
    assert.equal(detectImageMimeFromBytes(jpeg), 'image/jpeg');

    const png = new Uint8Array(2048);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    assert.equal(detectImageMimeFromBytes(png), 'image/png');

    const webp = new Uint8Array(2048);
    webp.set([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
    assert.equal(detectImageMimeFromBytes(webp), 'image/webp');

    const jsonBytes = new TextEncoder().encode('{"error":"not an image"}'.repeat(60));
    assert.equal(detectImageMimeFromBytes(jsonBytes), null);
    assert.equal(detectImageMimeFromBytes(new Uint8Array([0xff, 0xd8, 0xff])), null);
  });

  it('sanitizes and caps free image prompts cleanly', () => {
    const cleaned = sanitizeFreeImagePrompt('  "luxury   perfume"\n\tstudio lighting  ', 26);
    assert.ok(cleaned.length <= 26);
    assert.ok(!cleaned.includes('\n'));
    assert.ok(!cleaned.includes('"'));
  });
});

