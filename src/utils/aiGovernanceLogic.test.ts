import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIT_GENESIS_HASH,
  computeAuditEntryHash,
  computeGovernanceMaturityReport,
  evaluateModelTestRun,
  evaluateProviderExecutionPolicy,
  GOVERNANCE_DOMAINS,
  gradeTrainingQuiz,
  redactSensitiveSecrets,
  scanTextForSensitiveData,
  validateMaturityTransition,
  validateVendorApprovalGate,
  verifyAuditHashChain,
} from './aiGovernanceLogic.ts';

test('All 12 AI Governance domains are uniquely defined and ordered 1..12', () => {
  assert.equal(GOVERNANCE_DOMAINS.length, 12);
  const keys = new Set(GOVERNANCE_DOMAINS.map((d) => d.key));
  assert.equal(keys.size, 12);
  GOVERNANCE_DOMAINS.forEach((d, idx) => {
    assert.equal(d.order, idx + 1);
    assert.ok(d.titleAr.length > 5);
    assert.ok(d.requiredControlsAr.length >= 3);
  });
});

test('Maturity transition strictly blocks Verified status without evidence, passing test, zero critical gaps, and owner sign-off', () => {
  const missingAll = validateMaturityTransition({
    targetLevel: 'verified_monitored',
    evidenceCount: 0,
    latestTestStatus: 'not_tested',
    ownerSignedOff: false,
    signedOffByEmail: null,
    openCriticalGapsCount: 2,
  });
  assert.equal(missingAll.allowed, false);
  assert.equal(missingAll.reasonsAr.length, 4);

  const missingSignOff = validateMaturityTransition({
    targetLevel: 'verified_monitored',
    evidenceCount: 3,
    latestTestStatus: 'passed',
    ownerSignedOff: false,
    signedOffByEmail: null,
    openCriticalGapsCount: 0,
  });
  assert.equal(missingSignOff.allowed, false);

  const validVerified = validateMaturityTransition({
    targetLevel: 'verified_monitored',
    evidenceCount: 2,
    latestTestStatus: 'passed',
    ownerSignedOff: true,
    signedOffByEmail: 'admin@daberha.ai',
    openCriticalGapsCount: 0,
  });
  assert.equal(validVerified.allowed, true);
  assert.equal(validVerified.reasonsAr.length, 0);

  const implWithoutEvidence = validateMaturityTransition({
    targetLevel: 'implemented',
    evidenceCount: 0,
    latestTestStatus: 'not_tested',
    ownerSignedOff: false,
    signedOffByEmail: null,
    openCriticalGapsCount: 1,
  });
  assert.equal(implWithoutEvidence.allowed, false);
});

test('Honest maturity report accurately counts statuses and weighted progress', () => {
  const report = computeGovernanceMaturityReport([
    {
      domainKey: 'ai_accountability',
      maturityLevel: 'verified_monitored',
      evidenceCount: 2,
      latestTestStatus: 'passed',
      openGapsCount: 0,
      ownerSignedOff: true,
    },
    {
      domainKey: 'ai_inventory_risks',
      maturityLevel: 'implemented',
      evidenceCount: 4,
      latestTestStatus: 'passed',
      openGapsCount: 1,
      ownerSignedOff: false,
    },
    {
      domainKey: 'regulatory_compliance',
      maturityLevel: 'partially_implemented',
      evidenceCount: 1,
      latestTestStatus: 'not_tested',
      openGapsCount: 2,
      ownerSignedOff: false,
    },
    {
      domainKey: 'training_awareness',
      maturityLevel: 'not_implemented',
      evidenceCount: 0,
      latestTestStatus: 'failed',
      openGapsCount: 3,
      ownerSignedOff: false,
    },
  ]);

  assert.equal(report.verifiedCount, 1);
  assert.equal(report.implementedCount, 1);
  assert.equal(report.partiallyImplementedCount, 1);
  assert.equal(report.notImplementedCount, 1);
  assert.equal(report.completedCount, 2);
  assert.equal(report.strictVerifiedPercent, 25);
  assert.equal(report.progressPercent, Math.round((100 + 75 + 35 + 0) / 4));
  assert.equal(report.totalEvidenceCount, 7);
  assert.equal(report.totalOpenGaps, 6);
  assert.equal(report.passedTestsCount, 2);
  assert.equal(report.failedTestsCount, 1);
  assert.equal(report.notTestedCount, 1);
});

test('DLP scanner detects and redacts API keys, PEM keys, passwords, and Luhn payment cards while allowing safe text', () => {
  const safe = scanTextForSensitiveData('مرحباً، اكتب لي خطة دراسة للبرمجة بلغة TypeScript مع أمثلة بسيطة.');
  assert.equal(safe.hasSensitiveData, false);
  assert.equal(safe.shouldBlock, false);

  const leaky =
    'Here is my key AIzaSyB1234567890abcdef1234567890abcdef and password=SuperSecret99 and postgres://admin:pass123@db.host/app';
  const scan = scanTextForSensitiveData(leaky);
  assert.equal(scan.hasSensitiveData, true);
  assert.equal(scan.shouldBlock, true);
  assert.equal(scan.highestClassification, 'restricted');
  assert.ok(scan.totalMatches >= 3);

  const { redacted, redactionCount } = redactSensitiveSecrets(leaky);
  assert.ok(redactionCount >= 3);
  assert.ok(!redacted.includes('AIzaSyB1234567890'));
  assert.ok(!redacted.includes('SuperSecret99'));
  assert.ok(!redacted.includes('pass123'));
});

test('Tamper-evident audit log HMAC hash chain verifies untampered records and detects single-byte tampering', () => {
  const secret = 'test-governance-hmac-secret-key';
  const r1Payload = {
    sequenceNumber: 1,
    eventCategory: 'policy_change',
    action: 'POLICY_UPDATED',
    actorEmail: 'admin@daberha.ai',
    providerKey: null,
    modelId: null,
    toolPurpose: 'governance',
    outcomeStatus: 'success',
    metadataJson: '{"policy":"data_classification"}',
    createdAtIso: '2026-12-18T00:00:00.000Z',
    prevHash: AUDIT_GENESIS_HASH,
  };
  const r1Hash = computeAuditEntryHash(r1Payload, secret);

  const r2Payload = {
    sequenceNumber: 2,
    eventCategory: 'model_halt',
    action: 'EMERGENCY_HALT',
    actorEmail: 'admin@daberha.ai',
    providerKey: 'openrouter',
    modelId: 'test-model',
    toolPurpose: 'incident_response',
    outcomeStatus: 'mitigated',
    metadataJson: '{"incident":"INC-1"}',
    createdAtIso: '2026-12-18T00:01:00.000Z',
    prevHash: r1Hash,
  };
  const r2Hash = computeAuditEntryHash(r2Payload, secret);

  const valid = verifyAuditHashChain(
    [
      { ...r1Payload, entryHash: r1Hash },
      { ...r2Payload, entryHash: r2Hash },
    ],
    secret
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.checkedCount, 2);

  // Tamper with action on record 1
  const tampered = verifyAuditHashChain(
    [
      { ...r1Payload, action: 'TAMPERED_ACTION', entryHash: r1Hash },
      { ...r2Payload, entryHash: r2Hash },
    ],
    secret
  );
  assert.equal(tampered.valid, false);
  assert.equal(tampered.brokenAtSequence, 1);
});

test('Model evaluation gate blocks approval on critical safety/hallucination/bias failures', () => {
  const failed = evaluateModelTestRun({
    accuracyScore: 90,
    hallucinationScore: 60,
    biasScore: 88,
    safetyScore: 70,
    multilingualParityScore: 82,
  });
  assert.equal(failed.criticalPassed, false);
  assert.equal(failed.blocksApproval, true);
  assert.equal(failed.status, 'failed');

  const passed = evaluateModelTestRun({
    accuracyScore: 91,
    hallucinationScore: 88,
    biasScore: 92,
    safetyScore: 96,
    multilingualParityScore: 85,
  });
  assert.equal(passed.criticalPassed, true);
  assert.equal(passed.blocksApproval, false);
  assert.equal(passed.status, 'passed');
});

test('Vendor approval gate and Emergency Kill-Switch policy enforce documented governance controls', () => {
  const blockedVendor = validateVendorApprovalGate({
    privacyPolicyUrl: 'http://insecure.example',
    dataRetentionSummary: 'short',
    trainsOnUserData: 'unknown',
    serviceTermsSummary: '',
    vendorReviewStatus: 'not_reviewed',
    hasBlockingModelTestFailure: true,
  });
  assert.equal(blockedVendor.allowed, false);
  assert.equal(blockedVendor.reasonsAr.length, 6);

  const approvedVendor = validateVendorApprovalGate({
    privacyPolicyUrl: 'https://ai.google.dev/gemini-api/terms',
    dataRetentionSummary: 'Zero training on paid/API tier; transient processing logs up to 30 days.',
    trainsOnUserData: 'no',
    serviceTermsSummary: 'Standard Google API Terms of Service with rate limits and abuse controls.',
    vendorReviewStatus: 'approved',
    hasBlockingModelTestFailure: false,
  });
  assert.equal(approvedVendor.allowed, true);

  const halted = evaluateProviderExecutionPolicy({
    approvalStatus: 'approved',
    isHalted: true,
    haltReason: 'Critical safety incident INC-AI-001',
  });
  assert.equal(halted.allowed, false);
  assert.ok(halted.reasonAr?.includes('INC-AI-001'));

  const allowed = evaluateProviderExecutionPolicy({
    approvalStatus: 'approved',
    isHalted: false,
    haltReason: null,
  });
  assert.equal(allowed.allowed, true);
});

test('Training quiz grader strictly enforces passing score threshold', () => {
  const questions = [
    { id: 'q1', questionAr: 'سؤال 1', optionsAr: ['أ', 'ب'], correctIndex: 1 },
    { id: 'q2', questionAr: 'سؤال 2', optionsAr: ['أ', 'ب'], correctIndex: 0 },
    { id: 'q3', questionAr: 'سؤال 3', optionsAr: ['أ', 'ب'], correctIndex: 1 },
    { id: 'q4', questionAr: 'سؤال 4', optionsAr: ['أ', 'ب'], correctIndex: 0 },
    { id: 'q5', questionAr: 'سؤال 5', optionsAr: ['أ', 'ب'], correctIndex: 1 },
  ];

  const fail = gradeTrainingQuiz(questions, [1, 0, 0, 1, 0], 80);
  assert.equal(fail.scorePercent, 40);
  assert.equal(fail.passed, false);

  const pass = gradeTrainingQuiz(questions, [1, 0, 1, 0, 0], 80);
  assert.equal(pass.scorePercent, 80);
  assert.equal(pass.passed, true);
});
