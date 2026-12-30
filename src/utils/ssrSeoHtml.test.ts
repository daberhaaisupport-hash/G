import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { SlidingWindowRateLimiter } from './platformLogic.ts';
import { buildDynamicSitemapXml, injectRouteSeoIntoHtml } from './ssrSeoHtml.ts';

const indexTemplate = readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
const BASE_URL = 'https://daberha-ai.example.com';

describe('SSR Route SEO Injection & Dynamic Sitemap', () => {
  it('injects canonical, OG tags, and FAQPage JSON-LD for homepage', () => {
    const html = injectRouteSeoIntoHtml(indexTemplate, '/', BASE_URL);
    assert.match(html, /<link rel="canonical" href="https:\/\/daberha-ai\.example\.com\/" \/>/);
    assert.match(html, /<meta name="robots" content="index, follow" \/>/);
    assert.match(html, /<meta property="og:url" content="https:\/\/daberha-ai\.example\.com\/" \/>/);
    assert.match(html, /"@type":"FAQPage"/);
    assert.match(html, /"@type":"Organization"/);
  });

  it('injects unique Article schema and og:type=article for guide detail pages', () => {
    const html = injectRouteSeoIntoHtml(
      indexTemplate,
      '/guides/prompt-engineering-arabic-guide',
      BASE_URL
    );
    assert.match(html, /<meta property="og:type" content="article" \/>/);
    assert.match(html, /"@type":"Article"/);
    assert.match(
      html,
      /<link rel="canonical" href="https:\/\/daberha-ai\.example\.com\/guides\/prompt-engineering-arabic-guide" \/>/
    );
    assert.match(html, /<meta name="robots" content="index, follow" \/>/);
  });

  it('enforces noindex, nofollow on private/admin/account pages', () => {
    for (const privatePath of [
      '/admin',
      '/admin/giveaway/draw',
      '/dashboard',
      '/subscription',
      '/verify-otp',
      '/status',
    ]) {
      const html = injectRouteSeoIntoHtml(indexTemplate, privatePath, BASE_URL);
      assert.match(
        html,
        /<meta name="robots" content="noindex, nofollow" \/>/,
        `Expected noindex on ${privatePath}`
      );
    }
  });

  it('generates dynamic sitemap XML with guides, /api-center, and tools and excludes private routes', () => {
    const xml = buildDynamicSitemapXml(BASE_URL, '2026-12-12');
    assert.match(xml, /<loc>https:\/\/daberha-ai\.example\.com\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/daberha-ai\.example\.com\/api-center<\/loc>/);
    assert.match(xml, /<loc>https:\/\/daberha-ai\.example\.com\/guides\/prompt-engineering-arabic-guide<\/loc>/);
    assert.match(xml, /<loc>https:\/\/daberha-ai\.example\.com\/tools\/chat<\/loc>/);
    assert.doesNotMatch(xml, /\/admin/);
    assert.doesNotMatch(xml, /\/dashboard/);
    assert.doesNotMatch(xml, /\/verify-otp/);
    assert.doesNotMatch(xml, /\/subscription/);
  });
});

describe('SlidingWindowRateLimiter memory-safe pruning', () => {
  it('prunes expired keys and enforces maxKeys cap without leaking memory', () => {
    const limiter = new SlidingWindowRateLimiter(5, 1000, 120);
    for (let i = 0; i < 200; i += 1) {
      limiter.check(`ip:${i}`, 1000);
    }
    assert.ok(limiter.size <= 121, `Expected bounded key count, got ${limiter.size}`);
    const removed = limiter.prune(5000);
    assert.ok(removed > 0);
    assert.equal(limiter.size, 0);
  });
});
