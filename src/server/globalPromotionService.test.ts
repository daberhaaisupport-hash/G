import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describe, it } from 'node:test';
import {
  decryptPromotionSecretObject,
  encryptPromotionSecretObject,
  maskSecretHint,
} from './globalPromotionVault.ts';
import {
  generateAndSaveGlobalPromotionReport,
  getAdsterraRevenueAnalytics,
  listPromotionCommunities,
  listPromotionPlatforms,
  resolveSafeGlobalPromotionReportPath,
} from './globalPromotionService.ts';
import { containsUnredactedSecrets } from '../utils/issueExporterLogic.ts';

describe('DABERHA AI Global Promotion Engine — Vault, Security & Report Integration', () => {
  it('encrypts platform tokens with AES-256-GCM so ciphertext never leaks plaintext', () => {
    const secretPayload = {
      botToken: '123456789:AAFakeSecretTokenForUnitTestOnly9999',
      chatId: '@daberha_test_channel',
    };
    const envelope = encryptPromotionSecretObject(secretPayload);
    const serialized = JSON.stringify(envelope);

    assert.equal(envelope.cipher, 'aes-256-gcm');
    assert.equal(serialized.includes(secretPayload.botToken), false);
    assert.equal(serialized.includes('@daberha_test_channel'), false);

    const decrypted = decryptPromotionSecretObject<typeof secretPayload>(envelope);
    assert.deepEqual(decrypted, secretPayload);
    assert.equal(maskSecretHint(secretPayload.botToken), '••••9999');
  });

  it('loads all 38+ seeded platforms and communities from PostgreSQL without mutating Adsterra settings', async () => {
    const [platforms, communities, revenueData] = await Promise.all([
      listPromotionPlatforms(),
      listPromotionCommunities(),
      getAdsterraRevenueAnalytics(),
    ]);

    assert.ok(platforms.length >= 38, `Expected >= 38 platforms, got ${platforms.length}`);
    assert.ok(communities.length >= 18, `Expected >= 18 communities, got ${communities.length}`);
    assert.ok(communities.some((c) => c.promotionPolicy === 'prohibited'));
    assert.ok(revenueData.siteUnitsOverview.summary.totalUnitsCount >= 1);
    if (!revenueData.revenue.apiConnected) {
      assert.equal(revenueData.revenue.totals.revenueUsd, null);
      assert.equal(revenueData.revenue.dataMode, 'not_connected_no_revenue_claimed');
    }
  });

  it('generates DABERHA_GLOBAL_PROMOTION_REPORT.txt inside server-reports with zero leaked secrets', async () => {
    const result = await generateAndSaveGlobalPromotionReport('axr5984@gmail.com');
    const safePath = resolveSafeGlobalPromotionReportPath();
    assert.equal(result.filePath, safePath);
    assert.equal(result.fileName, 'DABERHA_GLOBAL_PROMOTION_REPORT.txt');
    assert.ok(result.sizeBytes > 2500);
    assert.equal(containsUnredactedSecrets(result.content), false);

    const onDisk = await fs.readFile(safePath, 'utf8');
    assert.equal(onDisk, result.content);
    assert.ok(onDisk.includes('1. ALL DISCOVERED PROMOTION PLATFORMS'));
    assert.ok(onDisk.includes('2. ACTUALLY CONNECTED & LIVE-VERIFIED PLATFORMS'));
    assert.ok(onDisk.includes('9. SYSTEM OPERATIONS PLAN'));
  });

  it('blocks unauthenticated access to /api/promotion/admin/* and prevents leakage in /api/public/config', async () => {
    const base = 'http://127.0.0.1:3000';
    let reachable = false;
    try {
      const health = await fetch(`${base}/api/health`);
      reachable = health.ok;
    } catch {
      reachable = false;
    }
    if (!reachable) return;

    const endpoints = [
      '/api/promotion/admin/overview',
      '/api/promotion/admin/platforms',
      '/api/promotion/admin/accounts',
      '/api/promotion/admin/revenue',
      '/api/promotion/admin/report/download',
    ];
    for (const ep of endpoints) {
      const res = await fetch(`${base}${ep}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated GET ${ep}, got ${res.status}`);
    }

    const pubRes = await fetch(`${base}/api/public/config`);
    assert.equal(pubRes.status, 200);
    const pubJson = (await pubRes.json()) as { settings?: Record<string, string> };
    const leakedKeys = Object.keys(pubJson.settings || {}).filter((k) =>
      k.startsWith('global_promo_')
    );
    assert.deepEqual(leakedKeys, [], 'global_promo_* keys must NEVER appear in /api/public/config');
  });
});
