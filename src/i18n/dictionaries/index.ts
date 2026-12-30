import type { FullUiLanguageCode, TranslationDictionary, TranslationKey } from '../types.ts';
import { arDictionary } from './ar.ts';
import { enDictionary } from './en.ts';
import {
  deDictionary,
  esDictionary,
  frDictionary,
  itDictionary,
  ptDictionary,
} from './packsWesternEurope.ts';
import {
  nlDictionary,
  plDictionary,
  ruDictionary,
  trDictionary,
  ukDictionary,
} from './packsEasternEuropeTurkish.ts';
import {
  bnDictionary,
  ckbDictionary,
  faDictionary,
  heDictionary,
  hiDictionary,
  kmrDictionary,
  taDictionary,
  urDictionary,
} from './packsMiddleEastSouthAsia.ts';
import {
  idDictionary,
  jaDictionary,
  koDictionary,
  msDictionary,
  swDictionary,
  thDictionary,
  tlDictionary,
  viDictionary,
  zhHansDictionary,
  zhHantDictionary,
} from './packsEastSoutheastAsiaAfrica.ts';

export const TRANSLATION_DICTIONARIES: Record<FullUiLanguageCode, TranslationDictionary> = {
  ar: arDictionary,
  en: enDictionary,
  'zh-Hans': zhHansDictionary,
  'zh-Hant': zhHantDictionary,
  es: esDictionary,
  fr: frDictionary,
  de: deDictionary,
  ja: jaDictionary,
  ko: koDictionary,
  hi: hiDictionary,
  ur: urDictionary,
  tr: trDictionary,
  fa: faDictionary,
  ru: ruDictionary,
  pt: ptDictionary,
  it: itDictionary,
  id: idDictionary,
  bn: bnDictionary,
  vi: viDictionary,
  th: thDictionary,
  ckb: ckbDictionary,
  kmr: kmrDictionary,
  he: heDictionary,
  uk: ukDictionary,
  nl: nlDictionary,
  pl: plDictionary,
  sw: swDictionary,
  ms: msDictionary,
  tl: tlDictionary,
  ta: taDictionary,
};

export function translateKey(
  dictionaryCode: FullUiLanguageCode,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = TRANSLATION_DICTIONARIES[dictionaryCode] || enDictionary;
  let value = dict[key] ?? enDictionary[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      value = value.split(`{${k}}`).join(String(v));
    }
  }
  return value;
}

const TOOL_SLUG_TO_KEYS: Record<string, { name: TranslationKey; desc: TranslationKey }> = {
  chat: { name: 'tool.chat.name', desc: 'tool.chat.desc' },
  code: { name: 'tool.code.name', desc: 'tool.code.desc' },
  hardware: { name: 'tool.hardware.name', desc: 'tool.hardware.desc' },
  prompts: { name: 'tool.prompts.name', desc: 'tool.prompts.desc' },
  images: { name: 'tool.images.name', desc: 'tool.images.desc' },
  video: { name: 'tool.video.name', desc: 'tool.video.desc' },
  education: { name: 'tool.education.name', desc: 'tool.education.desc' },
  content: { name: 'tool.content.name', desc: 'tool.content.desc' },
  builder: { name: 'tool.builder.name', desc: 'tool.builder.desc' },
  translator: { name: 'tool.translator.name', desc: 'tool.translator.desc' },
  writing: { name: 'tool.writing.name', desc: 'tool.writing.desc' },
  ideas: { name: 'tool.ideas.name', desc: 'tool.ideas.desc' },
};

export function getLocalizedToolName(
  slug: string,
  t: (key: TranslationKey) => string,
  fallbackName: string
): string {
  const mapped = TOOL_SLUG_TO_KEYS[slug];
  return mapped ? t(mapped.name) : fallbackName;
}

export function getLocalizedToolDesc(
  slug: string,
  t: (key: TranslationKey) => string,
  fallbackDesc: string
): string {
  const mapped = TOOL_SLUG_TO_KEYS[slug];
  return mapped ? t(mapped.desc) : fallbackDesc;
}
