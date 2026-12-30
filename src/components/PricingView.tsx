import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Info,
  Loader2,
  Receipt,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { DEFAULT_PLANS } from '../data/platformData';
import {
  calculateOrderPriceUsd,
  DURATION_PRESETS,
  OFFICIAL_TIKTOK_HANDLE,
  ORDER_STATUS_META,
  type SubscriptionOrderStatus,
} from '../utils/manualSubscriptionLogic';
import { parseJsonResponse } from '../utils/safeJson';
import { formatWalletMoney } from '../utils/walletLogic';
import type { AppRoute } from './Navbar';

interface PricingViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

interface ManualOrderItem {
  id: number;
  orderCode: string;
  planTier: string;
  planNameSnapshot: string;
  durationDays: number;
  durationLabel: string;
  amountUsd: number;
  currency: string;
  status: SubscriptionOrderStatus;
  tiktokHandle: string;
  tiktokProfileUrl: string;
  tiktokMessagesUrl: string;
  copyMessageAr: string;
  transferReference: string | null;
  userTransferNote: string | null;
  paymentProofSubmittedAt: string | null;
  rejectionReason: string | null;
  transferInstructions: {
    transferCode: string;
    recipientName: string;
    instructions: string;
    tiktokHandle: string;
    amountUsd: number;
    orderCode: string;
  } | null;
  transferConfigured: boolean;
  createdAt: string;
}

function statusBadgeClass(status: SubscriptionOrderStatus): string {
  const tone = ORDER_STATUS_META[status]?.tone || 'neutral';
  if (tone === 'emerald') return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
  if (tone === 'amber') return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
  if (tone === 'sky') return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
  if (tone === 'rose') return 'bg-rose-500/15 text-rose-300 border-rose-400/30';
  return 'bg-white/10 text-slate-300 border-white/15';
}

export function PricingView({ onNavigate, onOpenAuth }: PricingViewProps) {
  const { user, plans, apiFetch, refreshProfile } = useAuth();
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';
  const [selectedDuration, setSelectedDuration] = useState<'1m' | '3m' | '6m' | '1y'>('1m');
  const [creatingTier, setCreatingTier] = useState<string | null>(null);
  const [walletBuyingTier, setWalletBuyingTier] = useState<string | null>(null);
  const [walletSnapshot, setWalletSnapshot] = useState<{
    balanceUsdCents: number;
    currencyCode: string;
    ratePerUsd: number;
    decimals: number;
    symbol: string;
  } | null>(null);
  const [insufficientShortfallUsdCents, setInsufficientShortfallUsdCents] = useState<number | null>(null);
  const [activeOrder, setActiveOrder] = useState<ManualOrderItem | null>(null);
  const [recentOrders, setRecentOrders] = useState<ManualOrderItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // User transfer confirmation inputs (moves order to payment_verification ONLY — never activates!)
  const [transferRef, setTransferRef] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [submittingProof, setSubmittingProof] = useState(false);

  // DABERHA COUPONS state (strictly server-validated)
  const [couponInput, setCouponInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponSuccess, setCouponSuccess] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    coupon: {
      code: string;
      name: string;
      discountType: 'percentage' | 'fixed';
      discountValue: string;
      discountCurrency: string;
      applicablePlans: string[];
    };
    plans: Record<
      string,
      {
        tierKey: string;
        eligible: boolean;
        messageAr?: string;
        messageEn?: string;
        original: { usdCents: number; usdFormatted: string; localFormattedAr: string; localFormattedEn: string };
        discount: { usdCents: number; usdFormatted: string; localFormattedAr: string; localFormattedEn: string };
        final: { usdCents: number; usdFormatted: string; localFormattedAr: string; localFormattedEn: string };
      }
    >;
    currency: { code: string };
  } | null>(null);

  const displayPlans: Array<
    (typeof plans)[number] & { entitlements?: import('../utils/manualSubscriptionLogic').PlanEntitlementsConfig }
  > =
    plans.length > 0
      ? plans.filter((p) => p.tierKey !== 'premium')
      : DEFAULT_PLANS.map((p, i) => ({
          id: i + 1,
          ...p,
          entitlements: undefined,
          isActive: true,
        }));

  const loadMyOrders = useCallback(async () => {
    if (!user) {
      setRecentOrders([]);
      return;
    }
    try {
      const res = await apiFetch('/api/subscriptions/me');
      const parsed = await parseJsonResponse<{ orders?: ManualOrderItem[] }>(res);
      if (parsed.ok && parsed.data?.orders) {
        setRecentOrders(parsed.data.orders);
      }
    } catch {
      // Non-fatal
    }
  }, [apiFetch, user]);

  const loadWalletSnapshot = useCallback(async () => {
    if (!user) {
      setWalletSnapshot(null);
      return;
    }
    try {
      const res = await apiFetch('/api/wallet/me');
      if (!res.ok) return;
      const json = await res.json();
      if (json?.wallet && json?.activeCurrency) {
        setWalletSnapshot({
          balanceUsdCents: Number(json.wallet.balanceUsdCents || 0),
          currencyCode: String(json.activeCurrency.code || 'USD'),
          ratePerUsd: Number(json.activeCurrency.ratePerUsd || 1),
          decimals: Number(json.activeCurrency.decimals ?? 2),
          symbol: String(json.activeCurrency.symbol || '$'),
        });
      }
    } catch {
      // Non-fatal
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadMyOrders();
    void loadWalletSnapshot();
  }, [loadMyOrders, loadWalletSnapshot]);

  const formatLocalWalletPrice = (usdCents: number): string | null => {
    if (!walletSnapshot || walletSnapshot.currencyCode === 'USD') return null;
    return formatWalletMoney({
      usdCents,
      currencyCode: walletSnapshot.currencyCode,
      ratePerUsd: walletSnapshot.ratePerUsd,
      decimals: walletSnapshot.decimals,
      symbol: walletSnapshot.symbol,
      isArabic: isAr,
    });
  };

  const validateCouponFromServer = useCallback(
    async (rawCode: string, duration: '1m' | '3m' | '6m' | '1y') => {
      const trimmed = rawCode.trim().toUpperCase();
      if (!trimmed) {
        setCouponError(isAr ? 'يرجى إدخال كود الخصم أولاً.' : 'Please enter a discount code.');
        return;
      }
      if (!user) {
        onOpenAuth('login');
        return;
      }
      setApplyingCoupon(true);
      setCouponError(null);
      setCouponSuccess(null);
      try {
        const res = await apiFetch('/api/coupons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: trimmed,
            durationPreset: duration,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.valid) {
          setAppliedCoupon(null);
          setCouponError(
            (isAr ? json.error : json.errorEn || json.error) ||
              (isAr ? 'كود الخصم غير صالح.' : 'Invalid discount code.')
          );
          return;
        }
        setAppliedCoupon(json);
        setCouponInput(json.coupon?.code || trimmed);
        setCouponSuccess(
          (isAr ? json.messageAr : json.messageEn || json.messageAr) ||
            (isAr ? 'تم تطبيق كود الخصم بنجاح.' : 'Discount code applied.')
        );
      } catch {
        setCouponError(
          isAr ? 'تعذّر التحقق من كود الخصم حالياً.' : 'Unable to validate coupon right now.'
        );
      } finally {
        setApplyingCoupon(false);
      }
    },
    [apiFetch, isAr, onOpenAuth, user]
  );

  // Re-validate applied coupon whenever billing duration changes so server prices stay authoritative
  useEffect(() => {
    if (appliedCoupon?.coupon?.code && user) {
      void validateCouponFromServer(appliedCoupon.coupon.code, selectedDuration);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDuration]);

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
    setCouponSuccess(null);
  };

  const handleWalletPurchase = async (tierKey: string) => {
    setError(null);
    setNotice(null);
    setInsufficientShortfallUsdCents(null);

    if (!user) {
      onOpenAuth('login');
      return;
    }
    if (tierKey !== 'basic' && tierKey !== 'pro' && tierKey !== 'ultra') {
      return;
    }

    const planCoupon = appliedCoupon?.plans?.[tierKey];
    const couponCodeToSubmit = planCoupon?.eligible ? appliedCoupon!.coupon.code : undefined;

    setWalletBuyingTier(tierKey);
    try {
      const idempotencyKey = `ui_${tierKey}_${selectedDuration}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await apiFetch('/api/wallet/subscriptions/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tierKey,
          durationPreset: selectedDuration,
          idempotencyKey,
          ...(couponCodeToSubmit ? { couponCode: couponCodeToSubmit } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.code === 'INSUFFICIENT_BALANCE') {
          setInsufficientShortfallUsdCents(Number(json.shortfallUsdCents || 0));
        }
        setError(
          (isAr ? json.error : json.errorEn || json.error) ||
            (isAr ? 'تعذّر إتمام الشراء من المحفظة.' : 'Wallet checkout failed.')
        );
        return;
      }

      if (couponCodeToSubmit) {
        setAppliedCoupon(null);
        setCouponInput('');
        setCouponSuccess(null);
      }

      setNotice(
        json.message ||
          (isAr
            ? 'تم الخصم من DABERHA WALLET وتفعيل باقتك فوراً بنجاح!'
            : 'Subscription activated instantly from your DABERHA WALLET!')
      );
      await Promise.all([loadWalletSnapshot(), refreshProfile()]);
    } catch {
      setError(isAr ? 'تعذّر الاتصال بالخادم حالياً.' : 'Unable to reach server.');
    } finally {
      setWalletBuyingTier(null);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      setError('تعذّر النسخ التلقائي؛ يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleSubscribeClick = async (tierKey: string) => {
    setError(null);
    setNotice(null);

    if (!user) {
      onOpenAuth('register');
      return;
    }
    if (tierKey === 'free') {
      onNavigate({ page: 'tool', slug: 'chat' });
      return;
    }
    if (tierKey !== 'basic' && tierKey !== 'pro' && tierKey !== 'ultra') {
      return;
    }

    setCreatingTier(tierKey);
    try {
      const res = await apiFetch('/api/subscriptions/orders', {
        method: 'POST',
        body: JSON.stringify({
          tierKey,
          durationPreset: selectedDuration,
        }),
      });
      const parsed = await parseJsonResponse<{
        order?: ManualOrderItem;
        message?: string;
        error?: string;
      }>(res, 'تعذّر إنشاء طلب الاشتراك حالياً.');

      if (!parsed.ok || !parsed.data?.order) {
        setError(parsed.errorAr || 'تعذّر إنشاء طلب الاشتراك حالياً.');
        return;
      }

      setActiveOrder(parsed.data.order);
      setTransferRef(parsed.data.order.transferReference || '');
      setTransferNote(parsed.data.order.userTransferNote || '');
      setNotice(
        parsed.data.message ||
          'تم إنشاء طلب الاشتراك برقم فريد. أكمل التواصل عبر TikTok @Daberha.AI لتأكيد التحويل.'
      );
      void loadMyOrders();
    } catch {
      setError('تعذّر الاتصال بالخادم. يرجى المحاولة مجدداً.');
    } finally {
      setCreatingTier(null);
    }
  };

  const handleSubmitTransferVerification = async () => {
    if (!activeOrder) return;
    setSubmittingProof(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(
        `/api/subscriptions/orders/${encodeURIComponent(activeOrder.orderCode)}/submit-transfer`,
        {
          method: 'POST',
          body: JSON.stringify({
            transferReference: transferRef.trim() || undefined,
            userTransferNote: transferNote.trim() || undefined,
          }),
        }
      );
      const parsed = await parseJsonResponse<{
        order?: ManualOrderItem;
        message?: string;
        error?: string;
      }>(res, 'تعذّر إرسال إشعار التحويل للمراجعة.');

      if (!parsed.ok || !parsed.data?.order) {
        setError(parsed.errorAr || 'تعذّر إرسال إشعار التحويل للمراجعة.');
        return;
      }

      setActiveOrder(parsed.data.order);
      setNotice(
        parsed.data.message ||
          'تم تحديث الطلب إلى «بانتظار التحقق من الدفع». سيتم التفعيل فور تأكيد الإدارة لاستلام المبلغ.'
      );
      void loadMyOrders();
    } catch {
      setError('تعذّر الاتصال بالخادم حالياً.');
    } finally {
      setSubmittingProof(false);
    }
  };

  const currentPresetMeta =
    DURATION_PRESETS.find((d) => d.id === selectedDuration) || DURATION_PRESETS[0];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-10">
      {/* Header & Billing Period Selector */}
      <div className="max-w-3xl mx-auto text-center space-y-4">
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
          {t('pricing.title')}
        </h1>
        <p className="text-sm sm:text-base text-slate-300/85 leading-7">
          {t('pricing.subtitle')}{' '}
          <span dir="ltr" className="font-mono text-sky-300 font-semibold">
            {OFFICIAL_TIKTOK_HANDLE}
          </span>
        </p>

        {/* Duration Selector */}
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 rounded-2xl glass-panel border border-white/10">
          {DURATION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelectedDuration(preset.id)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                selectedDuration === preset.id
                  ? 'neon-btn-primary'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {preset.id === '1m'
                ? t('pricing.duration1m')
                : preset.id === '3m'
                  ? t('pricing.duration3m')
                  : preset.id === '6m'
                    ? t('pricing.duration6m')
                    : t('pricing.duration1y')}
            </button>
          ))}
        </div>

        {user && (
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
            {walletSnapshot && (
              <button
                type="button"
                data-testid="pricing-wallet-balance-bar"
                onClick={() => onNavigate({ page: 'wallet' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 hover:bg-emerald-500/18 text-xs font-semibold text-emerald-200 transition-colors cursor-pointer"
              >
                <Wallet className="w-3.5 h-3.5 text-emerald-300" />
                <span className="tabular-nums">
                  {isAr ? 'رصيد محفظتي:' : 'Wallet Balance:'}{' '}
                  <strong className="text-white">
                    {formatWalletMoney({
                      usdCents: walletSnapshot.balanceUsdCents,
                      currencyCode: walletSnapshot.currencyCode,
                      ratePerUsd: walletSnapshot.ratePerUsd,
                      decimals: walletSnapshot.decimals,
                      symbol: walletSnapshot.symbol,
                      isArabic: isAr,
                    })}
                  </strong>
                </span>
                <span className="text-sky-300 underline">
                  {isAr ? 'شحن المحفظة' : 'Top Up'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate({ page: 'subscription' })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-glass text-xs font-semibold text-sky-300 hover:text-white cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>حالة اشتراكي وإشعاراتي وطلباتي ←</span>
            </button>
          </div>
        )}
      </div>

      {/* Notices */}
      {error && (
        <div className="max-w-4xl mx-auto rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm bg-rose-500/10 border border-rose-400/35 text-rose-100">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          {insufficientShortfallUsdCents !== null && (
            <button
              type="button"
              onClick={() => onNavigate({ page: 'wallet' })}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{isAr ? 'شحن محفظتي الآن' : 'Top Up Wallet Now'}</span>
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="max-w-4xl mx-auto rounded-2xl p-4 flex items-start gap-3 text-sm bg-emerald-500/10 border border-emerald-400/35 text-emerald-100">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* DABERHA COUPONS — Discount Code Box */}
      <section
        data-testid="pricing-coupon-section"
        className="max-w-3xl mx-auto rounded-2xl bg-[#0A1122]/90 border border-white/12 p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold text-white">
              {isAr ? 'هل لديك كود خصم؟' : 'Have a discount code?'}
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">
            {isAr
              ? 'يُتحقق من الكود مباشرة من الخادم ويُطبّق على الدفع عبر DABERHA WALLET'
              : 'Server-verified discount applied to DABERHA WALLET checkout'}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void validateCouponFromServer(couponInput, selectedDuration);
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <label htmlFor="pricing-coupon-input" className="sr-only">
            {isAr ? 'كود الخصم' : 'Discount code'}
          </label>
          <input
            id="pricing-coupon-input"
            data-testid="pricing-coupon-input"
            type="text"
            dir={couponInput ? 'ltr' : isAr ? 'rtl' : 'ltr'}
            value={couponInput}
            onChange={(e) => {
              setCouponInput(e.target.value.toUpperCase());
              if (couponError) setCouponError(null);
            }}
            placeholder={isAr ? 'أدخل كود الخصم (مثال: WELCOME20)' : 'Enter coupon code (e.g. WELCOME20)'}
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#070B16] border border-white/15 font-mono text-xs sm:text-sm text-white uppercase placeholder:text-slate-500 placeholder:font-sans focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            data-testid="pricing-coupon-apply-btn"
            disabled={applyingCoupon || !couponInput.trim()}
            className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
          >
            {applyingCoupon && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isAr ? 'تطبيق الكود' : 'Apply Code'}</span>
          </button>
          {appliedCoupon && (
            <button
              type="button"
              data-testid="pricing-coupon-remove-btn"
              onClick={handleRemoveCoupon}
              className="px-4 py-2.5 rounded-xl border border-rose-400/35 bg-rose-500/12 hover:bg-rose-500/20 text-rose-200 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>{isAr ? 'إزالة الكود' : 'Remove'}</span>
            </button>
          )}
        </form>

        {couponError && (
          <div
            data-testid="pricing-coupon-error"
            className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 text-rose-200 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{couponError}</span>
          </div>
        )}

        {couponSuccess && appliedCoupon && (
          <div
            data-testid="pricing-coupon-success"
            className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/35 text-emerald-100 text-xs flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{couponSuccess}</span>
            </div>
            <span className="font-mono font-bold text-emerald-300" dir="ltr">
              {appliedCoupon.coupon.code}
            </span>
          </div>
        )}
      </section>

      {/* Active Order & TikTok @Daberha.AI / Amanat Transfer Drawer */}
      {activeOrder && (
        <section
          data-testid="active-subscription-order-panel"
          className="rounded-2xl glass-card border-sky-400/45 p-6 sm:p-7 space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Receipt className="w-5 h-5 text-sky-400" />
                <h2 className="font-display text-xl font-bold text-white">
                  تفاصيل طلب الاشتراك
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${statusBadgeClass(
                    activeOrder.status
                  )}`}
                >
                  {ORDER_STATUS_META[activeOrder.status]?.labelAr || activeOrder.status}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                تم حفظ السعر والباقة والمدة بشكل ثابت عند إنشاء الطلب لضمان الشفافية والأمان.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveOrder(null)}
              className="p-2 rounded-xl neon-btn-glass text-slate-300 hover:text-white"
              aria-label="إغلاق تفاصيل الطلب"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Order Snapshot Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3.5 space-y-1">
              <div className="text-slate-400">رقم الطلب الفريد</div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-sky-300 text-sm" dir="ltr">
                  {activeOrder.orderCode}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('orderCode', activeOrder.orderCode)}
                  className="text-slate-300 hover:text-white"
                  title="نسخ رقم الطلب"
                >
                  {copiedKey === 'orderCode' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
            <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3.5 space-y-1">
              <div className="text-slate-400">الباقة</div>
              <div className="font-semibold text-white text-sm">{activeOrder.planNameSnapshot}</div>
            </div>
            <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3.5 space-y-1">
              <div className="text-slate-400">مدة الاشتراك</div>
              <div className="font-semibold text-white text-sm">{activeOrder.durationLabel}</div>
            </div>
            <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3.5 space-y-1">
              <div className="text-slate-400">المبلغ المطلوب</div>
              <div className="font-mono font-extrabold text-emerald-300 text-lg tabular-nums" dir="ltr">
                ${activeOrder.amountUsd} USD
              </div>
            </div>
          </div>

          {/* 2-Column Action Area: TikTok Message + Amanat Transfer Info (Owner-Only) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* TikTok @Daberha.AI Box */}
            <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Send className="w-4 h-4 text-sky-400" />
                  <span>التواصل عبر حساب TikTok الرسمي</span>
                </h3>
                <span dir="ltr" className="font-mono text-xs font-bold text-sky-300">
                  {activeOrder.tiktokHandle}
                </span>
              </div>

              <div className="rounded-xl bg-black/40 border border-white/10 p-3.5 text-xs text-slate-200 whitespace-pre-wrap leading-6 font-sans">
                {activeOrder.copyMessageAr}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void copyText('tiktokMsg', activeOrder.copyMessageAr)}
                  className="flex-1 min-w-[160px] py-2.5 px-4 rounded-xl neon-btn-glass text-xs font-semibold text-white inline-flex items-center justify-center gap-2"
                >
                  {copiedKey === 'tiktokMsg' ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>تم نسخ رسالة الطلب</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-sky-300" />
                      <span>نسخ رسالة الطلب</span>
                    </>
                  )}
                </button>
                <a
                  href={activeOrder.tiktokProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-w-[180px] py-2.5 px-4 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>فتح حساب {activeOrder.tiktokHandle} على TikTok</span>
                </a>
              </div>
              <p className="text-[11px] text-slate-400 leading-5">
                انسخ رسالة الطلب أعلاه ثم افتح المحادثة مع الحساب الرسمي {activeOrder.tiktokHandle} على TikTok وأرسلها لإتمام التحقق.
              </p>
            </div>

            {/* Amanat Transfer Instructions (Strictly Owner-Only & Admin-Configured) */}
            <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>معلومات التحويل عبر الأمانات</span>
                </h3>
                <span className="text-[11px] text-slate-400">خاصة بصاحب الطلب فقط</span>
              </div>

              {activeOrder.transferInstructions ? (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="rounded-lg bg-white/[0.04] border border-white/10 p-3">
                      <div className="text-slate-400">رقم / رمز التحويل</div>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className="font-mono font-bold text-white text-sm" dir="ltr">
                          {activeOrder.transferInstructions.transferCode}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              'transferCode',
                              activeOrder.transferInstructions!.transferCode
                            )
                          }
                          className="text-sky-300 hover:text-white"
                          title="نسخ رمز التحويل"
                        >
                          {copiedKey === 'transferCode' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="rounded-lg bg-white/[0.04] border border-white/10 p-3">
                      <div className="text-slate-400">اسم المستلم</div>
                      <div className="font-semibold text-white text-sm mt-1">
                        {activeOrder.transferInstructions.recipientName}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg bg-white/[0.04] border border-white/10 p-3 space-y-1">
                    <div className="text-slate-400">تعليمات الدفع</div>
                    <p className="text-slate-200 whitespace-pre-wrap leading-6">
                      {activeOrder.transferInstructions.instructions}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 pt-1">
                    <span>
                      المبلغ المطلوب:{' '}
                      <strong className="font-mono text-emerald-300" dir="ltr">
                        ${activeOrder.transferInstructions.amountUsd} USD
                      </strong>
                    </span>
                    <span>
                      رقم الطلب:{' '}
                      <strong className="font-mono text-sky-300" dir="ltr">
                        {activeOrder.transferInstructions.orderCode}
                      </strong>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-4 text-xs text-amber-100 leading-6 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    لم يتم نشر تعليمات التحويل المباشر هنا بعد. يرجى نسخ رسالة الطلب وإرسالها إلى الحساب الرسمي{' '}
                    <span dir="ltr" className="font-mono font-semibold text-white">
                      {activeOrder.tiktokHandle}
                    </span>{' '}
                    لتزويدك ببيانات التحويل الرسمية المعتمدة.
                  </div>
                </div>
              )}

              {/* Optional Payment Sent Notification (Moves to Payment Verification ONLY) */}
              {(activeOrder.status === 'pending' || activeOrder.status === 'awaiting_payment') && (
                <div className="pt-3 border-t border-white/10 space-y-2.5">
                  <div className="text-xs font-semibold text-white">
                    هل أتممت التحويل وتواصلت معنا؟ أرسل إشعار المراجعة:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={transferRef}
                      onChange={(e) => setTransferRef(e.target.value)}
                      placeholder="رقم وصل / مرجع التحويل (اختياري)"
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <input
                      type="text"
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      placeholder="اسم حسابك على TikTok أو ملاحظة"
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={submittingProof}
                    onClick={() => void handleSubmitTransferVerification()}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submittingProof ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>أرسلت التحويل — إرسال الطلب للتحقق الإداري</span>
                  </button>
                  <p className="text-[11px] text-slate-400">
                    ملاحظة مهمة: لا يتم تفعيل الاشتراك بمجرد إنشاء الطلب أو إرسال إشعار التحويل؛ التفعيل يتم حصراً بعد تحقق الإدارة من استلام المبلغ فعلياً.
                  </p>
                </div>
              )}

              {activeOrder.status === 'payment_verification' && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-400/30 p-3.5 text-xs text-sky-100 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <span>
                    طلبك الآن في حالة <strong>بانتظار التحقق من الدفع</strong>. بمجرد تأكيد الإدارة لاستلام المبلغ سيُفعَّل اشتراكك فوراً ويصلك إشعار في حسابك.
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 4 Canonical Tiers Grid: Free, Basic, Pro, Ultra */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
        {displayPlans.map((plan) => {
          const isCurrent = user?.planTier === plan.tierKey;
          const isPro = plan.tierKey === 'pro';
          const isUltra = plan.tierKey === 'ultra';
          const isBusy = creatingTier === plan.tierKey;
          const computedUsd =
            plan.tierKey === 'free'
              ? 0
              : calculateOrderPriceUsd({
                  priceMonthlyUsd: plan.priceMonthlyUsd,
                  preset: selectedDuration,
                  entitlements: plan.entitlements,
                });

          return (
            <div
              key={plan.tierKey}
              data-testid={`pricing-card-${plan.tierKey}`}
              className={`rounded-2xl p-6 flex flex-col justify-between transition-all ${
                isPro
                  ? 'glass-card border-sky-400/55 shadow-[0_18px_40px_-18px_rgba(56,189,248,0.35)]'
                  : isUltra
                  ? 'glass-card border-violet-400/55 shadow-[0_18px_40px_-18px_rgba(139,92,246,0.35)]'
                  : 'glass-card neon-card-hover'
              }`}
            >
              <div className="space-y-5">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="text-slate-400 line-clamp-1">{plan.audienceAr}</span>
                    {isCurrent && (
                      <span className="shrink-0 text-emerald-400 font-semibold">
                        {t('pricing.currentActivePlan')}
                      </span>
                    )}
                  </div>
                  <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                    {isUltra && <Sparkles className="w-4 h-4 text-violet-300" />}
                    <span>{plan.nameAr}</span>
                  </h2>
                </div>

                {/* Price in USD + Duration (with live Server-Verified Coupon Breakdown) */}
                {(() => {
                  const planCoupon =
                    plan.tierKey !== 'free' ? appliedCoupon?.plans?.[plan.tierKey] : undefined;
                  const hasDiscount = Boolean(planCoupon?.eligible && planCoupon.discount.usdCents > 0);
                  const displayUsdCents = hasDiscount
                    ? planCoupon!.final.usdCents
                    : computedUsd * 100;
                  const displayUsdText =
                    displayUsdCents % 100 === 0
                      ? `$${displayUsdCents / 100}`
                      : `$${(displayUsdCents / 100).toFixed(2)}`;

                  return (
                    <div className="space-y-2">
                      <div className="flex items-baseline gap-2">
                        <span
                          className="font-display text-3xl sm:text-4xl font-extrabold text-white tabular-nums"
                          dir="ltr"
                        >
                          {plan.tierKey === 'free' ? '$0' : displayUsdText}
                        </span>
                        <span className="text-xs text-slate-400">
                          {plan.tierKey === 'free'
                            ? t('pricing.free')
                            : `USD · ${
                                selectedDuration === '1m'
                                  ? t('pricing.duration1m')
                                  : selectedDuration === '3m'
                                    ? t('pricing.duration3m')
                                    : selectedDuration === '6m'
                                      ? t('pricing.duration6m')
                                      : t('pricing.duration1y')
                              }`}
                        </span>
                      </div>

                      {hasDiscount && planCoupon && (
                        <div
                          data-testid={`pricing-coupon-breakdown-${plan.tierKey}`}
                          className="rounded-xl bg-[#070B16]/90 border border-emerald-400/30 p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 text-slate-400">
                            <span>{isAr ? 'السعر الأصلي' : 'Original Price'}</span>
                            <span className="font-mono line-through tabular-nums" dir="ltr">
                              {planCoupon.original.usdFormatted} USD
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-emerald-400 font-semibold">
                            <span>{isAr ? 'قيمة الخصم' : 'Discount'}</span>
                            <span className="font-mono tabular-nums" dir="ltr">
                              -{planCoupon.discount.usdFormatted} USD
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10 text-white font-bold">
                            <span>{isAr ? 'السعر النهائي بعد الخصم' : 'Final Price'}</span>
                            <span className="font-mono text-sky-300 tabular-nums" dir="ltr">
                              {planCoupon.final.usdFormatted} USD
                            </span>
                          </div>
                          {appliedCoupon?.currency.code && appliedCoupon.currency.code !== 'USD' && (
                            <div className="text-[11px] text-sky-300 font-semibold tabular-nums pt-0.5">
                              ≈ {isAr ? planCoupon.final.localFormattedAr : planCoupon.final.localFormattedEn}
                            </div>
                          )}
                        </div>
                      )}

                      {!hasDiscount && planCoupon && !planCoupon.eligible && (
                        <div className="text-[11px] text-amber-300/90 leading-4">
                          {isAr ? planCoupon.messageAr : planCoupon.messageEn || planCoupon.messageAr}
                        </div>
                      )}

                      {!hasDiscount &&
                        plan.tierKey !== 'free' &&
                        formatLocalWalletPrice(computedUsd * 100) && (
                          <div className="text-xs font-bold text-sky-300 tabular-nums">
                            ≈ {formatLocalWalletPrice(computedUsd * 100)}
                          </div>
                        )}
                      {plan.tierKey !== 'free' && selectedDuration !== '1m' && (
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums" dir="ltr">
                          (${plan.priceMonthlyUsd} USD {t('pricing.perMonth')} · {currentPresetMeta.days}d)
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Real Usage Limits Matrix */}
                <div className="grid grid-cols-2 gap-2.5 py-3.5 border-y border-white/[0.08] text-xs">
                  <div>
                    <div className="text-slate-400 text-[11px]">{t('pricing.dailyRequests')}</div>
                    <div className="text-sm font-bold text-sky-400 mt-0.5 tabular-nums">
                      {plan.dailyRequestLimit} / d
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 text-[11px]">{t('pricing.maxProjects')}</div>
                    <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
                      {plan.maxProjects}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 text-[11px]">{t('pricing.dailyImages')}</div>
                    <div className="text-sm font-semibold text-slate-200 mt-0.5 tabular-nums">
                      {plan.entitlements?.allowImageGeneration === false
                        ? '—'
                        : `${plan.imageLimitDaily} / d`}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 text-[11px]">{t('pricing.dailyVideos')}</div>
                    <div className="text-sm font-semibold text-slate-200 mt-0.5 tabular-nums">
                      {plan.videoLimitDaily} / d
                    </div>
                  </div>
                </div>

                {/* Real Dynamic Features */}
                <ul className="space-y-2 text-xs sm:text-sm text-slate-200/90">
                  {plan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 space-y-2">
                {plan.tierKey !== 'free' && (
                  (() => {
                    const planCoupon = appliedCoupon?.plans?.[plan.tierKey];
                    const effectiveCostUsdCents =
                      planCoupon?.eligible ? planCoupon.final.usdCents : computedUsd * 100;
                    const hasWalletData = Boolean(user && walletSnapshot);
                    const canAfford =
                      hasWalletData && walletSnapshot!.balanceUsdCents >= effectiveCostUsdCents;
                    const isWalletBusy = walletBuyingTier === plan.tierKey;
                    return (
                      <button
                        type="button"
                        data-testid={`pricing-wallet-pay-${plan.tierKey}`}
                        disabled={isWalletBusy || isBusy}
                        onClick={() => {
                          if (!user) {
                            onOpenAuth('login');
                            return;
                          }
                          if (hasWalletData && !canAfford) {
                            setInsufficientShortfallUsdCents(
                              effectiveCostUsdCents - walletSnapshot!.balanceUsdCents
                            );
                            setError(
                              isAr
                                ? `رصيد محفظتك الحالي غير كافٍ لشراء باقة ${plan.nameAr}. يمكنك شحن محفظتك أو استرداد بطاقة هدية لإتمام التفعيل الفوري.`
                                : `Insufficient wallet balance for ${plan.nameAr}. Top up your wallet or redeem a gift card.`
                            );
                            return;
                          }
                          void handleWalletPurchase(plan.tierKey);
                        }}
                        className={`w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-bold transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer ${
                          isPro || isUltra
                            ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                            : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200'
                        }`}
                      >
                        {isWalletBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Wallet className="w-4 h-4" />
                        )}
                        <span>
                          {!user || !hasWalletData || canAfford
                            ? isAr
                              ? 'الدفع من DABERHA WALLET'
                              : 'Pay from DABERHA WALLET'
                            : isAr
                              ? 'الرصيد غير كافٍ — شحن المحفظة'
                              : 'Insufficient Balance — Top Up'}
                        </span>
                      </button>
                    );
                  })()
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSubscribeClick(plan.tierKey)}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer ${
                    plan.tierKey === 'free'
                      ? 'neon-btn-glass text-white'
                      : 'border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] text-slate-200'
                  }`}
                >
                  {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {plan.tierKey === 'free'
                      ? isCurrent
                        ? t('pricing.currentActivePlan')
                        : t('pricing.startFree')
                      : isAr
                        ? 'أو اطلب التفعيل اليدوي عبر TikTok'
                        : 'Or Request Manual TikTok Activation'}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* User's Recent Orders Quick Access */}
      {user && recentOrders.length > 0 && (
        <section className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-white">
              {t('pricing.myOrders')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'subscription' })}
              className="text-xs text-sky-300 hover:text-white font-medium"
            >
              {t('common.all')}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-2.5 font-medium">رقم الطلب</th>
                  <th className="pb-2.5 font-medium">الباقة</th>
                  <th className="pb-2.5 font-medium">المدة</th>
                  <th className="pb-2.5 font-medium">السعر</th>
                  <th className="pb-2.5 font-medium">الحالة</th>
                  <th className="pb-2.5 font-medium">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {recentOrders.slice(0, 5).map((ord) => (
                  <tr key={ord.id} className="text-slate-200">
                    <td className="py-2.5 font-mono text-sky-300" dir="ltr">
                      {ord.orderCode}
                    </td>
                    <td className="py-2.5 font-semibold">{ord.planNameSnapshot}</td>
                    <td className="py-2.5">{ord.durationLabel}</td>
                    <td className="py-2.5 font-mono tabular-nums" dir="ltr">
                      ${ord.amountUsd} USD
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadgeClass(
                          ord.status
                        )}`}
                      >
                        {ORDER_STATUS_META[ord.status]?.labelAr || ord.status}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveOrder(ord);
                          setTransferRef(ord.transferReference || '');
                          setTransferNote(ord.userTransferNote || '');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300 hover:bg-sky-500/25 text-[11px] font-medium"
                      >
                        عرض التفاصيل
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* How Manual Subscription Verification Works */}
      <div className="rounded-2xl glass-panel p-6 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
        <div className="space-y-1.5">
          <div className="font-display font-bold text-white text-sm">1. إنشاء رقم طلب فريد</div>
          <p className="text-slate-300/80 leading-6">
            اختر الباقة والمدة واضغط «اشترك الآن» لحفظ طلبك بسعر ثابت ومضمون ورقم طلب مرجعي فريد في قاعدة البيانات.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="font-display font-bold text-white text-sm">
            2. التواصل والتحويل عبر الأمانات
          </div>
          <p className="text-slate-300/80 leading-6">
            انسخ رسالة الطلب الجاهزة وأرسلها إلى الحساب الرسمي{' '}
            <span dir="ltr" className="font-mono text-sky-300">
              {OFFICIAL_TIKTOK_HANDLE}
            </span>{' '}
            على TikTok مع اتباع تعليمات التحويل المخصصة لطلبك.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="font-display font-bold text-white text-sm">
            3. التحقق الإداري والتفعيل الفوري
          </div>
          <p className="text-slate-300/80 leading-6">
            فور تحقق الإدارة من استلام المبلغ فعلياً، تُفعَّل الباقة وتُحدَّث صلاحياتك تلقائياً دون الحاجة لإنشاء حساب جديد مع إشعار فوري داخل حسابك.
          </p>
        </div>
      </div>
    </main>
  );
}
