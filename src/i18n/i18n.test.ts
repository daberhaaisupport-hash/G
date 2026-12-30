import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMultilingualAiPolicy } from './aiLanguagePolicy';
import { TRANSLATION_DICTIONARIES, translateKey } from './dictionaries';
import { detectBrowserPreferredLanguageCode, detectLanguageFromText } from './languageDetector';
import {
  CURATED_LANGUAGES,
  FULL_UI_LANGUAGE_CODES,
  getCuratedLanguageByCode,
  inferDirectionFromIso,
} from './languageRegistry';
import type { FullUiLanguageCode, TranslationKey } from './types';
import {
  getSignLanguageFeasibilityStudy,
  getWorldwideLanguageStats,
  lookupWorldwideLanguage,
  searchWorldwideLanguages,
} from '../server/languageCatalogService';

test('All 30 UI translation dictionaries implement 100% of required keys with zero empty strings', () => {
  const referenceKeys = Object.keys(TRANSLATION_DICTIONARIES.en) as TranslationKey[];
  assert.ok(referenceKeys.length >= 160, `Expected >= 160 translation keys, got ${referenceKeys.length}`);

  for (const code of FULL_UI_LANGUAGE_CODES) {
    const dict = TRANSLATION_DICTIONARIES[code as FullUiLanguageCode];
    assert.ok(dict, `Missing dictionary for ${code}`);
    const missing = referenceKeys.filter((k) => !(k in dict));
    assert.equal(missing.length, 0, `Dictionary "${code}" missing keys: ${missing.join(', ')}`);

    const empty = referenceKeys.filter((k) => typeof dict[k] !== 'string' || dict[k].trim().length === 0);
    assert.equal(empty.length, 0, `Dictionary "${code}" has empty keys: ${empty.join(', ')}`);

    // Brand name preserved (DABERHA AI or localized Arabic دبّرها AI)
    assert.ok(
      dict['brand.name'].includes('DABERHA AI') || dict['brand.name'].includes('دبّرها AI'),
      `Dictionary "${code}" must preserve DABERHA AI brand`
    );
  }
});

test('translateKey interpolates variables accurately without leaking placeholders', () => {
  const renderedEn = translateKey('en', 'lang.totalRegistryNote', { total: '7,878', full: 30 });
  assert.ok(renderedEn.includes('7,878'));
  assert.ok(renderedEn.includes('30'));
  assert.ok(!renderedEn.includes('{total}'));
  assert.ok(!renderedEn.includes('{full}'));

  const renderedAr = translateKey('ar', 'lang.partialUiBannerBody', {
    language: 'Sumerian',
    iso: 'sux',
    dir: 'LTR',
    fallback: 'English',
  });
  assert.ok(renderedAr.includes('Sumerian'));
  assert.ok(renderedAr.includes('English'));
});

test('Automatic language detector identifies scripts, languages, dialects, mixed text, and code-only messages', () => {
  // Arabic dialects & MSA
  assert.equal(detectLanguageFromText('شلونك حبيبي شكو ماكو اليوم بالجامعة؟').code, 'ar-IQ');
  assert.equal(detectLanguageFromText('إزيك يا باشا عامل إيه النهاردة؟').code, 'ar-EG');
  assert.equal(detectLanguageFromText('مرحباً، أريد شرحاً مفصلاً عن الفيزياء الكمية.').code, 'ar');

  // RTL scripts
  assert.equal(detectLanguageFromText('سڵاو هاوڕێ، چۆنیت؟ دەمەوێت پرسیارێک بکەم').code, 'ckb');
  assert.equal(detectLanguageFromText('سلام دوست عزیز، چطور می‌توانم این پروژه را شروع کنم؟').code, 'fa');
  assert.equal(detectLanguageFromText('السلام علیکم، آپ کیسے ہیں؟ مجھے مدد چاہیے۔').code, 'ur');
  assert.equal(detectLanguageFromText('שלום, אני צריך עזרה בכתיבת קוד TypeScript').code, 'he');

  // Major world scripts
  assert.equal(detectLanguageFromText('こんにちは、Reactのフックについて教えてください。').code, 'ja');
  assert.equal(detectLanguageFromText('안녕하세요, 오늘 프로젝트 계획을 세워주세요.').code, 'ko');
  assert.equal(detectLanguageFromText('你好，请帮我解释一下人工智能的工作原理。').code, 'zh-Hans');
  assert.equal(detectLanguageFromText('नमस्ते, कृपया मुझे पायथन प्रोग्रामिंग सिखाएं।').code, 'hi');
  assert.equal(detectLanguageFromText('สวัสดีครับ ช่วยอธิบายเรื่องปัญญาประดิษฐ์หน่อยครับ').code, 'th');
  assert.equal(detectLanguageFromText('Привет, помоги мне написать API на Node.js').code, 'ru');
  assert.equal(detectLanguageFromText('Привіт, допоможи мені налаштувати проєкт на React').code, 'uk');
  assert.equal(detectLanguageFromText('வணக்கம், செயற்கை நுண்ணறிவு பற்றி விளக்கவும்.').code, 'ta');

  // Latin-script languages
  assert.equal(detectLanguageFromText('Hola, necesito ayuda para construir una aplicación web moderna.').code, 'es');
  assert.equal(detectLanguageFromText('Bonjour, pouvez-vous expliquer comment fonctionne cette architecture ?').code, 'fr');
  assert.equal(detectLanguageFromText('Hallo, kannst du mir bitte beim Programmieren helfen?').code, 'de');
  assert.equal(detectLanguageFromText('Merhaba, bana yapay zeka hakkında detaylı bilgi verir misin?').code, 'tr');
  assert.equal(detectLanguageFromText('Xin chào, bạn có thể giúp tôi viết tài liệu kỹ thuật không?').code, 'vi');
  assert.equal(detectLanguageFromText('Hello, please help me debug this React component.').code, 'en');

  // Mixed-language detection (Arabic + English)
  const mixed = detectLanguageFromText('مرحباً أريد شرح React hooks واستخدام useEffect في مشروع TypeScript');
  assert.equal(mixed.isMixedLanguage, true);

  // Code-only fallback uses uiLanguage
  const codeOnly = detectLanguageFromText('```ts\nconst x = 42;\nconsole.log(x);\n```', 'fr');
  assert.equal(codeOnly.isCodeOnly, true);
  assert.equal(codeOnly.code, 'fr');
});

test('Browser language matcher maps BCP-47 tags cleanly', () => {
  assert.equal(detectBrowserPreferredLanguageCode(['ar-IQ', 'en-US']), 'ar-IQ');
  assert.equal(detectBrowserPreferredLanguageCode(['ja-JP']), 'ja');
  assert.equal(detectBrowserPreferredLanguageCode(['zh-TW']), 'zh-Hant');
  assert.equal(detectBrowserPreferredLanguageCode(['es-MX']), 'es-MX');
  assert.equal(detectBrowserPreferredLanguageCode(['es-ES']), 'es');
});

test('Unified AI multilingual policy enforces auto-detect, manual override, technical preservation, and non-switching honesty', () => {
  // Auto-detect Spanish
  const autoEs = resolveMultilingualAiPolicy({
    message: 'Hola, explica qué es TypeScript con un ejemplo.',
    responseLanguageMode: 'auto',
    uiLanguageCode: 'ar',
  });
  assert.equal(autoEs.effectiveMode, 'auto');
  assert.equal(autoEs.resolvedLanguage.code, 'es');
  assert.ok(autoEs.systemPolicyPrompt.includes('AUTOMATIC LANGUAGE POLICY'));
  assert.ok(autoEs.systemPolicyPrompt.includes('HONESTY & NON-SWITCHING RULE'));
  assert.ok(autoEs.systemPolicyPrompt.includes('TECHNICAL PRESERVATION'));

  // Manual override to Japanese even when message is English
  const manualJa = resolveMultilingualAiPolicy({
    message: 'Explain quantum computing',
    responseLanguageMode: 'manual',
    targetLanguageCode: 'ja',
    uiLanguageCode: 'en',
  });
  assert.equal(manualJa.effectiveMode, 'manual');
  assert.equal(manualJa.resolvedLanguage.code, 'ja');
  assert.ok(manualJa.systemPolicyPrompt.includes('REQUIRED RESPONSE LANGUAGE'));

  // Sign language policy includes transparent gloss guidance
  const signPolicy = resolveMultilingualAiPolicy({
    message: 'How do I sign hello?',
    responseLanguageMode: 'manual',
    targetLanguageCode: 'ase',
    uiLanguageCode: 'en',
  });
  assert.equal(signPolicy.resolvedLanguage.supportTier, 'sign_visual');
  assert.ok(signPolicy.systemPolicyPrompt.includes('SIGN LANGUAGE POLICY'));
});

test('Official ISO 639-3 Worldwide Language Catalog exposes 7,867+ entries, RTL/LTR accuracy, search, and Sign Study', () => {
  const stats = getWorldwideLanguageStats();
  assert.ok(stats.officialIso6393Count >= 7800, `Expected >= 7800 ISO 639-3 entries, got ${stats.officialIso6393Count}`);
  assert.ok(stats.totalCatalogEntries >= stats.officialIso6393Count);
  assert.equal(stats.fullUiLanguagesCount, 30);
  assert.ok(stats.byCategory.sign >= 100, `Expected >= 100 sign languages, got ${stats.byCategory.sign}`);
  assert.ok(stats.byCategory.historical >= 300, `Expected >= 300 historical/ancient languages, got ${stats.byCategory.historical}`);
  assert.ok(stats.byDirection.rtl >= 25, `Expected >= 25 RTL entries, got ${stats.byDirection.rtl}`);

  // RTL direction checks
  assert.equal(inferDirectionFromIso('ara'), 'rtl');
  assert.equal(inferDirectionFromIso('fas'), 'rtl');
  assert.equal(inferDirectionFromIso('urd'), 'rtl');
  assert.equal(inferDirectionFromIso('heb'), 'rtl');
  assert.equal(inferDirectionFromIso('ckb'), 'rtl');
  assert.equal(inferDirectionFromIso('syr'), 'rtl');
  assert.equal(inferDirectionFromIso('eng'), 'ltr');
  assert.equal(inferDirectionFromIso('jpn'), 'ltr');

  // Search works across native names, English, Arabic, ISO 639-3 codes, indigenous, historical, and sign languages
  const kurdish = searchWorldwideLanguages({ q: 'kurdish', limit: 20 });
  assert.ok(kurdish.items.some((x) => x.iso6393 === 'ckb'));

  const sumerian = searchWorldwideLanguages({ q: 'sumerian', filter: 'historical', limit: 10 });
  assert.ok(sumerian.items.some((x) => x.iso6393 === 'sux'));

  const navajo = searchWorldwideLanguages({ q: 'navajo', limit: 10 });
  assert.ok(navajo.items.some((x) => x.iso6393 === 'nav'));

  const asl = lookupWorldwideLanguage('ase');
  assert.ok(asl && asl.category === 'sign');

  // Sign language feasibility study
  const study = getSignLanguageFeasibilityStudy();
  assert.ok(study.catalogedSignLanguagesCount >= 100);
  assert.ok(study.currentCapabilities.length >= 4);
  assert.ok(study.technicalArchitecture.length >= 3);
  assert.ok(study.keyChallenges.length >= 3);

  // Curated registry integrity
  assert.ok(CURATED_LANGUAGES.length >= 70);
  assert.ok(getCuratedLanguageByCode('ar-IQ')?.dir === 'rtl');
});
