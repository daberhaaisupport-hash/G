import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTONOMOUS_INTERVAL_MS,
  AUTONOMOUS_TARGET_SITE_URL,
  DEFAULT_AUTONOMOUS_PUBLISHER_STATE,
  SEED_AUTONOMOUS_CANDIDATE_SITES,
  analyzeLiveSubmissionPageHtml,
  buildAutonomousUtmUrl,
  computeNext15MinuteCycleIso,
  evaluateAutonomousCycleEligibility,
  formatAutonomousPublisherReportTxt,
  parseRobotsTxtDisallowed,
  validateAutonomousCandidateUrl,
  verifyPublicVisibilityMatch,
  type AutonomousDiscoveredSite,
  type AutonomousPublisherState,
} from './autonomousPromotionLogic.ts';
import { containsUnredactedSecrets } from './issueExporterLogic.ts';

function makeEligibleSite(overrides: Partial<AutonomousDiscoveredSite> = {}): AutonomousDiscoveredSite {
  return {
    id: 'test_dpaste',
    slug: 'dpaste-org',
    name: 'dpaste.org Public API',
    domain: 'dpaste.org',
    category: 'guest_content_public_api',
    submitUrl: 'https://dpaste.org/api/',
    policyOrDocsUrl: 'https://dpaste.org/help',
    adapter: 'dpaste_org_api',
    source: 'curated_live_seed',
    eligibilityStatus: 'eligible_auto',
    lastHttpStatus: 405,
    lastInspectedAt: new Date().toISOString(),
    gateChecks: {
      reachableHttpOk: true,
      robotsTxtAllows: true,
      noLoginRequired: true,
      noAccountRequired: true,
      freeNoPayment: true,
      allowsExternalPromotion: true,
      noCaptchaOrAntiBot: true,
      noHumanModerationOrEmailGate: true,
      explicitlyAllowsAutomation: true,
    },
    exclusionReasonsAr: [],
    exclusionReasonsEn: [],
    notesAr: 'Public documented API',
    hasBeenSubmitted: false,
    submittedAt: null,
    publishedUrl: null,
    ...overrides,
  };
}

describe('DABERHA AI Autonomous No-Login Promotion Logic', () => {
  it('strictly enforces all 6 mandatory submission gates (CAPTCHA, login, payment, moderation, robots.txt, automation)', () => {
    // 1. CAPTCHA / Cloudflare blocked
    const captchaRes = analyzeLiveSubmissionPageHtml({
      httpStatus: 200,
      robotsTxtAllows: true,
      htmlOrBody: '<form><div class="g-recaptcha" data-sitekey="abc"></div></form>',
      finalUrl: 'https://example.com/submit',
      adapter: 'none',
    });
    assert.equal(captchaRes.eligibilityStatus, 'excluded');
    assert.equal(captchaRes.gateChecks.noCaptchaOrAntiBot, false);

    // 2. Login / password gate blocked
    const loginRes = analyzeLiveSubmissionPageHtml({
      httpStatus: 200,
      robotsTxtAllows: true,
      htmlOrBody: '<form><input type="password" name="pw" /> Sign in to submit your tool</form>',
      finalUrl: 'https://example.com/login',
      adapter: 'none',
    });
    assert.equal(loginRes.eligibilityStatus, 'excluded');
    assert.equal(loginRes.gateChecks.noLoginRequired, false);

    // 3. Paid submission blocked
    const paidRes = analyzeLiveSubmissionPageHtml({
      httpStatus: 200,
      robotsTxtAllows: true,
      htmlOrBody: '<form>Submit tool — one-time fee $49 via checkout.stripe.com</form>',
      finalUrl: 'https://example.com/submit',
      adapter: 'none',
    });
    assert.equal(paidRes.eligibilityStatus, 'excluded');
    assert.equal(paidRes.gateChecks.freeNoPayment, false);

    // 4. Human moderation / email verification blocked from auto-submit
    const modRes = analyzeLiveSubmissionPageHtml({
      httpStatus: 200,
      robotsTxtAllows: true,
      htmlOrBody: '<form>Submit your AI tool. Pending approval — we review every submission manually.</form>',
      finalUrl: 'https://example.com/submit',
      adapter: 'none',
    });
    assert.equal(modRes.eligibilityStatus, 'no_login_manual_only');
    assert.equal(modRes.gateChecks.noHumanModerationOrEmailGate, false);
    assert.equal(modRes.gateChecks.explicitlyAllowsAutomation, false);

    // 5. robots.txt Disallow blocks even documented API
    assert.equal(
      parseRobotsTxtDisallowed('User-agent: *\nDisallow: /api/\n', '/api/submit'),
      true
    );
    assert.equal(
      parseRobotsTxtDisallowed('User-agent: *\nDisallow: /admin/\nAllow: /api/\n', '/api/submit'),
      false
    );

    const robotsBlocked = analyzeLiveSubmissionPageHtml({
      httpStatus: 200,
      robotsTxtAllows: false,
      htmlOrBody: 'Public API',
      finalUrl: 'https://dpaste.org/api/',
      adapter: 'dpaste_org_api',
      isDocumentedPublicNoLoginApi: true,
    });
    assert.equal(robotsBlocked.eligibilityStatus, 'excluded');
    assert.equal(robotsBlocked.gateChecks.explicitlyAllowsAutomation, false);

    // 6. Documented public no-login API passing all 6 gates
    const eligibleRes = analyzeLiveSubmissionPageHtml({
      httpStatus: 405,
      robotsTxtAllows: true,
      htmlOrBody: '',
      finalUrl: 'https://dpaste.org/api/',
      adapter: 'dpaste_org_api',
      isDocumentedPublicNoLoginApi: true,
    });
    assert.equal(eligibleRes.eligibilityStatus, 'eligible_auto');
    assert.equal(eligibleRes.gateChecks.explicitlyAllowsAutomation, true);
    assert.equal(eligibleRes.exclusionReasonsEn.length, 0);
  });

  it('enforces strict 15-minute cadence, max 1/cycle, permanent deduplication, no catch-up burst, and emergency stop', () => {
    const now = Date.UTC(2026, 11, 21, 14, 0, 0);
    const siteA = makeEligibleSite({ id: 'a', domain: 'dpaste.org', name: 'dpaste.org' });
    const siteB = makeEligibleSite({
      id: 'b',
      domain: 'paste.rs',
      name: 'paste.rs',
      submitUrl: 'https://paste.rs/',
      adapter: 'paste_rs_api',
    });

    // Emergency stop immediately blocks everything
    const stoppedState: AutonomousPublisherState = {
      ...DEFAULT_AUTONOMOUS_PUBLISHER_STATE,
      schedulerEnabled: true,
      mode: 'live',
      emergencyStopped: true,
    };
    const stoppedDecision = evaluateAutonomousCycleEligibility({
      state: stoppedState,
      sites: [siteA, siteB],
      nowMs: now,
      mode: 'live',
    });
    assert.equal(stoppedDecision.canSubmit, false);
    assert.equal(stoppedDecision.skipOutcome, 'skipped_paused_or_stopped');

    // Within 15 minutes of last live submission -> MUST NOT send (prevents double-send or catch-up)
    const tooSoonState: AutonomousPublisherState = {
      ...DEFAULT_AUTONOMOUS_PUBLISHER_STATE,
      schedulerEnabled: true,
      mode: 'live',
      lastLiveSubmissionAt: new Date(now - 5 * 60_000).toISOString(),
    };
    const tooSoon = evaluateAutonomousCycleEligibility({
      state: tooSoonState,
      sites: [siteA, siteB],
      nowMs: now,
      mode: 'live',
    });
    assert.equal(tooSoon.canSubmit, false);
    assert.equal(tooSoon.skipOutcome, 'skipped_interval_not_elapsed');

    // After 3 hours downtime -> STILL selects strictly 1 site (siteB, skipping already-submitted siteA)
    const readyState: AutonomousPublisherState = {
      ...DEFAULT_AUTONOMOUS_PUBLISHER_STATE,
      schedulerEnabled: true,
      mode: 'live',
      lastLiveSubmissionAt: new Date(now - 180 * 60_000).toISOString(),
      submittedDomains: ['dpaste.org'],
    };
    const readyDecision = evaluateAutonomousCycleEligibility({
      state: readyState,
      sites: [siteA, siteB],
      nowMs: now,
      mode: 'live',
    });
    assert.equal(readyDecision.canSubmit, true);
    assert.equal(readyDecision.selectedSite?.domain, 'paste.rs');

    // Next cycle is strictly now + 15 minutes
    assert.equal(
      Date.parse(computeNext15MinuteCycleIso(now)) - now,
      AUTONOMOUS_INTERVAL_MS
    );

    // If all eligible sites already submitted -> sends NOTHING
    const exhaustedDecision = evaluateAutonomousCycleEligibility({
      state: { ...readyState, submittedDomains: ['dpaste.org', 'paste.rs'] },
      sites: [siteA, siteB],
      nowMs: now,
      mode: 'live',
    });
    assert.equal(exhaustedDecision.canSubmit, false);
    assert.equal(exhaustedDecision.skipOutcome, 'skipped_no_eligible_site');
  });

  it('validates SSRF-safe HTTPS URLs, UTM targeting to daberha-ai.ai.studio, and honest public visibility verification', () => {
    assert.equal(validateAutonomousCandidateUrl('http://127.0.0.1/submit').valid, false);
    assert.equal(validateAutonomousCandidateUrl('https://169.254.169.254/latest').valid, false);
    assert.equal(validateAutonomousCandidateUrl('http://example.com/submit').valid, false);
    assert.equal(validateAutonomousCandidateUrl('https://dpaste.org/api/').valid, true);

    const utm = buildAutonomousUtmUrl('dpaste-org', 'dpaste.org');
    assert.ok(utm.startsWith(AUTONOMOUS_TARGET_SITE_URL));
    assert.ok(utm.includes('utm_source=dpaste-org'));
    assert.ok(utm.includes('utm_medium=autonomous_no_login'));

    // Generic success text WITHOUT brand & target URL MUST NOT pass public verification
    assert.equal(verifyPublicVisibilityMatch('Thank you, submission received!').verified, false);
    assert.equal(
      verifyPublicVisibilityMatch(
        'DABERHA AI — Free Arabic & Global AI Platform: https://daberha-ai.ai.studio/?utm_source=dpaste-org'
      ).verified,
      true
    );
  });

  it('formats DABERHA_NO_LOGIN_AUTONOMOUS_PUBLISHER_REPORT.txt with all required sections and zero leaked secrets', () => {
    const report = formatAutonomousPublisherReportTxt({
      generatedAt: new Date().toISOString(),
      state: {
        ...DEFAULT_AUTONOMOUS_PUBLISHER_STATE,
        schedulerEnabled: true,
        mode: 'dry_run',
      },
      sites: SEED_AUTONOMOUS_CANDIDATE_SITES,
      submissions: [],
      cycles: [],
      openRouterZeroCostGuaranteed: true,
      noExternalAccountsCreated: true,
      noCaptchaBypassed: true,
      unitTestsPassedSummary: 'PASS (4/4)',
    });
    assert.ok(report.includes('DABERHA AI — AUTONOMOUS NO-LOGIN PROMOTION BOT OFFICIAL REPORT'));
    assert.ok(report.includes('https://daberha-ai.ai.studio/'));
    assert.ok(report.includes('PROOF OF 15-MINUTE SCHEDULER OPERATION'));
    assert.equal(containsUnredactedSecrets(report), false);
  });
});
