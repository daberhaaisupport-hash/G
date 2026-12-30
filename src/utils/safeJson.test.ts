import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractJsonFromModelText,
  isEventStreamResponse,
  isLikelyHtmlPayload,
  parseJsonResponse,
  parseJsonStringSafe,
  requireJsonResponse,
} from './safeJson.ts';

test('isLikelyHtmlPayload detects <!doctype html> and text/html content types', () => {
  assert.equal(isLikelyHtmlPayload('<!doctype html><html><body>Hello</body></html>'), true);
  assert.equal(isLikelyHtmlPayload('  <!DOCTYPE html>\n<html>'), true);
  assert.equal(isLikelyHtmlPayload('<html><body>502 Bad Gateway</body></html>'), true);
  assert.equal(isLikelyHtmlPayload('{"ok":true}', 'text/html; charset=utf-8'), true);
  assert.equal(isLikelyHtmlPayload('{"ok":true}', 'application/json; charset=utf-8'), false);
});

test('parseJsonStringSafe never throws on HTML doctype and returns clear Arabic error', () => {
  const html = '<!doctype html><html lang="ar"><head><title>Dabberha</title></head></html>';
  const result = parseJsonStringSafe(html, 'text/html; charset=utf-8', 200);
  assert.equal(result.ok, false);
  assert.equal(result.isHtml, true);
  assert.ok(result.errorAr.includes('HTML'));
  assert.equal(result.errorAr.includes("Unexpected token '<'"), false);
});

test('parseJsonStringSafe handles 502/503 gateway HTML pages cleanly', () => {
  const result = parseJsonStringSafe('<!doctype html><html><body>502 Bad Gateway</body></html>', 'text/html', 502);
  assert.equal(result.ok, false);
  assert.equal(result.isHtml, true);
  assert.ok(result.errorAr.includes('إعادة التشغيل') || result.errorAr.includes('مشغول'));
});

test('parseJsonResponse parses valid JSON and rejects HTML 200 SPA fallback safely', async () => {
  const okRes = new Response(JSON.stringify({ ok: true, count: 42 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  const parsedOk = await parseJsonResponse<{ ok: boolean; count: number }>(okRes);
  assert.equal(parsedOk.ok, true);
  assert.equal(parsedOk.data?.count, 42);
  assert.equal(parsedOk.isHtml, false);

  const htmlFallbackRes = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  const parsedHtml = await parseJsonResponse(htmlFallbackRes);
  assert.equal(parsedHtml.ok, false);
  assert.equal(parsedHtml.isHtml, true);
  assert.ok(parsedHtml.errorAr);
});

test('requireJsonResponse surfaces server JSON error messages and masks HTML errors cleanly', async () => {
  const apiErrRes = new Response(JSON.stringify({ error: 'رصيدك اليومي ممتلئ.' }), {
    status: 429,
    headers: { 'Content-Type': 'application/json' },
  });
  await assert.rejects(() => requireJsonResponse(apiErrRes), /رصيدك اليومي ممتلئ/);

  const htmlErrRes = new Response('<!doctype html><html>503</html>', {
    status: 503,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => requireJsonResponse(htmlErrRes),
    (err: unknown) => err instanceof Error && !err.message.includes('Unexpected token')
  );
});

test('extractJsonFromModelText strips markdown code fences and extracts JSON cleanly', () => {
  const fenced = '```json\n{"titleAr":"اختبار","score":10}\n```';
  const parsed = extractJsonFromModelText<{ titleAr: string; score: number }>(fenced);
  assert.equal(parsed.titleAr, 'اختبار');
  assert.equal(parsed.score, 10);

  assert.throws(() => extractJsonFromModelText('<!doctype html><html>oops</html>'), /غير منسقة/);
});

test('isEventStreamResponse distinguishes SSE from HTML fallback', () => {
  const sse = new Response('', { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
  const html = new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
  assert.equal(isEventStreamResponse(sse), true);
  assert.equal(isEventStreamResponse(html), false);
});
