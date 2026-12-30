import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LATEST_REPORT_FILENAME,
  buildArchivedReportFileName,
  buildExportSummary,
  containsUnredactedSecrets,
  formatCompleteIssuesReportTxt,
  isSafeReportFileName,
  normalizeAndDeduplicateIssues,
  redactSensitiveText,
  type ExportedIssue,
} from './issueExporterLogic';

test('redactSensitiveText strips API keys, JWTs, cookies, DB credentials, PEM keys, emails, and phones', () => {
  const sample = [
    'Error calling Gemini with key=AIzaSyA1234567890abcdef1234567890abcd',
    'OpenAI header Authorization: Bearer sk-proj-abcdef1234567890XYZ999',
    'Groq token gsk_1234567890abcdefghijklmno and Nvidia nvapi-abcdef123456789012345',
    'Google OAuth client_secret="GOCSPX-secretValue1234567890"',
    'Database postgres://admin_user:SuperSecretP@ss@10.0.0.5:5432/daberha',
    'Set-Cookie: daberha_session=abc987def654; HttpOnly; Secure',
    'JWT: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
    'User email: test.user@example.com phone: +964 770 123 4567',
    '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC\n-----END PRIVATE KEY-----',
    'Technical context preserved: src/server/routes/authRoutes.ts:1142 TS2345',
  ].join('\n');

  const redacted = redactSensitiveText(sample);

  assert.equal(containsUnredactedSecrets(redacted), false);
  assert.equal(redacted.includes('AIzaSy'), false);
  assert.equal(redacted.includes('sk-proj-'), false);
  assert.equal(redacted.includes('gsk_123'), false);
  assert.equal(redacted.includes('nvapi-'), false);
  assert.equal(redacted.includes('GOCSPX-'), false);
  assert.equal(redacted.includes('SuperSecretP@ss'), false);
  assert.equal(redacted.includes('abc987def654'), false);
  assert.equal(redacted.includes('eyJhbGci'), false);
  assert.equal(redacted.includes('test.user@example.com'), false);
  assert.equal(redacted.includes('+964 770 123 4567'), false);
  assert.equal(redacted.includes('MIIEvQIBADAN'), false);
  // Technical error context MUST remain intact!
  assert.equal(redacted.includes('src/server/routes/authRoutes.ts:1142 TS2345'), true);
  assert.equal(redacted.includes('[REDACTED]'), true);
});

test('normalizeAndDeduplicateIssues merges identical findings, keeps multiple logReferences, and enforces Warning rule', () => {
  const raw: ExportedIssue[] = [
    {
      title: 'Missing Windows Desktop binary',
      category: 'Windows Desktop / Tauri',
      severity: 'Warning',
      environment: 'Development',
      description: 'EXE installer has not been compiled yet.',
      originalErrorMessage: 'No .exe or .msi found in windows-app/src-tauri/target',
      file: 'windows-app/src-tauri/tauri.conf.json',
      line: null,
      reproductionSteps: 'Inspect windows-app build output.',
      cause: 'Desktop build paused by user request.',
      userImpact: 'Desktop download unavailable until built.',
      isConfirmedError: true, // Intentionally wrong: must be downgraded to false because severity === Warning
      previouslyFixed: false,
      status: 'In Progress',
      suggestedFix: 'Run GitHub Actions Windows build workflow.',
      sourceId: 'windows_tauri',
      logReferences: ['windows_tauri:check-1'],
    },
    {
      title: 'Missing Windows Desktop binary',
      category: 'Windows Desktop / Tauri',
      severity: 'Warning',
      environment: 'Development',
      description: 'Duplicate finding from second source.',
      originalErrorMessage: 'No .exe or .msi found in windows-app/src-tauri/target (confirmed again)',
      file: 'windows-app/src-tauri/tauri.conf.json',
      line: null,
      reproductionSteps: 'Inspect windows-app build output.',
      cause: 'Desktop build paused by user request.',
      userImpact: 'Desktop download unavailable until built.',
      isConfirmedError: false,
      previouslyFixed: false,
      status: 'In Progress',
      suggestedFix: 'Run GitHub Actions Windows build workflow.',
      sourceId: 'known_warnings',
      logReferences: ['known_warnings:check-2'],
    },
    {
      title: 'Confirmed API failure',
      category: 'Backend & API Routes',
      severity: 'High',
      environment: 'Development',
      description: 'Route threw 500 for user@example.com',
      originalErrorMessage: 'HTTP 500 with Bearer secret_token_1234567890',
      file: 'src/server/routes/aiRoutes.ts',
      line: 120,
      reproductionSteps: 'POST /api/ai/test',
      cause: 'Unhandled upstream timeout.',
      userImpact: 'Request fails.',
      isConfirmedError: true,
      previouslyFixed: false,
      status: 'Open',
      suggestedFix: 'Add timeout fallback.',
      sourceId: 'backend_api',
      logReferences: ['monitoring:issue-42'],
    },
  ];

  const deduped = normalizeAndDeduplicateIssues(raw);
  assert.equal(deduped.length, 2);
  // High confirmed error sorted before Warning
  assert.equal(deduped[0].severity, 'High');
  assert.equal(deduped[0].serialNumber, 1);
  assert.equal(deduped[0].description.includes('user@example.com'), false);
  assert.equal(deduped[0].originalErrorMessage.includes('secret_token_1234567890'), false);

  // Deduplicated Warning keeps BOTH log references and enforces isConfirmedError === false
  assert.equal(deduped[1].severity, 'Warning');
  assert.equal(deduped[1].isConfirmedError, false);
  assert.deepEqual(deduped[1].logReferences, ['windows_tauri:check-1', 'known_warnings:check-2']);
});

test('isSafeReportFileName blocks path traversal and accepts canonical & archived report filenames', () => {
  assert.equal(isSafeReportFileName(LATEST_REPORT_FILENAME), true);
  const archived = buildArchivedReportFileName(new Date('2026-12-20T15:30:45Z'), 'a1b2c3');
  assert.equal(archived, 'DABERHA_AI_COMPLETE_ISSUES_REPORT_20261220_153045_a1b2c3.txt');
  assert.equal(isSafeReportFileName(archived), true);

  assert.equal(isSafeReportFileName('../.env'), false);
  assert.equal(isSafeReportFileName('DABERHA_AI_COMPLETE_ISSUES_REPORT.txt/../../etc/passwd'), false);
  assert.equal(isSafeReportFileName('random.txt'), false);
  assert.equal(isSafeReportFileName(''), false);
});

test('formatCompleteIssuesReportTxt includes all required sections and zero leaked secrets', () => {
  const issues = normalizeAndDeduplicateIssues([
    {
      title: 'TypeScript strict check sample',
      category: 'TypeScript & JavaScript',
      severity: 'Medium',
      environment: 'Development',
      description: 'Sample issue',
      originalErrorMessage: 'TS2322 with token=sk-test-secretvalue123456789',
      file: 'src/App.tsx',
      line: 42,
      reproductionSteps: 'Run npx tsc --noEmit',
      cause: 'Type mismatch',
      userImpact: 'Build warning',
      isConfirmedError: true,
      previouslyFixed: false,
      status: 'Open',
      suggestedFix: 'Align type',
      sourceId: 'typescript',
      logReferences: ['tsc:run-1'],
    },
    {
      title: 'Unverified remote log check',
      category: 'Production Logs',
      severity: 'Warning',
      environment: 'Production',
      description: 'Cannot verify live prod logs from local dev.',
      originalErrorMessage: 'Unavailable',
      file: 'Cloud Run Production',
      line: null,
      reproductionSteps: 'Inspect GCP Cloud Logging.',
      cause: 'No direct prod log access in local container.',
      userImpact: 'None directly.',
      isConfirmedError: false,
      previouslyFixed: false,
      status: 'Unverified',
      suggestedFix: 'Check Cloud Logging console.',
      sourceId: 'inaccessible',
      logReferences: ['env:boundary'],
    },
  ]);

  const inspectedSources = [
    {
      id: 'typescript',
      nameAr: 'فحص TypeScript',
      nameEn: 'TypeScript Compiler',
      category: 'TypeScript & JavaScript',
      status: 'completed' as const,
      environment: 'Development' as const,
      durationMs: 1200,
      itemsChecked: 100,
      errorsFound: 1,
      warningsFound: 0,
      filesInspected: ['tsconfig.json', 'src/App.tsx'],
      note: 'Completed via tsc --noEmit',
    },
  ];
  const inaccessibleSources = [
    {
      nameAr: 'سجلات Google Cloud Logging للإنتاج',
      nameEn: 'Production Cloud Run Logs',
      environment: 'Production' as const,
      reason: 'غير متاحة مباشرة من داخل بيئة التطوير المحلية.',
    },
  ];

  const summary = buildExportSummary(issues, inspectedSources, inaccessibleSources);
  const txt = formatCompleteIssuesReportTxt({
    reportTitle: 'DABERHA AI – Complete Error & Issue Exporter',
    generatedAtIso: '2026-12-20T15:30:00.000Z',
    generatedAtLocal: '2026-12-20 15:30:00',
    projectVersion: '0.0.0',
    androidVersion: '1.0.3',
    windowsDesktopVersion: '1.0.0',
    scanEnvironment: 'Development (Google AI Studio Container)',
    nodeVersion: 'v22.24.0',
    summary,
    issues,
    unverifiedIssues: issues.filter((i) => i.status === 'Unverified'),
    inspectedSources,
    inaccessibleSources,
    inspectedFiles: ['tsconfig.json', 'src/App.tsx'],
  });

  assert.equal(containsUnredactedSecrets(txt), false);
  assert.equal(txt.includes('DABERHA AI – COMPLETE ERROR & ISSUE EXPORTER REPORT'), true);
  assert.equal(txt.includes('1. الملخص التنفيذي الإجمالي'), true);
  assert.equal(txt.includes('2. قائمة المشاكل والتحذيرات بالتفصيل'), true);
  assert.equal(txt.includes('3. المشاكل التي تعذر التحقق منها'), true);
  assert.equal(txt.includes('4. المصادر والملفات التي تم فحصها فعلياً'), true);
  assert.equal(txt.includes('5. المصادر التي تعذر الوصول إليها'), true);
  assert.equal(txt.includes('[REDACTED]'), true);
});
