import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDES_ARTICLES, findGuideBySlug } from '../data/guidesData';
import { PLATFORM_TOOLS } from '../data/platformData';
import { isSpaPrimaryClick, resolveRouteSeoMeta } from './seoMetaLogic';

const FORBIDDEN_VENDORS = /\b(gemini|google ai|groq|openrouter|openai|chatgpt|claude|anthropic)\b/i;

test('GUIDES_ARTICLES provides at least 6 substantial, unique, brand-clean Arabic articles', () => {
  assert.ok(GUIDES_ARTICLES.length >= 6, 'Expected at least 6 original Arabic editorial guides');

  const slugs = new Set<string>();
  const toolSlugs = new Set(PLATFORM_TOOLS.map((t) => t.slug));

  for (const article of GUIDES_ARTICLES) {
    assert.ok(!slugs.has(article.slug), `Duplicate slug: ${article.slug}`);
    slugs.add(article.slug);

    assert.ok(
      toolSlugs.has(article.relatedToolSlug),
      `Article ${article.slug} references unknown tool slug ${article.relatedToolSlug}`
    );

    const fullText = [
      article.titleAr,
      article.summaryAr,
      ...article.sections.flatMap((s) => [s.headingAr, ...s.paragraphs, ...(s.bullets || []), s.tipAr || '']),
    ].join(' ');

    assert.ok(
      fullText.length >= 1200,
      `Article ${article.slug} is too short (${fullText.length} chars) for editorial quality`
    );
    assert.ok(
      !FORBIDDEN_VENDORS.test(fullText),
      `Article ${article.slug} leaked an external vendor name`
    );
  }
});

test('findGuideBySlug returns matching article or undefined', () => {
  const found = findGuideBySlug('prompt-engineering-arabic-guide');
  assert.ok(found);
  assert.equal(found.relatedToolSlug, 'prompts');
  assert.equal(findGuideBySlug('does-not-exist'), undefined);
  assert.equal(findGuideBySlug(null), undefined);
});

test('resolveRouteSeoMeta returns distinct branded metadata for legal, guides, and tool routes', () => {
  const home = resolveRouteSeoMeta('/');
  assert.equal(home.canonicalPath, '/');
  assert.equal(home.robots, 'index, follow');

  const privacy = resolveRouteSeoMeta('/privacy');
  assert.match(privacy.title, /سياسة الخصوصية/);
  assert.equal(privacy.canonicalPath, '/privacy');
  assert.equal(privacy.robots, 'index, follow');

  const terms = resolveRouteSeoMeta('/terms');
  assert.match(terms.title, /شروط الاستخدام/);
  assert.equal(terms.canonicalPath, '/terms');

  const about = resolveRouteSeoMeta('/about');
  assert.match(about.title, /من نحن/);
  assert.equal(about.canonicalPath, '/about');

  const contact = resolveRouteSeoMeta('/contact');
  assert.match(contact.title, /اتصل بنا/);
  assert.equal(contact.canonicalPath, '/contact');

  const guides = resolveRouteSeoMeta('/guides');
  assert.match(guides.title, /الأدلة والمقالات/);
  assert.equal(guides.ogType, 'website');

  const article = resolveRouteSeoMeta('/guides/ai-programming-clean-code-guide');
  assert.equal(article.ogType, 'article');
  assert.equal(article.canonicalPath, '/guides/ai-programming-clean-code-guide');
  assert.match(article.title, /الأكواد البرمجية/);

  const tool = resolveRouteSeoMeta('/tools/hardware');
  assert.equal(tool.canonicalPath, '/tools/hardware');

  const admin = resolveRouteSeoMeta('/admin?tab=support');
  assert.equal(admin.robots, 'noindex, nofollow');
});

test('isSpaPrimaryClick allows normal left-click and respects modifier/middle clicks', () => {
  assert.equal(
    isSpaPrimaryClick({
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    }),
    true
  );
  assert.equal(
    isSpaPrimaryClick({
      button: 1,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    }),
    false
  );
  assert.equal(
    isSpaPrimaryClick({
      button: 0,
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    }),
    false
  );
  assert.equal(
    isSpaPrimaryClick({
      button: 0,
      metaKey: false,
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    }),
    false
  );
});
