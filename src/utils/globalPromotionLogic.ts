/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — Pure Domain Logic & Seed Catalogs
 *
 * Strictly decoupled from Express / PostgreSQL / Node-only modules so it runs identically
 * in browser UI, server services, and node:test unit tests.
 *
 * Principles:
 * - Zero fabricated metrics, traffic, earnings, or fake connected accounts.
 * - Strict platform policy compliance (auto-publishing strictly blocked on prohibited communities).
 * - Strict URL / SSRF sanitization.
 */

export type PromotionPlatformCategory =
  | 'social_media'
  | 'communities_forums'
  | 'video_sharing'
  | 'image_design'
  | 'ai_communities'
  | 'product_launch'
  | 'articles_blogs'
  | 'qa_sites'
  | 'developer_communities'
  | 'directories_discovery'
  | 'global_tech'
  | 'newsletters'
  | 'promo_portals';

export type PlatformPublishMode =
  | 'direct_api'
  | 'oauth_approval_required'
  | 'manual_handoff';

export type OfficialApiConnectorType =
  | 'telegram_bot'
  | 'discord_webhook'
  | 'mastodon_api'
  | 'devto_api'
  | 'hashnode_graphql'
  | 'bluesky_atproto'
  | 'oauth_external'
  | 'none';

export type CommunityPromotionPolicy = 'allowed' | 'restricted' | 'prohibited';

export type CommunityActivityLevel = 'very_high' | 'high' | 'moderate';

export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed';

export type PromotionPostStatus =
  | 'draft'
  | 'scheduled'
  | 'published'
  | 'manual_ready'
  | 'failed'
  | 'blocked_policy';

export interface PlatformCategoryMeta {
  id: PromotionPlatformCategory;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
}

export const PROMOTION_PLATFORM_CATEGORIES: PlatformCategoryMeta[] = [
  {
    id: 'social_media',
    labelAr: 'مواقع التواصل الاجتماعي',
    labelEn: 'Social Media',
    descriptionAr: 'شبكات الانتشار الاجتماعي اليومي والتفاعل السريع مع المستخدمين حول العالم.',
  },
  {
    id: 'communities_forums',
    labelAr: 'المنتديات والمجتمعات',
    labelEn: 'Communities & Forums',
    descriptionAr: 'مجتمعات النقاش المباشر والقنوات التفاعلية المتخصصة.',
  },
  {
    id: 'video_sharing',
    labelAr: 'مواقع مشاركة الفيديو',
    labelEn: 'Video Sharing',
    descriptionAr: 'منصات الفيديوهات القصيرة والشروحات المرئية عالية التفاعل.',
  },
  {
    id: 'image_design',
    labelAr: 'مواقع مشاركة الصور والتصميم',
    labelEn: 'Image & Design',
    descriptionAr: 'منصات العرض البصري والهوية والتصاميم الترويجية.',
  },
  {
    id: 'ai_communities',
    labelAr: 'مجتمعات الذكاء الاصطناعي',
    labelEn: 'AI Communities',
    descriptionAr: 'أدلة ومنصات متخصصة بجمهور أدوات الذكاء الاصطناعي حول العالم.',
  },
  {
    id: 'product_launch',
    labelAr: 'مواقع إطلاق المنتجات',
    labelEn: 'Product Launch Sites',
    descriptionAr: 'منصات إطلاق التطبيقات والمنتجات الرقمية لجلب مستخدمين أوائل.',
  },
  {
    id: 'articles_blogs',
    labelAr: 'منصات المقالات والمدونات',
    labelEn: 'Articles & Blogs',
    descriptionAr: 'منصات المحتوى التعليمي والمقالات التقنية الصديقة لمحركات البحث.',
  },
  {
    id: 'qa_sites',
    labelAr: 'مواقع الأسئلة والأجوبة',
    labelEn: 'Q&A Sites',
    descriptionAr: 'تقديم إجابات مفيدة حقيقية وإحالات طبيعية متوافقة مع السياسات.',
  },
  {
    id: 'developer_communities',
    labelAr: 'مجتمعات المطورين',
    labelEn: 'Developer Communities',
    descriptionAr: 'مجتمعات المبرمجين وبناة المشاريع التقنية ومشاريع الويب وAndroid.',
  },
  {
    id: 'directories_discovery',
    labelAr: 'مواقع الأدلة والاكتشاف',
    labelEn: 'Directories & Discovery',
    descriptionAr: 'أدلة مقارنة واكتشاف البرمجيات والتطبيقات ذات الزيارات العضوية الدائمة.',
  },
  {
    id: 'global_tech',
    labelAr: 'المجتمعات التقنية العالمية',
    labelEn: 'Global Tech Communities',
    descriptionAr: 'تجمعات المؤسسين ورواد التقنية العالمية.',
  },
  {
    id: 'newsletters',
    labelAr: 'النشرات البريدية المسموح بها',
    labelEn: 'Allowed Newsletters',
    descriptionAr: 'شبكات ومنصات النشرات البريدية القانونية القائمة على الاشتراك الطوعي.',
  },
  {
    id: 'promo_portals',
    labelAr: 'مواقع الترويج المجاني والمدفوع',
    labelEn: 'Free & Paid Promotion Sites',
    descriptionAr: 'بوابات الترويج العضوي أو الحملات الممولة الرسمية وفق سياسات المنصات.',
  },
];

export interface PromotionPlatform {
  slug: string;
  name: string;
  category: PromotionPlatformCategory;
  websiteUrl: string;
  submitOrShareUrl: string;
  publishMode: PlatformPublishMode;
  officialApiType: OfficialApiConnectorType;
  supportsDirectApi: boolean;
  requiresAppReview: boolean;
  recommendedContentTypes: string[];
  characterLimit: number;
  policyNotesAr: string;
  policyNotesEn: string;
  globalReach: 'global' | 'mena_global' | 'tech_niche';
  credentialFields: Array<{
    key: string;
    labelAr: string;
    labelEn: string;
    placeholder: string;
    secret: boolean;
    required: boolean;
  }>;
  isSeeded: boolean;
  addedAt: string;
}

export interface ConnectedAccountPublic {
  platformSlug: string;
  platformName: string;
  officialApiType: OfficialApiConnectorType;
  status: 'connected' | 'error' | 'disconnected';
  accountLabel: string;
  maskedSecretHint: string;
  targetChannelOrHandle: string;
  lastVerifiedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface PromotionCommunity {
  id: string;
  name: string;
  platformSlug: string;
  url: string;
  topic: string;
  memberCount: number | null;
  memberCountNote: string;
  activityLevel: CommunityActivityLevel;
  promotionPolicy: CommunityPromotionPolicy;
  postingRulesAr: string;
  postingRulesEn: string;
  recommendedMethodAr: string;
  recommendedMethodEn: string;
  discoveredAt: string;
  isSeeded: boolean;
}

export interface PromotionCampaign {
  id: string;
  name: string;
  slug: string;
  templateType:
    | 'platform_intro'
    | 'visual_identity'
    | 'android_app'
    | 'free_ai_tools'
    | 'user_acquisition'
    | 'educational_content'
    | 'custom';
  objective: string;
  status: CampaignStatus;
  startDate: string;
  endDate: string;
  targetPlatforms: string[];
  targetCountries: string[];
  targetLanguages: string[];
  landingPath: string;
  utmCampaign: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface VideoStoryboardSpec {
  hookAr: string;
  durationSec: number;
  aspectRatio: '9:16' | '16:9' | '1:1';
  scenes: Array<{
    secondRange: string;
    visualDirection: string;
    voiceoverText: string;
    onScreenCaption: string;
  }>;
  callToAction: string;
}

export interface PromotionPost {
  id: string;
  campaignId: string | null;
  platformSlug: string;
  communityId: string | null;
  language: string;
  targetCountry: string;
  title: string;
  body: string;
  hashtags: string[];
  utmUrl: string;
  manualPublishUrl: string;
  imageDataUrl: string | null;
  imagePrompt: string | null;
  videoSpec: VideoStoryboardSpec | null;
  contentHash: string;
  status: PromotionPostStatus;
  scheduledAt: string | null;
  publishedAt: string | null;
  externalPostUrl: string | null;
  publishMethodUsed: 'direct_api' | 'manual_handoff' | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PromotionTrafficEvent {
  id: string;
  timestamp: string;
  visitorHash: string;
  sessionId: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
  landingPath: string;
  countryCode: string;
  countrySource: 'edge_header' | 'accept_language' | 'unknown';
  deviceType: 'mobile' | 'desktop' | 'tablet' | 'tv' | 'unknown';
  referrerHost: string;
  durationSec: number;
  engaged: boolean;
  convertedSignup: boolean;
}

export interface RealTrafficAnalyticsSummary {
  totalVisits: number;
  uniqueVisitors: number;
  totalConversions: number;
  conversionRatePercent: number;
  avgSessionDurationSec: number;
  engagementRatePercent: number;
  returnRatePercent: number;
  bySource: Array<{ source: string; visits: number; conversions: number; avgDurationSec: number }>;
  byCampaign: Array<{ campaign: string; visits: number; conversions: number }>;
  byCountry: Array<{ country: string; visits: number; sharePercent: number }>;
  byDevice: Array<{ device: string; visits: number; sharePercent: number }>;
  topPages: Array<{ path: string; visits: number }>;
  dailySeries: Array<{ date: string; visits: number; conversions: number }>;
  isRealDataOnly: true;
  lastEventAt: string | null;
}

export interface AdsterraOfficialStatsRow {
  dimension: string;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenueUsd: number;
}

export interface AdsterraRevenueSnapshot {
  apiConnected: boolean;
  apiKeyHint: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  dataMode: 'official_api_actual' | 'not_connected_no_revenue_claimed';
  totals: {
    revenueUsd: number | null;
    impressions: number | null;
    clicks: number | null;
    ctrPercent: number | null;
    rpmUsd: number | null;
  };
  byCountry: AdsterraOfficialStatsRow[];
  byPlacement: AdsterraOfficialStatsRow[];
  byDate: AdsterraOfficialStatsRow[];
  complianceNoticeAr: string;
}

export interface PromotionAuditLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'direct_publish_success'
    | 'direct_publish_failed'
    | 'manual_handoff_ready'
    | 'policy_blocked'
    | 'duplicate_blocked'
    | 'rate_limit_blocked'
    | 'account_connected'
    | 'account_verified'
    | 'account_disconnected'
    | 'adsterra_synced'
    | 'report_generated';
  platformSlug: string;
  postId: string | null;
  actorEmail: string;
  detail: string;
}

export interface PromotionEngineSettings {
  baseSiteUrl: string;
  schedulerEnabled: boolean;
  globalDailyPostLimit: number;
  perPlatformDailyPostLimit: number;
  duplicateCooldownHours: number;
  strictCommunityPolicyEnforcement: boolean;
  autoFallbackToManualHandoff: boolean;
  defaultLanguage: string;
  updatedAt: string;
}

export interface SavedPromotionAiReport {
  id: string;
  period: 'daily' | 'weekly' | 'ad_hoc';
  title: string;
  summary: string;
  recommendations: string[];
  underperformingNotes: string[];
  suggestedCampaigns: string[];
  bestPostingTimes: string[];
  engineUsed: string;
  createdAt: string;
}

export const GLOBAL_PROMOTION_REPORT_FILENAME = 'DABERHA_GLOBAL_PROMOTION_REPORT.txt';

export const DEFAULT_PROMOTION_SETTINGS: PromotionEngineSettings = {
  baseSiteUrl: 'https://daberha.ai',
  schedulerEnabled: true,
  globalDailyPostLimit: 20,
  perPlatformDailyPostLimit: 3,
  duplicateCooldownHours: 72,
  strictCommunityPolicyEnforcement: true,
  autoFallbackToManualHandoff: true,
  defaultLanguage: 'ar',
  updatedAt: new Date(0).toISOString(),
};

const SEED_TIMESTAMP = '2026-12-21T00:00:00.000Z';

export const SEED_PROMOTION_PLATFORMS: PromotionPlatform[] = [
  // 1. Direct API Supported Platforms (Official documented APIs — live verify & publish when admin provides real credentials)
  {
    slug: 'telegram',
    name: 'Telegram',
    category: 'communities_forums',
    websiteUrl: 'https://telegram.org',
    submitOrShareUrl: 'https://t.me/share/url',
    publishMode: 'direct_api',
    officialApiType: 'telegram_bot',
    supportsDirectApi: true,
    requiresAppReview: false,
    recommendedContentTypes: ['short_post', 'image', 'announcement', 'apk_release'],
    characterLimit: 4096,
    policyNotesAr: 'يدعم النشر المباشر الرسمي عبر Telegram Bot API لقناتك أو مجموعتك المصرح بها فقط.',
    policyNotesEn: 'Supports official direct publishing via Telegram Bot API to your authorized channel or group.',
    globalReach: 'mena_global',
    credentialFields: [
      { key: 'botToken', labelAr: 'رمز البوت (Bot Token من @BotFather)', labelEn: 'Bot Token', placeholder: '123456789:AA...', secret: true, required: true },
      { key: 'chatId', labelAr: 'معرف القناة أو المجموعة (Chat ID / @channel)', labelEn: 'Channel / Chat ID', placeholder: '@daberha_ai', secret: false, required: true },
    ],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'discord',
    name: 'Discord',
    category: 'communities_forums',
    websiteUrl: 'https://discord.com',
    submitOrShareUrl: 'https://discord.com/channels/@me',
    publishMode: 'direct_api',
    officialApiType: 'discord_webhook',
    supportsDirectApi: true,
    requiresAppReview: false,
    recommendedContentTypes: ['announcement', 'changelog', 'community_update'],
    characterLimit: 2000,
    policyNotesAr: 'يدعم النشر المباشر الرسمي عبر Discord Incoming Webhook في القنوات المصرح بها فقط.',
    policyNotesEn: 'Supports official direct publishing via Discord Webhook to authorized server channels.',
    globalReach: 'global',
    credentialFields: [
      { key: 'webhookUrl', labelAr: 'رابط Discord Webhook الرسمي', labelEn: 'Official Discord Webhook URL', placeholder: 'https://discord.com/api/webhooks/...', secret: true, required: true },
    ],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'mastodon',
    name: 'Mastodon',
    category: 'social_media',
    websiteUrl: 'https://joinmastodon.org',
    submitOrShareUrl: 'https://mastodon.social/share',
    publishMode: 'direct_api',
    officialApiType: 'mastodon_api',
    supportsDirectApi: true,
    requiresAppReview: false,
    recommendedContentTypes: ['short_post', 'link_share', 'tech_update'],
    characterLimit: 500,
    policyNotesAr: 'يدعم النشر المباشر عبر Mastodon REST API الرسمي باستخدام رمز وصول التطبيق الخاص بحسابك.',
    policyNotesEn: 'Supports official direct publishing via Mastodon REST API with your instance access token.',
    globalReach: 'global',
    credentialFields: [
      { key: 'instanceUrl', labelAr: 'رابط الخادم (Instance URL)', labelEn: 'Instance URL', placeholder: 'https://mastodon.social', secret: false, required: true },
      { key: 'accessToken', labelAr: 'رمز الوصول (Access Token)', labelEn: 'Access Token', placeholder: 'Bearer token...', secret: true, required: true },
    ],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'devto',
    name: 'Dev.to',
    category: 'articles_blogs',
    websiteUrl: 'https://dev.to',
    submitOrShareUrl: 'https://dev.to/new',
    publishMode: 'direct_api',
    officialApiType: 'devto_api',
    supportsDirectApi: true,
    requiresAppReview: false,
    recommendedContentTypes: ['technical_article', 'tutorial', 'product_story'],
    characterLimit: 30000,
    policyNotesAr: 'يدعم النشر المباشر عبر Forem/Dev.to API الرسمي لنشر المقالات التقنية والشروحات التعليمية.',
    policyNotesEn: 'Supports official direct article publishing via Forem/Dev.to API.',
    globalReach: 'global',
    credentialFields: [
      { key: 'apiKey', labelAr: 'مفتاح Dev.to API Key', labelEn: 'Dev.to API Key', placeholder: 'API key from dev.to/settings/extensions', secret: true, required: true },
    ],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'hashnode',
    name: 'Hashnode',
    category: 'articles_blogs',
    websiteUrl: 'https://hashnode.com',
    submitOrShareUrl: 'https://hashnode.com/draft',
    publishMode: 'direct_api',
    officialApiType: 'hashnode_graphql',
    supportsDirectApi: true,
    requiresAppReview: false,
    recommendedContentTypes: ['technical_article', 'engineering_blog', 'guide'],
    characterLimit: 30000,
    policyNotesAr: 'يدعم النشر المباشر عبر Hashnode GraphQL API الرسمي باستخدام Personal Access Token ومعرف المدونة.',
    policyNotesEn: 'Supports official direct publishing via Hashnode GraphQL API with PAT and Publication ID.',
    globalReach: 'global',
    credentialFields: [
      { key: 'accessToken', labelAr: 'رمز Hashnode PAT', labelEn: 'Hashnode PAT', placeholder: 'Personal Access Token', secret: true, required: true },
      { key: 'publicationId', labelAr: 'معرف المدونة (Publication ID)', labelEn: 'Publication ID', placeholder: '65f...', secret: false, required: true },
    ],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'bluesky',
    name: 'Bluesky',
    category: 'social_media',
    websiteUrl: 'https://bsky.app',
    submitOrShareUrl: 'https://bsky.app/intent/compose',
    publishMode: 'direct_api',
    officialApiType: 'bluesky_atproto',
    supportsDirectApi: true,
    requiresAppReview: false,
    recommendedContentTypes: ['short_post', 'link_share', 'product_update'],
    characterLimit: 300,
    policyNotesAr: 'يدعم النشر المباشر عبر بروتوكول AT الرسمي باستخدام معرف الحساب وApp Password مخصص.',
    policyNotesEn: 'Supports official direct publishing via AT Protocol using handle and dedicated App Password.',
    globalReach: 'global',
    credentialFields: [
      { key: 'identifier', labelAr: 'المعرف (Handle)', labelEn: 'Bluesky Handle', placeholder: 'daberha.bsky.social', secret: false, required: true },
      { key: 'appPassword', labelAr: 'كلمة مرور التطبيق (App Password)', labelEn: 'App Password', placeholder: 'xxxx-xxxx-xxxx-xxxx', secret: true, required: true },
    ],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },

  // 2. Major Platforms Requiring Official OAuth / App Review (Honest manual handoff ready immediately!)
  {
    slug: 'reddit',
    name: 'Reddit',
    category: 'communities_forums',
    websiteUrl: 'https://www.reddit.com',
    submitOrShareUrl: 'https://www.reddit.com/submit',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['discussion', 'showoff', 'tutorial'],
    characterLimit: 40000,
    policyNotesAr: 'يتطلب موافقة Reddit Data API + الالتزام الصارم بقوانين كل Subreddit (يمنع النشر العشوائي).',
    policyNotesEn: 'Requires Reddit OAuth API approval and strict per-subreddit self-promotion rules compliance.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'facebook',
    name: 'Facebook',
    category: 'social_media',
    websiteUrl: 'https://www.facebook.com',
    submitOrShareUrl: 'https://www.facebook.com/sharer/sharer.php',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['post', 'image', 'video_reel', 'link_share'],
    characterLimit: 63206,
    policyNotesAr: 'يتطلب مراجعة Meta App Review لصلاحية pages_manage_posts؛ يتوفر النشر اليدوي المجهّز فوراً.',
    policyNotesEn: 'Requires Meta App Review for pages_manage_posts; pre-filled manual handoff available immediately.',
    globalReach: 'mena_global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'instagram',
    name: 'Instagram',
    category: 'social_media',
    websiteUrl: 'https://www.instagram.com',
    submitOrShareUrl: 'https://www.instagram.com',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['carousel', 'reel_script', 'promo_image'],
    characterLimit: 2200,
    policyNotesAr: 'يتطلب Meta Business Verification وInstagram Graph API؛ يدعم توليد الصور ونص الريلز للنشر اليدوي.',
    policyNotesEn: 'Requires Meta Business Verification & Graph API; visual + Reel caption package ready for manual posting.',
    globalReach: 'mena_global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'tiktok',
    name: 'TikTok',
    category: 'video_sharing',
    websiteUrl: 'https://www.tiktok.com',
    submitOrShareUrl: 'https://www.tiktok.com/upload',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['short_video_script', 'hook_caption'],
    characterLimit: 2200,
    policyNotesAr: 'يتطلب موافقة TikTok Content Posting API Audit؛ يوفر النظام سيناريو الفيديو والهاشتاغات للرفع المباشر.',
    policyNotesEn: 'Requires TikTok Content Posting API audit; generates ready-to-film short video storyboard & captions.',
    globalReach: 'mena_global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'youtube',
    name: 'YouTube',
    category: 'video_sharing',
    websiteUrl: 'https://www.youtube.com',
    submitOrShareUrl: 'https://studio.youtube.com',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['shorts_script', 'tutorial_video', 'community_post'],
    characterLimit: 5000,
    policyNotesAr: 'يتطلب YouTube Data API OAuth Verification؛ يجهز العنوان والوصف المتوافق مع SEO وسيناريو Shorts.',
    policyNotesEn: 'Requires YouTube Data API OAuth verification; prepares SEO title, description, tags, and Shorts script.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'x',
    name: 'X (Twitter)',
    category: 'social_media',
    websiteUrl: 'https://x.com',
    submitOrShareUrl: 'https://x.com/intent/tweet',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['short_post', 'thread', 'product_launch'],
    characterLimit: 280,
    policyNotesAr: 'يتطلب X Developer OAuth 2.0 App؛ رابط النشر السريع Web Intent جاهز بضغطة زر مع رابط UTM.',
    policyNotesEn: 'Requires X Developer OAuth 2.0 app; one-click official Web Intent compose link ready immediately.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'pinterest',
    name: 'Pinterest',
    category: 'image_design',
    websiteUrl: 'https://www.pinterest.com',
    submitOrShareUrl: 'https://www.pinterest.com/pin/create/button/',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['infographic', 'promo_image', 'visual_guide'],
    characterLimit: 500,
    policyNotesAr: 'يتطلب Pinterest API v5 Standard Access؛ يدعم النشر اليدوي المباشر عبر Pin Create URL.',
    policyNotesEn: 'Requires Pinterest API v5 approval; official Pin Create URL ready for immediate manual publishing.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'linkedin',
    name: 'LinkedIn',
    category: 'social_media',
    websiteUrl: 'https://www.linkedin.com',
    submitOrShareUrl: 'https://www.linkedin.com/sharing/share-offsite/',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['professional_post', 'case_study', 'announcement'],
    characterLimit: 3000,
    policyNotesAr: 'يتطلب LinkedIn Marketing/Share API OAuth؛ يوفر رابط المشاركة الرسمي والنص المهني الجاهز.',
    policyNotesEn: 'Requires LinkedIn Share API OAuth approval; official share-offsite URL ready immediately.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'threads',
    name: 'Threads',
    category: 'social_media',
    websiteUrl: 'https://www.threads.net',
    submitOrShareUrl: 'https://www.threads.net/intent/post',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['short_post', 'conversation_starter'],
    characterLimit: 500,
    policyNotesAr: 'يتطلب Meta Threads API OAuth؛ رابط Threads Intent الرسمي جاهز للمشاركة الفورية.',
    policyNotesEn: 'Requires Meta Threads API OAuth; official Threads Intent URL ready immediately.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'tumblr',
    name: 'Tumblr',
    category: 'social_media',
    websiteUrl: 'https://www.tumblr.com',
    submitOrShareUrl: 'https://www.tumblr.com/widgets/share/tool',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['visual_post', 'blog_snippet'],
    characterLimit: 4000,
    policyNotesAr: 'يتطلب Tumblr OAuth App؛ يدعم رابط المشاركة الرسمي المباشر.',
    policyNotesEn: 'Requires Tumblr OAuth App; official share tool link ready immediately.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'medium',
    name: 'Medium',
    category: 'articles_blogs',
    websiteUrl: 'https://medium.com',
    submitOrShareUrl: 'https://medium.com/new-story',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['long_article', 'story', 'ai_guide'],
    characterLimit: 50000,
    policyNotesAr: 'أوقفت Medium إصدار رموز Integration Tokens الجديدة؛ النشر اليدوي عبر محرر المقالات هو المسار الرسمي.',
    policyNotesEn: 'Medium deprecated new integration tokens; manual publishing via story editor is the official path.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'quora',
    name: 'Quora',
    category: 'qa_sites',
    websiteUrl: 'https://www.quora.com',
    submitOrShareUrl: 'https://www.quora.com',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['helpful_answer', 'educational_guide'],
    characterLimit: 10000,
    policyNotesAr: 'لا توفر API للنشر التلقائي؛ التزم بالإجابات المفيدة الحقيقية مع ذكر DABERHA AI بشكل طبيعي فقط.',
    policyNotesEn: 'No automated posting API; publish genuine educational answers with natural references only.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'producthunt',
    name: 'Product Hunt',
    category: 'product_launch',
    websiteUrl: 'https://www.producthunt.com',
    submitOrShareUrl: 'https://www.producthunt.com/posts/new',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['product_launch', 'maker_comment', 'visual_gallery'],
    characterLimit: 260,
    policyNotesAr: 'يتطلب إطلاقاً يدوياً رسمياً عبر حساب الصانع (Maker) مع صور حقيقية وتعليق مؤسس واضح.',
    policyNotesEn: 'Requires official manual launch via Maker account with real screenshots and founder comment.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'hackernews',
    name: 'Hacker News (Show HN)',
    category: 'developer_communities',
    websiteUrl: 'https://news.ycombinator.com',
    submitOrShareUrl: 'https://news.ycombinator.com/submitlink',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['show_hn', 'technical_deep_dive'],
    characterLimit: 80,
    policyNotesAr: 'يمنع الأتمتة تماماً؛ رابط Show HN جاهز للإرسال اليدوي بعنوان تقني مباشر وهادئ.',
    policyNotesEn: 'Strictly manual submission only; pre-filled Show HN link prepared for calm technical launch.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'indiehackers',
    name: 'Indie Hackers',
    category: 'global_tech',
    websiteUrl: 'https://www.indiehackers.com',
    submitOrShareUrl: 'https://www.indiehackers.com/new-post',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['build_in_public', 'milestone', 'product_story'],
    characterLimit: 10000,
    policyNotesAr: 'مجتمع مؤسسين يفضل قصص البناء والتجارب الحقيقية بدلاً من الإعلانات المباشرة.',
    policyNotesEn: 'Founder community favoring authentic build-in-public stories over promotional ads.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'lemmy',
    name: 'Lemmy',
    category: 'communities_forums',
    websiteUrl: 'https://join-lemmy.org',
    submitOrShareUrl: 'https://lemmy.world/create_post',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['community_post', 'open_tech_discussion'],
    characterLimit: 10000,
    policyNotesAr: 'التزم بقوانين كل مجتمع فيدرالي (c/selfhosted, c/technology) وتجنب التكرار.',
    policyNotesEn: 'Follow per-community rules on federated instances and avoid cross-posting spam.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'flipboard',
    name: 'Flipboard',
    category: 'social_media',
    websiteUrl: 'https://flipboard.com',
    submitOrShareUrl: 'https://share.flipboard.com/bookmarklet/popout',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['curated_article', 'magazine_flip'],
    characterLimit: 500,
    policyNotesAr: 'يدعم مشاركة المقالات وصفحات الهبوط في المجلات التقنية عبر رابط Flipboard الرسمي.',
    policyNotesEn: 'Supports curating articles and landing pages via official Flipboard share URL.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  // Additional high-value real global discovery, AI, developer, design, video, newsletter, and promo platforms
  {
    slug: 'futurepedia',
    name: 'Futurepedia',
    category: 'ai_communities',
    websiteUrl: 'https://www.futurepedia.io',
    submitOrShareUrl: 'https://www.futurepedia.io/submit-tool',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['ai_directory_listing'],
    characterLimit: 1000,
    policyNotesAr: 'أحد أكبر أدلة أدوات الذكاء الاصطناعي عالمياً؛ يتطلب تعبئة نموذج الإدراج اليدوي ومراجعة الفريق.',
    policyNotesEn: 'Major global AI directory; requires manual tool submission and editorial review.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'theresanaiforthat',
    name: "There's An AI For That",
    category: 'ai_communities',
    websiteUrl: 'https://theresanaiforthat.com',
    submitOrShareUrl: 'https://theresanaiforthat.com/submit/',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['ai_directory_listing'],
    characterLimit: 1000,
    policyNotesAr: 'دليل عالمي ضخم لزوار الذكاء الاصطناعي؛ يتطلب إدراجاً يدوياً رسمياً.',
    policyNotesEn: 'High-traffic AI discovery directory; requires official manual submission.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'toolify',
    name: 'Toolify AI',
    category: 'ai_communities',
    websiteUrl: 'https://www.toolify.ai',
    submitOrShareUrl: 'https://www.toolify.ai/submit',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['ai_directory_listing'],
    characterLimit: 1000,
    policyNotesAr: 'دليل تصنيف أدوات الذكاء الاصطناعي؛ مناسب لجلب زيارات عضوية عالمية مستمرة.',
    policyNotesEn: 'AI tool ranking directory; brings steady global organic discovery traffic.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'huggingface',
    name: 'Hugging Face Community',
    category: 'ai_communities',
    websiteUrl: 'https://huggingface.co',
    submitOrShareUrl: 'https://huggingface.co/posts',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['ai_showcase', 'technical_post'],
    characterLimit: 4000,
    policyNotesAr: 'مناسب لمشاركة التطبيقات والمشاريع العملية المبنية على نماذج الذكاء الاصطناعي.',
    policyNotesEn: 'Ideal for sharing authentic AI applications and technical showcases.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'alternativeto',
    name: 'AlternativeTo',
    category: 'directories_discovery',
    websiteUrl: 'https://alternativeto.net',
    submitOrShareUrl: 'https://alternativeto.net/manage-apps/',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['software_directory_listing'],
    characterLimit: 2000,
    policyNotesAr: 'دليل بدائل برمجيات عالي الموثوقية؛ يرسل زواراً يبحثون فعلياً عن بدائل أدوات الذكاء الاصطناعي.',
    policyNotesEn: 'High-trust software discovery directory sending high-intent organic visitors.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'saashub',
    name: 'SaaSHub',
    category: 'directories_discovery',
    websiteUrl: 'https://www.saashub.com',
    submitOrShareUrl: 'https://www.saashub.com/services/submit',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['software_directory_listing'],
    characterLimit: 1500,
    policyNotesAr: 'دليل برمجيات سحابية يتيح إدراجاً مجانياً يدوياً مع مراجعة تحريرية.',
    policyNotesEn: 'Independent SaaS discovery directory supporting free manual listing submission.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'betalist',
    name: 'BetaList',
    category: 'product_launch',
    websiteUrl: 'https://betalist.com',
    submitOrShareUrl: 'https://betalist.com/submit',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['startup_launch'],
    characterLimit: 600,
    policyNotesAr: 'منصة لاكتشاف المنتجات الناشئة؛ تتطلب إرسالاً يدوياً وموافقة تحريرية.',
    policyNotesEn: 'Startup discovery platform requiring manual submission and editorial approval.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'github-discussions',
    name: 'GitHub Discussions / Show & Tell',
    category: 'developer_communities',
    websiteUrl: 'https://github.com',
    submitOrShareUrl: 'https://github.com/explore',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['open_source_showcase', 'dev_update'],
    characterLimit: 15000,
    policyNotesAr: 'شارك التحديثات التقنية المفتوحة وأدلة الاستخدام في أقسام Show & Tell المصرح بها فقط.',
    policyNotesEn: 'Share technical showcases strictly in authorized Show & Tell community threads.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'dailydev',
    name: 'daily.dev',
    category: 'developer_communities',
    websiteUrl: 'https://daily.dev',
    submitOrShareUrl: 'https://app.daily.dev/squads',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['tech_article_share', 'squad_post'],
    characterLimit: 2000,
    policyNotesAr: 'منصة مجتمعات مطورين عالمية؛ انشر مقالات تقنية قيّمة داخل الـ Squads المناسبة.',
    policyNotesEn: 'Global developer community squads; share valuable technical articles in relevant squads.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'dribbble',
    name: 'Dribbble',
    category: 'image_design',
    websiteUrl: 'https://dribbble.com',
    submitOrShareUrl: 'https://dribbble.com/shots/new',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['ui_shot', 'visual_identity'],
    characterLimit: 1500,
    policyNotesAr: 'مناسب لحملة الهوية البصرية وعرض واجهات DABERHA AI وتصاميم تطبيق Android.',
    policyNotesEn: 'Great for DABERHA AI visual identity shots and UI showcases.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'behance',
    name: 'Behance',
    category: 'image_design',
    websiteUrl: 'https://www.behance.net',
    submitOrShareUrl: 'https://www.behance.net/portfolio/editor',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['case_study', 'brand_showcase'],
    characterLimit: 5000,
    policyNotesAr: 'مثالي لنشر دراسة حالة كاملة للهوية البصرية لمنصة DABERHA AI.',
    policyNotesEn: 'Ideal for full visual identity & UX case studies.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'vimeo',
    name: 'Vimeo',
    category: 'video_sharing',
    websiteUrl: 'https://vimeo.com',
    submitOrShareUrl: 'https://vimeo.com/upload',
    publishMode: 'oauth_approval_required',
    officialApiType: 'oauth_external',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['product_demo_video'],
    characterLimit: 5000,
    policyNotesAr: 'مناسب لفيديوهات العرض الاحترافي عالية الجودة لمنصة DABERHA AI.',
    policyNotesEn: 'Suitable for high-definition product walkthrough demos.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'substack',
    name: 'Substack',
    category: 'newsletters',
    websiteUrl: 'https://substack.com',
    submitOrShareUrl: 'https://substack.com/publish',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['newsletter_issue', 'notes'],
    characterLimit: 30000,
    policyNotesAr: 'نشرة بريدية قانونية للمشتركين برغبتهم مع شبكة Substack Notes للانتشار العضوي.',
    policyNotesEn: 'Opt-in newsletter publishing plus Substack Notes organic discovery.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'beehiiv',
    name: 'Beehiiv Newsletters',
    category: 'newsletters',
    websiteUrl: 'https://www.beehiiv.com',
    submitOrShareUrl: 'https://app.beehiiv.com',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['newsletter_issue', 'partner_sponsorship'],
    characterLimit: 30000,
    policyNotesAr: 'منصة نشرات بريدية تقنية تدعم التعاون القانوني والتوصيات المتبادلة (Recommendations).',
    policyNotesEn: 'Newsletter growth platform supporting opt-in recommendations and transparent sponsorships.',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'stackoverflow-collective',
    name: 'Stack Exchange / Software Recs',
    category: 'qa_sites',
    websiteUrl: 'https://softwarerecs.stackexchange.com',
    submitOrShareUrl: 'https://softwarerecs.stackexchange.com',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: false,
    recommendedContentTypes: ['transparent_affiliation_answer'],
    characterLimit: 10000,
    policyNotesAr: 'يجب الإفصاح الصريح عن العلاقة بالمشروع والإجابة فقط على الأسئلة المطابقة تماماً.',
    policyNotesEn: 'Must disclose affiliation explicitly and answer only directly matching user questions.',
    globalReach: 'tech_niche',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
  {
    slug: 'promo-hub-organic',
    name: 'Free & Paid Promo Portals (Google/Meta/Reddit Ads)',
    category: 'promo_portals',
    websiteUrl: 'https://ads.google.com',
    submitOrShareUrl: 'https://ads.google.com',
    publishMode: 'manual_handoff',
    officialApiType: 'none',
    supportsDirectApi: false,
    requiresAppReview: true,
    recommendedContentTypes: ['landing_page_utm', 'ad_copy_variant'],
    characterLimit: 300,
    policyNotesAr: 'لتجهيز نصوص الحملات الممولة الرسمية وروابط UTM فقط (لا ينفذ النظام أي إنفاق مالي تلقائي).',
    policyNotesEn: 'Prepares compliant ad copy and UTM links only (never executes paid ad spend automatically).',
    globalReach: 'global',
    credentialFields: [],
    isSeeded: true,
    addedAt: SEED_TIMESTAMP,
  },
];

export const SEED_ACTIVE_COMMUNITIES: PromotionCommunity[] = [
  {
    id: 'comm-r-sideproject',
    name: 'r/SideProject',
    platformSlug: 'reddit',
    url: 'https://www.reddit.com/r/SideProject/',
    topic: 'إطلاق المشاريع والمنتجات الرقمية',
    memberCount: null,
    memberCountNote: 'مجتمع نشط جداً (يُراجع العدد المباشر على Reddit)',
    activityLevel: 'very_high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'يسمح بمشاركة المشاريع الجانبية مع شرح واضح لما تم بناؤه ولقطة شاشة حقيقية وطلب آراء المستخدمين.',
    postingRulesEn: 'Allows sharing side projects with clear explanation, real visuals, and genuine feedback request.',
    recommendedMethodAr: 'منشور قصة بناء + رابط UTM + طلب مراجعة من المجتمع.',
    recommendedMethodEn: 'Build story post + UTM link + genuine feedback question.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-r-internetisbeautiful',
    name: 'r/InternetIsBeautiful',
    platformSlug: 'reddit',
    url: 'https://www.reddit.com/r/InternetIsBeautiful/',
    topic: 'أدوات الويب المجانية المبتكرة',
    memberCount: null,
    memberCountNote: 'مجتمع عالمي ضخم (تحقق من العدد مباشرة)',
    activityLevel: 'very_high',
    promotionPolicy: 'restricted',
    postingRulesAr: 'يشترط أن تكون الأداة مجانية الاستخدام فوراً دون إجبار على تسجيل الدخول المسبق، وبدون لغة إعلانية.',
    postingRulesEn: 'Tool must be free and immediately useful with strict anti-marketing title guidelines.',
    recommendedMethodAr: 'مشاركة أداة مجانية مباشرة بأسلوب وصفي هادئ ومحايد.',
    recommendedMethodEn: 'Submit a direct free utility page with neutral descriptive title.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-r-artificial',
    name: 'r/artificial',
    platformSlug: 'reddit',
    url: 'https://www.reddit.com/r/artificial/',
    topic: 'الذكاء الاصطناعي والتقنية',
    memberCount: null,
    memberCountNote: 'مجتمع AI نشط',
    activityLevel: 'very_high',
    promotionPolicy: 'restricted',
    postingRulesAr: 'يفضل النقاشات التقنية والأخبار؛ يمنع الترويج المباشر المتكرر.',
    postingRulesEn: 'Focuses on technical discussions; repetitive self-promotion is restricted.',
    recommendedMethodAr: 'مشاركة مقارنة تقنية أو دليل تعليمي حقيقي.',
    recommendedMethodEn: 'Share technical insights or genuinely useful educational write-ups.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-r-technology',
    name: 'r/technology',
    platformSlug: 'reddit',
    url: 'https://www.reddit.com/r/technology/',
    topic: 'الأخبار التقنية العالمية',
    memberCount: null,
    memberCountNote: 'مجتمع أخبار فقط',
    activityLevel: 'very_high',
    promotionPolicy: 'prohibited',
    postingRulesAr: 'يمنع تماماً الترويج الذاتي أو روابط المنتجات الخاصة — للأخبار الصحفية فقط.',
    postingRulesEn: 'Strictly prohibits self-promotion and personal product links — journalistic news only.',
    recommendedMethodAr: 'ممنوع النشر الترويجي — للمتابعة والرصد فقط.',
    recommendedMethodEn: 'Promotion prohibited — monitor trends only.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-r-webdev',
    name: 'r/webdev (Showoff Saturday)',
    platformSlug: 'reddit',
    url: 'https://www.reddit.com/r/webdev/',
    topic: 'تطوير الويب',
    memberCount: null,
    memberCountNote: 'مجتمع مطورين نشط',
    activityLevel: 'very_high',
    promotionPolicy: 'restricted',
    postingRulesAr: 'يُسمح بعرض المشاريع فقط يوم السبت (Showoff Saturday) مع الالتزام بوسم Flair المخصص.',
    postingRulesEn: 'Project showcases allowed exclusively on Showoff Saturday with required flair.',
    recommendedMethodAr: 'نشر يدوي يوم السبت يعرض البنية الهندسية وتجربة المستخدم.',
    recommendedMethodEn: 'Manual Showoff Saturday post highlighting engineering architecture.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-r-androidapps',
    name: 'r/androidapps',
    platformSlug: 'reddit',
    url: 'https://www.reddit.com/r/androidapps/',
    topic: 'تطبيقات Android',
    memberCount: null,
    memberCountNote: 'مجتمع تطبيقات Android',
    activityLevel: 'high',
    promotionPolicy: 'restricted',
    postingRulesAr: 'يُسمح للمطورين بعرض تطبيقهم بوسم [DEV] مع شرح واضح للمزايا والخصوصية وعدم المبالغة.',
    postingRulesEn: 'Developers may post with [DEV] tag, clear privacy notes, and active comment replies.',
    recommendedMethodAr: 'حملة تطبيق DABERHA AI Android 1.0.3 بوسم [DEV] ونقاش مفتوح.',
    recommendedMethodEn: 'Post DABERHA AI Android 1.0.3 using [DEV] tag and respond to feedback.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-show-hn',
    name: 'Show HN (Hacker News)',
    platformSlug: 'hackernews',
    url: 'https://news.ycombinator.com/show',
    topic: 'إطلاق المنتجات التقنية',
    memberCount: null,
    memberCountNote: 'مجتمع مطورين ومؤسسين عالمي',
    activityLevel: 'very_high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'يسمح بعرض مشروع بنيته بنفسك بعنوان يبدأ بـ "Show HN:" مع تعليق تقني صادق بلا ضجيج تسويقي.',
    postingRulesEn: 'Allows launching your own working product with "Show HN:" prefix and transparent technical notes.',
    recommendedMethodAr: 'إرسال يدوي مع تعليق يشرح التحديات التقنية التي حلّتها المنصة.',
    recommendedMethodEn: 'Manual submission with honest technical walkthrough comment.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-producthunt-launch',
    name: 'Product Hunt Launches',
    platformSlug: 'producthunt',
    url: 'https://www.producthunt.com/',
    topic: 'إطلاق التطبيقات والذكاء الاصطناعي',
    memberCount: null,
    memberCountNote: 'أكبر مجتمع إطلاق منتجات عالمياً',
    activityLevel: 'very_high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'مخصص رسمياً لإطلاق المنتجات الجديدة والتحديثات الكبرى مع صور عالية الجودة.',
    postingRulesEn: 'Purpose-built for launching products and major versions with crisp visuals.',
    recommendedMethodAr: 'إطلاق رسمي مخطط مع صور الهوية البصرية وردود فورية على التعليقات.',
    recommendedMethodEn: 'Planned launch day with visual gallery and live founder replies.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-indiehackers-products',
    name: 'Indie Hackers — Show IH',
    platformSlug: 'indiehackers',
    url: 'https://www.indiehackers.com/',
    topic: 'ريادة الأعمال التقنية',
    memberCount: null,
    memberCountNote: 'مجتمع رواد تقنية ومؤسسين',
    activityLevel: 'high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'يسمح بعرض المنتجات وقصص النمو والتحديات الواقعية.',
    postingRulesEn: 'Welcomes product showcases, lessons learned, and growth milestones.',
    recommendedMethodAr: 'مقال تجربة حقيقية عن بناء منصة ذكاء اصطناعي عربية وعالمية.',
    recommendedMethodEn: 'Authentic founder write-up on building a multilingual AI platform.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-devto-ai',
    name: 'Dev.to #ai & #webdev',
    platformSlug: 'devto',
    url: 'https://dev.to/t/ai',
    topic: 'مقالات الذكاء الاصطناعي للمطورين',
    memberCount: null,
    memberCountNote: 'مجتمع مطورين عالمي كبير',
    activityLevel: 'very_high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'يسمح بنشر المقالات التعليمية والتقنية مع ذكر مشروعك بشكل مفيد وشفاف.',
    postingRulesEn: 'Allows technical tutorials and product engineering articles with transparent links.',
    recommendedMethodAr: 'نشر مباشر عبر Dev.to API (بعد الربط) أو يدوي مع أمثلة عملية.',
    recommendedMethodEn: 'Direct API publishing (once connected) or manual article with practical code/tips.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-hashnode-ai',
    name: 'Hashnode AI Engineering',
    platformSlug: 'hashnode',
    url: 'https://hashnode.com/n/artificial-intelligence',
    topic: 'مدونات هندسة الذكاء الاصطناعي',
    memberCount: null,
    memberCountNote: 'شبكة مدونات تقنية نشطة',
    activityLevel: 'high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'مناسب للمقالات التعليمية والشروحات الطويلة المدعومة بمحركات البحث.',
    postingRulesEn: 'Great for SEO-friendly educational guides and product engineering deep dives.',
    recommendedMethodAr: 'نشر مباشر عبر Hashnode GraphQL API (بعد الربط).',
    recommendedMethodEn: 'Direct publishing via Hashnode GraphQL API after credential verification.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-futurepedia-dir',
    name: 'Futurepedia AI Directory',
    platformSlug: 'futurepedia',
    url: 'https://www.futurepedia.io/',
    topic: 'دليل أدوات الذكاء الاصطناعي',
    memberCount: null,
    memberCountNote: 'دليل عالمي متخصص',
    activityLevel: 'very_high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'يقبل إدراج أدوات الذكاء الاصطناعي الحقيقية عبر نموذج الإرسال الرسمي.',
    postingRulesEn: 'Accepts real AI tools through the official submission workflow.',
    recommendedMethodAr: 'إرسال بطاقة DABERHA AI المجانية مع رابط UTM مخصص.',
    recommendedMethodEn: 'Submit DABERHA AI free tools listing with dedicated UTM link.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-taaft-dir',
    name: "There's An AI For That",
    platformSlug: 'theresanaiforthat',
    url: 'https://theresanaiforthat.com/',
    topic: 'اكتشاف أدوات AI',
    memberCount: null,
    memberCountNote: 'دليل AI عالمي عالي الزيارات',
    activityLevel: 'very_high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'يقبل إدراج منصات الذكاء الاصطناعي بوصف دقيق للوظائف والأسعار.',
    postingRulesEn: 'Accepts AI tool listings with clear capability descriptions and transparent pricing.',
    recommendedMethodAr: 'إدراج يدوي رسمي يبرز الأدوات المجانية وتعدد اللغات.',
    recommendedMethodEn: 'Official manual submission highlighting free tools and multilingual support.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-alternativeto-ai',
    name: 'AlternativeTo — AI Assistants',
    platformSlug: 'alternativeto',
    url: 'https://alternativeto.net/category/ai-tools/',
    topic: 'بدائل أدوات الذكاء الاصطناعي',
    memberCount: null,
    memberCountNote: 'مجتمع مراجعات برمجيات',
    activityLevel: 'high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'إدراج معلومات دقيقة وصادقة دون مراجعات وهمية.',
    postingRulesEn: 'Accurate product listing with zero fake reviews.',
    recommendedMethodAr: 'تسجيل رسمي في فئة أدوات الذكاء الاصطناعي وتطبيقات Android.',
    recommendedMethodEn: 'Official listing under AI Tools and Android categories.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-dribbble-ui',
    name: 'Dribbble — AI & SaaS UI',
    platformSlug: 'dribbble',
    url: 'https://dribbble.com/tags/ai',
    topic: 'الهوية البصرية وتصميم الواجهات',
    memberCount: null,
    memberCountNote: 'مجتمع مصممين عالمي',
    activityLevel: 'high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'اعرض تصاميم أصلية عالية الجودة لهوية وواجهات DABERHA AI.',
    postingRulesEn: 'Showcase original high-resolution UI/brand visuals.',
    recommendedMethodAr: 'نشر لقطات حملة الهوية البصرية مع رابط المنصة.',
    recommendedMethodEn: 'Publish visual identity shots with campaign UTM link.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-telegram-own',
    name: 'قناة DABERHA AI الرسمية على Telegram',
    platformSlug: 'telegram',
    url: 'https://telegram.org/',
    topic: 'إعلانات وتحديثات المنصة',
    memberCount: null,
    memberCountNote: 'قناتك الرسمية (تُربط عبر Bot API)',
    activityLevel: 'high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'نشر مباشر مصرح به بالكامل لمشتركي القناة الرسميين.',
    postingRulesEn: 'Fully authorized direct publishing to your official Telegram channel subscribers.',
    recommendedMethodAr: 'نشر مباشر وجدولة ذكية عبر Telegram Bot API.',
    recommendedMethodEn: 'Direct API publishing and smart scheduling via Telegram Bot API.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-discord-own',
    name: 'مجتمع DABERHA AI على Discord',
    platformSlug: 'discord',
    url: 'https://discord.com/',
    topic: 'مجتمع المستخدمين والمطورين',
    memberCount: null,
    memberCountNote: 'خادمك الرسمي (يُربط عبر Webhook)',
    activityLevel: 'high',
    promotionPolicy: 'allowed',
    postingRulesAr: 'نشر مباشر مصرح به لقنوات الإعلانات والتحديثات في الخادم.',
    postingRulesEn: 'Authorized direct webhook announcements in your server.',
    recommendedMethodAr: 'نشر مباشر عبر Discord Webhook مع معاينة غنية.',
    recommendedMethodEn: 'Direct Discord Webhook announcement with rich embed.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
  {
    id: 'comm-stackoverflow-main',
    name: 'Stack Overflow (Main Q&A)',
    platformSlug: 'stackoverflow-collective',
    url: 'https://stackoverflow.com/',
    topic: 'أسئلة برمجية تقنية بحتة',
    memberCount: null,
    memberCountNote: 'مجتمع برمجي صارم',
    activityLevel: 'very_high',
    promotionPolicy: 'prohibited',
    postingRulesAr: 'يمنع الترويج للمنتجات تماماً في الأسئلة والأجوبة العامة على Stack Overflow.',
    postingRulesEn: 'Strictly prohibits promotional links or product ads on main Q&A threads.',
    recommendedMethodAr: 'ممنوع الترويج — استبدله بمقالات Dev.to أو Hashnode.',
    recommendedMethodEn: 'Promotion prohibited — use Dev.to or Hashnode educational articles instead.',
    discoveredAt: SEED_TIMESTAMP,
    isSeeded: true,
  },
];

export const SEED_STARTER_CAMPAIGNS: PromotionCampaign[] = [
  {
    id: 'camp-daberha-intro',
    name: 'حملة التعريف بمنصة DABERHA AI',
    slug: 'daberha-intro',
    templateType: 'platform_intro',
    objective: 'تعريف الزوار الجدد حول العالم بقدرات منصة DABERHA AI المتعددة اللغات والمحركات.',
    status: 'active',
    startDate: '2026-12-21',
    endDate: '2027-01-31',
    targetPlatforms: ['telegram', 'discord', 'x', 'linkedin', 'facebook', 'producthunt', 'futurepedia'],
    targetCountries: ['GLOBAL', 'IQ', 'SA', 'AE', 'EG', 'US', 'GB'],
    targetLanguages: ['ar', 'en'],
    landingPath: '/',
    utmCampaign: 'daberha_global_intro',
    notes: 'تركيز على القيمة العملية وسرعة الوصول للأدوات دون مبالغة تسويقية.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'camp-visual-identity',
    name: 'حملة الهوية البصرية لـ DABERHA AI',
    slug: 'visual-identity',
    templateType: 'visual_identity',
    objective: 'إبراز التصميم العصري والألوان الكحلية والزرقاء وتجربة المستخدم الاحترافية.',
    status: 'draft',
    startDate: '2026-12-22',
    endDate: '2027-02-15',
    targetPlatforms: ['instagram', 'pinterest', 'dribbble', 'behance', 'x'],
    targetCountries: ['GLOBAL', 'AE', 'SA', 'US', 'DE'],
    targetLanguages: ['ar', 'en'],
    landingPath: '/',
    utmCampaign: 'daberha_visual_identity',
    notes: 'تصاميم أصلية عالية الدقة متوافقة مع هوية المنصة.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'camp-android-103',
    name: 'حملة تطبيق Android 1.0.3',
    slug: 'android-app-103',
    templateType: 'android_app',
    objective: 'جذب تحميلات حقيقية لتطبيق DABERHA AI Android 1.0.3 مع تجربة Android TV وQR Quick Login.',
    status: 'active',
    startDate: '2026-12-21',
    endDate: '2027-02-28',
    targetPlatforms: ['telegram', 'reddit', 'youtube', 'tiktok', 'facebook', 'alternativeto'],
    targetCountries: ['IQ', 'SA', 'EG', 'JO', 'GLOBAL'],
    targetLanguages: ['ar', 'en'],
    landingPath: '/download',
    utmCampaign: 'daberha_android_103',
    notes: 'إبراز ميزة تسجيل الدخول السريع عبر QR والتوافق مع الهاتف وAndroid TV.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'camp-free-ai-tools',
    name: 'حملة أدوات الذكاء الاصطناعي المجانية',
    slug: 'free-ai-tools',
    templateType: 'free_ai_tools',
    objective: 'جلب زوار عضويين يبحثون عن أدوات ذكاء اصطناعي مجانية وموثوقة للكتابة والبرمجة والتصميم.',
    status: 'active',
    startDate: '2026-12-21',
    endDate: '2027-03-31',
    targetPlatforms: ['futurepedia', 'theresanaiforthat', 'toolify', 'reddit', 'pinterest', 'quora'],
    targetCountries: ['GLOBAL', 'US', 'GB', 'IN', 'CA', 'SA'],
    targetLanguages: ['en', 'ar', 'es', 'fr'],
    landingPath: '/tools',
    utmCampaign: 'daberha_free_ai_tools',
    notes: 'استهداف أدلة الأدوات والبحث العضوي طويل الأمد.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'camp-new-users',
    name: 'حملة جذب المستخدمين الجدد',
    slug: 'new-user-acquisition',
    templateType: 'user_acquisition',
    objective: 'رفع التسجيلات الحقيقية وتجربة المحادثة الذكية وتوليد المحتوى.',
    status: 'draft',
    startDate: '2026-12-25',
    endDate: '2027-03-15',
    targetPlatforms: ['tiktok', 'youtube', 'instagram', 'facebook', 'threads', 'bluesky'],
    targetCountries: ['IQ', 'SA', 'AE', 'EG', 'MA', 'GLOBAL'],
    targetLanguages: ['ar', 'en'],
    landingPath: '/register',
    utmCampaign: 'daberha_new_users',
    notes: 'قياس التحويلات الحقيقية عبر UTM دون أي حركة مرور وهمية.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'camp-educational-content',
    name: 'حملة المحتوى التعليمي والاحترافي',
    slug: 'educational-content',
    templateType: 'educational_content',
    objective: 'نشر شروحات ومقالات تعليمية عملية تبني ثقة طويلة الأمد وزيارات متكررة من محركات البحث.',
    status: 'active',
    startDate: '2026-12-21',
    endDate: '2027-06-30',
    targetPlatforms: ['devto', 'hashnode', 'medium', 'substack', 'linkedin', 'dailydev', 'hackernews'],
    targetCountries: ['GLOBAL', 'US', 'GB', 'DE', 'SA', 'AE'],
    targetLanguages: ['en', 'ar'],
    landingPath: '/',
    utmCampaign: 'daberha_educational_series',
    notes: 'مقالات تعليمية أسبوعية عالية الجودة بدون حشو إعلاني.',
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

// =========================================================================
// PURE SECURITY, URL, UTM, POLICY & ANALYTICS HELPERS
// =========================================================================

const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[?::1\]?|172\.(1[6-9]|2\d|3[0-1])\.|.*\.local$|.*\.internal$)/i;

export function validateSafeExternalUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  hostname: string;
  reason?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: '', hostname: '', reason: 'URL is empty' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: '',
        hostname: parsed.hostname,
        reason: 'Only HTTPS external URLs are allowed',
      };
    }
    if (parsed.username || parsed.password) {
      return {
        valid: false,
        normalizedUrl: '',
        hostname: parsed.hostname,
        reason: 'Embedded credentials in URL are prohibited',
      };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.') || PRIVATE_OR_LOCAL_HOST_REGEX.test(host)) {
      return {
        valid: false,
        normalizedUrl: '',
        hostname: host,
        reason: 'Private, loopback, or internal hostnames are blocked',
      };
    }
    return { valid: true, normalizedUrl: parsed.toString(), hostname: host };
  } catch {
    return { valid: false, normalizedUrl: '', hostname: '', reason: 'Malformed URL' };
  }
}

export function sanitizeUtmToken(value: string, fallback = 'general'): string {
  const cleaned = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

export function buildUtmTrackingUrl(
  baseSiteUrl: string,
  params: {
    landingPath?: string;
    source: string;
    medium?: string;
    campaign: string;
    content?: string;
    term?: string;
  }
): string {
  const baseCheck = validateSafeExternalUrl(baseSiteUrl);
  const safeBase = baseCheck.valid ? baseCheck.normalizedUrl : 'https://daberha.ai';
  const rawPath = String(params.landingPath || '/').trim();
  const safePath = rawPath.startsWith('/') && !rawPath.startsWith('//') ? rawPath : '/';
  const url = new URL(safePath, safeBase);
  url.searchParams.set('utm_source', sanitizeUtmToken(params.source, 'direct'));
  url.searchParams.set('utm_medium', sanitizeUtmToken(params.medium || 'organic_promo', 'organic_promo'));
  url.searchParams.set('utm_campaign', sanitizeUtmToken(params.campaign, 'global_promo'));
  if (params.content && params.content.trim()) {
    url.searchParams.set('utm_content', sanitizeUtmToken(params.content, 'post'));
  }
  if (params.term && params.term.trim()) {
    url.searchParams.set('utm_term', sanitizeUtmToken(params.term, 'general'));
  }
  return url.toString();
}

export function buildManualPublishUrl(
  platformSlug: string,
  payload: { url: string; title: string; body: string; hashtags?: string[] }
): string {
  const slug = sanitizeUtmToken(platformSlug, 'other');
  const encodedUrl = encodeURIComponent(payload.url);
  const encodedTitle = encodeURIComponent(payload.title.slice(0, 220));
  const tagsText = (payload.hashtags || [])
    .map((h) => (h.startsWith('#') ? h : `#${h.replace(/^#+/, '')}`))
    .join(' ');
  const combinedShort = `${payload.title}\n\n${payload.body}${tagsText ? `\n\n${tagsText}` : ''}`.slice(0, 250);
  const encodedText = encodeURIComponent(combinedShort);

  switch (slug) {
    case 'x':
      return `https://x.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`;
    case 'reddit':
      return `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`;
    case 'linkedin':
      return `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedTitle}`;
    case 'pinterest':
      return `https://www.pinterest.com/pin/create/button/?url=${encodedUrl}&description=${encodedTitle}`;
    case 'telegram':
      return `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`;
    case 'hackernews':
      return `https://news.ycombinator.com/submitlink?u=${encodedUrl}&t=${encodedTitle}`;
    case 'threads':
      return `https://www.threads.net/intent/post?text=${encodeURIComponent(`${combinedShort}\n${payload.url}`.slice(0, 480))}`;
    case 'bluesky':
      return `https://bsky.app/intent/compose?text=${encodeURIComponent(`${combinedShort}\n${payload.url}`.slice(0, 290))}`;
    case 'mastodon':
      return `https://mastodon.social/share?text=${encodeURIComponent(`${combinedShort}\n${payload.url}`.slice(0, 480))}`;
    case 'tumblr':
      return `https://www.tumblr.com/widgets/share/tool?canonicalUrl=${encodedUrl}&title=${encodedTitle}&caption=${encodedText}`;
    case 'flipboard':
      return `https://share.flipboard.com/bookmarklet/popout?v=2&title=${encodedTitle}&url=${encodedUrl}`;
    default: {
      const seed = SEED_PROMOTION_PLATFORMS.find((p) => p.slug === slug);
      return seed?.submitOrShareUrl || 'https://daberha.ai';
    }
  }
}

/**
 * Deterministic 128-bit content fingerprint (browser + Node compatible without crypto dependency)
 * used to prevent accidental duplicate posts across scheduled or direct publishes.
 */
export function computePostContentHash(platformSlug: string, title: string, body: string): string {
  const normalized = [
    sanitizeUtmToken(platformSlug, 'unknown'),
    String(title || '').trim().toLowerCase().replace(/\s+/g, ' '),
    String(body || '').trim().toLowerCase().replace(/\s+/g, ' '),
  ].join('|');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x27d4eb2d) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0x165667b1) >>> 0;
    h4 = Math.imul(h4 ^ (ch + ((i & 0xff) << 3)), 0x85ebca77) >>> 0;
  }

  return [h1, h2, h3, h4].map((v) => v.toString(16).padStart(8, '0')).join('');
}

export function canPublishToCommunity(
  community: Pick<PromotionCommunity, 'name' | 'promotionPolicy'>,
  mode: 'direct_api' | 'manual'
): {
  allowed: boolean;
  requiresManualReview: boolean;
  reasonAr: string;
  reasonEn: string;
} {
  if (community.promotionPolicy === 'prohibited') {
    return {
      allowed: false,
      requiresManualReview: true,
      reasonAr: `تم حظر النشر في "${community.name}" لأن سياسة المجتمع تمنع الترويج نهائياً.`,
      reasonEn: `Publishing to "${community.name}" is blocked because this community strictly prohibits promotion.`,
    };
  }
  if (community.promotionPolicy === 'restricted' && mode === 'direct_api') {
    return {
      allowed: false,
      requiresManualReview: true,
      reasonAr: `المجتمع "${community.name}" يفرض قيوداً خاصة (مثل يوم محدد أو وسم معين) — يُسمح بالنشر اليدوي المراجع فقط ولا يُسمح بالنشر التلقائي.`,
      reasonEn: `Community "${community.name}" has restricted promotion rules — manual reviewed posting only, auto-publish blocked.`,
    };
  }
  if (community.promotionPolicy === 'restricted' && mode === 'manual') {
    return {
      allowed: true,
      requiresManualReview: true,
      reasonAr: `مسموح بالنشر اليدوي في "${community.name}" بشرط الالتزام الكامل بقواعد المجتمع المذكورة.`,
      reasonEn: `Manual posting permitted in "${community.name}" strictly following posted community rules.`,
    };
  }
  return {
    allowed: true,
    requiresManualReview: false,
    reasonAr: `مسموح بالنشر المتوافق مع القواعد في "${community.name}".`,
    reasonEn: `Policy-compliant posting is allowed in "${community.name}".`,
  };
}

export function checkDailyPostingLimit(
  posts: Array<Pick<PromotionPost, 'platformSlug' | 'status' | 'publishedAt'>>,
  platformSlug: string,
  perPlatformDailyLimit: number,
  globalDailyLimit: number,
  nowIso = new Date().toISOString()
): {
  allowed: boolean;
  platformPublishedLast24h: number;
  globalPublishedLast24h: number;
  reasonAr?: string;
} {
  const nowMs = Date.parse(nowIso);
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  let globalCount = 0;
  let platformCount = 0;

  for (const post of posts) {
    if (post.status !== 'published' || !post.publishedAt) continue;
    const pubMs = Date.parse(post.publishedAt);
    if (!Number.isFinite(pubMs) || pubMs < cutoffMs || pubMs > nowMs + 60_000) continue;
    globalCount++;
    if (post.platformSlug === platformSlug) {
      platformCount++;
    }
  }

  if (globalCount >= globalDailyLimit) {
    return {
      allowed: false,
      platformPublishedLast24h: platformCount,
      globalPublishedLast24h: globalCount,
      reasonAr: `تم بلوغ الحد اليومي العام للنشر (${globalCount}/${globalDailyLimit}) لحماية الحسابات ومنع السبام.`,
    };
  }
  if (platformCount >= perPlatformDailyLimit) {
    return {
      allowed: false,
      platformPublishedLast24h: platformCount,
      globalPublishedLast24h: globalCount,
      reasonAr: `تم بلوغ الحد اليومي لمنصة ${platformSlug} (${platformCount}/${perPlatformDailyLimit}).`,
    };
  }
  return {
    allowed: true,
    platformPublishedLast24h: platformCount,
    globalPublishedLast24h: globalCount,
  };
}

export function detectDuplicatePost(
  posts: Array<Pick<PromotionPost, 'id' | 'contentHash' | 'status' | 'createdAt' | 'publishedAt'>>,
  contentHash: string,
  cooldownHours: number,
  nowIso = new Date().toISOString(),
  ignorePostId?: string
): { isDuplicate: boolean; matchingPostId: string | null } {
  const nowMs = Date.parse(nowIso);
  const cutoffMs = nowMs - Math.max(1, cooldownHours) * 60 * 60 * 1000;

  for (const post of posts) {
    if (ignorePostId && post.id === ignorePostId) continue;
    if (post.contentHash !== contentHash) continue;
    if (post.status === 'failed' || post.status === 'blocked_policy') continue;
    const refTime = Date.parse(post.publishedAt || post.createdAt);
    if (Number.isFinite(refTime) && refTime >= cutoffMs) {
      return { isDuplicate: true, matchingPostId: post.id };
    }
  }
  return { isDuplicate: false, matchingPostId: null };
}

export function aggregateRealTrafficAnalytics(
  events: PromotionTrafficEvent[]
): RealTrafficAnalyticsSummary {
  if (!events || events.length === 0) {
    return {
      totalVisits: 0,
      uniqueVisitors: 0,
      totalConversions: 0,
      conversionRatePercent: 0,
      avgSessionDurationSec: 0,
      engagementRatePercent: 0,
      returnRatePercent: 0,
      bySource: [],
      byCampaign: [],
      byCountry: [],
      byDevice: [],
      topPages: [],
      dailySeries: [],
      isRealDataOnly: true,
      lastEventAt: null,
    };
  }

  const totalVisits = events.length;
  const visitorCounts = new Map<string, number>();
  const sourceMap = new Map<string, { visits: number; conversions: number; totalDuration: number }>();
  const campaignMap = new Map<string, { visits: number; conversions: number }>();
  const countryMap = new Map<string, number>();
  const deviceMap = new Map<string, number>();
  const pageMap = new Map<string, number>();
  const dailyMap = new Map<string, { visits: number; conversions: number }>();

  let totalConversions = 0;
  let totalDuration = 0;
  let engagedCount = 0;
  let lastEventAt: string | null = null;

  for (const ev of events) {
    visitorCounts.set(ev.visitorHash, (visitorCounts.get(ev.visitorHash) || 0) + 1);
    if (ev.convertedSignup) totalConversions++;
    const safeDur = Number.isFinite(ev.durationSec) && ev.durationSec > 0 ? Math.min(ev.durationSec, 7200) : 0;
    totalDuration += safeDur;
    if (ev.engaged || safeDur >= 15) engagedCount++;

    const src = ev.utmSource || 'direct';
    const srcAgg = sourceMap.get(src) || { visits: 0, conversions: 0, totalDuration: 0 };
    srcAgg.visits++;
    if (ev.convertedSignup) srcAgg.conversions++;
    srcAgg.totalDuration += safeDur;
    sourceMap.set(src, srcAgg);

    const camp = ev.utmCampaign || 'organic';
    const campAgg = campaignMap.get(camp) || { visits: 0, conversions: 0 };
    campAgg.visits++;
    if (ev.convertedSignup) campAgg.conversions++;
    campaignMap.set(camp, campAgg);

    const country = ev.countryCode || 'UNKNOWN';
    countryMap.set(country, (countryMap.get(country) || 0) + 1);

    const device = ev.deviceType || 'unknown';
    deviceMap.set(device, (deviceMap.get(device) || 0) + 1);

    const page = ev.landingPath || '/';
    pageMap.set(page, (pageMap.get(page) || 0) + 1);

    const dateKey = String(ev.timestamp || '').slice(0, 10) || 'unknown';
    const dayAgg = dailyMap.get(dateKey) || { visits: 0, conversions: 0 };
    dayAgg.visits++;
    if (ev.convertedSignup) dayAgg.conversions++;
    dailyMap.set(dateKey, dayAgg);

    if (!lastEventAt || ev.timestamp > lastEventAt) {
      lastEventAt = ev.timestamp;
    }
  }

  const uniqueVisitors = visitorCounts.size;
  let returningVisitors = 0;
  for (const count of visitorCounts.values()) {
    if (count > 1) returningVisitors++;
  }

  const round1 = (val: number) => Number(val.toFixed(1));

  return {
    totalVisits,
    uniqueVisitors,
    totalConversions,
    conversionRatePercent: totalVisits > 0 ? round1((totalConversions / totalVisits) * 100) : 0,
    avgSessionDurationSec: totalVisits > 0 ? Math.round(totalDuration / totalVisits) : 0,
    engagementRatePercent: totalVisits > 0 ? round1((engagedCount / totalVisits) * 100) : 0,
    returnRatePercent: uniqueVisitors > 0 ? round1((returningVisitors / uniqueVisitors) * 100) : 0,
    bySource: Array.from(sourceMap.entries())
      .map(([source, agg]) => ({
        source,
        visits: agg.visits,
        conversions: agg.conversions,
        avgDurationSec: agg.visits > 0 ? Math.round(agg.totalDuration / agg.visits) : 0,
      }))
      .sort((a, b) => b.visits - a.visits),
    byCampaign: Array.from(campaignMap.entries())
      .map(([campaign, agg]) => ({
        campaign,
        visits: agg.visits,
        conversions: agg.conversions,
      }))
      .sort((a, b) => b.visits - a.visits),
    byCountry: Array.from(countryMap.entries())
      .map(([country, visits]) => ({
        country,
        visits,
        sharePercent: round1((visits / totalVisits) * 100),
      }))
      .sort((a, b) => b.visits - a.visits),
    byDevice: Array.from(deviceMap.entries())
      .map(([device, visits]) => ({
        device,
        visits,
        sharePercent: round1((visits / totalVisits) * 100),
      }))
      .sort((a, b) => b.visits - a.visits),
    topPages: Array.from(pageMap.entries())
      .map(([path, visits]) => ({ path, visits }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 12),
    dailySeries: Array.from(dailyMap.entries())
      .map(([date, agg]) => ({ date, visits: agg.visits, conversions: agg.conversions }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-30),
    isRealDataOnly: true,
    lastEventAt,
  };
}

export interface GlobalPromotionReportInput {
  generatedAt: string;
  baseSiteUrl: string;
  platforms: PromotionPlatform[];
  connectedAccounts: ConnectedAccountPublic[];
  communities: PromotionCommunity[];
  campaigns: PromotionCampaign[];
  posts: PromotionPost[];
  traffic: RealTrafficAnalyticsSummary;
  adsterraRevenue: AdsterraRevenueSnapshot;
  executedTests: Array<{
    name: string;
    status: 'PASS' | 'FAIL' | 'SKIPPED';
    detail: string;
  }>;
  knownLimitations: string[];
}

export function formatGlobalPromotionReportTxt(input: GlobalPromotionReportInput): string {
  const directApiPlatforms = input.platforms.filter((p) => p.publishMode === 'direct_api');
  const approvalPlatforms = input.platforms.filter(
    (p) => p.publishMode === 'oauth_approval_required' || p.requiresAppReview
  );
  const manualPlatforms = input.platforms.filter((p) => p.publishMode !== 'direct_api');
  const verifiedConnected = input.connectedAccounts.filter((a) => a.status === 'connected');
  const allowedCommunities = input.communities.filter((c) => c.promotionPolicy === 'allowed');
  const restrictedCommunities = input.communities.filter((c) => c.promotionPolicy === 'restricted');
  const prohibitedCommunities = input.communities.filter((c) => c.promotionPolicy === 'prohibited');

  const lines: string[] = [
    '================================================================================',
    'DABERHA AI GLOBAL PROMOTION ENGINE — OFFICIAL SYSTEM & OPERATIONS REPORT',
    'تقرير نظام محرك الترويج والانتشار العالمي الذكي لمنصة DABERHA AI',
    '================================================================================',
    `Generated At (UTC) : ${input.generatedAt}`,
    `Target Platform URL: ${input.baseSiteUrl}`,
    `Total Discovered Platforms : ${input.platforms.length}`,
    `Actually Verified Connected Accounts: ${verifiedConnected.length}`,
    `Direct Official API Platforms Supported: ${directApiPlatforms.length}`,
    `Platforms Requiring OAuth / Editorial Approval: ${approvalPlatforms.length}`,
    `Manual Publish Handoff Platforms: ${manualPlatforms.length}`,
    `Discovered Communities: ${input.communities.length} (Allowed: ${allowedCommunities.length}, Restricted: ${restrictedCommunities.length}, Prohibited/Blocked: ${prohibitedCommunities.length})`,
    `Configured Campaigns: ${input.campaigns.length}`,
    `Prepared / Scheduled / Published Posts: ${input.posts.length}`,
    `Real Tracked UTM Visits (Zero Fabrication): ${input.traffic.totalVisits}`,
    `Adsterra Official Revenue API Connected: ${input.adsterraRevenue.apiConnected ? 'YES (Actual API Data)' : 'NO (Not Connected — Zero Fabricated Revenue)'}`,
    '',
    '--------------------------------------------------------------------------------',
    '1. ALL DISCOVERED PROMOTION PLATFORMS (BY CATEGORY)',
    'جميع المنصات المكتشفة والمصنّفة ضمن الفئات الـ 13',
    '--------------------------------------------------------------------------------',
  ];

  for (const cat of PROMOTION_PLATFORM_CATEGORIES) {
    const items = input.platforms.filter((p) => p.category === cat.id);
    lines.push(`\n[${cat.labelEn} — ${cat.labelAr}] (${items.length})`);
    if (items.length === 0) {
      lines.push('  - (No platforms currently listed in this category)');
    } else {
      for (const p of items) {
        lines.push(
          `  - ${p.name} (${p.slug}) | Mode: ${p.publishMode} | API: ${p.officialApiType} | URL: ${p.websiteUrl}`
        );
      }
    }
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '2. ACTUALLY CONNECTED & LIVE-VERIFIED PLATFORMS',
    'المنصات التي تم ربطها فعلياً والتحقق منها بنجاح',
    '--------------------------------------------------------------------------------'
  );
  if (verifiedConnected.length === 0) {
    lines.push(
      '  NONE (0 platforms currently connected with live verified credentials).',
      '  ملاحظة صريحة: لم يتم ادّعاء ربط أي منصة دون مفاتيح API رسمية صالحة ومُتحقق منها فعلياً.',
      '  يمكن للأدمن إدخال مفاتيح API الرسمية من تبويب Connected Accounts وتنفيذ فحص اتصال حي فوري.'
    );
  } else {
    for (const acc of verifiedConnected) {
      lines.push(
        `  - ${acc.platformName} (${acc.platformSlug}) | Target: ${acc.targetChannelOrHandle || 'Account Default'} | Key Hint: ${acc.maskedSecretHint} | Verified At: ${acc.lastVerifiedAt || 'N/A'}`
      );
    }
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '3. PLATFORMS REQUIRING OFFICIAL OAUTH / API APPROVAL OR EDITORIAL REVIEW',
    'المنصات التي تحتاج موافقة أو API رسمي أو مراجعة تحريرية',
    '--------------------------------------------------------------------------------'
  );
  for (const p of approvalPlatforms) {
    lines.push(`  - ${p.name} (${p.slug}): ${p.policyNotesEn}`);
    lines.push(`    AR: ${p.policyNotesAr}`);
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '4. DIRECT OFFICIAL API PUBLISH PLATFORMS (READY UPON CREDENTIAL VERIFICATION)',
    'المنصات الجاهزة للنشر المباشر عبر API الرسمي فور ربط الحساب',
    '--------------------------------------------------------------------------------'
  );
  for (const p of directApiPlatforms) {
    lines.push(
      `  - ${p.name} (${p.slug}) | Official Connector: ${p.officialApiType} | Max Chars: ${p.characterLimit}`
    );
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '5. MANUAL PUBLISHING HANDOFF PLATFORMS (PRE-FILLED LINK + COPY PACKAGE)',
    'المنصات الجاهزة للنشر اليدوي السريع (رابط مشاركة مجهّز + نص وهاشتاغات وUTM)',
    '--------------------------------------------------------------------------------'
  );
  for (const p of manualPlatforms) {
    lines.push(
      `  - ${p.name} (${p.slug}) | Official Compose/Submit URL: ${p.submitOrShareUrl}`
    );
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '6. ACTIVE COMMUNITIES COMPLIANCE SUMMARY',
    'ملخص المجتمعات النشطة وسياسات الترويج (حظر تلقائي للمجتمعات المانعة)',
    '--------------------------------------------------------------------------------'
  );
  for (const comm of input.communities) {
    lines.push(
      `  - ${comm.name} [${comm.promotionPolicy.toUpperCase()}] (${comm.platformSlug}) | Activity: ${comm.activityLevel} | URL: ${comm.url}`
    );
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '7. EXECUTED TESTS & VERIFICATION RESULTS',
    'الاختبارات المنفذة ونتائجها الفعلية',
    '--------------------------------------------------------------------------------'
  );
  if (input.executedTests.length === 0) {
    lines.push('  - No automated test results attached to this snapshot.');
  } else {
    for (const t of input.executedTests) {
      lines.push(`  - [${t.status}] ${t.name}: ${t.detail}`);
    }
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '8. REMAINING ERRORS, LIMITATIONS & COMPLIANCE BOUNDARIES',
    'المشاكل أو القيود المتبقية وحدود الامتثال',
    '--------------------------------------------------------------------------------'
  );
  const limitations =
    input.knownLimitations.length > 0
      ? input.knownLimitations
      : [
          'External social platforms requiring OAuth App Review (Meta/Facebook/Instagram, TikTok, YouTube, X, LinkedIn, Reddit, Pinterest) cannot auto-publish until the platform owner registers an official OAuth app and passes review; manual handoff compose URLs are fully operational.',
          'Actual Adsterra USD revenue, RPM, and CTR require an official Adsterra Publisher API Key configured in Revenue Analytics; until connected, the system displays real on-site ad impression telemetry only and strictly refuses to fabricate USD revenue.',
          'Community live member counts are not scraped via anti-bot bypasses; unverified counts are honestly displayed as null / "يُتحقق منها مباشرة على المنصة".',
          'Short promo video generation creates complete vertical/horizontal storyboards, scene timings, voiceover scripts, and captions ($0 cost) rather than calling paid video synthesis APIs without approval.',
        ];
  for (const item of limitations) {
    lines.push(`  - ${item}`);
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '9. SYSTEM OPERATIONS PLAN (LEGAL, POLICY-COMPLIANT GLOBAL GROWTH)',
    'خطة تشغيل النظام وتحقيق زيارات وأرباح حقيقية متوافقة مع السياسات',
    '--------------------------------------------------------------------------------',
    '  Phase 1 — Immediate Verified Connectors (Day 1):',
    '    1) Connect official Telegram Bot + Channel, Discord Webhook, Dev.to API, Hashnode PAT, Mastodon Token, and Bluesky App Password in Admin -> GLOBAL PROMOTION -> Connected Accounts.',
    '    2) Verify each connection using the live "Test Connection" button (AES-256-GCM encrypted at rest on server).',
    '    3) Optionally enter your official Adsterra Publisher API Key in Revenue Analytics to sync actual USD earnings, RPM, and CTR without touching existing Adsterra placement settings.',
    '  Phase 2 — Evergreen Organic Discovery Directories (Week 1):',
    '    1) Submit DABERHA AI manually (using prepared UTM links) to Futurepedia, There\'s An AI For That, Toolify AI, AlternativeTo, SaaSHub, BetaList, and Product Hunt.',
    '    2) Publish Android 1.0.3 campaign posts to r/androidapps ([DEV] tag) and Show HN following community rules.',
    '  Phase 3 — Sustainable Weekly Multi-Language Content Cadence (Ongoing):',
    '    1) Use Content Generator ($0 free AI engines + free promo image generator) to produce Arabic, English, French, and Spanish posts with unique campaign UTM links.',
    '    2) Schedule 2-3 high-value educational posts per day respecting daily rate caps and 72-hour anti-duplicate protection.',
    '    3) Review Traffic Analytics & AI Growth Assistant weekly reports to focus effort on highest-engagement countries and sources.',
    '  Strict Compliance Guarantee:',
    '    - ZERO fake traffic, ZERO bots, ZERO click-exchange, ZERO ad-click encouragement, ZERO anti-bot bypasses, ZERO hidden ads.',
    '    - Existing website features, user accounts, database schema, Firebase config, and Adsterra ad placement settings remain 100% untouched.',
    '================================================================================',
    'END OF REPORT — DABERHA AI GLOBAL PROMOTION ENGINE',
    '================================================================================'
  );

  return lines.join('\n');
}
