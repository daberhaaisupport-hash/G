/**
 * DABERHA AI – Unified Multilingual AI Response Policy Engine
 *
 * Ensures EVERY AI model across the platform follows the exact same language-response policy:
 * 1. Auto-detects user message language by default and responds in that exact language/dialect.
 * 2. Respects manual language overrides (including any ISO 639-3 living, regional, minority,
 *    indigenous, or classical language).
 * 3. Handles mixed-language messages naturally without awkward switching.
 * 4. Preserves code blocks, URLs, CLI commands, API parameters, and technical identifiers verbatim.
 * 5. Never silently switches languages when a rare/endangered/extinct language lacks sufficient support —
 *    transparently informs the user instead.
 * 6. Preserves DABERHA AI identity rules without exposing external AI provider names to regular users.
 */

import {
  DABERHA_IDENTITY_SYSTEM_RULE_AR,
  DABERHA_IDENTITY_SYSTEM_RULE_EN,
} from '../utils/brandIdentity.ts';
import { detectLanguageFromText } from './languageDetector.ts';
import { getCuratedLanguageByCode } from './languageRegistry.ts';
import type { AiLanguageMode, DetectedLanguageResult, LanguageEntry } from './types.ts';

export interface MultilingualPolicyInput {
  message: string;
  history?: Array<{ role: string; content: string }>;
  /** 'auto' matches the user's message language; 'manual' forces targetLanguageCode */
  responseLanguageMode?: AiLanguageMode;
  /** BCP-47 or ISO 639-3 code selected by the user (e.g. 'ar-IQ', 'en', 'ja', 'ckb', 'sux') */
  targetLanguageCode?: string | null;
  /** Legacy dialect field compatibility ('iraqi' | 'msa' | 'gulf' | 'egyptian' | 'levantine' | 'english' | 'auto') */
  legacyDialect?: string | null;
  /** User's current UI language as fallback when message is code-only or numbers-only */
  uiLanguageCode?: string | null;
  /** Optional custom metadata for non-curated ISO 639-3 entries */
  customLanguageMeta?: {
    code: string;
    iso6393: string;
    nameEn: string;
    nativeName: string;
    supportTier?: string;
  } | null;
}

export interface MultilingualPolicyResult {
  effectiveMode: AiLanguageMode;
  detected: DetectedLanguageResult;
  resolvedLanguage: {
    code: string;
    iso6393: string;
    nameEn: string;
    nativeName: string;
    dir: 'rtl' | 'ltr';
    dialectHint?: string;
    supportTier: string;
  };
  systemPolicyPrompt: string;
}

function getArabicDialectDirective(codeOrSlug?: string): string {
  switch ((codeOrSlug || '').toLowerCase()) {
    case 'ar-iq':
    case 'iraqi':
      return 'Use polite, clear, natural Iraqi Arabic (اللهجة العراقية المهذبة والواضحة) for conversational parts, while keeping scientific and technical terminology accurate.';
    case 'ar-eg':
    case 'egyptian':
      return 'Use warm, practical, natural Egyptian Arabic (اللهجة المصرية السلسة) while keeping technical terminology precise.';
    case 'ar-ae':
    case 'gulf':
      return 'Use polite, natural Gulf Arabic (اللهجة الخليجية المهذبة) with high technical accuracy.';
    case 'ar-sy':
    case 'levantine':
      return 'Use polite, clear Levantine Arabic (اللهجة الشامية السلسة) with high technical accuracy.';
    case 'ar-ma':
    case 'maghrebi':
      return 'Use clear, natural Maghrebi/Moroccan Arabic (الدارجة المغاربية الواضحة) with accurate technical terms.';
    default:
      return 'Use clear, well-structured Modern Standard Arabic (العربية الفصحى الواضحة والدقيقة).';
  }
}

export function resolveMultilingualAiPolicy(input: MultilingualPolicyInput): MultilingualPolicyResult {
  const fallbackUi = input.uiLanguageCode || 'ar';
  const detected = detectLanguageFromText(input.message, fallbackUi);

  // If the current message is code-only / numbers-only, inspect last user turn in history
  let effectiveDetected = detected;
  if (detected.isCodeOnly && input.history && input.history.length > 0) {
    for (let i = input.history.length - 1; i >= 0; i -= 1) {
      if (input.history[i].role === 'user') {
        const histDetected = detectLanguageFromText(input.history[i].content, fallbackUi);
        if (!histDetected.isCodeOnly) {
          effectiveDetected = histDetected;
          break;
        }
      }
    }
  }

  // Determine whether mode is 'auto' or 'manual'
  // Legacy callers passing 'auto' or omitting responseLanguageMode default to AUTO language matching!
  let effectiveMode: AiLanguageMode = input.responseLanguageMode || 'auto';
  if (input.legacyDialect === 'auto') {
    effectiveMode = 'auto';
  }

  let targetEntry: LanguageEntry | null = null;
  if (effectiveMode === 'manual') {
    targetEntry =
      getCuratedLanguageByCode(input.targetLanguageCode) ||
      getCuratedLanguageByCode(input.legacyDialect) ||
      null;
  }

  // Resolve final language metadata
  const resolved =
    effectiveMode === 'manual' && input.customLanguageMeta
      ? {
          code: input.customLanguageMeta.code,
          iso6393: input.customLanguageMeta.iso6393,
          nameEn: input.customLanguageMeta.nameEn,
          nativeName: input.customLanguageMeta.nativeName,
          dir: (targetEntry?.dir || 'ltr') as 'rtl' | 'ltr',
          dialectHint: targetEntry?.legacyDialectSlug,
          supportTier: input.customLanguageMeta.supportTier || 'ai_limited',
        }
      : effectiveMode === 'manual' && targetEntry
        ? {
            code: targetEntry.code,
            iso6393: targetEntry.iso6393,
            nameEn: targetEntry.nameEn,
            nativeName: targetEntry.nativeName,
            dir: targetEntry.dir,
            dialectHint: targetEntry.legacyDialectSlug,
            supportTier: targetEntry.supportTier,
          }
        : {
            code: effectiveDetected.code,
            iso6393: effectiveDetected.iso6393,
            nameEn: effectiveDetected.nameEn,
            nativeName: effectiveDetected.nativeName,
            dir: effectiveDetected.dir,
            dialectHint: effectiveDetected.dialectHint || (input.legacyDialect && effectiveDetected.code === 'ar' ? input.legacyDialect : undefined),
            supportTier: getCuratedLanguageByCode(effectiveDetected.code)?.supportTier || 'ai_partial_ui',
          };

  const isArabicOutput = resolved.code === 'ar' || resolved.code.startsWith('ar-');
  const identityRule = isArabicOutput
    ? DABERHA_IDENTITY_SYSTEM_RULE_AR
    : DABERHA_IDENTITY_SYSTEM_RULE_EN;

  const languageDirectiveLines: string[] = [
    `You are the DABERHA AI global multilingual assistant.${identityRule}`,
  ];

  if (effectiveMode === 'manual') {
    languageDirectiveLines.push(
      `REQUIRED RESPONSE LANGUAGE (User Manual Override): Respond in ${resolved.nameEn} (${resolved.nativeName}, ISO 639-3: ${resolved.iso6393}).`
    );
    if (isArabicOutput) {
      languageDirectiveLines.push(getArabicDialectDirective(resolved.code || resolved.dialectHint));
    }
  } else {
    languageDirectiveLines.push(
      `AUTOMATIC LANGUAGE POLICY: Always respond in the exact same language and dialect as the user's latest message (detected: ${resolved.nameEn} / ${resolved.nativeName}, ISO 639-3: ${resolved.iso6393}). If the user explicitly asks to translate or reply in a different language, follow their explicit request.`
    );
    if (isArabicOutput) {
      // If user wrote in Arabic, honor detected dialect or user's preferred Arabic dialect naturally
      const dialectPref =
        effectiveDetected.dialectHint && effectiveDetected.dialectHint !== 'msa'
          ? effectiveDetected.code
          : input.legacyDialect && input.legacyDialect !== 'english' && input.legacyDialect !== 'auto'
            ? input.legacyDialect
            : 'msa';
      languageDirectiveLines.push(getArabicDialectDirective(dialectPref));
    }
  }

  if (effectiveDetected.isMixedLanguage) {
    languageDirectiveLines.push(
      'MIXED-LANGUAGE HANDLING: The user combined multiple languages. Understand every language in the message seamlessly and respond primarily in the dominant language of their question while keeping quoted terms accurate.'
    );
  }

  if (resolved.supportTier === 'sign_visual') {
    languageDirectiveLines.push(
      `SIGN LANGUAGE POLICY: The user selected ${resolved.nameEn} (${resolved.iso6393}). Clearly explain that live video/gesture signing is not available in text-only chat, and help by providing clear written sign gloss notation, grammar explanations, and accessible plain text.`
    );
  }

  languageDirectiveLines.push(
    'TECHNICAL PRESERVATION: Never translate code blocks, programming identifiers, CLI commands, URLs, JSON keys, HTTP methods, API endpoint paths, or model identifiers. Keep Markdown formatting clean and well-structured.',
    'HONESTY & NON-SWITCHING RULE: Never silently switch to another language without telling the user. If the user writes in or requests a rare, endangered, or ancient language in which you lack sufficient reliable knowledge, honestly state your limitation in a brief transparent note before offering assistance in a closely related language.'
  );

  return {
    effectiveMode,
    detected: effectiveDetected,
    resolvedLanguage: resolved,
    systemPolicyPrompt: languageDirectiveLines.join('\n'),
  };
}
