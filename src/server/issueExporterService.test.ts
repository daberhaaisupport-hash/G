import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { closePool, db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { issueMobileAuthBridgeCode } from './mobileAuthBridge.ts';
import { REPORTS_DIR } from './issueExporterService.ts';
import { LATEST_REPORT_FILENAME, containsUnredactedSecrets } from '../utils/issueExporterLogic.ts';

const BASE_URL = 'http://localhost:3000';

after(async () => {
  await closePool();
});

test('Admin Issues Exporter enforces strict auth (401 unauthenticated) and blocks path traversal', async () => {
  const unauthStart = await fetch(`${BASE_URL}/api/admin/issues-exporter/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({}),
  });
  assert.equal(unauthStart.status, 401);

  const unauthDownload = await fetch(`${BASE_URL}/api/admin/issues-exporter/download`);
  assert.equal(unauthDownload.status, 401);
});

test('Admin Issues Exporter runs real 17-source read-only scan, preserves prior reports, and outputs clean redacted TXT', async () => {
  const [adminUser] = await db
    .select({ id: users.id, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.role, 'admin'))
    .limit(1);
  assert.ok(adminUser, 'At least one admin user must exist in DB');

  const bridge = await issueMobileAuthBridgeCode(adminUser.id, '/admin');
  const exchRes = await fetch(`${BASE_URL}/api/auth/mobile-bridge/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ code: bridge.code }),
  });
  assert.equal(exchRes.status, 200);
  const exchData = (await exchRes.json()) as { authenticated: boolean; token: string };
  assert.equal(exchData.authenticated, true);
  assert.ok(exchData.token);

  const authHeaders = {
    Authorization: `Bearer ${exchData.token}`,
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };

  try {
    // Path traversal test even as authenticated admin
    const traversalRes = await fetch(
      `${BASE_URL}/api/admin/issues-exporter/download/${encodeURIComponent('..%2F.env')}`,
      { headers: authHeaders }
    );
    assert.equal(traversalRes.status, 404);

    // Start live export job
    const startRes = await fetch(`${BASE_URL}/api/admin/issues-exporter/start`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(startRes.status, 202);
    const startJson = (await startRes.json()) as { ok: boolean; job: { jobId: string; totalSteps: number } };
    assert.equal(startJson.ok, true);
    assert.match(startJson.job.jobId, /^exp_[a-f0-9]{16}$/);
    assert.equal(startJson.job.totalSteps, 17);

    // Poll until completed
    interface PollJobSnapshot {
      status: string;
      progressPercent: number;
      sources: unknown[];
      inaccessibleSources: unknown[];
      summary: { sourcesTotal: number; sourcesCompleted: number; totalIssues: number };
      reportMeta: { fileName: string; sizeBytes: number };
    }

    let finalJob: PollJobSnapshot | null = null;

    for (let attempt = 0; attempt < 90; attempt++) {
      const pollRes = await fetch(
        `${BASE_URL}/api/admin/issues-exporter/jobs/${encodeURIComponent(startJson.job.jobId)}`,
        { headers: authHeaders }
      );
      assert.equal(pollRes.status, 200);
      const pollJson = (await pollRes.json()) as { ok: boolean; job: PollJobSnapshot | null };
      assert.equal(pollJson.ok, true);
      finalJob = pollJson.job;
      if (finalJob && finalJob.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 400));
    }

    assert.ok(finalJob);
    assert.equal(finalJob.status, 'completed');
    assert.equal(finalJob.progressPercent, 100);
    assert.equal(finalJob.summary.sourcesTotal, 17);
    assert.ok(finalJob.summary.sourcesCompleted >= 16);
    assert.ok(finalJob.inaccessibleSources.length >= 4);
    assert.ok(finalJob.reportMeta.sizeBytes > 1000);

    // Download canonical TXT report
    const dlRes = await fetch(`${BASE_URL}/api/admin/issues-exporter/download`, {
      headers: authHeaders,
    });
    assert.equal(dlRes.status, 200);
    assert.ok((dlRes.headers.get('content-disposition') || '').includes(LATEST_REPORT_FILENAME));
    assert.ok((dlRes.headers.get('content-type') || '').includes('text/plain'));

    const reportText = await dlRes.text();
    assert.ok(reportText.includes('DABERHA AI – COMPLETE ERROR & ISSUE EXPORTER REPORT'));
    assert.ok(reportText.includes('1. الملخص التنفيذي الإجمالي'));
    assert.ok(reportText.includes('2. قائمة المشاكل والتحذيرات بالتفصيل'));
    assert.ok(reportText.includes('3. المشاكل التي تعذر التحقق منها'));
    assert.ok(reportText.includes('4. المصادر والملفات التي تم فحصها فعلياً'));
    assert.ok(reportText.includes('5. المصادر التي تعذر الوصول إليها'));
    assert.equal(containsUnredactedSecrets(reportText), false);

    // Verify archived file exists on disk alongside canonical latest file
    const latestFile = path.resolve(REPORTS_DIR, LATEST_REPORT_FILENAME);
    const archivedFile = path.resolve(REPORTS_DIR, finalJob.reportMeta.fileName);
    assert.equal(fs.existsSync(latestFile), true);
    assert.equal(fs.existsSync(archivedFile), true);

    // List saved reports includes our archive
    const listRes = await fetch(`${BASE_URL}/api/admin/issues-exporter/reports`, {
      headers: authHeaders,
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      latestExists: boolean;
      reports: Array<{ fileName: string }>;
    };
    assert.equal(listJson.latestExists, true);
    assert.ok(listJson.reports.some((r) => r.fileName === finalJob!.reportMeta.fileName));
  } finally {
    await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: authHeaders,
    });
  }
});
