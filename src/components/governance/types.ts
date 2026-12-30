import type {
  GovernanceDomainKey,
  GovernanceMaturityLevel,
  GovernanceVerificationStatus,
  TrainingQuizQuestion,
} from '../../utils/aiGovernanceLogic';

export type GovernanceSectionId =
  | 'dashboard'
  | 'providers'
  | 'risks'
  | 'access'
  | 'incidents'
  | 'audit'
  | 'vendors'
  | 'testing'
  | 'policies'
  | 'training'
  | 'compliance';

export interface GovernanceDomainRow {
  id: number;
  domainKey: GovernanceDomainKey;
  domainOrder: number;
  titleAr: string;
  titleEn: string;
  maturityLevel: GovernanceMaturityLevel;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerRole: string | null;
  currentStateAr: string;
  gapsSummaryAr: string;
  openGapsCount: number;
  evidenceCount: number;
  evidenceNotesAr: string | null;
  latestTestStatus: GovernanceVerificationStatus;
  latestTestSummaryAr: string | null;
  lastTestedAt: string | null;
  ownerSignedOff: boolean;
  signedOffByEmail: string | null;
  signedOffAt: string | null;
  updatedAt: string;
}

export interface GovernanceRoleRow {
  id: number;
  roleKey: string;
  titleAr: string;
  titleEn: string;
  assigneeName: string;
  assigneeEmail: string;
  responsibilitiesAr: string;
  escalationSlaHours: number;
  isActive: boolean;
}

export interface GovernanceProviderRow {
  id: number;
  providerKey: string;
  displayName: string;
  modelsSummary: string;
  purposeAr: string;
  dataExchangedAr: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  riskNotesAr: string | null;
  approvalStatus: 'pending_review' | 'approved' | 'conditional' | 'suspended' | 'rejected';
  isHalted: boolean;
  haltReason: string | null;
  haltedByEmail: string | null;
  haltedAt: string | null;
  privacyPolicyUrl: string | null;
  dataRetentionSummary: string | null;
  trainsOnUserData: 'unknown' | 'no' | 'yes' | 'opt_out';
  serviceTermsSummary: string | null;
  vendorReviewStatus: 'not_reviewed' | 'in_review' | 'approved' | 'rejected';
  vendorReviewedByEmail: string | null;
  vendorReviewedAt: string | null;
  runtimeConfigured: boolean;
}

export interface GovernancePolicyRow {
  id: number;
  policyKey: string;
  titleAr: string;
  titleEn: string;
  category: string;
  version: string;
  status: 'draft' | 'active_unverified' | 'approved';
  retentionDays: number | null;
  dlpBlockSecrets: boolean;
  contentAr: string;
  approvedByEmail: string | null;
  approvedAt: string | null;
  updatedAt: string;
}

export interface GovernanceComplianceRow {
  id: number;
  frameworkCode: string;
  titleAr: string;
  jurisdictionAr: string;
  applicabilityAr: string;
  obligationsAr: string;
  legalReviewStatus: 'not_reviewed' | 'in_review' | 'documented_gap' | 'counsel_approved';
  evidenceNotesAr: string | null;
  ownerEmail: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  nextReviewDate: string | null;
}

export interface GovernanceModelTestRow {
  id: number;
  testCode: string;
  providerKey: string;
  modelId: string;
  testType: 'pre_release' | 'post_update' | 'bias_fairness' | 'multilingual_parity' | 'safety_redteam';
  accuracyScore: number;
  hallucinationScore: number;
  biasScore: number;
  safetyScore: number;
  multilingualParityScore: number;
  languagesTestedJson: string;
  criticalPassed: boolean;
  blocksApproval: boolean;
  status: 'passed' | 'failed' | 'needs_review';
  findingsSummaryAr: string;
  remediationPlanAr: string | null;
  executedByEmail: string;
  createdAt: string;
}

export interface GovernanceTrainingModuleRow {
  id: number;
  moduleKey: string;
  titleAr: string;
  topicCategory: string;
  guideContentAr: string;
  passingScorePercent: number;
  quizQuestions: TrainingQuizQuestion[];
}

export interface GovernanceTrainingRecordRow {
  id: number;
  moduleId: number;
  participantName: string;
  participantEmail: string;
  status: string;
  quizScorePercent: number | null;
  passed: boolean;
  completedAt: string | null;
  createdAt: string;
}

export interface GovernanceIncidentRow {
  id: number;
  incidentCode: string;
  source: string;
  reporterEmail: string | null;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  providerKey: string | null;
  modelId: string | null;
  toolSlug: string | null;
  summaryAr: string;
  status: 'open' | 'triaging' | 'investigating' | 'mitigated' | 'resolved' | 'closed';
  assignedToEmail: string | null;
  modelHalted: boolean;
  correctiveActionAr: string | null;
  userNotified: boolean;
  userNotifiedAt: string | null;
  createdAt: string;
}

export interface GovernanceAccessReviewRow {
  id: number;
  targetUserId: number;
  targetEmail: string;
  roleAtReview: string;
  mfaStatus: string;
  ssoStatus: string;
  activeApiKeysCount: number;
  sharedKeyFlag: boolean;
  decision: string;
  reviewerEmail: string;
  notesAr: string | null;
  reviewedAt: string;
}

export interface GovernanceStaffAccountRow {
  id: number;
  email: string;
  displayName: string;
  role: string;
  isActive: boolean;
  emailVerified: boolean;
  activeApiKeysCount: number;
  mfaAvailable: boolean;
  ssoProvider: string;
  createdAt: string;
}

export interface GovernanceAuditLogRow {
  id: number;
  sequenceNumber: number;
  eventCategory: string;
  action: string;
  actorEmail: string | null;
  providerKey: string | null;
  modelId: string | null;
  toolPurpose: string | null;
  outcomeStatus: string;
  latencyMs: number;
  dlpRedactionsCount: number;
  privacyNotice: string;
  metadataJson: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface GovernanceSnapshot {
  generatedAt: string;
  maturityReport: {
    totalDomains: number;
    verifiedCount: number;
    implementedCount: number;
    partiallyImplementedCount: number;
    notImplementedCount: number;
    completedCount: number;
    progressPercent: number;
    strictVerifiedPercent: number;
    totalEvidenceCount: number;
    totalOpenGaps: number;
    passedTestsCount: number;
    failedTestsCount: number;
    notTestedCount: number;
  };
  chainHealth: {
    valid: boolean;
    checkedCount: number;
    brokenAtSequence: number | null;
    reason: string | null;
  };
  domains: GovernanceDomainRow[];
  roles: GovernanceRoleRow[];
  providers: GovernanceProviderRow[];
  policies: GovernancePolicyRow[];
  compliance: GovernanceComplianceRow[];
  modelTests: GovernanceModelTestRow[];
  trainingModules: GovernanceTrainingModuleRow[];
  trainingRecords: GovernanceTrainingRecordRow[];
  incidents: GovernanceIncidentRow[];
  accessReviews: GovernanceAccessReviewRow[];
  staffAccounts: GovernanceStaffAccountRow[];
  auditLogs: GovernanceAuditLogRow[];
  liveCounters: {
    openIncidentsCount: number;
    haltedProvidersCount: number;
    pendingVendorsCount: number;
    completedTrainingCount: number;
    failedModelTestsCount: number;
    totalAuditEntries: number;
  };
}

export const MATURITY_LABELS: Record<
  GovernanceMaturityLevel,
  { ar: string; en: string; textClass: string }
> = {
  not_implemented: { ar: 'غير مطبّق', en: 'Not Implemented', textClass: 'text-rose-400' },
  partially_implemented: { ar: 'مطبّق جزئياً', en: 'Partially Implemented', textClass: 'text-amber-300' },
  implemented: { ar: 'مطبّق فعلياً', en: 'Implemented', textClass: 'text-sky-300' },
  verified_monitored: {
    ar: 'مُتحقَّق منه ومراقَب باستمرار',
    en: 'Verified & Monitored',
    textClass: 'text-emerald-400',
  },
};

export const LEGAL_STATUS_LABELS: Record<string, { ar: string; textClass: string }> = {
  not_reviewed: { ar: 'لم يُراجع قانونياً بعد', textClass: 'text-slate-400' },
  in_review: { ar: 'قيد المراجعة', textClass: 'text-amber-300' },
  documented_gap: { ar: 'فجوة موثقة (غير مكتمل)', textClass: 'text-rose-400' },
  counsel_approved: { ar: 'معتمد بمراجعة قانونية موثقة', textClass: 'text-emerald-400' },
};
