import assert from 'node:assert/strict';
import test from 'node:test';
import { GUIDES_ARTICLES } from '../data/guidesData.ts';
import { PLATFORM_TOOLS } from '../data/platformData.ts';
import {
  PERMANENT_REDIRECTS,
  STATIC_INDEXABLE_ROUTES,
  STATIC_PRIVATE_ROUTES,
  VALID_TOOL_SLUGS,
  resolveHttpRouteStatus,
} from './routeResolution.ts';
import { resolveRouteSeoMeta } from './seoMetaLogic.ts';
import { buildDynamicSitemapXml, injectRouteSeoIntoHtml } from './ssrSeoHtml.ts';

test('all static public indexable routes resolve to HTTP 200 and indexable', () => {
  for (const routePath of STATIC_INDEXABLE_ROUTES) {
    const resolved = resolveHttpRouteStatus(routePath);
    assert.equal(resolved.status, 200, `Expected 200 for ${routePath}`);
    assert.equal(resolved.isKnownRoute, true);
    assert.equal(resolved.isIndexable, true);
  }
});

test('all private, account, admin, and mobile/QR auth routes resolve to HTTP 200 and noindex', () => {
  for (const routePath of STATIC_PRIVATE_ROUTES) {
    const resolved = resolveHttpRouteStatus(routePath);
    assert.equal(resolved.status, 200, `Expected 200 for ${routePath}`);
    assert.equal(resolved.isKnownRoute, true);
    assert.equal(resolved.isIndexable, false);

    const seo = resolveRouteSeoMeta(routePath);
    assert.equal(seo.httpStatus, 200, `Expected SEO httpStatus 200 for ${routePath}`);
    assert.equal(seo.robots, 'noindex, nofollow', `Expected noindex for ${routePath}`);
  }
});

test('all valid tool and guide dynamic slugs resolve to HTTP 200', () => {
  assert.ok(VALID_TOOL_SLUGS.length >= 10);
  for (const tool of PLATFORM_TOOLS) {
    const res = resolveHttpRouteStatus(`/tools/${tool.slug}`);
    assert.equal(res.status, 200, `Tool ${tool.slug} should be 200`);
    assert.equal(res.reason, 'tool');
  }
  for (const guide of GUIDES_ARTICLES) {
    const res = resolveHttpRouteStatus(`/guides/${guide.slug}`);
    assert.equal(res.status, 200, `Guide ${guide.slug} should be 200`);
    assert.equal(res.reason, 'guide');
  }
});

test('missing URLs including SEO checker path return real HTTP 404 (never Soft 404)', () => {
  const missingUrls = [
    '/seo-checker-missing-3255976b23b4',
    '/nonexistent-page-12345',
    '/tools/invalid-tool-slug-xyz',
    '/tools/chat/extra-segment',
    '/guides/nonexistent-guide-slug-xyz',
    '/guides/foo/bar',
    '/about/extra',
    '/pricing/unknown',
    '/random.html',
    '//about',
  ];

  for (const url of missingUrls) {
    const resolved = resolveHttpRouteStatus(url);
    assert.equal(resolved.status, 404, `Expected real 404 for ${url}`);
    assert.equal(resolved.isKnownRoute, false);
    assert.equal(resolved.isIndexable, false);

    const seo = resolveRouteSeoMeta(url);
    assert.equal(seo.httpStatus, 404, `Expected SEO httpStatus 404 for ${url}`);
    assert.equal(seo.robots, 'noindex, nofollow', `Expected noindex on 404 for ${url}`);
    assert.equal(seo.canonicalPath, null, `404 page ${url} must not emit a canonical URL`);
  }
});

test('moved routes return HTTP 301 Permanent Redirect to canonical destination', () => {
  for (const [fromPath, expectedDest] of Object.entries(PERMANENT_REDIRECTS)) {
    const resolved = resolveHttpRouteStatus(fromPath);
    assert.equal(resolved.status, 301, `Expected 301 for ${fromPath}`);
    assert.equal(resolved.redirectTo, expectedDest);

    const destResolved = resolveHttpRouteStatus(expectedDest);
    assert.equal(destResolved.status, 200, `301 target ${expectedDest} must return 200`);
  }
});

test('permanently removed routes support HTTP 410 Gone', () => {
  const goneSet = new Set(['/legacy-retired-offer']);
  const resolved = resolveHttpRouteStatus('/legacy-retired-offer', { gonePaths: goneSet });
  assert.equal(resolved.status, 410);
  assert.equal(resolved.isKnownRoute, false);
  assert.equal(resolved.isIndexable, false);
  assert.equal(resolved.reason, 'gone_410');
});

test('SSR HTML injection strips canonical and sets noindex on 404 pages', () => {
  const template = [
    '<!doctype html><html><head>',
    '<title>Default</title>',
    '<meta name="description" content="Default" />',
    '<meta name="robots" content="index, follow" />',
    '<link rel="canonical" href="https://daberha-ai.ai.studio/" />',
    '<meta property="og:site_name" content="DABERHA AI" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:title" content="Default" />',
    '<meta property="og:description" content="Default" />',
    '<meta name="twitter:title" content="Default" />',
    '<meta name="twitter:description" content="Default" />',
    '<script type="application/ld+json">{}</script>',
    '</head><body><div id="root"></div></body></html>',
  ].join('\n');

  const html404 = injectRouteSeoIntoHtml(
    template,
    '/seo-checker-missing-3255976b23b4',
    'https://daberha-ai.ai.studio'
  );
  assert.match(html404, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.doesNotMatch(html404, /<link\s+rel="canonical"/i, '404 HTML must not contain rel="canonical"');
  assert.match(html404, /404/);

  const htmlHome = injectRouteSeoIntoHtml(template, '/', 'https://daberha-ai.ai.studio');
  assert.match(htmlHome, /<meta name="robots" content="index, follow" \/>/);
  assert.match(htmlHome, /<link rel="canonical" href="https:\/\/daberha-ai\.ai\.studio\/" \/>/);
});

test('dynamic sitemap.xml contains ONLY real HTTP 200 indexable URLs', () => {
  const xml = buildDynamicSitemapXml('https://daberha-ai.ai.studio');
  const locMatches = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locMatches.length >= 25, 'Sitemap should include public pages, guides, and tools');

  for (const loc of locMatches) {
    const parsed = new URL(loc);
    const resolved = resolveHttpRouteStatus(parsed.pathname);
    assert.equal(resolved.status, 200, `Sitemap URL ${loc} must return 200`);
    assert.equal(resolved.isIndexable, true, `Sitemap URL ${loc} must be indexable`);
  }
});
