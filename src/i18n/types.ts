/**
 * DABERHA AI – Global Multilingual Type System
 *
 * Defines the scalable ISO 639-3 language registry schema, honest support tiers,
 * automatic language detection outputs, and the strongly-typed UI translation dictionary.
 */

export type TextDirection = 'rtl' | 'ltr';

export type LanguageCategory =
  | 'international'
  | 'regional'
  | 'minority'
  | 'indigenous'
  | 'endangered'
  | 'dialect'
  | 'historical'
  | 'constructed'
  | 'sign';

/**
 * Strictly honest capability classification:
 * - full: Complete native UI dictionary (0 missing keys) + RTL/LTR + full AI support
 * - ai_partial_ui: Full/strong AI language support + proper script/RTL-LTR + explicit UI fallback notice
 * - ai_limited: Low-resource / endangered / historical / extinct language — best-effort AI with honest disclosure
 * - sign_visual: Visual/gesture sign language — text gloss & grammar support + visual gesture feasibility study
 */
export type LanguageSupportTier =
  | 'full'
  | 'ai_partial_ui'
  | 'ai_limited'
  | 'sign_visual';

export type AiLanguageMode = 'auto' | 'manual';

export interface LanguageEntry {
  /** Primary BCP-47 / internal selector code (e.g. 'ar', 'ar-IQ', 'en', 'zh-Hans', 'ckb', 'nav', 'sux', 'ase') */
  code: string;
  /** Official ISO 639-3 three-letter identifier (e.g. 'ara', 'acm', 'eng', 'cmn', 'ckb', 'nav', 'sux', 'ase') */
  iso6393: string;
  /** Optional ISO 639-1 two-letter code (e.g. 'ar', 'en', 'fr') */
  iso6391?: string;
  /** Native autonym displayed in the language's own script (e.g. 'العربية', '日本語', 'کوردیی سۆرانی') */
  nativeName: string;
  /** Standard English name */
  nameEn: string;
  /** Arabic name for Arabic-speaking administrators and users */
  nameAr: string;
  /** ISO 15924 script code (e.g. 'Arab', 'Latn', 'Cyrl', 'Hans', 'Jpan', 'Deva', 'Hebr', 'Syrc') */
  script: string;
  /** Text direction ('rtl' or 'ltr') */
  dir: TextDirection;
  /** Classification category */
  category: LanguageCategory;
  /** Geographic region or scope label */
  region: string;
  /** Strictly honest support tier */
  supportTier: LanguageSupportTier;
  /** Which full UI dictionary code is used (equals `code` or parent code for dialects, or fallback 'en'/'ar') */
  uiDictionaryCode: FullUiLanguageCode;
  /** Optional parent language code for dialects/varieties (e.g. 'ar' for 'ar-IQ') */
  parentCode?: string;
  /** Legacy dialect slug compatibility for DABERHA AI chat/profile APIs */
  legacyDialectSlug?: string;
  /** Additional search aliases (e.g. ['farsi', 'iranian', 'فارسی']) */
  aliases?: string[];
  /** Optional ISO 639-3 status type from official SIL registry */
  isoType?: 'living' | 'historical' | 'ancient' | 'extinct' | 'constructed' | 'special';
  /** Optional ISO 639-3 scope */
  isoScope?: 'individual' | 'macrolanguage' | 'special';
}

export type FullUiLanguageCode =
  | 'ar'
  | 'en'
  | 'zh-Hans'
  | 'zh-Hant'
  | 'es'
  | 'fr'
  | 'de'
  | 'ja'
  | 'ko'
  | 'hi'
  | 'ur'
  | 'tr'
  | 'fa'
  | 'ru'
  | 'pt'
  | 'it'
  | 'id'
  | 'bn'
  | 'vi'
  | 'th'
  | 'ckb'
  | 'kmr'
  | 'he'
  | 'uk'
  | 'nl'
  | 'pl'
  | 'sw'
  | 'ms'
  | 'tl'
  | 'ta';

export interface DetectedLanguageResult {
  code: string;
  iso6393: string;
  nameEn: string;
  nativeName: string;
  dir: TextDirection;
  script: string;
  confidence: number; // 0..1
  dialectHint?: string;
  isMixedLanguage: boolean;
  secondaryCodes: string[];
  isCodeOnly: boolean;
}

/**
 * Master UI Translation Dictionary.
 * Every full UI language pack MUST implement 100% of these keys (enforced by TypeScript & unit tests).
 */
export interface TranslationDictionary {
  // Brand & Core Meta
  'brand.name': string;
  'brand.slogan': string;
  'brand.heroHeadline': string;
  'brand.heroSubhead': string;
  'brand.transparencyNote': string;
  'brand.loadingWorkspace': string;
  'brand.copyright': string;

  // Navigation
  'nav.home': string;
  'nav.superAi': string;
  'nav.workspace': string;
  'nav.projectMaster': string;
  'nav.freeAi': string;
  'nav.apiCenter': string;
  'nav.smartTools': string;
  'nav.guides': string;
  'nav.pricing': string;
  'nav.giveaway': string;
  'nav.apk': string;
  'nav.apkFull': string;
  'nav.dashboard': string;
  'nav.support': string;
  'nav.admin': string;
  'nav.login': string;
  'nav.register': string;
  'nav.createFreeAccount': string;
  'nav.logout': string;
  'nav.themeSettings': string;
  'nav.soundOn': string;
  'nav.soundOff': string;
  'nav.notifications': string;
  'nav.unreadCount': string;
  'nav.markAllRead': string;
  'nav.noNotifications': string;
  'nav.openAdminSupport': string;
  'nav.openMyTickets': string;
  'nav.openMenu': string;
  'nav.closeMenu': string;
  'nav.backHome': string;

  // Global Language Selector & Multilingual Notices
  'lang.selectorTitle': string;
  'lang.selectorSubtitle': string;
  'lang.searchPlaceholder': string;
  'lang.currentLanguage': string;
  'lang.autoDetectBrowser': string;
  'lang.aiPolicyTitle': string;
  'lang.aiPolicyAuto': string;
  'lang.aiPolicyAutoDesc': string;
  'lang.aiPolicyManual': string;
  'lang.aiPolicyManualDesc': string;
  'lang.filterAll': string;
  'lang.filterFullUi': string;
  'lang.filterRegional': string;
  'lang.filterDialects': string;
  'lang.filterIndigenous': string;
  'lang.filterHistorical': string;
  'lang.filterSign': string;
  'lang.tierFull': string;
  'lang.tierAiPartial': string;
  'lang.tierAiLimited': string;
  'lang.tierSign': string;
  'lang.noResults': string;
  'lang.totalRegistryNote': string;
  'lang.partialUiBannerTitle': string;
  'lang.partialUiBannerBody': string;
  'lang.signBannerTitle': string;
  'lang.signBannerBody': string;
  'lang.signStudyButton': string;
  'lang.closeSelector': string;
  'lang.preservingChatHint': string;

  // Home Page
  'home.ctaSuperAi': string;
  'home.ctaWorkspace': string;
  'home.searchLabel': string;
  'home.searchPlaceholder': string;
  'home.catAll': string;
  'home.catChat': string;
  'home.catCreative': string;
  'home.catTechnical': string;
  'home.catEducation': string;
  'home.catBusiness': string;
  'home.mostUsedTitle': string;
  'home.allToolsTitle': string;
  'home.newToolsBadge': string;
  'home.openTool': string;
  'home.noToolsFound': string;
  'home.featuresTitle': string;
  'home.guidesTitle': string;
  'home.viewAllGuides': string;
  'home.faqTitle': string;
  'home.globalReadyTitle': string;
  'home.globalReadyDesc': string;

  // Tools Catalog Names & Short Descriptions
  'tool.chat.name': string;
  'tool.chat.desc': string;
  'tool.code.name': string;
  'tool.code.desc': string;
  'tool.hardware.name': string;
  'tool.hardware.desc': string;
  'tool.prompts.name': string;
  'tool.prompts.desc': string;
  'tool.images.name': string;
  'tool.images.desc': string;
  'tool.video.name': string;
  'tool.video.desc': string;
  'tool.education.name': string;
  'tool.education.desc': string;
  'tool.content.name': string;
  'tool.content.desc': string;
  'tool.builder.name': string;
  'tool.builder.desc': string;
  'tool.translator.name': string;
  'tool.translator.desc': string;
  'tool.writing.name': string;
  'tool.writing.desc': string;
  'tool.ideas.name': string;
  'tool.ideas.desc': string;

  // Workspace Shell
  'workspace.studiosTitle': string;
  'workspace.currentPlan': string;
  'workspace.remainingToday': string;
  'workspace.viewPlans': string;
  'workspace.toolsCrumb': string;

  // Authentication Modal & Forms
  'auth.loginTitle': string;
  'auth.registerTitle': string;
  'auth.forgotTitle': string;
  'auth.loginSubtitle': string;
  'auth.registerSubtitle': string;
  'auth.forgotSubtitle': string;
  'auth.continueGoogle': string;
  'auth.orWithEmail': string;
  'auth.fullName': string;
  'auth.fullNamePlaceholder': string;
  'auth.email': string;
  'auth.password': string;
  'auth.passwordHint': string;
  'auth.forgotPassword': string;
  'auth.submitLogin': string;
  'auth.submitRegister': string;
  'auth.submitForgot': string;
  'auth.noAccount': string;
  'auth.createNow': string;
  'auth.haveAccount': string;
  'auth.protectedNotice': string;
  'auth.retryNow': string;
  'auth.closeModal': string;
  'auth.errMissingCredentials': string;
  'auth.errMissingEmail': string;
  'auth.errTurnstileWait': string;
  'auth.errTurnstileRetry': string;
  'auth.errServerConnection': string;

  // AI Chat Interface
  'chat.newConversation': string;
  'chat.searchHistory': string;
  'chat.allChats': string;
  'chat.pinnedChats': string;
  'chat.noHistory': string;
  'chat.welcomeTitle': string;
  'chat.welcomeSubtitle': string;
  'chat.inputPlaceholder': string;
  'chat.imagePlaceholder': string;
  'chat.send': string;
  'chat.stop': string;
  'chat.modeChat': string;
  'chat.modeImage': string;
  'chat.attachFile': string;
  'chat.settings': string;
  'chat.responseLanguage': string;
  'chat.autoDetectLabel': string;
  'chat.detectedBadge': string;
  'chat.reasoningFast': string;
  'chat.reasoningBalanced': string;
  'chat.reasoningDeep': string;
  'chat.thinking': string;
  'chat.generating': string;
  'chat.copy': string;
  'chat.copied': string;
  'chat.share': string;
  'chat.regenerate': string;
  'chat.delete': string;
  'chat.rename': string;
  'chat.cancel': string;
  'chat.save': string;
  'chat.confirm': string;

  // Dashboard & Settings
  'dash.title': string;
  'dash.guestDesc': string;
  'dash.tabOverview': string;
  'dash.tabIntelligence': string;
  'dash.tabProjects': string;
  'dash.tabSettings': string;
  'dash.totalUses': string;
  'dash.usedToday': string;
  'dash.remainingToday': string;
  'dash.currentPlan': string;
  'dash.savedProjects': string;
  'dash.recentActivity': string;
  'dash.profileSettings': string;
  'dash.languagePreferences': string;
  'dash.interfaceLanguage': string;
  'dash.aiResponsePolicy': string;
  'dash.saveChanges': string;
  'dash.saving': string;
  'dash.savedSuccess': string;
  'dash.changePassword': string;
  'dash.currentPassword': string;
  'dash.newPassword': string;
  'dash.dangerZone': string;
  'dash.deleteAccount': string;

  // Pricing & Subscriptions
  'pricing.title': string;
  'pricing.subtitle': string;
  'pricing.duration1m': string;
  'pricing.duration3m': string;
  'pricing.duration6m': string;
  'pricing.duration1y': string;
  'pricing.free': string;
  'pricing.perMonth': string;
  'pricing.startFree': string;
  'pricing.subscribeNow': string;
  'pricing.currentActivePlan': string;
  'pricing.myOrders': string;
  'pricing.dailyRequests': string;
  'pricing.dailyImages': string;
  'pricing.dailyVideos': string;
  'pricing.maxProjects': string;

  // API Center & Docs
  'api.title': string;
  'api.subtitle': string;
  'api.tabOverview': string;
  'api.tabKeys': string;
  'api.tabUsage': string;
  'api.tabLimits': string;
  'api.tabHistory': string;
  'api.tabModels': string;
  'api.tabDocs': string;
  'api.tabPlan': string;
  'api.tabSecurity': string;
  'api.createKey': string;
  'api.revokeKey': string;
  'api.copyKey': string;
  'api.guestTitle': string;
  'api.guestDesc': string;

  // Support Center
  'support.title': string;
  'support.subtitle': string;
  'support.newTicket': string;
  'support.myTickets': string;
  'support.subject': string;
  'support.category': string;
  'support.message': string;
  'support.submitTicket': string;
  'support.replyPlaceholder': string;
  'support.sendReply': string;
  'support.statusNew': string;
  'support.statusInProgress': string;
  'support.statusResolved': string;
  'support.statusClosed': string;
  'support.priorityLow': string;
  'support.priorityMedium': string;
  'support.priorityHigh': string;
  'support.priorityUrgent': string;
  'support.liveConnected': string;
  'support.liveReconnecting': string;
  'support.guestDesc': string;

  // Admin Interface
  'admin.title': string;
  'admin.subtitle': string;
  'admin.refresh': string;
  'admin.tabOverview': string;
  'admin.tabUsers': string;
  'admin.tabPlans': string;
  'admin.tabTools': string;
  'admin.tabSupport': string;
  'admin.tabEngines': string;
  'admin.tabApiCenter': string;
  'admin.tabGiveaway': string;
  'admin.tabMonitoring': string;
  'admin.tabSelfImprove': string;
  'admin.tabSettings': string;
  'admin.tabLogs': string;
  'admin.accessDenied': string;

  // Footer & Legal
  'footer.coreTools': string;
  'footer.studiosKnowledge': string;
  'footer.platformLegal': string;
  'footer.about': string;
  'footer.privacy': string;
  'footer.terms': string;
  'footer.contact': string;
  'footer.helpCenter': string;
  'footer.sitemap': string;

  // Common System & Error Messages
  'common.loading': string;
  'common.errorGeneric': string;
  'common.networkError': string;
  'common.unauthorized': string;
  'common.forbidden': string;
  'common.rateLimited': string;
  'common.close': string;
  'common.retry': string;
  'common.search': string;
  'common.all': string;
  'common.active': string;
  'common.inactive': string;
  'common.offlineBanner': string;
}

export type TranslationKey = keyof TranslationDictionary;
