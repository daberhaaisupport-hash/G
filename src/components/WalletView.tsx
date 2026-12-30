import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  Gift,
  Globe2,
  History,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import {
  convertUsdCentsToDisplay,
  formatWalletMoney,
  MAX_PROOF_IMAGE_BYTES,
} from '../utils/walletLogic';
import type { AppRoute } from './Navbar';

interface WalletCurrencyItem {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  symbol: string;
  decimals: number;
  ratePerUsd: number;
  ratePerUsdRaw: string;
}

interface WalletLedgerItem {
  id: number;
  txReference: string;
  txType: string;
  direction: 'credit' | 'debit';
  amountUsdCents: number;
  originalAmount: string;
  originalCurrency: string;
  exchangeRateUsed: string;
  balanceBeforeUsdCents: number;
  balanceAfterUsdCents: number;
  status: string;
  source: string;
  descriptionAr: string;
  descriptionEn: string;
  createdAt: string;
}

interface DepositRequestItem {
  id: number;
  referenceCode: string;
  requestedAmount: string;
  currency: string;
  exchangeRateSnapshot: string;
  amountUsdCents: number;
  tiktokHandle: string;
  tiktokProfileUrl: string;
  status: string;
  proofReference: string | null;
  proofNote: string | null;
  hasProofImage: boolean;
  rejectionReason: string | null;
  createdAt: string;
}

interface GiftCardRedemptionItem {
  id: number;
  codeSnapshot: string;
  rewardType: string;
  creditedUsdCents: number;
  originalAmount: string;
  originalCurrency: string;
  subscriptionTierGranted: string | null;
  subscriptionDaysGranted: number | null;
  redeemedAt: string;
}

interface PurchasedSubscriptionItem {
  id: number;
  planTier: string;
  status: string;
  source: string;
  startsAt: string;
  expiresAt: string;
  adminNote: string | null;
  createdAt: string;
}

interface RewardCampaignItem {
  id: number;
  code: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: string;
  rewardAmount: string;
  currency: string;
  rewardUsdCents: number;
  maxTotalClaims: number;
  claimedCount: number;
  maxPerUser: number;
  requiresApproval: boolean;
  userClaimsCount: number;
  remainingGlobalClaims: number;
  expiresAt: string | null;
}

interface RewardClaimItem {
  id: number;
  campaignId: number;
  status: string;
  creditedUsdCents: number;
  referralInviteeEmail: string | null;
  proofNote: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

interface WalletOverviewPayload {
  wallet: {
    id: number;
    userId: number;
    balanceUsdCents: number;
    totalDepositedUsdCents: number;
    totalSpentUsdCents: number;
    totalRewardsUsdCents: number;
    totalGiftCardsUsdCents: number;
    preferredCurrency: string;
    detectedCountryCode: string | null;
    isFrozen: boolean;
  };
  activeCurrency: WalletCurrencyItem;
  currencies: WalletCurrencyItem[];
  config: {
    tiktokHandle: string;
    tiktokProfileUrl: string;
    depositInstructionsAr: string;
    depositInstructionsEn: string;
    minDepositUsdCents: number;
    maxDepositUsdCents: number;
    lastRateSyncAtIso: string | null;
  };
  cashflow14d: Array<{ date: string; creditsUsdCents: number; debitsUsdCents: number }>;
  transactions: WalletLedgerItem[];
  depositRequests: DepositRequestItem[];
  giftCardRedemptions: GiftCardRedemptionItem[];
  purchasedSubscriptions: PurchasedSubscriptionItem[];
  rewardCampaigns: RewardCampaignItem[];
  rewardClaims: RewardClaimItem[];
}

interface WalletViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register', notice?: string | null) => void;
}

export function WalletView({ onNavigate, onOpenAuth }: WalletViewProps) {
  const { user, apiFetch, refreshProfile } = useAuth();
  const { locale, formatDate } = useI18n();
  const isAr = locale === 'ar';

  const [data, setData] = useState<WalletOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [activeActionPanel, setActiveActionPanel] = useState<'none' | 'deposit' | 'gift' | 'rewards'>('none');
  const [historyTab, setHistoryTab] = useState<'ledger' | 'deposits' | 'gifts' | 'subscriptions'>('ledger');
  const [switchingCurrency, setSwitchingCurrency] = useState(false);

  // Deposit form state
  const [depositAmount, setDepositAmount] = useState('10');
  const [depositCurrency, setDepositCurrency] = useState('USD');
  const [creatingDeposit, setCreatingDeposit] = useState(false);
  const [activeDepositForProof, setActiveDepositForProof] = useState<DepositRequestItem | null>(null);
  const [proofReference, setProofReference] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofImageDataUrl, setProofImageDataUrl] = useState<string | null>(null);
  const [proofFileName, setProofFileName] = useState<string | null>(null);
  const [submittingProof, setSubmittingProof] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Gift card redeem state
  const [giftCode, setGiftCode] = useState('');
  const [redeemingGift, setRedeemingGift] = useState(false);

  // Reward claim state
  const [claimingCampaignId, setClaimingCampaignId] = useState<number | null>(null);
  const [rewardProofNote, setRewardProofNote] = useState('');
  const [rewardReferralEmail, setRewardReferralEmail] = useState('');
  const [submittingReward, setSubmittingReward] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  const loadWallet = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/wallet/me');
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || (isAr ? 'تعذّر تحميل بيانات المحفظة.' : 'Failed to load wallet.'));
      }
      setData(json as WalletOverviewPayload);
      setDepositCurrency((prev) => prev || json.activeCurrency?.code || 'USD');
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'حدث خطأ غير متوقع.' : 'Unexpected error.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isAr, user]);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  useEffect(() => {
    if (data?.activeCurrency?.code) {
      setDepositCurrency(data.activeCurrency.code);
    }
  }, [data?.activeCurrency?.code]);

  const formatMoney = useCallback(
    (usdCents: number) => {
      const curr = data?.activeCurrency;
      if (!curr) return `$${(usdCents / 100).toFixed(2)}`;
      return formatWalletMoney({
        usdCents,
        currencyCode: curr.code,
        ratePerUsd: curr.ratePerUsd,
        decimals: curr.decimals,
        symbol: curr.symbol,
        isArabic: isAr,
      });
    },
    [data?.activeCurrency, isAr]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      // Fallback ignored gracefully
    }
  };

  const handleCurrencyChange = async (nextCode: string) => {
    if (!nextCode || switchingCurrency) return;
    setSwitchingCurrency(true);
    try {
      const res = await apiFetch('/api/wallet/currency', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currencyCode: nextCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Currency update failed');
      await loadWallet();
      showToast(
        'success',
        isAr
          ? `تم تبديل عملة العرض إلى ${nextCode} مع الحفاظ التام على قيمة رصيدك الحقيقية.`
          : `Display currency switched to ${nextCode}. Your true balance remains unchanged.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSwitchingCurrency(false);
    }
  };

  const depositRateObj = useMemo(() => {
    return (
      data?.currencies.find((c) => c.code === depositCurrency) ||
      data?.activeCurrency || {
        code: 'USD',
        ratePerUsd: 1,
        decimals: 2,
        symbol: '$',
        nameAr: 'دولار أمريكي',
        nameEn: 'US Dollar',
      }
    );
  }, [data?.currencies, data?.activeCurrency, depositCurrency]);

  const depositPresetAmounts = useMemo(() => {
    const usdPresets = [5, 10, 25, 50];
    return usdPresets.map((usd) => {
      const val = convertUsdCentsToDisplay(usd * 100, depositRateObj.ratePerUsd, depositRateObj.decimals);
      return {
        usd,
        localValue: depositRateObj.decimals === 0 ? Math.round(val / 250) * 250 || Math.round(val) : val,
      };
    });
  }, [depositRateObj]);

  const handleCreateDeposit = async (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(depositAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      showToast('error', isAr ? 'يرجى إدخال مبلغ إيداع صحيح.' : 'Please enter a valid deposit amount.');
      return;
    }
    setCreatingDeposit(true);
    try {
      const res = await apiFetch('/api/wallet/deposits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: numeric, currency: depositCurrency }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Deposit creation failed');
      setActiveDepositForProof(json.deposit as DepositRequestItem);
      setProofReference('');
      setProofNote('');
      setProofImageDataUrl(null);
      setProofFileName(null);
      await loadWallet();
      showToast(
        'success',
        isAr
          ? `تم إنشاء طلب الإيداع ${json.deposit.referenceCode}. أكمل التحويل عبر TikTok ثم ارفع إثبات الدفع.`
          : `Deposit request ${json.deposit.referenceCode} created. Complete payment on TikTok and upload proof.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setCreatingDeposit(false);
    }
  };

  const handleProofFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setProofImageDataUrl(null);
      setProofFileName(null);
      return;
    }
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      showToast(
        'error',
        isAr ? 'يرجى اختيار صورة بصيغة PNG أو JPG أو WEBP فقط.' : 'Only PNG, JPG, or WEBP images are supported.'
      );
      return;
    }
    if (file.size > MAX_PROOF_IMAGE_BYTES) {
      showToast('error', isAr ? 'الحد الأقصى لحجم الصورة هو 2 ميجابايت.' : 'Max image size is 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofImageDataUrl(reader.result);
        setProofFileName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeDepositForProof) return;
    setSubmittingProof(true);
    try {
      const res = await apiFetch(`/api/wallet/deposits/${activeDepositForProof.id}/proof`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proofReference: proofReference.trim() || null,
          proofNote: proofNote.trim() || null,
          proofImageDataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Proof upload failed');
      setActiveDepositForProof(null);
      setProofReference('');
      setProofNote('');
      setProofImageDataUrl(null);
      setProofFileName(null);
      setHistoryTab('deposits');
      await loadWallet();
      showToast(
        'success',
        isAr
          ? 'تم إرسال إثبات الدفع للإدارة المالية. سيُضاف الرصيد فور التحقق والاعتماد.'
          : 'Payment proof submitted for Finance review. Balance will be credited upon approval.'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSubmittingProof(false);
    }
  };

  const handleCancelDeposit = async (depositId: number) => {
    try {
      const res = await apiFetch(`/api/wallet/deposits/${depositId}/cancel`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Cancel failed');
      await loadWallet();
      showToast('success', isAr ? 'تم إلغاء طلب الإيداع.' : 'Deposit request cancelled.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleRedeemGiftCard = async (e: FormEvent) => {
    e.preventDefault();
    if (!giftCode.trim()) return;
    setRedeemingGift(true);
    try {
      const res = await apiFetch('/api/wallet/gift-cards/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: giftCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gift card redemption failed');
      setGiftCode('');
      await Promise.all([loadWallet(), refreshProfile()]);
      showToast('success', json.message || (isAr ? 'تم استرداد البطاقة بنجاح!' : 'Gift card redeemed!'));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setRedeemingGift(false);
    }
  };

  const handleClaimReward = async (campaign: RewardCampaignItem) => {
    setSubmittingReward(true);
    try {
      const res = await apiFetch(`/api/wallet/rewards/${campaign.id}/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proofNote: rewardProofNote.trim() || null,
          referralInviteeEmail: campaign.category === 'referral' ? rewardReferralEmail.trim() : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reward claim failed');
      setClaimingCampaignId(null);
      setRewardProofNote('');
      setRewardReferralEmail('');
      await loadWallet();
      showToast('success', json.message || (isAr ? 'تم إرسال طلب المكافأة.' : 'Reward claim submitted.'));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSubmittingReward(false);
    }
  };

  const maxCashflowVal = useMemo(() => {
    if (!data?.cashflow14d?.length) return 100;
    return Math.max(
      100,
      ...data.cashflow14d.map((d) => Math.max(d.creditsUsdCents, d.debitsUsdCents))
    );
  }, [data?.cashflow14d]);

  // Unauthenticated view
  if (!user) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 backdrop-blur-xl p-8 sm:p-10 text-center space-y-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
            <Wallet className="w-7 h-7" />
          </div>
          <div className="space-y-2 max-w-xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {isAr ? 'DABERHA WALLET — المحفظة الذكية' : 'DABERHA WALLET — Smart Financial Hub'}
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              {isAr
                ? 'أدر رصيدك بعملة بلدك المحلية، اشحن رصيدك عبر TikTok، استرد بطاقات الهدايا، احصل على المكافآت، وفعّل باقات DABERHA AI مباشرة من محفظتك بأمان محاسبي كامل.'
                : 'Manage your balance in your local currency, deposit via official TikTok transfer, redeem gift cards, earn rewards, and activate DABERHA AI plans instantly.'}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-start max-w-2xl mx-auto pt-2">
            {[
              {
                icon: <Globe2 className="w-4 h-4 text-sky-300" />,
                title: isAr ? 'عملات عالمية حية' : 'Live Global Currencies',
                desc: isAr ? 'عرض فوري بـ IQD وSAR وAED وUSD وغيرها دون تغيير رصيدك.' : 'Instant IQD, SAR, AED, USD & more with immutable base ledger.',
              },
              {
                icon: <Gift className="w-4 h-4 text-emerald-300" />,
                title: isAr ? 'بطاقات هدايا ومكافآت' : 'Gift Cards & Rewards',
                desc: isAr ? 'استرداد فوري لأكواد الرصيد وبطاقات Pro الترويجية.' : 'Redeem balance vouchers and direct Pro promo cards.',
              },
              {
                icon: <ShieldCheck className="w-4 h-4 text-amber-300" />,
                title: isAr ? 'سجل محاسبي محمي' : 'Immutable Audit Ledger',
                desc: isAr ? 'توثيق كامل لكل معاملة ومنع للرصيد السالب والتكرار.' : 'Atomic server-side ledger preventing duplicates and negative balances.',
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-sky-400/15 bg-slate-950/45 p-4 space-y-1.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  {item.icon}
                  <span>{item.title}</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() =>
                onOpenAuth(
                  'login',
                  isAr ? 'سجّل الدخول للوصول إلى محفظتك الذكية DABERHA WALLET.' : 'Sign in to access your DABERHA WALLET.'
                )
              }
              className="px-6 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
            >
              {isAr ? 'تسجيل الدخول إلى محفظتي' : 'Sign In to My Wallet'}
            </button>
          </div>
        </div>
      </main>
    );
  }

  const wallet = data?.wallet;
  const activeCurrency = data?.activeCurrency;

  const txTypeLabel = (txType: string) => {
    const map: Record<string, [string, string]> = {
      deposit: ['إيداع رصيد', 'Deposit'],
      gift_card: ['بطاقة هدية', 'Gift Card'],
      promo_gift: ['هدية ترويجية', 'Promo Gift'],
      reward: ['مكافأة', 'Reward'],
      subscription_purchase: ['شراء اشتراك', 'Subscription'],
      admin_credit: ['إضافة إدارية', 'Admin Credit'],
      admin_debit: ['خصم إداري', 'Admin Debit'],
      reversal: ['قيد عكسي', 'Reversal'],
    };
    const found = map[txType];
    return found ? (isAr ? found[0] : found[1]) : txType;
  };

  const depositStatusMeta = (status: string) => {
    switch (status) {
      case 'approved':
        return { label: isAr ? 'معتمد ومُضاف' : 'Approved', cls: 'text-emerald-300' };
      case 'proof_submitted':
        return { label: isAr ? 'قيد مراجعة الإدارة' : 'Under Review', cls: 'text-sky-300' };
      case 'rejected':
        return { label: isAr ? 'مرفوض' : 'Rejected', cls: 'text-rose-300' };
      case 'cancelled':
        return { label: isAr ? 'ملغي' : 'Cancelled', cls: 'text-slate-400' };
      default:
        return { label: isAr ? 'بانتظار إثبات الدفع' : 'Awaiting Proof', cls: 'text-amber-300' };
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6" data-testid="wallet-page">
      {/* Toast feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 inset-x-4 sm:inset-x-auto sm:end-6 z-50 max-w-md rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl backdrop-blur-xl flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-400/40 text-emerald-100'
              : 'bg-rose-950/95 border-rose-400/40 text-rose-100'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-300 hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Header + Currency Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-sky-300 tracking-wide uppercase">
            <Wallet className="w-4 h-4" />
            <span>DABERHA WALLET 2.0</span>
            {wallet?.detectedCountryCode && (
              <span className="text-slate-400 font-normal">
                · {isAr ? 'الدولة المكتشفة:' : 'Region:'} {wallet.detectedCountryCode}
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            {isAr ? 'محفظتي الذكية' : 'My Smart Wallet'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data && (
            <label className="flex items-center gap-2 rounded-xl border border-sky-400/20 bg-[#0B1730]/80 px-3 py-2 text-xs text-slate-300">
              <Globe2 className="w-4 h-4 text-sky-300 shrink-0" />
              <span className="hidden sm:inline">{isAr ? 'عملة العرض:' : 'Currency:'}</span>
              <select
                value={activeCurrency?.code || 'USD'}
                disabled={switchingCurrency}
                onChange={(e) => void handleCurrencyChange(e.target.value)}
                aria-label={isAr ? 'اختر عملة العرض' : 'Select display currency'}
                data-testid="wallet-currency-select"
                className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
              >
                {data.currencies.map((c) => (
                  <option key={c.code} value={c.code} className="bg-slate-900 text-white">
                    {c.code} — {isAr ? c.nameAr : c.nameEn}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => void loadWallet()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl border border-sky-400/20 bg-[#0B1730]/80 text-xs font-semibold text-slate-200 hover:text-white hover:border-sky-400/40 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-950/40 p-4 text-sm text-rose-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadWallet()}
            className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-bold cursor-pointer"
          >
            {isAr ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 animate-pulse">
          <div className="lg:col-span-2 h-52 rounded-2xl bg-[#0B1730]/70 border border-sky-400/15" />
          <div className="h-52 rounded-2xl bg-[#0B1730]/70 border border-sky-400/15" />
        </div>
      ) : data && wallet && activeCurrency ? (
        <>
          {wallet.isFrozen && (
            <div className="rounded-xl border border-amber-400/35 bg-amber-950/40 px-4 py-3 text-sm text-amber-100">
              {isAr
                ? 'محفظتك مجمّدة مؤقتاً من قِبل الإدارة المالية. يمكنك مراجعة السجل، ويرجى التواصل مع الدعم لفك التجميد.'
                : 'Your wallet is temporarily frozen by Finance Admin. Please contact support for assistance.'}
            </div>
          )}

          {/* Hero Balance + 14-Day Cashflow Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Hero Balance Surface */}
            <section className="lg:col-span-7 rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#0D1D3D]/95 via-[#09152E]/95 to-[#071022]/95 p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-400">
                    {isAr ? 'الرصيد المتاح حالياً' : 'Available Balance'}
                  </div>
                  <div
                    className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight tabular-nums"
                    data-testid="wallet-hero-balance"
                  >
                    {formatMoney(wallet.balanceUsdCents)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 tabular-nums pt-1">
                    <span>
                      {isAr ? 'القيمة الأساسية:' : 'Base Ledger:'}{' '}
                      <strong className="text-slate-200">${(wallet.balanceUsdCents / 100).toFixed(2)} USD</strong>
                    </span>
                    {activeCurrency.code !== 'USD' && (
                      <span>
                        · 1 USD = {activeCurrency.ratePerUsd.toLocaleString('en-US', { maximumFractionDigits: 4 })}{' '}
                        {activeCurrency.code}
                      </span>
                    )}
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center text-sky-300 shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
              </div>

              {/* Primary Wallet Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  data-testid="wallet-open-deposit-btn"
                  onClick={() =>
                    setActiveActionPanel((prev) => (prev === 'deposit' ? 'none' : 'deposit'))
                  }
                  className={`px-4 py-3 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    activeActionPanel === 'deposit'
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? 'إيداع رصيد' : 'Deposit Balance'}</span>
                </button>

                <button
                  type="button"
                  data-testid="wallet-open-gift-btn"
                  onClick={() =>
                    setActiveActionPanel((prev) => (prev === 'gift' ? 'none' : 'gift'))
                  }
                  className={`px-4 py-3 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 border transition-colors cursor-pointer ${
                    activeActionPanel === 'gift'
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] border-sky-400/20 text-white'
                  }`}
                >
                  <Gift className="w-4 h-4 text-emerald-300" />
                  <span>{isAr ? 'استرداد بطاقة هدية' : 'Redeem Gift Card'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'pricing' })}
                  className="px-4 py-3 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 border border-amber-400/25 bg-amber-400/10 hover:bg-amber-400/18 text-amber-200 transition-colors cursor-pointer"
                >
                  <Crown className="w-4 h-4 text-amber-300" />
                  <span>{isAr ? 'شراء اشتراك' : 'Buy Plan'}</span>
                </button>
              </div>
            </section>

            {/* 14-Day Cashflow Analytics Card */}
            <section className="lg:col-span-5 rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 backdrop-blur-xl p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    {isAr ? 'حركة المحفظة (آخر 14 يوماً)' : '14-Day Cashflow'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {isAr ? 'الوارد مقابل المصروفات اليومية' : 'Daily inflows vs spending'}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    {isAr ? 'وارد' : 'In'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    {isAr ? 'مصروف' : 'Out'}
                  </span>
                </div>
              </div>

              {/* Clean SVG Bar Chart */}
              <div className="h-32 w-full">
                <svg viewBox="0 0 280 96" className="w-full h-full overflow-visible" aria-label="14-day wallet cashflow">
                  <line x1="0" y1="84" x2="280" y2="84" stroke="rgba(148,163,184,0.18)" strokeWidth="1" />
                  <line x1="0" y1="44" x2="280" y2="44" stroke="rgba(148,163,184,0.08)" strokeDasharray="3 3" strokeWidth="1" />
                  {data.cashflow14d.map((pt, i) => {
                    const x = i * 20 + 3;
                    const inH = Math.max(pt.creditsUsdCents > 0 ? 4 : 0, Math.round((pt.creditsUsdCents / maxCashflowVal) * 74));
                    const outH = Math.max(pt.debitsUsdCents > 0 ? 4 : 0, Math.round((pt.debitsUsdCents / maxCashflowVal) * 74));
                    return (
                      <g key={pt.date}>
                        <rect
                          x={x}
                          y={84 - inH}
                          width="6"
                          height={inH}
                          rx="2"
                          fill="#38BDF8"
                          opacity={inH > 0 ? 0.9 : 0.15}
                        >
                          <title>{`${pt.date} In: $${(pt.creditsUsdCents / 100).toFixed(2)}`}</title>
                        </rect>
                        <rect
                          x={x + 7}
                          y={84 - outH}
                          width="6"
                          height={outH}
                          rx="2"
                          fill="#F59E0B"
                          opacity={outH > 0 ? 0.9 : 0.15}
                        >
                          <title>{`${pt.date} Out: $${(pt.debitsUsdCents / 100).toFixed(2)}`}</title>
                        </rect>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-sky-400/12">
                <span className="text-slate-400">
                  {isAr ? 'مكافآت متاحة:' : 'Active Rewards:'}{' '}
                  <strong className="text-white tabular-nums">{data.rewardCampaigns.length}</strong>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setActiveActionPanel((prev) => (prev === 'rewards' ? 'none' : 'rewards'))
                  }
                  className="text-sky-300 hover:text-sky-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>{isAr ? 'مركز المكافآت' : 'Rewards Center'}</span>
                </button>
              </div>
            </section>
          </div>

          {/* 4-Metric Financial KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: isAr ? 'إجمالي الإيداعات' : 'Total Deposits',
                value: formatMoney(wallet.totalDepositedUsdCents),
                usd: `$${(wallet.totalDepositedUsdCents / 100).toFixed(2)}`,
                icon: <ArrowDownLeft className="w-4 h-4 text-emerald-400" />,
              },
              {
                label: isAr ? 'إجمالي المصروفات' : 'Total Expenses',
                value: formatMoney(wallet.totalSpentUsdCents),
                usd: `$${(wallet.totalSpentUsdCents / 100).toFixed(2)}`,
                icon: <ArrowUpRight className="w-4 h-4 text-amber-400" />,
              },
              {
                label: isAr ? 'رصيد بطاقات الهدايا' : 'Gift Cards Redeemed',
                value: formatMoney(wallet.totalGiftCardsUsdCents),
                usd: `$${(wallet.totalGiftCardsUsdCents / 100).toFixed(2)}`,
                icon: <Gift className="w-4 h-4 text-sky-400" />,
              },
              {
                label: isAr ? 'إجمالي المكافآت' : 'Total Rewards',
                value: formatMoney(wallet.totalRewardsUsdCents),
                usd: `$${(wallet.totalRewardsUsdCents / 100).toFixed(2)}`,
                icon: <Sparkles className="w-4 h-4 text-violet-400" />,
              },
            ].map((kpi, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-sky-400/15 bg-[#0B1730]/75 p-4 space-y-2"
              >
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{kpi.label}</span>
                  {kpi.icon}
                </div>
                <div className="text-lg sm:text-xl font-extrabold text-white tabular-nums truncate">
                  {kpi.value}
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">{kpi.usd} USD</div>
              </div>
            ))}
          </section>

          {/* Expandable Interactive Action Panel (Deposit / Gift Card / Rewards) */}
          {activeActionPanel === 'deposit' && (
            <section
              data-testid="wallet-deposit-panel"
              className="rounded-2xl border border-sky-400/25 bg-[#0B1730]/90 p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {isAr ? 'إيداع رصيد عبر TikTok الرسمي' : 'Deposit Balance via Official TikTok'}
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {isAr ? data.config.depositInstructionsAr : data.config.depositInstructionsEn}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveActionPanel('none')}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!activeDepositForProof ? (
                <form onSubmit={handleCreateDeposit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">
                        {isAr ? 'العملة' : 'Currency'}
                      </label>
                      <select
                        value={depositCurrency}
                        onChange={(e) => setDepositCurrency(e.target.value)}
                        className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
                      >
                        {data.currencies.map((c) => (
                          <option key={c.code} value={c.code} className="bg-slate-900">
                            {c.code} — {isAr ? c.nameAr : c.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-300">
                        {isAr ? `المبلغ (${depositCurrency})` : `Amount (${depositCurrency})`}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        value={depositAmount}
                        onChange={(e) => setDepositAmount(e.target.value)}
                        className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Quick presets */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-400">{isAr ? 'مبالغ سريعة:' : 'Quick presets:'}</span>
                    {depositPresetAmounts.map((preset) => (
                      <button
                        key={preset.usd}
                        type="button"
                        onClick={() => setDepositAmount(String(preset.localValue))}
                        className="px-3 py-1.5 rounded-lg border border-sky-400/20 bg-slate-950/50 hover:border-sky-400/50 text-xs font-semibold text-slate-200 tabular-nums cursor-pointer"
                      >
                        {preset.localValue.toLocaleString('en-US')} {depositCurrency} (${preset.usd})
                      </button>
                    ))}
                  </div>

                  <div className="rounded-xl border border-sky-400/15 bg-slate-950/50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <span>
                      {isAr ? 'القيمة المعتمدة في السجل:' : 'Canonical Ledger Equivalent:'}{' '}
                      <strong className="text-sky-300 tabular-nums">
                        $
                        {Number.isFinite(Number(depositAmount)) && Number(depositAmount) > 0
                          ? (Number(depositAmount) / depositRateObj.ratePerUsd).toFixed(2)
                          : '0.00'}{' '}
                        USD
                      </strong>
                    </span>
                    <span className="text-slate-400">
                      {isAr
                        ? 'لا يُضاف الرصيد تلقائياً قبل مراجعة وموافقة الإدارة.'
                        : 'Balance is never credited until Admin Finance approves.'}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={creatingDeposit}
                    className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm cursor-pointer"
                  >
                    {creatingDeposit
                      ? isAr
                        ? 'جاري إنشاء طلب الإيداع...'
                        : 'Creating deposit request...'
                      : isAr
                        ? 'إنشاء طلب إيداع والحصول على رابط TikTok'
                        : 'Create Deposit & Get TikTok Link'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/25 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-emerald-300 font-semibold">
                          {isAr ? 'رقم الطلب المرجعي' : 'Deposit Reference Code'}
                        </div>
                        <div className="text-lg font-extrabold text-white font-mono">
                          {activeDepositForProof.referenceCode}
                        </div>
                      </div>
                      <div className="text-end tabular-nums">
                        <div className="text-sm font-bold text-white">
                          {activeDepositForProof.requestedAmount} {activeDepositForProof.currency}
                        </div>
                        <div className="text-xs text-slate-400">
                          ${(activeDepositForProof.amountUsdCents / 100).toFixed(2)} USD
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <a
                        href={activeDepositForProof.tiktokProfileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-white text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 hover:bg-slate-200 transition-colors"
                      >
                        <span>
                          {isAr
                            ? `الانتقال إلى TikTok الرسمي (${activeDepositForProof.tiktokHandle})`
                            : `Open Official TikTok (${activeDepositForProof.tiktokHandle})`}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>

                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            'tk-msg',
                            `DABERHA WALLET DEPOSIT\nRef: ${activeDepositForProof.referenceCode}\nAmount: ${activeDepositForProof.requestedAmount} ${activeDepositForProof.currency} ($${(activeDepositForProof.amountUsdCents / 100).toFixed(2)} USD)\nEmail: ${user.email}`
                          )
                        }
                        className="px-3.5 py-2 rounded-xl border border-sky-400/25 bg-slate-950/60 text-xs font-semibold text-sky-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedKey === 'tk-msg' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{isAr ? 'نسخ رسالة التحويل' : 'Copy Transfer Message'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Proof Upload Form */}
                  <form onSubmit={handleSubmitProof} className="space-y-3.5">
                    <h3 className="text-sm font-bold text-white">
                      {isAr ? 'الخطوة 2: رفع إثبات الدفع' : 'Step 2: Upload Payment Proof'}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label className="text-xs text-slate-300">
                          {isAr ? 'رقم الحوالة / اسم حساب TikTok المرسل' : 'Transfer Reference / Sender TikTok Handle'}
                        </label>
                        <input
                          type="text"
                          value={proofReference}
                          onChange={(e) => setProofReference(e.target.value)}
                          placeholder={isAr ? 'مثال: @username أو رقم العملية' : 'e.g. @username or receipt ID'}
                          className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-slate-300">
                          {isAr ? 'صورة إثبات الدفع (اختياري — PNG/JPG/WEBP حتى 2MB)' : 'Receipt Image (optional — PNG/JPG/WEBP <= 2MB)'}
                        </label>
                        <label className="w-full rounded-xl border border-dashed border-sky-400/30 bg-slate-950/60 px-3.5 py-2.5 text-xs text-sky-200 hover:border-sky-400 flex items-center justify-between gap-2 cursor-pointer">
                          <span className="truncate">
                            {proofFileName || (isAr ? 'اختر صورة الإيصال...' : 'Choose receipt screenshot...')}
                          </span>
                          <Upload className="w-4 h-4 shrink-0" />
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleProofFileChange}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-slate-300">
                        {isAr ? 'ملاحظة إضافية للإدارة المالية' : 'Additional Note for Finance Team'}
                      </label>
                      <textarea
                        rows={2}
                        value={proofNote}
                        onChange={(e) => setProofNote(e.target.value)}
                        placeholder={isAr ? 'أضف أي تفاصيل تساعد في تسريع التحقق...' : 'Any helpful payment details...'}
                        className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="submit"
                        disabled={submittingProof}
                        className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-sm cursor-pointer"
                      >
                        {submittingProof
                          ? isAr
                            ? 'جاري إرسال الإثبات...'
                            : 'Submitting proof...'
                          : isAr
                            ? 'إرسال إثبات الدفع للمراجعة'
                            : 'Submit Proof for Review'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDepositForProof(null)}
                        className="px-4 py-2.5 rounded-xl border border-white/10 text-xs text-slate-300 hover:text-white cursor-pointer"
                      >
                        {isAr ? 'إنشاء طلب آخر' : 'Create Another Request'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          )}

          {activeActionPanel === 'gift' && (
            <section
              data-testid="wallet-gift-panel"
              className="rounded-2xl border border-emerald-400/25 bg-[#0B1730]/90 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {isAr ? 'استرداد بطاقة هدية DABERHA' : 'Redeem DABERHA Gift or Promo Card'}
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {isAr
                      ? 'أدخل كود بطاقة الرصيد أو البطاقة الترويجية (مثل DABERHA-GIFT-XXXX-XXXX) لإضافة الرصيد أو تفعيل باقتك فوراً.'
                      : 'Enter your gift or promotional voucher code (e.g. DABERHA-GIFT-XXXX-XXXX) to credit your balance or activate a plan instantly.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveActionPanel('none')}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleRedeemGiftCard} className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  required
                  value={giftCode}
                  onChange={(e) => setGiftCode(e.target.value.toUpperCase())}
                  placeholder="DABERHA-GIFT-X8K9-P2M7"
                  dir="ltr"
                  className="flex-1 rounded-xl border border-emerald-400/25 bg-slate-950/80 px-4 py-3 text-sm font-mono font-bold tracking-wider text-white uppercase focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={redeemingGift}
                  className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-sm shrink-0 cursor-pointer"
                >
                  {redeemingGift
                    ? isAr
                      ? 'جاري التحقق...'
                      : 'Redeeming...'
                    : isAr
                      ? 'استرداد البطاقة الآن'
                      : 'Redeem Now'}
                </button>
              </form>
            </section>
          )}

          {activeActionPanel === 'rewards' && (
            <section
              data-testid="wallet-rewards-panel"
              className="rounded-2xl border border-violet-400/25 bg-[#0B1730]/90 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {isAr ? 'محفظة المكافآت والحملات' : 'Rewards Wallet & Campaigns'}
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {isAr
                      ? 'المكافآت المعتمدة تُضاف مباشرة إلى رصيد محفظتك وتُستخدم لشراء اشتراكات DABERHA AI.'
                      : 'Approved rewards are credited straight to your wallet and spendable on DABERHA AI plans.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveActionPanel('none')}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {data.rewardCampaigns.length === 0 ? (
                <div className="rounded-xl border border-sky-400/15 bg-slate-950/45 p-6 text-center text-sm text-slate-400">
                  {isAr
                    ? 'لا توجد حملات مكافآت نشطة حالياً. تابع الإعلانات الرسمية للمسابقات القادمة.'
                    : 'No active reward campaigns right now. Check back soon for upcoming contests and referral bonuses.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {data.rewardCampaigns.map((camp) => {
                    const maxedOut = camp.userClaimsCount >= camp.maxPerUser || camp.remainingGlobalClaims <= 0;
                    const isOpen = claimingCampaignId === camp.id;
                    return (
                      <div
                        key={camp.id}
                        className="rounded-xl border border-sky-400/18 bg-slate-950/55 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-violet-300 uppercase">
                              {camp.category} · {camp.code}
                            </div>
                            <h3 className="text-sm font-bold text-white">
                              {isAr ? camp.titleAr : camp.titleEn}
                            </h3>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              {isAr ? camp.descriptionAr : camp.descriptionEn}
                            </p>
                          </div>
                          <div className="text-end shrink-0">
                            <div className="text-base font-extrabold text-emerald-300 tabular-nums">
                              +{formatMoney(camp.rewardUsdCents)}
                            </div>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {camp.rewardAmount} {camp.currency}
                            </div>
                          </div>
                        </div>

                        {isOpen ? (
                          <div className="space-y-2.5 pt-2 border-t border-white/10">
                            {camp.category === 'referral' && (
                              <input
                                type="email"
                                required
                                value={rewardReferralEmail}
                                onChange={(e) => setRewardReferralEmail(e.target.value)}
                                placeholder={
                                  isAr ? 'البريد الإلكتروني للصديق المُحال' : 'Invited friend email address'
                                }
                                className="w-full rounded-lg border border-sky-400/20 bg-slate-900 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                              />
                            )}
                            <input
                              type="text"
                              value={rewardProofNote}
                              onChange={(e) => setRewardProofNote(e.target.value)}
                              placeholder={
                                isAr ? 'ملاحظة أو إثبات إكمال المهمة (اختياري)' : 'Completion note or proof (optional)'
                              }
                              className="w-full rounded-lg border border-sky-400/20 bg-slate-900 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={submittingReward}
                                onClick={() => void handleClaimReward(camp)}
                                className="px-3.5 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold cursor-pointer"
                              >
                                {submittingReward
                                  ? isAr
                                    ? 'جاري الإرسال...'
                                    : 'Submitting...'
                                  : isAr
                                    ? 'تأكيد المطالبة'
                                    : 'Submit Claim'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setClaimingCampaignId(null)}
                                className="px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
                              >
                                {isAr ? 'إلغاء' : 'Cancel'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                            <span className="text-slate-400 tabular-nums">
                              {isAr
                                ? `المتبقي: ${camp.remainingGlobalClaims}`
                                : `Remaining: ${camp.remainingGlobalClaims}`}
                            </span>
                            <button
                              type="button"
                              disabled={maxedOut}
                              onClick={() => {
                                setClaimingCampaignId(camp.id);
                                setRewardProofNote('');
                                setRewardReferralEmail('');
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-45 text-sky-200 font-semibold cursor-pointer"
                            >
                              {maxedOut
                                ? isAr
                                  ? 'تمت المطالبة'
                                  : 'Claimed'
                                : isAr
                                  ? 'المطالبة بالمكافأة'
                                  : 'Claim Reward'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* 4-Tab Financial History Ledger */}
          <section className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 backdrop-blur-xl overflow-hidden">
            <div className="flex items-center gap-1 overflow-x-auto border-b border-sky-400/15 px-3 pt-2">
              {[
                { id: 'ledger', label: isAr ? 'سجل المعاملات' : 'Transactions', count: data.transactions.length, icon: <History className="w-3.5 h-3.5" /> },
                { id: 'deposits', label: isAr ? 'طلبات الإيداع' : 'Deposits', count: data.depositRequests.length, icon: <CreditCard className="w-3.5 h-3.5" /> },
                { id: 'gifts', label: isAr ? 'بطاقات الهدايا' : 'Gift Cards', count: data.giftCardRedemptions.length, icon: <Gift className="w-3.5 h-3.5" /> },
                { id: 'subscriptions', label: isAr ? 'الاشتراكات المشتراة' : 'Subscriptions', count: data.purchasedSubscriptions.length, icon: <Crown className="w-3.5 h-3.5" /> },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryTab(tab.id as typeof historyTab)}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    historyTab === tab.id
                      ? 'border-sky-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  <span className="text-[11px] text-slate-400 tabular-nums">({tab.count})</span>
                </button>
              ))}
            </div>

            <div className="p-4 sm:p-5">
              {/* TAB 1: IMMUTABLE LEDGER */}
              {historyTab === 'ledger' && (
                data.transactions.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {isAr
                      ? 'لا توجد معاملات مالية مسجلة حتى الآن. ابدأ بإيداع رصيد أو استرداد بطاقة هدية.'
                      : 'No transactions yet. Deposit funds or redeem a gift card to get started.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-sky-400/15 text-[11px] uppercase tracking-wide text-slate-400">
                          <th className="py-2.5 pe-3 text-start">{isAr ? 'المرجع / الوصف' : 'Reference / Description'}</th>
                          <th className="py-2.5 px-3 text-start">{isAr ? 'النوع' : 'Type'}</th>
                          <th className="py-2.5 px-3 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                          <th className="py-2.5 px-3 text-end">{isAr ? 'الرصيد بعد' : 'Balance After'}</th>
                          <th className="py-2.5 ps-3 text-end">{isAr ? 'التاريخ' : 'Date'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-sky-400/10">
                        {data.transactions.map((tx) => {
                          const isCredit = tx.direction === 'credit';
                          return (
                            <tr key={tx.id} className="hover:bg-white/[0.02]">
                              <td className="py-3 pe-3">
                                <div className="font-semibold text-white">
                                  {isAr ? tx.descriptionAr : tx.descriptionEn}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono">
                                  {tx.txReference} · {tx.originalAmount} {tx.originalCurrency}
                                  {tx.status === 'reversed' && (
                                    <span className="ms-2 text-amber-300">
                                      ({isAr ? 'تم عكسه' : 'Reversed'})
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-slate-300 whitespace-nowrap">
                                {txTypeLabel(tx.txType)}
                              </td>
                              <td
                                className={`py-3 px-3 text-end font-bold tabular-nums whitespace-nowrap ${
                                  isCredit ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {isCredit ? '+' : '-'}
                                {formatMoney(tx.amountUsdCents)}
                              </td>
                              <td className="py-3 px-3 text-end text-slate-200 tabular-nums whitespace-nowrap">
                                {formatMoney(tx.balanceAfterUsdCents)}
                              </td>
                              <td className="py-3 ps-3 text-end text-xs text-slate-400 whitespace-nowrap">
                                {formatDate(tx.createdAt, {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              )}

              {/* TAB 2: DEPOSIT REQUESTS */}
              {historyTab === 'deposits' && (
                data.depositRequests.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {isAr ? 'لا توجد طلبات إيداع حتى الآن.' : 'No deposit requests yet.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {data.depositRequests.map((dep) => {
                      const meta = depositStatusMeta(dep.status);
                      const canUploadProof = dep.status === 'pending' || dep.status === 'proof_submitted';
                      return (
                        <div
                          key={dep.id}
                          className="rounded-xl border border-sky-400/15 bg-slate-950/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-sm text-white">{dep.referenceCode}</span>
                              <span className={`text-xs font-bold ${meta.cls}`}>· {meta.label}</span>
                            </div>
                            <div className="text-xs text-slate-300 tabular-nums">
                              {dep.requestedAmount} {dep.currency} (${(dep.amountUsdCents / 100).toFixed(2)} USD) ·{' '}
                              {dep.tiktokHandle}
                            </div>
                            {dep.proofReference && (
                              <div className="text-[11px] text-slate-400">
                                {isAr ? 'مرجع الإثبات:' : 'Proof Ref:'} {dep.proofReference}
                              </div>
                            )}
                            {dep.rejectionReason && (
                              <div className="text-xs text-rose-300">
                                {isAr ? 'سبب الرفض:' : 'Rejection reason:'} {dep.rejectionReason}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {canUploadProof && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveDepositForProof(dep);
                                    setProofReference(dep.proofReference || '');
                                    setProofNote(dep.proofNote || '');
                                    setActiveActionPanel('deposit');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-xs font-semibold cursor-pointer"
                                >
                                  {dep.status === 'proof_submitted'
                                    ? isAr
                                      ? 'تحديث الإثبات'
                                      : 'Update Proof'
                                    : isAr
                                      ? 'رفع إثبات الدفع'
                                      : 'Upload Proof'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCancelDeposit(dep.id)}
                                  className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
                                >
                                  {isAr ? 'إلغاء' : 'Cancel'}
                                </button>
                              </>
                            )}
                            {dep.status === 'approved' && (
                              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                            )}
                            {dep.status === 'rejected' && <XCircle className="w-5 h-5 text-rose-400" />}
                            {dep.status === 'proof_submitted' && <Clock className="w-4 h-4 text-sky-300" />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {/* TAB 3: REDEEMED GIFT CARDS */}
              {historyTab === 'gifts' && (
                data.giftCardRedemptions.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {isAr ? 'لم تسترد أي بطاقة هدية بعد.' : 'No gift cards redeemed yet.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {data.giftCardRedemptions.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-sky-400/15 bg-slate-950/45 p-3.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-mono font-bold text-sm text-white">{item.codeSnapshot}</div>
                          <div className="text-xs text-slate-400">
                            {item.rewardType === 'subscription'
                              ? isAr
                                ? `بطاقة اشتراك ترويجية: باقة ${(item.subscriptionTierGranted || '').toUpperCase()} (${item.subscriptionDaysGranted || 30} يوماً)`
                                : `Promo Subscription Card: ${(item.subscriptionTierGranted || '').toUpperCase()} (${item.subscriptionDaysGranted || 30} days)`
                              : `${item.originalAmount} ${item.originalCurrency}`}
                          </div>
                        </div>
                        <div className="text-end shrink-0">
                          {item.rewardType === 'balance' ? (
                            <div className="text-sm font-bold text-emerald-400 tabular-nums">
                              +{formatMoney(item.creditedUsdCents)}
                            </div>
                          ) : (
                            <div className="text-xs font-bold text-amber-300 uppercase">
                              {item.subscriptionTierGranted}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-400">
                            {formatDate(item.redeemedAt, { month: 'short', day: 'numeric', year: 'numeric' })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {/* TAB 4: PURCHASED SUBSCRIPTIONS */}
              {historyTab === 'subscriptions' && (
                data.purchasedSubscriptions.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400 space-y-3">
                    <div>
                      {isAr
                        ? 'لم تشترِ اشتراكاً عبر المحفظة بعد.'
                        : 'No subscriptions purchased from your wallet yet.'}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'pricing' })}
                      className="px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-xs font-bold cursor-pointer"
                    >
                      {isAr ? 'استعراض الباقات والشراء من المحفظة' : 'Browse Plans & Pay with Wallet'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {data.purchasedSubscriptions.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-xl border border-sky-400/15 bg-slate-950/45 p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-bold text-white uppercase">
                            DABERHA {sub.planTier}
                          </div>
                          <div className="text-xs text-slate-400">
                            {sub.source === 'promo_gift_card'
                              ? isAr
                                ? 'عبر بطاقة هدية ترويجية'
                                : 'Via Promo Gift Card'
                              : isAr
                                ? 'مدفوع من DABERHA WALLET'
                                : 'Paid via DABERHA WALLET'}
                          </div>
                        </div>
                        <div className="text-end text-xs">
                          <div
                            className={`font-bold ${
                              sub.status === 'active' ? 'text-emerald-400' : 'text-slate-400'
                            }`}
                          >
                            {sub.status === 'active'
                              ? isAr
                                ? 'نشط'
                                : 'Active'
                              : sub.status}
                          </div>
                          <div className="text-slate-400 tabular-nums">
                            {isAr ? 'حتى' : 'Until'}{' '}
                            {formatDate(sub.expiresAt, { year: 'numeric', month: 'short', day: 'numeric' })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </section>
        </>
      ) : null}
    </main>
  );
}
