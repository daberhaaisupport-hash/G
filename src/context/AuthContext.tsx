import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { parseJsonResponse } from '../utils/safeJson';

import type { PlanEntitlementsConfig } from '../utils/manualSubscriptionLogic';
import type { GtaCampaignStatus } from '../utils/themeCampaignLogic';
import type { PublicHumanVerificationConfig } from '../utils/humanVerificationLogic';
import { AUTH_REQUIRED_AI_MESSAGE_AR } from '../utils/modelAccessPolicy';
import {
  buildMobileAuthLaunchUrl,
  sanitizeMobileReturnTo,
} from '../utils/mobileAuthCallbackLogic';
import {
  ANDROID_TV_CLIENT_HEADER,
  ANDROID_TV_CLIENT_VALUE,
  TV_OAUTH_PENDING_STORAGE_KEY,
  buildTvAuthCallbackUrl,
  parseTvPendingAuthState,
  serializeTvPendingAuthState,
  type TvOAuthPendingState,
} from '../utils/androidTvAuthLogic';
import { getTvEnvironmentSnapshot } from '../utils/legacyPolyfills';
import { requestAuthModalForAi } from '../utils/pendingAuthDraft';

const FIREBASE_SESSION_HINT_KEY = 'daberha_fb_auth_hint_v1';

type FirebaseAuthBundle = {
  auth: import('firebase/auth').Auth;
  googleAuthProvider: import('firebase/auth').GoogleAuthProvider;
  onAuthStateChanged: typeof import('firebase/auth').onAuthStateChanged;
  signInWithPopup: typeof import('firebase/auth').signInWithPopup;
  signInWithRedirect: typeof import('firebase/auth').signInWithRedirect;
  getRedirectResult: typeof import('firebase/auth').getRedirectResult;
  signOut: typeof import('firebase/auth').signOut;
};

let firebaseBundlePromise: Promise<FirebaseAuthBundle> | null = null;
let loadedFirebaseBundle: FirebaseAuthBundle | null = null;

function loadFirebaseAuthBundle(): Promise<FirebaseAuthBundle> {
  if (!firebaseBundlePromise) {
    firebaseBundlePromise = Promise.all([
      import('firebase/auth'),
      import('../lib/firebase'),
    ]).then(([fbAuth, fbLib]) => {
      const bundle: FirebaseAuthBundle = {
        auth: fbLib.auth,
        googleAuthProvider: fbLib.googleAuthProvider,
        onAuthStateChanged: fbAuth.onAuthStateChanged,
        signInWithPopup: fbAuth.signInWithPopup,
        signInWithRedirect: fbAuth.signInWithRedirect,
        getRedirectResult: fbAuth.getRedirectResult,
        signOut: fbAuth.signOut,
      };
      loadedFirebaseBundle = bundle;
      return bundle;
    });
  }
  return firebaseBundlePromise;
}

function hasFirebaseAuthHint(): boolean {
  try {
    return window.localStorage.getItem(FIREBASE_SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function setFirebaseAuthHint(active: boolean): void {
  try {
    if (active) {
      window.localStorage.setItem(FIREBASE_SESSION_HINT_KEY, '1');
    } else {
      window.localStorage.removeItem(FIREBASE_SESSION_HINT_KEY);
    }
  } catch {
    // ignore private storage restrictions
  }
}

function readPendingTvOAuthState(): TvOAuthPendingState | null {
  try {
    const raw =
      window.localStorage.getItem(TV_OAUTH_PENDING_STORAGE_KEY) ||
      window.sessionStorage.getItem(TV_OAUTH_PENDING_STORAGE_KEY);
    return parseTvPendingAuthState(raw);
  } catch {
    return null;
  }
}

function writePendingTvOAuthState(
  state: { returnTo?: string | null; fromApk?: boolean; mode?: 'tv-browser' | 'tv-apk-bridge' } | null
): void {
  try {
    if (!state) {
      window.localStorage.removeItem(TV_OAUTH_PENDING_STORAGE_KEY);
      window.sessionStorage.removeItem(TV_OAUTH_PENDING_STORAGE_KEY);
      return;
    }
    const serialized = serializeTvPendingAuthState(state);
    window.localStorage.setItem(TV_OAUTH_PENDING_STORAGE_KEY, serialized);
    window.sessionStorage.setItem(TV_OAUTH_PENDING_STORAGE_KEY, serialized);
  } catch {
    // ignore private storage restrictions
  }
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  role: 'user' | 'admin' | string;
  planTier: 'free' | 'basic' | 'pro' | 'ultra' | 'premium' | string;
  isActive: boolean;
  emailVerified: boolean;
  hasPassword: boolean;
  createdAt: string;
}

export interface UserSubscriptionState {
  id: number;
  planTier: string;
  status: string;
  startsAt: string;
  expiresAt: string;
  source?: string;
  pausedAt?: string | null;
  autoRenew: boolean;
  cancelAtPeriodEnd: boolean;
}

export interface UserSettingsState {
  preferredLanguage: string;
  preferredDialect: string;
  notificationsEnabled: boolean;
  themePreference?: 'default' | 'light' | 'gta-vi';
}

export interface UserQuotaState {
  usedToday: number;
  dailyLimit: number;
  remainingToday: number;
  planNameAr: string;
  maxProjects: number;
  imageLimitDaily?: number;
  videoLimitDaily?: number;
}

export interface PublicPlan {
  id: number;
  tierKey: string;
  nameAr: string;
  audienceAr: string;
  priceMonthlyUsd: number;
  priceIqd: number;
  durationDays: number;
  currency: string;
  priorityLevel: number;
  dailyRequestLimit: number;
  imageLimitDaily: number;
  videoLimitDaily: number;
  maxProjects: number;
  features: string[];
  entitlements?: PlanEntitlementsConfig;
  isActive: boolean;
}

export interface PublicToolConfig {
  slug: string;
  nameAr: string;
  category: string;
  isEnabled: boolean;
  isFeatured: boolean;
  isNew: boolean;
  minTier: string;
}

export interface PublicAnnouncement {
  id: number;
  titleAr: string;
  bodyAr: string;
  placement: string;
  isActive: boolean;
}

export interface QiCardStatusInfo {
  configured: boolean;
  webhookVerificationConfigured: boolean;
  providerName: string;
  apiHost: string | null;
  currency: 'IQD' | 'USD';
  missingEnvKeys: string[];
  docsUrl: string;
  webhookPath: string;
}

export interface ModelCatalogEntry {
  id: string;
  labelAr: string;
  tier?: string;
  supportsImageSize?: boolean;
}

export interface AiServiceStatus {
  geminiReady: boolean;
  apiKeySource?: 'GEMINI_API_KE' | 'fallback' | 'none';
  model: string;
  modelVerified?: boolean;
  availableTextModels?: string[];
  textModelCatalog?: ModelCatalogEntry[];
  directImageRenderReady: boolean;
  imageModel?: string;
  availableImageModels?: string[];
  imageModelCatalog?: ModelCatalogEntry[];
  directVideoRenderReady: boolean;
  paymentReady: boolean;
  paymentProvider: string | null;
  qicard?: QiCardStatusInfo;
}

/**
 * Ephemeral metadata for an active OTP verification step.
 * NEVER contains password, plaintext OTP code, or persistent session tokens.
 */
export interface PendingOtpChallenge {
  challengeToken: string;
  purpose?: 'login' | 'register';
  maskedEmail: string;
  expiresAt: string;
  expiresInSeconds: number;
  expiryMinutes: number;
  resendAvailableAt: string;
  resendCooldownSeconds: number;
  maxAttempts: number;
}

export interface HumanVerificationSubmissionPayload {
  turnstileToken?: string;
  honeypot?: string;
  formRenderedAtMs?: number;
}

export interface LoginEmailResult {
  ok: boolean;
  requiresOtp?: boolean;
  challenge?: PendingOtpChallenge;
  message?: string;
  error?: string;
  code?: string;
  retryable?: boolean;
  requiresHumanVerification?: boolean;
  suspiciousEscalated?: boolean;
}

export interface VerifyOtpResult {
  ok: boolean;
  message?: string;
  error?: string;
  code?: string;
  remainingAttempts?: number;
}

export interface ResendOtpResult {
  ok: boolean;
  challenge?: PendingOtpChallenge;
  message?: string;
  error?: string;
  code?: string;
  retryAfterSeconds?: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  subscription: UserSubscriptionState | null;
  isSubscriptionExpired: boolean;
  expiredNoticeAr: string | null;
  isAndroidApp: boolean;
  isIosApp: boolean;
  isTvDevice: boolean;
  entitlements: PlanEntitlementsConfig | null;
  unreadNotificationCount: number;
  settings: UserSettingsState | null;
  quota: UserQuotaState | null;
  loading: boolean;
  plans: PublicPlan[];
  toolConfigs: PublicToolConfig[];
  announcements: PublicAnnouncement[];
  siteSettings: Record<string, string>;
  publicThemeCampaign: GtaCampaignStatus | null;
  humanVerification: PublicHumanVerificationConfig | null;
  aiStatus: AiServiceStatus | null;
  pendingOtpChallenge: PendingOtpChallenge | null;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  getAuthToken: () => Promise<string | null>;
  loginWithEmail: (
    email: string,
    password: string,
    security?: HumanVerificationSubmissionPayload
  ) => Promise<LoginEmailResult>;
  verifyLoginOtp: (challengeToken: string, code: string) => Promise<VerifyOtpResult>;
  resendLoginOtp: (challengeToken: string) => Promise<ResendOtpResult>;
  clearPendingOtp: () => void;
  registerWithEmail: (
    displayName: string,
    email: string,
    password: string,
    security?: HumanVerificationSubmissionPayload
  ) => Promise<LoginEmailResult>;
  loginWithGoogle: (options?: {
    forceWebPopup?: boolean;
    forceRedirectOnly?: boolean;
    allowRedirectFallback?: boolean;
    returnTo?: string;
  }) => Promise<{ ok: boolean; error?: string; redirected?: boolean; launchUrl?: string }>;
  consumeGoogleRedirectResult: () => Promise<{ ok: boolean; handled: boolean; error?: string }>;
  completeAndroidTvGoogleSession: () => Promise<{ ok: boolean; handled: boolean; error?: string }>;
  completeIosGoogleSession: () => Promise<{ ok: boolean; handled: boolean; error?: string }>;
  completeMobileBridgeCode: (
    code: string
  ) => Promise<{ ok: boolean; error?: string; returnTo?: string }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshPublicConfig: () => Promise<void>;
}

const PENDING_OTP_STORAGE_KEY = 'daberha_pending_otp_challenge_v1';

function readStoredPendingOtp(): PendingOtpChallenge | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_OTP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOtpChallenge>;
    if (!parsed || typeof parsed.challengeToken !== 'string' || !parsed.maskedEmail) {
      return null;
    }
    return {
      challengeToken: parsed.challengeToken,
      purpose: parsed.purpose === 'register' ? 'register' : 'login',
      maskedEmail: parsed.maskedEmail,
      expiresAt: parsed.expiresAt || new Date().toISOString(),
      expiresInSeconds: Number(parsed.expiresInSeconds) || 300,
      expiryMinutes: Number(parsed.expiryMinutes) || 5,
      resendAvailableAt: parsed.resendAvailableAt || new Date().toISOString(),
      resendCooldownSeconds: Number(parsed.resendCooldownSeconds) || 60,
      maxAttempts: Number(parsed.maxAttempts) || 5,
    };
  } catch {
    return null;
  }
}

function writeStoredPendingOtp(challenge: PendingOtpChallenge | null): void {
  try {
    if (!challenge) {
      window.sessionStorage.removeItem(PENDING_OTP_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(PENDING_OTP_STORAGE_KEY, JSON.stringify(challenge));
    }
  } catch {
    // Ignore storage restriction in private iframes
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Auth session persists via server-set HttpOnly cookie; memory refs only hold active runtime tokens (NEVER localStorage)
  const sessionTokenRef = useRef<string | null>(null);
  const firebaseTokenRef = useRef<string | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [subscription, setSubscription] = useState<UserSubscriptionState | null>(null);
  const [isSubscriptionExpired, setIsSubscriptionExpired] = useState<boolean>(false);
  const [expiredNoticeAr, setExpiredNoticeAr] = useState<string | null>(null);
  const [entitlements, setEntitlements] = useState<PlanEntitlementsConfig | null>(null);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState<number>(0);
  const [settings, setSettings] = useState<UserSettingsState | null>(null);
  const [quota, setQuota] = useState<UserQuotaState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const isAndroidApp =
    typeof navigator !== 'undefined' && /DaberhaAndroidApp\//i.test(navigator.userAgent || '');
  const isIosApp =
    typeof navigator !== 'undefined' && /DaberhaIosApp\//i.test(navigator.userAgent || '');
  const isTvDevice = typeof window !== 'undefined' && getTvEnvironmentSnapshot().isTvDevice;
  const tvClientHeaders = React.useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (isTvDevice) {
      headers[ANDROID_TV_CLIENT_HEADER] = ANDROID_TV_CLIENT_VALUE;
    }
    return headers;
  }, [isTvDevice]);
  const [pendingOtpChallenge, setPendingOtpChallengeState] = useState<PendingOtpChallenge | null>(
    () => readStoredPendingOtp()
  );

  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [toolConfigs, setToolConfigs] = useState<PublicToolConfig[]>([]);
  const [announcements, setAnnouncements] = useState<PublicAnnouncement[]>([]);
  const [siteSettings, setSiteSettings] = useState<Record<string, string>>({});
  const [publicThemeCampaign, setPublicThemeCampaign] = useState<GtaCampaignStatus | null>(null);
  const [humanVerification, setHumanVerification] =
    useState<PublicHumanVerificationConfig | null>(null);
  const [aiStatus, setAiStatus] = useState<AiServiceStatus | null>(null);

  const setPendingOtpChallenge = useCallback((next: PendingOtpChallenge | null) => {
    setPendingOtpChallengeState(next);
    writeStoredPendingOtp(next);
  }, []);

  const clearPendingOtp = useCallback(() => {
    setPendingOtpChallenge(null);
  }, [setPendingOtpChallenge]);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (sessionTokenRef.current) return sessionTokenRef.current;
    const currentUser = loadedFirebaseBundle?.auth.currentUser;
    if (currentUser) {
      try {
        const fresh = await currentUser.getIdToken();
        firebaseTokenRef.current = fresh;
        return fresh;
      } catch {
        return firebaseTokenRef.current;
      }
    }
    return firebaseTokenRef.current;
  }, []);

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}): Promise<Response> => {
      const token = await getAuthToken();
      const headers = new Headers(options.headers || {});
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (!headers.has('Accept')) {
        headers.set('Accept', 'application/json, text/event-stream;q=0.9');
      }
      if (!headers.has('X-Requested-With')) {
        headers.set('X-Requested-With', 'XMLHttpRequest');
      }
      if (isTvDevice && !headers.has(ANDROID_TV_CLIENT_HEADER)) {
        headers.set(ANDROID_TV_CLIENT_HEADER, ANDROID_TV_CLIENT_VALUE);
      }
      if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
        headers.set('Content-Type', 'application/json');
      }

      const method = (options.method || 'GET').toUpperCase();
      const requestInit: RequestInit = {
        ...options,
        headers,
        credentials: 'include',
      };
      const res = await fetch(url, requestInit);

      // If any AI tool/agent endpoint returns 401 AUTH_REQUIRED, open AuthModal in-place while preserving user inputs
      if (
        res.status === 401 &&
        method === 'POST' &&
        /^\/api\/(ai|engines\/chat|groq\/chat|super|pm)\b/.test(url)
      ) {
        void res
          .clone()
          .json()
          .then((body: { code?: string; error?: string }) => {
            if (body?.code === 'AUTH_REQUIRED') {
              requestAuthModalForAi({
                mode: 'login',
                noticeAr: body.error || AUTH_REQUIRED_AI_MESSAGE_AR,
              });
            }
          })
          .catch(() => {
            requestAuthModalForAi({ mode: 'login', noticeAr: AUTH_REQUIRED_AI_MESSAGE_AR });
          });
      }

      // If a GET /api/* request hits a transient HTML page (e.g. during server reload/cold start), retry once cleanly
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (
        method === 'GET' &&
        url.startsWith('/api/') &&
        ct.includes('text/html') &&
        !options.signal?.aborted
      ) {
        await new Promise((r) => setTimeout(r, 850));
        return fetch(url, requestInit);
      }
      return res;
    },
    [getAuthToken, isTvDevice]
  );

  /**
   * Always checks /api/auth/session with credentials: 'include' so HttpOnly cookie sessions
   * are restored automatically across page reloads and browser restarts without re-asking for OTP
   * and without emitting noisy 401 console errors for signed-out guests.
   */
  const refreshProfile = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth/session');
      const parsed = await parseJsonResponse<{
        authenticated?: boolean;
        user: UserProfile | null;
        subscription?: UserSubscriptionState | null;
        isSubscriptionExpired?: boolean;
        expiredNoticeAr?: string | null;
        entitlements?: PlanEntitlementsConfig | null;
        unreadNotificationCount?: number;
        settings?: UserSettingsState;
        quota?: UserQuotaState;
      }>(res);
      if (parsed.ok && parsed.data && parsed.data.authenticated && parsed.data.user) {
        setUser(parsed.data.user);
        setSubscription(parsed.data.subscription || null);
        setIsSubscriptionExpired(Boolean(parsed.data.isSubscriptionExpired));
        setExpiredNoticeAr(parsed.data.expiredNoticeAr || null);
        setEntitlements(parsed.data.entitlements || null);
        setUnreadNotificationCount(Number(parsed.data.unreadNotificationCount || 0));
        setSettings(parsed.data.settings || null);
        setQuota(parsed.data.quota || null);
      } else if (
        (parsed.ok && parsed.data && parsed.data.authenticated === false) ||
        res.status === 401 ||
        res.status === 403
      ) {
        sessionTokenRef.current = null;
        firebaseTokenRef.current = null;
        setUser(null);
        setSubscription(null);
        setIsSubscriptionExpired(false);
        setExpiredNoticeAr(null);
        setEntitlements(null);
        setUnreadNotificationCount(0);
        setSettings(null);
        setQuota(null);
      }
    } catch {
      // Keep current state on transient network error
    }
  }, [apiFetch]);

  const fetchAiStatus = useCallback(async () => {
    try {
      const statusRes = await apiFetch('/api/ai/status');
      const statusParsed = await parseJsonResponse<AiServiceStatus>(statusRes);
      if (statusParsed.ok && statusParsed.data) {
        setAiStatus(statusParsed.data);
      }
    } catch {
      // Handled gracefully in views
    }
  }, [apiFetch]);

  const refreshPublicConfig = useCallback(
    async (includeAiStatus = true) => {
      try {
        const configRes = await apiFetch('/api/public/config');
        const configParsed = await parseJsonResponse<{
          plans?: PublicPlan[];
          tools?: PublicToolConfig[];
          announcements?: PublicAnnouncement[];
          settings?: Record<string, string>;
          themeCampaign?: GtaCampaignStatus;
          humanVerification?: PublicHumanVerificationConfig;
        }>(configRes);
        if (configParsed.ok && configParsed.data) {
          setPlans(configParsed.data.plans || []);
          setToolConfigs(configParsed.data.tools || []);
          setAnnouncements(configParsed.data.announcements || []);
          setSiteSettings(configParsed.data.settings || {});
          if (configParsed.data.themeCampaign) {
            setPublicThemeCampaign(configParsed.data.themeCampaign);
          }
          if (configParsed.data.humanVerification) {
            setHumanVerification(configParsed.data.humanVerification);
          }
        }
        if (includeAiStatus) {
          await fetchAiStatus();
        }
      } catch {
        // Handled gracefully in views
      }
    },
    [apiFetch, fetchAiStatus]
  );

  useEffect(() => {
    void refreshPublicConfig(false);
    // Defer /api/ai/status slightly so it never blocks first paint on slow mobile links
    const idleApi = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleApi.requestIdleCallback === 'function') {
      const id = idleApi.requestIdleCallback(() => void fetchAiStatus(), { timeout: 1500 });
      return () => idleApi.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => void fetchAiStatus(), 650);
    return () => window.clearTimeout(timer);
  }, [fetchAiStatus, refreshPublicConfig]);

  // Restore HttpOnly cookie session immediately on app boot; load Firebase Auth SDK ONLY if user previously signed in with Google
  useEffect(() => {
    let active = true;
    let unsubscribeFirebase: (() => void) | null = null;

    const bootstrapSession = async () => {
      await refreshProfile();
      if (active) setLoading(false);

      if (hasFirebaseAuthHint() && active) {
        try {
          const { auth, onAuthStateChanged } = await loadFirebaseAuthBundle();
          if (!active) return;
          unsubscribeFirebase = onAuthStateChanged(auth, async (fbUser) => {
            if (fbUser && !sessionTokenRef.current) {
              try {
                const idToken = await fbUser.getIdToken();
                firebaseTokenRef.current = idToken;
                await refreshProfile();
              } catch {
                // Ignore transient Firebase token error; cookie check handles persistence
              }
            } else if (!fbUser) {
              setFirebaseAuthHint(false);
            }
            if (active) setLoading(false);
          });
        } catch {
          // Ignore if Firebase module cannot load offline
        }
      }
    };
    void bootstrapSession();

    return () => {
      active = false;
      unsubscribeFirebase?.();
    };
  }, [refreshProfile]);

  const loginWithEmail = useCallback(
    async (
      email: string,
      password: string,
      security?: HumanVerificationSubmissionPayload
    ): Promise<LoginEmailResult> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          error: 'أنت غير متصل بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مجدداً.',
          code: 'offline',
        };
      }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...tvClientHeaders,
          },
          body: JSON.stringify({
            email,
            password,
            ...(security?.turnstileToken ? { turnstileToken: security.turnstileToken } : {}),
            ...(security?.honeypot !== undefined ? { honeypot: security.honeypot } : {}),
            ...(security?.formRenderedAtMs !== undefined
              ? { formRenderedAtMs: security.formRenderedAtMs }
              : {}),
          }),
        });
        const parsed = await parseJsonResponse<{
          requiresOtp?: boolean;
          token?: string;
          user?: UserProfile;
          challengeToken?: string;
          maskedEmail?: string;
          expiresAt?: string;
          expiresInSeconds?: number;
          expiryMinutes?: number;
          resendAvailableAt?: string;
          resendCooldownSeconds?: number;
          maxAttempts?: number;
          message?: string;
          error?: string;
          code?: string;
          retryable?: boolean;
          requiresHumanVerification?: boolean;
          suspiciousEscalated?: boolean;
        }>(res, 'فشل تسجيل الدخول.');

        if (!parsed.ok || !parsed.data) {
          return {
            ok: false,
            error: parsed.errorAr || 'فشل تسجيل الدخول.',
            code: parsed.data?.code,
            retryable: parsed.data?.retryable,
            requiresHumanVerification: parsed.data?.requiresHumanVerification,
            suspiciousEscalated: parsed.data?.suspiciousEscalated,
          };
        }

        // Standard Email OTP flow: do NOT authenticate yet; transition to /verify-otp
        if (parsed.data.requiresOtp && parsed.data.challengeToken && parsed.data.maskedEmail) {
          const challenge: PendingOtpChallenge = {
            challengeToken: parsed.data.challengeToken,
            purpose: 'login',
            maskedEmail: parsed.data.maskedEmail,
            expiresAt: parsed.data.expiresAt || new Date(Date.now() + 5 * 60_000).toISOString(),
            expiresInSeconds: parsed.data.expiresInSeconds || 300,
            expiryMinutes: parsed.data.expiryMinutes || 5,
            resendAvailableAt:
              parsed.data.resendAvailableAt || new Date(Date.now() + 60_000).toISOString(),
            resendCooldownSeconds: parsed.data.resendCooldownSeconds || 60,
            maxAttempts: parsed.data.maxAttempts || 5,
          };
          setPendingOtpChallenge(challenge);
          return {
            ok: true,
            requiresOtp: true,
            challenge,
            message: parsed.data.message,
          };
        }

        // Direct login only when Admin explicitly disabled OTP in security settings
        if (parsed.data.token && parsed.data.user) {
          clearPendingOtp();
          sessionTokenRef.current = parsed.data.token;
          setUser(parsed.data.user);
          await refreshProfile();
          return { ok: true, requiresOtp: false };
        }

        return { ok: false, error: 'استجابة غير مكتملة من خادم المصادقة.' };
      } catch {
        return {
          ok: false,
          error: 'تعذّر الاتصال بالخادم. تحقق من اتصالك بالإنترنت ثم حاول مجدداً.',
          code: 'network_error',
        };
      }
    },
    [clearPendingOtp, refreshProfile, setPendingOtpChallenge]
  );

  const verifyLoginOtp = useCallback(
    async (challengeToken: string, code: string): Promise<VerifyOtpResult> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          error: 'انقطع الاتصال بالإنترنت. يرجى إعادة الاتصال والمحاولة مجدداً.',
          code: 'offline',
        };
      }
      try {
        const res = await fetch('/api/auth/otp/verify', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...tvClientHeaders,
          },
          body: JSON.stringify({ challengeToken, code }),
        });
        const parsed = await parseJsonResponse<{
          ok?: boolean;
          token?: string;
          user?: UserProfile;
          message?: string;
          error?: string;
          code?: string;
          remainingAttempts?: number;
        }>(res, 'تعذّر التحقق من الرمز.');

        if (!parsed.ok || !parsed.data || !parsed.data.user) {
          return {
            ok: false,
            error: parsed.errorAr || 'رمز التحقق غير صحيح.',
            code: parsed.data?.code,
            remainingAttempts: parsed.data?.remainingAttempts,
          };
        }

        if (parsed.data.token) {
          sessionTokenRef.current = parsed.data.token;
        }
        clearPendingOtp();
        setUser(parsed.data.user);
        await refreshProfile();
        return {
          ok: true,
          message: parsed.data.message || 'تم التحقق وتسجيل الدخول بنجاح.',
        };
      } catch {
        return {
          ok: false,
          error: 'تعذّر الاتصال بالخادم أثناء التحقق من الرمز. يرجى المحاولة مرة أخرى.',
          code: 'network_error',
        };
      }
    },
    [clearPendingOtp, refreshProfile]
  );

  const resendLoginOtp = useCallback(
    async (challengeToken: string): Promise<ResendOtpResult> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          error: 'انقطع الاتصال بالإنترنت. يرجى إعادة الاتصال ثم طلب الرمز مجدداً.',
          code: 'offline',
        };
      }
      try {
        const res = await fetch('/api/auth/otp/resend', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ challengeToken }),
        });
        const parsed = await parseJsonResponse<{
          ok?: boolean;
          purpose?: 'login' | 'register';
          challengeToken?: string;
          maskedEmail?: string;
          expiresAt?: string;
          expiresInSeconds?: number;
          expiryMinutes?: number;
          resendAvailableAt?: string;
          resendCooldownSeconds?: number;
          maxAttempts?: number;
          message?: string;
          error?: string;
          code?: string;
          retryAfterSeconds?: number;
        }>(res, 'تعذّر إعادة إرسال رمز التحقق.');

        if (!parsed.ok || !parsed.data || !parsed.data.challengeToken || !parsed.data.maskedEmail) {
          return {
            ok: false,
            error: parsed.errorAr || 'تعذّر إعادة إرسال رمز التحقق.',
            code: parsed.data?.code,
            retryAfterSeconds: parsed.data?.retryAfterSeconds,
          };
        }

        const nextChallenge: PendingOtpChallenge = {
          challengeToken: parsed.data.challengeToken,
          purpose:
            parsed.data.purpose === 'register' || pendingOtpChallenge?.purpose === 'register'
              ? 'register'
              : 'login',
          maskedEmail: parsed.data.maskedEmail,
          expiresAt: parsed.data.expiresAt || new Date(Date.now() + 5 * 60_000).toISOString(),
          expiresInSeconds: parsed.data.expiresInSeconds || 300,
          expiryMinutes: parsed.data.expiryMinutes || 5,
          resendAvailableAt:
            parsed.data.resendAvailableAt || new Date(Date.now() + 60_000).toISOString(),
          resendCooldownSeconds: parsed.data.resendCooldownSeconds || 60,
          maxAttempts: parsed.data.maxAttempts || 5,
        };
        setPendingOtpChallenge(nextChallenge);

        return {
          ok: true,
          challenge: nextChallenge,
          message: parsed.data.message || 'تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني.',
        };
      } catch {
        return {
          ok: false,
          error: 'تعذّر الاتصال بالخادم أثناء إعادة إرسال الرمز.',
          code: 'network_error',
        };
      }
    },
    [pendingOtpChallenge?.purpose, setPendingOtpChallenge]
  );

  const registerWithEmail = useCallback(
    async (
      displayName: string,
      email: string,
      password: string,
      security?: HumanVerificationSubmissionPayload
    ): Promise<LoginEmailResult> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          error: 'أنت غير متصل بالإنترنت حالياً. يرجى التحقق من الشبكة والمحاولة مجدداً.',
          code: 'offline',
        };
      }
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...tvClientHeaders,
          },
          body: JSON.stringify({
            displayName,
            email,
            password,
            ...(security?.turnstileToken ? { turnstileToken: security.turnstileToken } : {}),
            ...(security?.honeypot !== undefined ? { honeypot: security.honeypot } : {}),
            ...(security?.formRenderedAtMs !== undefined
              ? { formRenderedAtMs: security.formRenderedAtMs }
              : {}),
          }),
        });
        const parsed = await parseJsonResponse<{
          requiresOtp?: boolean;
          purpose?: 'login' | 'register';
          token?: string;
          user?: UserProfile;
          challengeToken?: string;
          maskedEmail?: string;
          expiresAt?: string;
          expiresInSeconds?: number;
          expiryMinutes?: number;
          resendAvailableAt?: string;
          resendCooldownSeconds?: number;
          maxAttempts?: number;
          message?: string;
          error?: string;
          code?: string;
          retryable?: boolean;
          requiresHumanVerification?: boolean;
        }>(res, 'فشل إنشاء الحساب.');
        if (!parsed.ok || !parsed.data) {
          return {
            ok: false,
            error: parsed.errorAr || 'فشل إنشاء الحساب.',
            code: parsed.data?.code,
            retryable: parsed.data?.retryable,
            requiresHumanVerification: parsed.data?.requiresHumanVerification,
          };
        }

        // Standard Email OTP flow for registration — do NOT authenticate until OTP is verified
        if (parsed.data.requiresOtp && parsed.data.challengeToken && parsed.data.maskedEmail) {
          const challenge: PendingOtpChallenge = {
            challengeToken: parsed.data.challengeToken,
            purpose: 'register',
            maskedEmail: parsed.data.maskedEmail,
            expiresAt: parsed.data.expiresAt || new Date(Date.now() + 5 * 60_000).toISOString(),
            expiresInSeconds: parsed.data.expiresInSeconds || 300,
            expiryMinutes: parsed.data.expiryMinutes || 5,
            resendAvailableAt:
              parsed.data.resendAvailableAt || new Date(Date.now() + 60_000).toISOString(),
            resendCooldownSeconds: parsed.data.resendCooldownSeconds || 60,
            maxAttempts: parsed.data.maxAttempts || 5,
          };
          setPendingOtpChallenge(challenge);
          return {
            ok: true,
            requiresOtp: true,
            challenge,
            message: parsed.data.message,
          };
        }

        // Direct registration only when Admin disabled OTP
        if (parsed.data.token && parsed.data.user) {
          clearPendingOtp();
          sessionTokenRef.current = parsed.data.token;
          setUser(parsed.data.user);
          await refreshProfile();
          return { ok: true, requiresOtp: false, message: parsed.data.message };
        }

        return { ok: false, error: 'استجابة غير مكتملة من خادم التسجيل.' };
      } catch {
        return {
          ok: false,
          error: 'تعذّر الاتصال بالخادم. تحقق من اتصالك بالإنترنت ثم حاول مجدداً.',
          code: 'network_error',
        };
      }
    },
    [clearPendingOtp, refreshProfile, setPendingOtpChallenge]
  );

  const syncFirebaseCredentialWithServer = useCallback(
    async (fbUser: import('firebase/auth').User): Promise<{ ok: boolean; error?: string }> => {
      const idToken = await fbUser.getIdToken();
      sessionTokenRef.current = null;
      firebaseTokenRef.current = idToken;
      setFirebaseAuthHint(true);
      const res = await fetch('/api/auth/google-sync', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${idToken}`,
          ...tvClientHeaders,
        },
      });
      const parsed = await parseJsonResponse<{ token?: string; user: UserProfile; error?: string }>(
        res,
        'تعذّر إكمال تسجيل الدخول بحساب Google.'
      );
      if (!parsed.ok || !parsed.data) {
        return { ok: false, error: parsed.errorAr || 'تعذّر إكمال تسجيل الدخول بحساب Google.' };
      }
      if (parsed.data.token) {
        sessionTokenRef.current = parsed.data.token;
      }
      clearPendingOtp();
      setUser(parsed.data.user);
      await refreshProfile();
      return { ok: true };
    },
    [clearPendingOtp, refreshProfile]
  );

  const consumeGoogleRedirectResult = useCallback(async (): Promise<{
    ok: boolean;
    handled: boolean;
    error?: string;
  }> => {
    try {
      const { auth, getRedirectResult } = await loadFirebaseAuthBundle();
      const cred = await getRedirectResult(auth);
      if (!cred?.user) {
        return { ok: true, handled: false };
      }
      const synced = await syncFirebaseCredentialWithServer(cred.user);
      return { ok: synced.ok, handled: true, error: synced.error };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled')) {
        return { ok: false, handled: true, error: 'تم إلغاء عملية تسجيل الدخول بحساب Google.' };
      }
      return {
        ok: false,
        handled: true,
        error: 'تعذّر إكمال التحقق من حساب Google بعد إعادة التوجيه. حاول مرة أخرى.',
      };
    }
  }, [syncFirebaseCredentialWithServer]);

  /**
   * Android-TV-only multi-layer Google redirect completion:
   * 1. Consumes Firebase `getRedirectResult(auth)` and immediately syncs with `/api/auth/google-sync`
   *    so the Android-TV-safe `HttpOnly; SameSite=Lax` cookie is issued.
   * 2. If `getRedirectResult` returned null (e.g. Firebase already restored user into `auth.currentUser`
   *    via IndexedDB/localStorage), waits briefly for `onAuthStateChanged` and still syncs the server cookie!
   */
  const completeAndroidTvGoogleSession = useCallback(async (): Promise<{
    ok: boolean;
    handled: boolean;
    error?: string;
  }> => {
    const redirectRes = await consumeGoogleRedirectResult();
    if (redirectRes.handled) {
      if (redirectRes.ok) {
        writePendingTvOAuthState(null);
      }
      return redirectRes;
    }

    try {
      const { auth, onAuthStateChanged } = await loadFirebaseAuthBundle();
      const existingUser =
        auth.currentUser ??
        (await new Promise<import('firebase/auth').User | null>((resolve) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (!settled) {
              settled = true;
              unsub();
              resolve(auth.currentUser ?? null);
            }
          }, 2500);
          const unsub = onAuthStateChanged(auth, (u) => {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              unsub();
              resolve(u);
            }
          });
        }));

      if (existingUser) {
        const synced = await syncFirebaseCredentialWithServer(existingUser);
        if (synced.ok) {
          writePendingTvOAuthState(null);
        }
        return { ok: synced.ok, handled: true, error: synced.error };
      }
      return { ok: false, handled: false };
    } catch {
      return {
        ok: false,
        handled: true,
        error: 'تعذّر إكمال مزامنة حساب Google على جهاز Android TV. يرجى المحاولة مرة أخرى.',
      };
    }
  }, [consumeGoogleRedirectResult, syncFirebaseCredentialWithServer]);

  /**
   * iOS ASWebAuthenticationSession Google redirect completion:
   * Consumes Firebase `getRedirectResult(auth)` and falls back to waiting briefly for
   * `onAuthStateChanged` if Safari restored `auth.currentUser` before returning from Google.
   */
  const completeIosGoogleSession = useCallback(async (): Promise<{
    ok: boolean;
    handled: boolean;
    error?: string;
  }> => {
    const redirectRes = await consumeGoogleRedirectResult();
    if (redirectRes.handled) {
      return redirectRes;
    }

    try {
      const { auth, onAuthStateChanged } = await loadFirebaseAuthBundle();
      const existingUser =
        auth.currentUser ??
        (await new Promise<import('firebase/auth').User | null>((resolve) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (!settled) {
              settled = true;
              unsub();
              resolve(auth.currentUser ?? null);
            }
          }, 2500);
          const unsub = onAuthStateChanged(auth, (u) => {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              unsub();
              resolve(u);
            }
          });
        }));

      if (existingUser) {
        const synced = await syncFirebaseCredentialWithServer(existingUser);
        return { ok: synced.ok, handled: true, error: synced.error };
      }
      return { ok: false, handled: false };
    } catch {
      return {
        ok: false,
        handled: true,
        error: 'تعذّر إكمال التحقق من حساب Google على iOS. يرجى المحاولة مرة أخرى.',
      };
    }
  }, [consumeGoogleRedirectResult, syncFirebaseCredentialWithServer]);

  // Android-TV-only: recover pending Google redirect & bfcache/Chrome return sessions automatically
  // without touching Desktop or Mobile browser behavior.
  useEffect(() => {
    if (!isTvDevice) return;
    let active = true;

    const recoverTvSessionIfPending = async () => {
      const pending = readPendingTvOAuthState();
      const onDedicatedCallbackRoute =
        typeof window !== 'undefined' &&
        (window.location.pathname === '/auth/tv-callback' ||
          window.location.pathname === '/auth/mobile-google' ||
          window.location.pathname === '/auth/mobile-complete');
      if (pending && !onDedicatedCallbackRoute) {
        const result = await completeAndroidTvGoogleSession();
        if (active && result.ok) {
          writePendingTvOAuthState(null);
          await refreshProfile();
        }
      }
    };

    void recoverTvSessionIfPending();

    const onPageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted) {
        void refreshProfile();
        void recoverTvSessionIfPending();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshProfile();
      }
    };

    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [completeAndroidTvGoogleSession, isTvDevice, refreshProfile]);

  const loginWithGoogle = useCallback(
    async (options?: {
      forceWebPopup?: boolean;
      forceRedirectOnly?: boolean;
      allowRedirectFallback?: boolean;
      returnTo?: string;
    }) => {
      // Inside Android APK WebView: Google blocks embedded WebViews (403 disallowed_useragent) and popup windows.
      // Route to /auth/mobile-google which MainActivity opens in the real external Chrome browser and returns via intent/daberha callback.
      if (isAndroidApp && !options?.forceWebPopup && !options?.forceRedirectOnly) {
        const currentDest =
          options?.returnTo ||
          (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
        const launchUrl = buildMobileAuthLaunchUrl({
          origin: window.location.origin,
          mode: 'google',
          returnTo: sanitizeMobileReturnTo(currentDest),
        });
        window.location.href = launchUrl;
        return { ok: true, redirected: true, launchUrl };
      }

      // Inside iOS WKWebView App (DaberhaIosApp/): route directly to Apple's ASWebAuthenticationSession with `from=ios`.
      if (isIosApp && !options?.forceWebPopup && !options?.forceRedirectOnly) {
        const currentDest =
          options?.returnTo ||
          (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
        const safeReturnTo = sanitizeMobileReturnTo(currentDest);
        const iosBridge = (
          window as unknown as {
            DaberhaIosAuth?: {
              isAvailable?: boolean;
              startGoogleAuth?: (returnTo?: string, mode?: string) => boolean;
            };
          }
        ).DaberhaIosAuth;
        const iosQs = new URLSearchParams();
        iosQs.set('mode', 'google');
        iosQs.set('from', 'ios');
        if (safeReturnTo !== '/') {
          iosQs.set('returnTo', safeReturnTo);
        }
        const launchUrl = `${window.location.origin.replace(/\/+$/, '')}/auth/mobile-google?${iosQs.toString()}`;
        if (iosBridge?.isAvailable && typeof iosBridge.startGoogleAuth === 'function') {
          const started = iosBridge.startGoogleAuth(safeReturnTo, 'google');
          if (started) {
            return { ok: true, redirected: true, launchUrl };
          }
        }
        window.location.href = launchUrl;
        return { ok: true, redirected: true, launchUrl };
      }

      // Android TV Browser ONLY: popups frequently leave a blank white `/__/auth/handler` tab on TV Chrome.
      // Route in the SAME TAB through `/auth/tv-callback?from=tv&action=start` using signInWithRedirect.
      if (isTvDevice && !isAndroidApp && !options?.forceWebPopup && !options?.forceRedirectOnly) {
        const currentDest =
          options?.returnTo ||
          (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
        const safeReturnTo = sanitizeMobileReturnTo(currentDest);
        writePendingTvOAuthState({ returnTo: safeReturnTo, fromApk: false, mode: 'tv-browser' });
        setFirebaseAuthHint(true);
        const launchUrl = buildTvAuthCallbackUrl({
          origin: window.location.origin,
          action: 'start',
          returnTo: safeReturnTo,
          fromApk: false,
        });
        window.location.assign(launchUrl);
        return { ok: true, redirected: true, launchUrl };
      }

      try {
        const { auth, googleAuthProvider, signInWithPopup, signInWithRedirect } =
          await loadFirebaseAuthBundle();

        if (options?.forceRedirectOnly) {
          setFirebaseAuthHint(true);
          if (isTvDevice) {
            writePendingTvOAuthState({
              returnTo: sanitizeMobileReturnTo(options.returnTo),
              fromApk:
                typeof window !== 'undefined' &&
                new URLSearchParams(window.location.search).get('from') === 'apk',
              mode:
                typeof window !== 'undefined' && window.location.pathname.startsWith('/auth/mobile-')
                  ? 'tv-apk-bridge'
                  : 'tv-browser',
            });
          }
          await signInWithRedirect(auth, googleAuthProvider);
          return { ok: true, redirected: true };
        }

        try {
          const cred = await signInWithPopup(auth, googleAuthProvider);
          return await syncFirebaseCredentialWithServer(cred.user);
        } catch (popupErr: unknown) {
          const popupCode =
            typeof (popupErr as { code?: unknown })?.code === 'string'
              ? String((popupErr as { code?: string }).code)
              : '';
          const popupMsg = popupErr instanceof Error ? popupErr.message : '';
          const shouldFallbackToRedirect =
            Boolean(options?.allowRedirectFallback) &&
            (popupCode === 'auth/popup-blocked' ||
              popupCode === 'auth/operation-not-supported-in-this-environment' ||
              popupMsg.includes('popup-blocked') ||
              popupMsg.includes('operation-not-supported'));

          if (shouldFallbackToRedirect) {
            setFirebaseAuthHint(true);
            await signInWithRedirect(auth, googleAuthProvider);
            return { ok: true, redirected: true };
          }
          throw popupErr;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('popup-closed-by-user')) {
          return { ok: false, error: 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.' };
        }
        return {
          ok: false,
          error: 'تعذّر تسجيل الدخول عبر Google. تأكد من السماح بالنوافذ المنبثقة أو استخدم البريد الإلكتروني.',
        };
      }
    },
    [isAndroidApp, isIosApp, isTvDevice, syncFirebaseCredentialWithServer]
  );

  const completeMobileBridgeCode = useCallback(
    async (code: string): Promise<{ ok: boolean; error?: string; returnTo?: string }> => {
      try {
        const res = await fetch('/api/auth/mobile-bridge/exchange', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...tvClientHeaders,
          },
          body: JSON.stringify({ code }),
        });
        const parsed = await parseJsonResponse<{
          ok?: boolean;
          token?: string;
          user?: UserProfile;
          returnTo?: string;
          error?: string;
        }>(res, 'تعذّر إكمال تسجيل الدخول في التطبيق.');
        if (!parsed.ok || !parsed.data?.user) {
          return {
            ok: false,
            error: parsed.errorAr || 'رمز تسجيل الدخول غير صالح أو منتهي الصلاحية.',
          };
        }
        if (parsed.data.token) {
          sessionTokenRef.current = parsed.data.token;
        }
        clearPendingOtp();
        setUser(parsed.data.user);
        await refreshProfile();
        if (isIosApp && typeof window !== 'undefined') {
          const iosBridge = (
            window as unknown as {
              DaberhaIosAuth?: { syncCookies?: () => Promise<boolean> };
            }
          ).DaberhaIosAuth;
          if (iosBridge && typeof iosBridge.syncCookies === 'function') {
            try {
              await iosBridge.syncCookies();
            } catch {
              // ignore non-fatal native cookie sync error
            }
          }
        }
        return {
          ok: true,
          returnTo: sanitizeMobileReturnTo(parsed.data.returnTo),
        };
      } catch {
        return {
          ok: false,
          error: 'تعذّر الاتصال بالخادم لإكمال تسجيل الدخول. يرجى المحاولة مجدداً.',
        };
      }
    },
    [clearPendingOtp, isIosApp, refreshProfile]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    sessionTokenRef.current = null;
    firebaseTokenRef.current = null;
    clearPendingOtp();
    if (loadedFirebaseBundle || hasFirebaseAuthHint()) {
      setFirebaseAuthHint(false);
      try {
        const { auth, signOut } = loadedFirebaseBundle ?? (await loadFirebaseAuthBundle());
        await signOut(auth);
      } catch {
        // ignore
      }
    }
    if (isIosApp && typeof window !== 'undefined') {
      const iosBridge = (
        window as unknown as {
          DaberhaIosAuth?: { clearMirroredCookies?: () => void };
        }
      ).DaberhaIosAuth;
      try {
        iosBridge?.clearMirroredCookies?.();
      } catch {
        // ignore
      }
    }
    setUser(null);
    setSubscription(null);
    setIsSubscriptionExpired(false);
    setExpiredNoticeAr(null);
    setEntitlements(null);
    setUnreadNotificationCount(0);
    setSettings(null);
    setQuota(null);
  }, [apiFetch, clearPendingOtp, isIosApp]);

  return (
    <AuthContext.Provider
      value={{
        user,
        subscription,
        isSubscriptionExpired,
        expiredNoticeAr,
        isAndroidApp,
        isIosApp,
        isTvDevice,
        entitlements,
        unreadNotificationCount,
        settings,
        quota,
        loading,
        plans,
        toolConfigs,
        announcements,
        siteSettings,
        publicThemeCampaign,
        humanVerification,
        aiStatus,
        pendingOtpChallenge,
        apiFetch,
        getAuthToken,
        loginWithEmail,
        verifyLoginOtp,
        resendLoginOtp,
        clearPendingOtp,
        registerWithEmail,
        loginWithGoogle,
        consumeGoogleRedirectResult,
        completeAndroidTvGoogleSession,
        completeIosGoogleSession,
        completeMobileBridgeCode,
        logout,
        refreshProfile,
        refreshPublicConfig,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
