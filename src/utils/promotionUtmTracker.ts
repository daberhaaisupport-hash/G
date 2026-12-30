/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — Lightweight Client UTM Tracker
 *
 * - Runs ONLY when a real visitor arrives with `?utm_source=` (or already has an active UTM session in sessionStorage).
 * - Sends anonymous UTM attribution + session duration heartbeat to `/api/promotion/track`.
 * - Zero cookies, zero PII, zero impact on page load or UI.
 */

const SESSION_KEY = 'daberha_promo_utm_session_v1';
const STARTED_KEY = 'daberha_promo_utm_started_v1';

let heartbeatInitialized = false;

function generateSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `ps_${Date.now().toString(36)}_${rand}`;
}

export function initPromotionUtmTracking(): void {
  if (typeof window === 'undefined') return;
  try {
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get('utm_source')?.trim();
    const utmCampaign = params.get('utm_campaign')?.trim();

    if (utmSource) {
      const sessionId = generateSessionId();
      window.sessionStorage.setItem(SESSION_KEY, sessionId);
      window.sessionStorage.setItem(STARTED_KEY, String(Date.now()));

      void fetch('/api/promotion/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          sessionId,
          utmSource,
          utmMedium: params.get('utm_medium')?.trim() || 'organic_promo',
          utmCampaign: utmCampaign || 'organic',
          utmContent: params.get('utm_content')?.trim() || undefined,
          utmTerm: params.get('utm_term')?.trim() || undefined,
          landingPath: window.location.pathname || '/',
          referrer: document.referrer || undefined,
        }),
      }).catch(() => {});
    }

    const activeSession = window.sessionStorage.getItem(SESSION_KEY);
    if (activeSession && !heartbeatInitialized) {
      heartbeatInitialized = true;
      const sendHeartbeat = () => {
        const sid = window.sessionStorage.getItem(SESSION_KEY);
        const started = Number(window.sessionStorage.getItem(STARTED_KEY) || '0');
        if (!sid || !started) return;
        const durationSec = Math.max(0, Math.round((Date.now() - started) / 1000));
        if (durationSec < 5) return;
        void fetch('/api/promotion/track/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            sessionId: sid,
            durationSec,
            engaged: durationSec >= 15,
          }),
        }).catch(() => {});
      };

      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') sendHeartbeat();
      });
      window.addEventListener('pagehide', sendHeartbeat);
    }
  } catch {
    // Never disrupt app execution if sessionStorage is restricted
  }
}

export function markPromotionSignupConversion(): void {
  if (typeof window === 'undefined') return;
  try {
    const sid = window.sessionStorage.getItem(SESSION_KEY);
    if (!sid) return;
    const started = Number(window.sessionStorage.getItem(STARTED_KEY) || '0');
    const durationSec = started ? Math.max(0, Math.round((Date.now() - started) / 1000)) : 0;
    void fetch('/api/promotion/track/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        sessionId: sid,
        durationSec,
        engaged: true,
        convertedSignup: true,
      }),
    }).catch(() => {});
  } catch {
    // ignore
  }
}
