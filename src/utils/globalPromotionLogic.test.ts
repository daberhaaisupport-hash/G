import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PROMOTION_PLATFORM_CATEGORIES,
  SEED_ACTIVE_COMMUNITIES,
  SEED_PROMOTION_PLATFORMS,
  SEED_STARTER_CAMPAIGNS,
  aggregateRealTrafficAnalytics,
  buildManualPublishUrl,
  buildUtmTrackingUrl,
  canPublishToCommunity,
  checkDailyPostingLimit,
  computePostContentHash,
  detectDuplicatePost,
  formatGlobalPromotionReportTxt,
  validateSafeExternalUrl,
  type PromotionTrafficEvent,
} from './globalPromotionLogic.ts';
import { containsUnredactedSecrets } from './issueExporterLogic.ts';

describe('DABERHA AI Global Promotion Engine — Pure Logic', () => {
  it('covers all 13 required platform categories with real seeded platforms', () => {
    assert.equal(PROMOTION_PLATFORM_CATEGORIES.length, 13);
    assert.ok(SEED_PROMOTION_PLATFORMS.length >= 35, 'Expected rich catalog of >= 35 global platforms');
    for (const cat of PROMOTION_PLATFORM_CATEGORIES) {
      const count = SEED_PROMOTION_PLATFORMS.filter((p) => p.category === cat.id).length;
      assert.ok(count >= 1, `Category ${cat.id} must have at least 1 real platform`);
    }
    assert.equal(SEED_STARTER_CAMPAIGNS.length, 6);
  });

  it('rejects private/loopback/non-HTTPS URLs to prevent SSRF', () => {
    assert.equal(validateSafeExternalUrl('https://daberha.ai/tools').valid, true);
    assert.equal(validateSafeExternalUrl('http://daberha.ai/tools').valid, false);
    assert.equal(validateSafeExternalUrl('https://localhost:3000/admin').valid, false);
    assert.equal(validateSafeExternalUrl('https://127.0.0.1/secret').valid, false);
    assert.equal(validateSafeExternalUrl('https://169.254.169.254/latest/meta-data/').valid, false);
    assert.equal(validateSafeExternalUrl('https://10.0.0.5/internal').valid, false);
    assert.equal(validateSafeExternalUrl('javascript:alert(1)').valid, false);
  });

  it('builds sanitized UTM tracking URLs and official manual share URLs', () => {
    const utmUrl = buildUtmTrackingUrl('https://daberha.ai', {
      landingPath: '/download',
      source: 'Reddit / Android',
      medium: 'community_post',
      campaign: 'DABERHA Android 1.0.3',
      content: 'dev_release',
    });
    const parsed = new URL(utmUrl);
    assert.equal(parsed.pathname, '/download');
    assert.equal(parsed.searchParams.get('utm_source'), 'reddit_android');
    assert.equal(parsed.searchParams.get('utm_campaign'), 'daberha_android_1_0_3');

    const redditShare = buildManualPublishUrl('reddit', {
      url: utmUrl,
      title: 'DABERHA AI 1.0.3',
      body: 'Free multilingual AI platform',
      hashtags: ['AI', '#Android'],
    });
    assert.ok(redditShare.startsWith('https://www.reddit.com/submit?url='));

    const xShare = buildManualPublishUrl('x', {
      url: utmUrl,
      title: 'DABERHA AI',
      body: 'Try DABERHA AI',
    });
    assert.ok(xShare.startsWith('https://x.com/intent/tweet?text='));
  });

  it('strictly blocks auto-publishing to prohibited or restricted communities', () => {
    const prohibited = SEED_ACTIVE_COMMUNITIES.find((c) => c.promotionPolicy === 'prohibited');
    const restricted = SEED_ACTIVE_COMMUNITIES.find((c) => c.promotionPolicy === 'restricted');
    const allowed = SEED_ACTIVE_COMMUNITIES.find((c) => c.promotionPolicy === 'allowed');
    assert.ok(prohibited && restricted && allowed);

    assert.equal(canPublishToCommunity(prohibited, 'direct_api').allowed, false);
    assert.equal(canPublishToCommunity(prohibited, 'manual').allowed, false);
    assert.equal(canPublishToCommunity(restricted, 'direct_api').allowed, false);
    assert.equal(canPublishToCommunity(restricted, 'manual').allowed, true);
    assert.equal(canPublishToCommunity(allowed, 'direct_api').allowed, true);
  });

  it('enforces daily posting limits and duplicate post cooldown', () => {
    const now = '2026-12-21T12:00:00.000Z';
    const recentPosts = [
      { platformSlug: 'telegram', status: 'published' as const, publishedAt: '2026-12-21T10:00:00.000Z' },
      { platformSlug: 'telegram', status: 'published' as const, publishedAt: '2026-12-21T11:00:00.000Z' },
    ];
    const blocked = checkDailyPostingLimit(recentPosts, 'telegram', 2, 10, now);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.platformPublishedLast24h, 2);

    const otherAllowed = checkDailyPostingLimit(recentPosts, 'discord', 2, 10, now);
    assert.equal(otherAllowed.allowed, true);

    const h1 = computePostContentHash('telegram', 'Hello DABERHA AI', 'Visit now!');
    const h2 = computePostContentHash('telegram', '  hello   daberha ai ', 'visit   now!');
    assert.equal(h1, h2);

    const dupCheck = detectDuplicatePost(
      [{ id: 'p1', contentHash: h1, status: 'published', createdAt: now, publishedAt: now }],
      h2,
      72,
      now
    );
    assert.equal(dupCheck.isDuplicate, true);
    assert.equal(dupCheck.matchingPostId, 'p1');
  });

  it('aggregates real traffic honestly (zeros when empty, accurate math when events exist)', () => {
    const empty = aggregateRealTrafficAnalytics([]);
    assert.equal(empty.totalVisits, 0);
    assert.equal(empty.uniqueVisitors, 0);
    assert.equal(empty.totalConversions, 0);
    assert.equal(empty.isRealDataOnly, true);

    const events: PromotionTrafficEvent[] = [
      {
        id: 'e1',
        timestamp: '2026-12-21T10:00:00.000Z',
        visitorHash: 'v1',
        sessionId: 's1',
        utmSource: 'telegram',
        utmMedium: 'organic_promo',
        utmCampaign: 'daberha_global_intro',
        utmContent: 'p1',
        utmTerm: '',
        landingPath: '/',
        countryCode: 'IQ',
        countrySource: 'edge_header',
        deviceType: 'mobile',
        referrerHost: 't.me',
        durationSec: 60,
        engaged: true,
        convertedSignup: true,
      },
      {
        id: 'e2',
        timestamp: '2026-12-21T11:00:00.000Z',
        visitorHash: 'v1',
        sessionId: 's2',
        utmSource: 'telegram',
        utmMedium: 'organic_promo',
        utmCampaign: 'daberha_global_intro',
        utmContent: 'p1',
        utmTerm: '',
        landingPath: '/tools',
        countryCode: 'IQ',
        countrySource: 'edge_header',
        deviceType: 'desktop',
        referrerHost: 't.me',
        durationSec: 20,
        engaged: true,
        convertedSignup: false,
      },
      {
        id: 'e3',
        timestamp: '2026-12-21T11:30:00.000Z',
        visitorHash: 'v2',
        sessionId: 's3',
        utmSource: 'reddit',
        utmMedium: 'community_post',
        utmCampaign: 'daberha_android_103',
        utmContent: 'p2',
        utmTerm: '',
        landingPath: '/download',
        countryCode: 'US',
        countrySource: 'edge_header',
        deviceType: 'mobile',
        referrerHost: 'reddit.com',
        durationSec: 5,
        engaged: false,
        convertedSignup: false,
      },
    ];

    const summary = aggregateRealTrafficAnalytics(events);
    assert.equal(summary.totalVisits, 3);
    assert.equal(summary.uniqueVisitors, 2);
    assert.equal(summary.totalConversions, 1);
    assert.equal(summary.returnRatePercent, 50);
    assert.equal(summary.bySource[0]?.source, 'telegram');
    assert.equal(summary.bySource[0]?.visits, 2);
  });

  it('formats DABERHA_GLOBAL_PROMOTION_REPORT.txt with zero unredacted secrets and honest connected status', () => {
    const txt = formatGlobalPromotionReportTxt({
      generatedAt: '2026-12-21T12:00:00.000Z',
      baseSiteUrl: 'https://daberha.ai',
      platforms: SEED_PROMOTION_PLATFORMS,
      connectedAccounts: [],
      communities: SEED_ACTIVE_COMMUNITIES,
      campaigns: SEED_STARTER_CAMPAIGNS,
      posts: [],
      traffic: aggregateRealTrafficAnalytics([]),
      adsterraRevenue: {
        apiConnected: false,
        apiKeyHint: null,
        lastSyncAt: null,
        lastSyncError: null,
        dataMode: 'not_connected_no_revenue_claimed',
        totals: { revenueUsd: null, impressions: null, clicks: null, ctrPercent: null, rpmUsd: null },
        byCountry: [],
        byPlacement: [],
        byDate: [],
        complianceNoticeAr: 'ملتزم بسياسات Adsterra.',
      },
      executedTests: [{ name: 'Unit Logic Suite', status: 'PASS', detail: 'All assertions passed' }],
      knownLimitations: [],
    });

    assert.ok(txt.includes('DABERHA AI GLOBAL PROMOTION ENGINE'));
    assert.ok(txt.includes('Actually Verified Connected Accounts: 0'));
    assert.ok(txt.includes('1. ALL DISCOVERED PROMOTION PLATFORMS'));
    assert.ok(txt.includes('9. SYSTEM OPERATIONS PLAN'));
    assert.equal(containsUnredactedSecrets(txt), false);
  });
});
