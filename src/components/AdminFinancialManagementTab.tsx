import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  Gift,
  Globe2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Unlock,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

type SubTab =
  | 'overview'
  | 'deposits'
  | 'gift-cards'
  | 'rewards'
  | 'currencies'
  | 'users'
  | 'ledger';

interface AdminOverviewData {
  kpis: {
    walletsCount: number;
    totalBalanceUsdCents: number;
    totalDepositedUsdCents: number;
    totalSpentUsdCents: number;
    totalRewardsUsdCents: number;
    totalGiftCardsUsdCents: number;
  };
  depositSummary: {
    pendingCount: number;
    proofSubmittedCount: number;
    approvedCount: number;
    rejectedCount: number;
    pendingUsdCents: number;
    approvedUsdCents: number;
  };
  giftCardsSummary: {
    totalCards: number;
    activeCards: number;
    totalRedemptions: number;
  };
  cashflow14d: Array<{ date: string; inflowsUsdCents: number; outflowsUsdCents: number }>;
  reconciliation: {
    isBalanced: boolean;
    checkedWalletsCount: number;
    totalWalletBalanceUsdCents: number;
    totalLedgerNetUsdCents: number;
    discrepanciesCount: number;
    checkedAtIso: string;
  };
  config: {
    tiktokHandle: string;
    tiktokProfileUrl: string;
    depositInstructionsAr: string;
    depositInstructionsEn: string;
    autoSyncRatesEnabled: boolean;
    lastRateSyncAtIso: string | null;
    minDepositUsdCents: number;
    maxDepositUsdCents: number;
  };
  currencies: Array<{
    id: number;
    code: string;
    nameAr: string;
    nameEn: string;
    symbol: string;
    decimals: number;
    ratePerUsd: number;
    ratePerUsdRaw: string;
    isEnabled: boolean;
    isManualOverride: boolean;
    source: string;
    updatedByAdminEmail: string | null;
    lastSyncedAt: string;
  }>;
}

interface AdminDepositRow {
  id: number;
  referenceCode: string;
  userId: number;
  userEmail: string;
  userDisplayName: string;
  requestedAmount: string;
  currency: string;
  exchangeRateSnapshot: string;
  amountUsdCents: number;
  status: string;
  proofReference: string | null;
  proofNote: string | null;
  proofImageDataUrl: string | null;
  hasProofImage: boolean;
  rejectionReason: string | null;
  reviewedByAdminEmail: string | null;
  createdAt: string;
}

interface AdminGiftCardRow {
  id: number;
  code: string;
  batchCode: string | null;
  cardCategory: string;
  rewardType: string;
  valueAmount: string;
  currency: string;
  valueUsdCents: number;
  subscriptionTier: string | null;
  subscriptionDurationDays: number | null;
  maxRedemptions: number;
  redeemedCount: number;
  isActive: boolean;
  expiresAt: string | null;
  campaignLabel: string | null;
  createdAt: string;
  redemptions: Array<{
    userId: number;
    userEmail: string;
    userDisplayName: string;
    redeemedAt: string;
  }>;
}

interface AdminRewardCampaignRow {
  id: number;
  code: string;
  titleAr: string;
  titleEn: string;
  category: string;
  rewardAmount: string;
  currency: string;
  rewardUsdCents: number;
  maxTotalClaims: number;
  claimedCount: number;
  maxPerUser: number;
  requiresApproval: boolean;
  isActive: boolean;
  createdAt: string;
}

interface AdminRewardClaimRow {
  id: number;
  campaignId: number;
  campaignCode: string;
  campaignTitleAr: string;
  rewardAmount: string;
  currency: string;
  userId: number;
  userEmail: string;
  userDisplayName: string;
  referralInviteeEmail: string | null;
  proofNote: string | null;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
}

interface AdminUserWalletRow {
  userId: number;
  email: string;
  displayName: string;
  planTier: string;
  role: string;
  hasWallet: boolean;
  balanceUsdCents: number;
  totalDepositedUsdCents: number;
  totalSpentUsdCents: number;
  totalRewardsUsdCents: number;
  totalGiftCardsUsdCents: number;
  preferredCurrency: string;
  isFrozen: boolean;
}

interface AdminLedgerRow {
  id: number;
  txReference: string;
  userId: number;
  userEmail: string;
  userDisplayName: string;
  txType: string;
  direction: string;
  amountUsdCents: number;
  originalAmount: string;
  originalCurrency: string;
  exchangeRateUsed: string;
  balanceBeforeUsdCents: number;
  balanceAfterUsdCents: number;
  status: string;
  source: string;
  adminActorEmail: string | null;
  descriptionAr: string;
  createdAt: string;
}

function fmtUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function AdminFinancialManagementTab() {
  const { apiFetch } = useAuth();
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [deposits, setDeposits] = useState<AdminDepositRow[]>([]);
  const [depositFilter, setDepositFilter] = useState('all');
  const [previewProofImage, setPreviewProofImage] = useState<string | null>(null);
  const [rejectingDepositId, setRejectingDepositId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [giftCards, setGiftCards] = useState<AdminGiftCardRow[]>([]);
  const [giftUsageFilter, setGiftUsageFilter] = useState('all');
  const [giftSearch, setGiftSearch] = useState('');
  const [newGiftForm, setNewGiftForm] = useState({
    count: '5',
    cardCategory: 'gift' as 'gift' | 'promo',
    rewardType: 'balance' as 'balance' | 'subscription',
    valueAmount: '10',
    currency: 'USD',
    subscriptionTier: 'pro' as 'basic' | 'pro' | 'ultra',
    subscriptionDurationDays: '30',
    maxRedemptions: '1',
    expiresAt: '',
    campaignLabel: '',
  });
  const [creatingCards, setCreatingCards] = useState(false);

  const [rewardCampaigns, setRewardCampaigns] = useState<AdminRewardCampaignRow[]>([]);
  const [rewardClaims, setRewardClaims] = useState<AdminRewardClaimRow[]>([]);
  const [newCampaignForm, setNewCampaignForm] = useState({
    titleAr: '',
    titleEn: '',
    descriptionAr: '',
    descriptionEn: '',
    category: 'contest' as 'contest' | 'task' | 'promo_campaign' | 'referral',
    rewardAmount: '5',
    currency: 'USD',
    maxTotalClaims: '100',
    maxPerUser: '1',
    requiresApproval: true,
    minAccountAgeHours: '0',
  });

  const [rateEdits, setRateEdits] = useState<Record<string, string>>({});
  const [syncingRates, setSyncingRates] = useState(false);

  const [userSearch, setUserSearch] = useState('');
  const [userWallets, setUserWallets] = useState<AdminUserWalletRow[]>([]);
  const [adjustingUser, setAdjustingUser] = useState<AdminUserWalletRow | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    direction: 'credit' as 'credit' | 'debit',
    amount: '10',
    currency: 'USD',
    reason: '',
  });

  const [ledgerRows, setLedgerRows] = useState<AdminLedgerRow[]>([]);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [reversingLedgerId, setReversingLedgerId] = useState<number | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Config form state
  const [configForm, setConfigForm] = useState({
    tiktokHandle: '@Daberha.AI',
    tiktokProfileUrl: 'https://www.tiktok.com/@Daberha.AI',
    depositInstructionsAr: '',
    depositInstructionsEn: '',
    minDepositUsd: '1',
    maxDepositUsd: '5000',
    autoSyncRatesEnabled: true,
  });
  const [savingConfig, setSavingConfig] = useState(false);

  const flash = (ok: string | null, err: string | null) => {
    setNotice(ok);
    setError(err);
  };

  const loadOverview = useCallback(async () => {
    const res = await apiFetch('/api/wallet/admin/overview');
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to load financial overview');
    const ov = json as AdminOverviewData;
    setOverview(ov);
    setConfigForm({
      tiktokHandle: ov.config.tiktokHandle,
      tiktokProfileUrl: ov.config.tiktokProfileUrl,
      depositInstructionsAr: ov.config.depositInstructionsAr,
      depositInstructionsEn: ov.config.depositInstructionsEn,
      minDepositUsd: String(Math.round(ov.config.minDepositUsdCents / 100)),
      maxDepositUsd: String(Math.round(ov.config.maxDepositUsdCents / 100)),
      autoSyncRatesEnabled: ov.config.autoSyncRatesEnabled,
    });
    const nextEdits: Record<string, string> = {};
    for (const c of ov.currencies) {
      nextEdits[c.code] = String(c.ratePerUsd);
    }
    setRateEdits(nextEdits);
  }, [apiFetch]);

  const loadDeposits = useCallback(async () => {
    const res = await apiFetch(`/api/wallet/admin/deposits?status=${encodeURIComponent(depositFilter)}`);
    const json = await res.json();
    if (res.ok) setDeposits(json.deposits || []);
  }, [apiFetch, depositFilter]);

  const loadGiftCards = useCallback(async () => {
    const qs = new URLSearchParams();
    if (giftUsageFilter !== 'all') qs.set('usage', giftUsageFilter);
    if (giftSearch.trim()) qs.set('search', giftSearch.trim());
    const res = await apiFetch(`/api/wallet/admin/gift-cards?${qs.toString()}`);
    const json = await res.json();
    if (res.ok) setGiftCards(json.cards || []);
  }, [apiFetch, giftSearch, giftUsageFilter]);

  const loadRewards = useCallback(async () => {
    const res = await apiFetch('/api/wallet/admin/rewards');
    const json = await res.json();
    if (res.ok) {
      setRewardCampaigns(json.campaigns || []);
      setRewardClaims(json.claims || []);
    }
  }, [apiFetch]);

  const loadUsers = useCallback(async () => {
    const qs = userSearch.trim() ? `?search=${encodeURIComponent(userSearch.trim())}` : '';
    const res = await apiFetch(`/api/wallet/admin/users${qs}`);
    const json = await res.json();
    if (res.ok) setUserWallets(json.users || []);
  }, [apiFetch, userSearch]);

  const loadLedger = useCallback(async () => {
    const qs = new URLSearchParams();
    if (ledgerTypeFilter !== 'all') qs.set('txType', ledgerTypeFilter);
    if (ledgerSearch.trim()) qs.set('search', ledgerSearch.trim());
    const res = await apiFetch(`/api/wallet/admin/ledger?${qs.toString()}`);
    const json = await res.json();
    if (res.ok) setLedgerRows(json.entries || []);
  }, [apiFetch, ledgerSearch, ledgerTypeFilter]);

  const refreshActiveTab = useCallback(async () => {
    setLoading(true);
    try {
      await loadOverview();
      if (subTab === 'deposits') await loadDeposits();
      if (subTab === 'gift-cards') await loadGiftCards();
      if (subTab === 'rewards') await loadRewards();
      if (subTab === 'users') await loadUsers();
      if (subTab === 'ledger') await loadLedger();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error loading financial data.');
    } finally {
      setLoading(false);
    }
  }, [loadDeposits, loadGiftCards, loadLedger, loadOverview, loadRewards, loadUsers, subTab]);

  useEffect(() => {
    void refreshActiveTab();
  }, [refreshActiveTab]);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    flash(null, null);
    try {
      const res = await apiFetch('/api/wallet/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tiktokHandle: configForm.tiktokHandle,
          tiktokProfileUrl: configForm.tiktokProfileUrl,
          depositInstructionsAr: configForm.depositInstructionsAr,
          depositInstructionsEn: configForm.depositInstructionsEn,
          minDepositUsdCents: Math.max(100, Math.round(Number(configForm.minDepositUsd) * 100)),
          maxDepositUsdCents: Math.max(1000, Math.round(Number(configForm.maxDepositUsd) * 100)),
          autoSyncRatesEnabled: configForm.autoSyncRatesEnabled,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save config');
      await loadOverview();
      flash('تم حفظ إعدادات TikTok والحدود المالية بنجاح.', null);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReviewDeposit = async (depositId: number, action: 'approve' | 'reject') => {
    flash(null, null);
    try {
      const res = await apiFetch(`/api/wallet/admin/deposits/${depositId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          rejectionReason: action === 'reject' ? rejectReason.trim() || undefined : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Review failed');
      setRejectingDepositId(null);
      setRejectReason('');
      await Promise.all([loadDeposits(), loadOverview()]);
      flash(json.message || 'تم تحديث حالة الإيداع بنجاح.', null);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Review failed');
    }
  };

  const handleCreateGiftCards = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingCards(true);
    flash(null, null);
    try {
      const res = await apiFetch('/api/wallet/admin/gift-cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: Number(newGiftForm.count),
          cardCategory: newGiftForm.cardCategory,
          rewardType: newGiftForm.rewardType,
          valueAmount: newGiftForm.rewardType === 'balance' ? Number(newGiftForm.valueAmount) : 0,
          currency: newGiftForm.currency,
          subscriptionTier: newGiftForm.rewardType === 'subscription' ? newGiftForm.subscriptionTier : null,
          subscriptionDurationDays:
            newGiftForm.rewardType === 'subscription' ? Number(newGiftForm.subscriptionDurationDays) : null,
          maxRedemptions: Number(newGiftForm.maxRedemptions),
          expiresAt: newGiftForm.expiresAt.trim() || null,
          campaignLabel: newGiftForm.campaignLabel.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create gift cards');
      await Promise.all([loadGiftCards(), loadOverview()]);
      flash(`تم توليد ${json.cards?.length || 0} بطاقة بنجاح (الدفعة: ${json.batchCode}).`, null);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Failed');
    } finally {
      setCreatingCards(false);
    }
  };

  const handleToggleGiftCard = async (cardId: number, nextActive: boolean) => {
    const res = await apiFetch(`/api/wallet/admin/gift-cards/${cardId}/toggle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: nextActive }),
    });
    if (res.ok) {
      await loadGiftCards();
      flash(nextActive ? 'تم تفعيل البطاقة.' : 'تم تعطيل البطاقة.', null);
    }
  };

  const handleDownloadCsv = async (endpoint: string, filename: string) => {
    try {
      const res = await apiFetch(endpoint);
      if (!res.ok) throw new Error('CSV download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleCreateCampaign = async (e: FormEvent) => {
    e.preventDefault();
    flash(null, null);
    try {
      const res = await apiFetch('/api/wallet/admin/rewards/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newCampaignForm,
          rewardAmount: Number(newCampaignForm.rewardAmount),
          maxTotalClaims: Number(newCampaignForm.maxTotalClaims),
          maxPerUser: Number(newCampaignForm.maxPerUser),
          minAccountAgeHours: Number(newCampaignForm.minAccountAgeHours),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to create reward campaign');
      setNewCampaignForm({
        titleAr: '',
        titleEn: '',
        descriptionAr: '',
        descriptionEn: '',
        category: 'contest',
        rewardAmount: '5',
        currency: 'USD',
        maxTotalClaims: '100',
        maxPerUser: '1',
        requiresApproval: true,
        minAccountAgeHours: '0',
      });
      await loadRewards();
      flash(`تم إنشاء حملة المكافآت (${json.campaign.code}) بنجاح.`, null);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Error');
    }
  };

  const handleReviewRewardClaim = async (claimId: number, action: 'approve' | 'reject') => {
    const res = await apiFetch(`/api/wallet/admin/rewards/claims/${claimId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const json = await res.json();
    if (!res.ok) {
      flash(null, json.error || 'Review failed');
      return;
    }
    await Promise.all([loadRewards(), loadOverview()]);
    flash(action === 'approve' ? 'تمت الموافقة على المكافأة وإضافتها للمحفظة.' : 'تم رفض طلب المكافأة.', null);
  };

  const handleSyncRates = async () => {
    setSyncingRates(true);
    flash(null, null);
    try {
      const res = await apiFetch('/api/wallet/admin/currencies/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwriteManualOverrides: false }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Sync failed');
      await loadOverview();
      flash(
        `تم تحديث ${json.summary?.syncedCount || 0} عملة من ${json.summary?.provider || 'open.er-api.com'} بنجاح.`,
        null
      );
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingRates(false);
    }
  };

  const handleUpdateCurrency = async (
    code: string,
    payload: { ratePerUsd?: number; isEnabled?: boolean; isManualOverride?: boolean }
  ) => {
    const res = await apiFetch(`/api/wallet/admin/currencies/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      flash(null, json.error || 'Update failed');
      return;
    }
    await loadOverview();
    flash(`تم تحديث إعدادات العملة ${code}.`, null);
  };

  const handleAdjustUserBalance = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustingUser) return;
    flash(null, null);
    try {
      const res = await apiFetch(`/api/wallet/admin/users/${adjustingUser.userId}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direction: adjustForm.direction,
          amount: Number(adjustForm.amount),
          currency: adjustForm.currency,
          reason: adjustForm.reason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Adjustment failed');
      setAdjustingUser(null);
      setAdjustForm({ direction: 'credit', amount: '10', currency: 'USD', reason: '' });
      await Promise.all([loadUsers(), loadOverview()]);
      flash(`تم تنفيذ التعديل المحاسبي بنجاح (${json.ledgerEntry?.txReference}).`, null);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleToggleFreeze = async (userId: number, isFrozen: boolean) => {
    const res = await apiFetch(`/api/wallet/admin/users/${userId}/freeze`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isFrozen }),
    });
    if (res.ok) {
      await loadUsers();
      flash(isFrozen ? 'تم تجميد المحفظة.' : 'تم فك تجميد المحفظة.', null);
    }
  };

  const handleReverseLedger = async (ledgerId: number) => {
    flash(null, null);
    try {
      const res = await apiFetch(`/api/wallet/admin/ledger/${ledgerId}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reversal failed');
      setReversingLedgerId(null);
      setReverseReason('');
      await Promise.all([loadLedger(), loadOverview()]);
      flash(json.message || 'تم تسجيل القيد العكسي الموثّق بنجاح.', null);
    } catch (err) {
      flash(null, err instanceof Error ? err.message : 'Reversal failed');
    }
  };

  const maxChartVal = Math.max(
    100,
    ...(overview?.cashflow14d.map((d) => Math.max(d.inflowsUsdCents, d.outflowsUsdCents)) || [100])
  );

  return (
    <div className="space-y-6" data-testid="admin-financial-management-tab">
      {/* Header & Sub-Navigation */}
      <div className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white tracking-tight">
                FINANCIAL MANAGEMENT — DABERHA WALLET 2.0
              </h2>
              <p className="text-xs text-slate-400">
                الإدارة المالية المركزية: الإيداعات، بطاقات الهدايا والترويج، المكافآت، أسعار الصرف، المحافظ، والسجل المحاسبي.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshActiveTab()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl border border-sky-400/25 bg-slate-950/60 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث البيانات</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
          {[
            { id: 'overview', label: 'نظرة عامة والإعدادات', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
            {
              id: 'deposits',
              label: `طلبات الإيداع (${(overview?.depositSummary.pendingCount || 0) + (overview?.depositSummary.proofSubmittedCount || 0)})`,
              icon: <CreditCard className="w-3.5 h-3.5" />,
            },
            { id: 'gift-cards', label: 'بطاقات الهدايا والترويج', icon: <Gift className="w-3.5 h-3.5" /> },
            { id: 'rewards', label: 'المكافآت والحملات', icon: <Award className="w-3.5 h-3.5" /> },
            { id: 'currencies', label: 'العملات وأسعار الصرف', icon: <Globe2 className="w-3.5 h-3.5" /> },
            { id: 'users', label: 'أرصدة المستخدمين', icon: <Users className="w-3.5 h-3.5" /> },
            { id: 'ledger', label: 'السجل المحاسبي المركزي', icon: <RotateCcw className="w-3.5 h-3.5" /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubTab(t.id as SubTab);
                flash(null, null);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                subTab === t.id
                  ? 'bg-sky-500 text-slate-950 font-bold'
                  : 'border border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/40 px-4 py-3 text-xs sm:text-sm text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-950/40 px-4 py-3 text-xs sm:text-sm text-rose-100 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* SUBTAB 1: OVERVIEW, RECONCILIATION & TIKTOK CONFIG */}
      {subTab === 'overview' && overview && (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            {[
              { label: 'إجمالي أرصدة المستخدمين', value: fmtUsd(overview.kpis.totalBalanceUsdCents), tone: 'text-white' },
              { label: 'إجمالي الإيداعات المعتمدة', value: fmtUsd(overview.kpis.totalDepositedUsdCents), tone: 'text-emerald-300' },
              { label: 'إجمالي المصروفات (الاشتراكات)', value: fmtUsd(overview.kpis.totalSpentUsdCents), tone: 'text-amber-300' },
              { label: 'إجمالي بطاقات الهدايا', value: fmtUsd(overview.kpis.totalGiftCardsUsdCents), tone: 'text-sky-300' },
              { label: 'إجمالي المكافآت', value: fmtUsd(overview.kpis.totalRewardsUsdCents), tone: 'text-violet-300' },
            ].map((card, i) => (
              <div
                key={i}
                className="rounded-xl border border-sky-400/15 bg-[#0B1730]/80 p-4 space-y-1.5"
              >
                <div className="text-[11px] text-slate-400">{card.label}</div>
                <div className={`text-xl font-extrabold tabular-nums ${card.tone}`}>{card.value}</div>
              </div>
            ))}
          </div>

          {/* 14-Day Platform Chart + Reconciliation Card */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">التدفق المالي للمنصة (14 يوماً)</h3>
                  <p className="text-xs text-slate-400">مقارنة الوارد (إيداعات/بطاقات/مكافآت) مقابل الصادر (شراء اشتراكات)</p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" />وارد</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-400" />صادر</span>
                </div>
              </div>
              <div className="h-36 w-full">
                <svg viewBox="0 0 280 96" className="w-full h-full">
                  <line x1="0" y1="84" x2="280" y2="84" stroke="rgba(148,163,184,0.2)" strokeWidth="1" />
                  {overview.cashflow14d.map((pt, i) => {
                    const x = i * 20 + 3;
                    const inH = Math.max(pt.inflowsUsdCents > 0 ? 4 : 0, Math.round((pt.inflowsUsdCents / maxChartVal) * 74));
                    const outH = Math.max(pt.outflowsUsdCents > 0 ? 4 : 0, Math.round((pt.outflowsUsdCents / maxChartVal) * 74));
                    return (
                      <g key={pt.date}>
                        <rect x={x} y={84 - inH} width="6" height={inH} rx="2" fill="#34D399" opacity={inH > 0 ? 0.9 : 0.15}>
                          <title>{`${pt.date} Inflow: ${fmtUsd(pt.inflowsUsdCents)}`}</title>
                        </rect>
                        <rect x={x + 7} y={84 - outH} width="6" height={outH} rx="2" fill="#F59E0B" opacity={outH > 0 ? 0.9 : 0.15}>
                          <title>{`${pt.date} Outflow: ${fmtUsd(pt.outflowsUsdCents)}`}</title>
                        </rect>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">المطابقة المحاسبية للسجل المركزي</h3>
                  {overview.reconciliation.isBalanced ? (
                    <span className="text-xs font-bold text-emerald-400">متطابق 100%</span>
                  ) : (
                    <span className="text-xs font-bold text-rose-400">
                      فروق ({overview.reconciliation.discrepanciesCount})
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 text-xs text-slate-300 tabular-nums pt-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">عدد المحافظ المفحوصة:</span>
                    <strong>{overview.reconciliation.checkedWalletsCount}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">مجموع أرصدة المحافظ:</span>
                    <strong>{fmtUsd(overview.reconciliation.totalWalletBalanceUsdCents)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">صافي السجل المحاسبي (Ledger Net):</span>
                    <strong>{fmtUsd(overview.reconciliation.totalLedgerNetUsdCents)}</strong>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadCsv('/api/wallet/admin/ledger/export.csv', 'daberha-financial-ledger.csv')}
                  className="flex-1 px-3.5 py-2 rounded-xl border border-sky-400/25 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير التقرير المالي CSV</span>
                </button>
              </div>
            </div>
          </div>

          {/* TikTok Deposit Config Form */}
          <form
            onSubmit={handleSaveConfig}
            className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-white">إعدادات الإيداع عبر TikTok والحدود المالية</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
              <label className="space-y-1">
                <span className="text-slate-300">حساب TikTok الرسمي</span>
                <input
                  type="text"
                  value={configForm.tiktokHandle}
                  onChange={(e) => setConfigForm((p) => ({ ...p, tiktokHandle: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                  dir="ltr"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">رابط TikTok الرسمي</span>
                <input
                  type="url"
                  value={configForm.tiktokProfileUrl}
                  onChange={(e) => setConfigForm((p) => ({ ...p, tiktokProfileUrl: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                  dir="ltr"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">الحد الأدنى للإيداع (USD)</span>
                <input
                  type="number"
                  min="1"
                  value={configForm.minDepositUsd}
                  onChange={(e) => setConfigForm((p) => ({ ...p, minDepositUsd: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">الحد الأقصى للإيداع (USD)</span>
                <input
                  type="number"
                  min="10"
                  value={configForm.maxDepositUsd}
                  onChange={(e) => setConfigForm((p) => ({ ...p, maxDepositUsd: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white tabular-nums"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <label className="space-y-1">
                <span className="text-slate-300">تعليمات الإيداع (عربي)</span>
                <textarea
                  rows={2}
                  value={configForm.depositInstructionsAr}
                  onChange={(e) => setConfigForm((p) => ({ ...p, depositInstructionsAr: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-300">Deposit Instructions (English)</span>
                <textarea
                  rows={2}
                  value={configForm.depositInstructionsEn}
                  onChange={(e) => setConfigForm((p) => ({ ...p, depositInstructionsEn: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                  dir="ltr"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingConfig ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
            </button>
          </form>
        </div>
      )}

      {/* SUBTAB 2: DEPOSIT REQUESTS */}
      {subTab === 'deposits' && (
        <div className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">طلبات الإيداع عبر TikTok</h3>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'proof_submitted', label: 'مرفق إثبات' },
                { id: 'pending', label: 'بانتظار الإثبات' },
                { id: 'approved', label: 'معتمد' },
                { id: 'rejected', label: 'مرفوض' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDepositFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    depositFilter === f.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {deposits.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">لا توجد طلبات إيداع مطابقة.</div>
          ) : (
            <div className="space-y-3">
              {deposits.map((dep) => {
                const canReview = dep.status === 'pending' || dep.status === 'proof_submitted';
                return (
                  <div
                    key={dep.id}
                    className="rounded-xl border border-white/10 bg-slate-950/55 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-mono font-bold text-sky-300">{dep.referenceCode}</span>
                          <span className="text-white font-semibold">{dep.userDisplayName}</span>
                          <span className="text-xs text-slate-400">({dep.userEmail})</span>
                        </div>
                        <div className="text-xs text-slate-200 tabular-nums">
                          المبلغ: <strong>{dep.requestedAmount} {dep.currency}</strong> ({fmtUsd(dep.amountUsdCents)}) ·
                          الحالة: <strong className="text-sky-300">{dep.status}</strong>
                        </div>
                        {(dep.proofReference || dep.proofNote) && (
                          <div className="text-xs text-slate-300">
                            {dep.proofReference && <span>مرجع التحويل: <strong>{dep.proofReference}</strong> · </span>}
                            {dep.proofNote && <span>ملاحظة: {dep.proofNote}</span>}
                          </div>
                        )}
                        {dep.rejectionReason && (
                          <div className="text-xs text-rose-300">سبب الرفض: {dep.rejectionReason}</div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {dep.proofImageDataUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewProofImage(dep.proofImageDataUrl)}
                            className="px-3 py-1.5 rounded-lg border border-sky-400/25 text-xs text-sky-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض الإيصال</span>
                          </button>
                        )}
                        {canReview && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleReviewDeposit(dep.id, 'approve')}
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>اعتماد وإضافة الرصيد</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingDepositId(dep.id);
                                setRejectReason('');
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {rejectingDepositId === dep.id && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="اكتب سبب الرفض ليصل إلى المستخدم..."
                          className="flex-1 min-w-[200px] rounded-lg border border-rose-400/30 bg-slate-900 px-3 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleReviewDeposit(dep.id, 'reject')}
                          className="px-3.5 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-bold cursor-pointer"
                        >
                          تأكيد الرفض
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingDepositId(null)}
                          className="px-3 py-1.5 text-xs text-slate-400 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {previewProofImage && (
            <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="max-w-2xl w-full rounded-2xl border border-sky-400/30 bg-[#09152E] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">صورة إثبات الدفع</span>
                  <button
                    type="button"
                    onClick={() => setPreviewProofImage(null)}
                    className="px-3 py-1 rounded-lg bg-white/10 text-xs text-white cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
                <img
                  src={previewProofImage}
                  alt="Deposit proof receipt"
                  className="max-h-[70vh] w-full object-contain rounded-xl bg-black/40"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: GIFT CARDS & PROMOTIONAL CARDS */}
      {subTab === 'gift-cards' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateGiftCards}
            className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">إنشاء بطاقات هدايا أو بطاقات ترويجية (دفعة واحدة أو جماعية)</h3>
              <button
                type="button"
                onClick={() => void handleDownloadCsv('/api/wallet/admin/gift-cards/export.csv', 'daberha-gift-cards.csv')}
                className="px-3 py-1.5 rounded-lg border border-sky-400/25 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-300">تصنيف البطاقة</span>
                <select
                  value={newGiftForm.cardCategory}
                  onChange={(e) => setNewGiftForm((p) => ({ ...p, cardCategory: e.target.value as 'gift' | 'promo' }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                >
                  <option value="gift">بطاقة هدية (GIFT)</option>
                  <option value="promo">بطاقة ترويجية (PROMO)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-300">نوع المكافأة</span>
                <select
                  value={newGiftForm.rewardType}
                  onChange={(e) =>
                    setNewGiftForm((p) => ({ ...p, rewardType: e.target.value as 'balance' | 'subscription' }))
                  }
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                >
                  <option value="balance">رصيد محفظة (Balance)</option>
                  <option value="subscription">اشتراك مباشر (Pro / Basic / Ultra)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-300">عدد البطاقات (1 - 200)</span>
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={newGiftForm.count}
                  onChange={(e) => setNewGiftForm((p) => ({ ...p, count: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300">حد الاستخدام لكل كود</span>
                <input
                  type="number"
                  min="1"
                  max="10000"
                  value={newGiftForm.maxRedemptions}
                  onChange={(e) => setNewGiftForm((p) => ({ ...p, maxRedemptions: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white tabular-nums"
                />
              </label>

              {newGiftForm.rewardType === 'balance' ? (
                <>
                  <label className="space-y-1">
                    <span className="text-slate-300">قيمة البطاقة</span>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={newGiftForm.valueAmount}
                      onChange={(e) => setNewGiftForm((p) => ({ ...p, valueAmount: e.target.value }))}
                      className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-300">العملة</span>
                    <select
                      value={newGiftForm.currency}
                      onChange={(e) => setNewGiftForm((p) => ({ ...p, currency: e.target.value }))}
                      className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                    >
                      {(overview?.currencies || []).map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} — {c.nameAr}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label className="space-y-1">
                    <span className="text-slate-300">الباقة الممنوحة</span>
                    <select
                      value={newGiftForm.subscriptionTier}
                      onChange={(e) =>
                        setNewGiftForm((p) => ({
                          ...p,
                          subscriptionTier: e.target.value as 'basic' | 'pro' | 'ultra',
                        }))
                      }
                      className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                    >
                      <option value="basic">Basic</option>
                      <option value="pro">Pro</option>
                      <option value="ultra">Ultra</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-300">مدة الاشتراك (بالأيام)</span>
                    <input
                      type="number"
                      min="1"
                      max="3650"
                      value={newGiftForm.subscriptionDurationDays}
                      onChange={(e) =>
                        setNewGiftForm((p) => ({ ...p, subscriptionDurationDays: e.target.value }))
                      }
                      className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white tabular-nums"
                    />
                  </label>
                </>
              )}

              <label className="space-y-1">
                <span className="text-slate-300">اسم الحملة (اختياري)</span>
                <input
                  type="text"
                  value={newGiftForm.campaignLabel}
                  onChange={(e) => setNewGiftForm((p) => ({ ...p, campaignLabel: e.target.value }))}
                  placeholder="مثال: مسابقة رمضان"
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-300">تاريخ الانتهاء (اختياري)</span>
                <input
                  type="date"
                  value={newGiftForm.expiresAt}
                  onChange={(e) => setNewGiftForm((p) => ({ ...p, expiresAt: e.target.value }))}
                  className="w-full rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={creatingCards}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creatingCards ? 'جاري التوليد...' : 'توليد البطاقات الآن'}</span>
            </button>
          </form>

          {/* Gift Cards Table */}
          <div className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {['all', 'unused', 'used'].map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setGiftUsageFilter(u)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      giftUsageFilter === u
                        ? 'bg-sky-500 text-slate-950'
                        : 'border border-white/10 text-slate-300'
                    }`}
                  >
                    {u === 'all' ? 'الكل' : u === 'unused' ? 'غير مستخدمة' : 'مستخدمة'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={giftSearch}
                  onChange={(e) => setGiftSearch(e.target.value)}
                  placeholder="بحث بالكود أو الدفعة..."
                  className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void loadGiftCards()}
                  className="p-2 rounded-xl border border-white/15 text-slate-300 hover:text-white cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2 text-start">الكود / الحملة</th>
                    <th className="py-2 text-start">القيمة / الباقة</th>
                    <th className="py-2 text-start">الاستخدام</th>
                    <th className="py-2 text-start">المستردون</th>
                    <th className="py-2 text-end">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {giftCards.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pe-3">
                        <div className="font-mono font-bold text-white">{c.code}</div>
                        <div className="text-[11px] text-slate-400">
                          {c.cardCategory.toUpperCase()} {c.campaignLabel ? `· ${c.campaignLabel}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 tabular-nums">
                        {c.rewardType === 'subscription' ? (
                          <span className="text-amber-300 font-bold uppercase">
                            {c.subscriptionTier} ({c.subscriptionDurationDays}d)
                          </span>
                        ) : (
                          <span className="text-emerald-300 font-bold">
                            {c.valueAmount} {c.currency} ({fmtUsd(c.valueUsdCents)})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 tabular-nums text-slate-200">
                        {c.redeemedCount} / {c.maxRedemptions}
                      </td>
                      <td className="py-2.5 px-2 text-slate-300">
                        {c.redemptions.length === 0
                          ? '—'
                          : c.redemptions.map((r) => r.userEmail).join(', ')}
                      </td>
                      <td className="py-2.5 ps-2 text-end">
                        <button
                          type="button"
                          onClick={() => void handleToggleGiftCard(c.id, !c.isActive)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            c.isActive
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {c.isActive ? 'مفعّلة' : 'معطّلة'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: REWARDS CAMPAIGNS & CLAIMS */}
      {subTab === 'rewards' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateCampaign}
            className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4 text-xs"
          >
            <h3 className="text-sm font-bold text-white">إنشاء حملة مكافآت جديدة</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                placeholder="عنوان الحملة (عربي)"
                value={newCampaignForm.titleAr}
                onChange={(e) => setNewCampaignForm((p) => ({ ...p, titleAr: e.target.value }))}
                className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
              />
              <input
                type="text"
                required
                placeholder="Campaign Title (English)"
                value={newCampaignForm.titleEn}
                onChange={(e) => setNewCampaignForm((p) => ({ ...p, titleEn: e.target.value }))}
                className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                dir="ltr"
              />
              <select
                value={newCampaignForm.category}
                onChange={(e) =>
                  setNewCampaignForm((p) => ({
                    ...p,
                    category: e.target.value as 'contest' | 'task' | 'promo_campaign' | 'referral',
                  }))
                }
                className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
              >
                <option value="contest">مسابقة (Contest)</option>
                <option value="task">مهمة داخل المنصة (Task)</option>
                <option value="promo_campaign">حملة ترويجية (Promo)</option>
                <option value="referral">إحالة صديق (Referral)</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="any"
                  min="0.1"
                  required
                  value={newCampaignForm.rewardAmount}
                  onChange={(e) => setNewCampaignForm((p) => ({ ...p, rewardAmount: e.target.value }))}
                  className="w-1/2 rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                />
                <select
                  value={newCampaignForm.currency}
                  onChange={(e) => setNewCampaignForm((p) => ({ ...p, currency: e.target.value }))}
                  className="w-1/2 rounded-xl border border-white/15 bg-slate-950/70 px-2 py-2 text-white"
                >
                  {(overview?.currencies || []).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                required
                placeholder="وصف الشروط (عربي)"
                value={newCampaignForm.descriptionAr}
                onChange={(e) => setNewCampaignForm((p) => ({ ...p, descriptionAr: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
              />
              <input
                type="text"
                required
                placeholder="Description (English)"
                value={newCampaignForm.descriptionEn}
                onChange={(e) => setNewCampaignForm((p) => ({ ...p, descriptionEn: e.target.value }))}
                className="sm:col-span-2 rounded-xl border border-white/15 bg-slate-950/70 px-3 py-2 text-white"
                dir="ltr"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={newCampaignForm.requiresApproval}
                  onChange={(e) => setNewCampaignForm((p) => ({ ...p, requiresApproval: e.target.checked }))}
                />
                <span>يتطلب موافقة الإدارة قبل الإضافة (موصى به لمكافحة التلاعب)</span>
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-bold cursor-pointer"
              >
                إنشاء الحملة
              </button>
            </div>
          </form>

          {/* Claims Review Queue */}
          <div className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">طلبات المكافآت ({rewardClaims.length})</h3>
            {rewardClaims.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">لا توجد مطالبات مكافآت حتى الآن.</div>
            ) : (
              <div className="space-y-2.5">
                {rewardClaims.map((cl) => (
                  <div
                    key={cl.id}
                    className="rounded-xl border border-white/10 bg-slate-950/55 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-white">
                        {cl.campaignTitleAr} ({cl.rewardAmount} {cl.currency})
                      </div>
                      <div className="text-slate-300">
                        المستخدم: {cl.userDisplayName} ({cl.userEmail}) · الحالة: <strong>{cl.status}</strong>
                      </div>
                      {cl.referralInviteeEmail && (
                        <div className="text-sky-300">المُحال: {cl.referralInviteeEmail}</div>
                      )}
                      {cl.proofNote && <div className="text-slate-400">ملاحظة: {cl.proofNote}</div>}
                    </div>
                    {cl.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleReviewRewardClaim(cl.id, 'approve')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold cursor-pointer"
                        >
                          موافقة وصرف
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReviewRewardClaim(cl.id, 'reject')}
                          className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-200 font-bold cursor-pointer"
                        >
                          رفض
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: CURRENCIES & EXCHANGE RATES */}
      {subTab === 'currencies' && overview && (
        <div className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">العملات العالمية وأسعار الصرف</h3>
              <p className="text-xs text-slate-400">
                آخر مزامنة حية: {overview.config.lastRateSyncAtIso || 'الأسعار المرجعية الافتراضية'}
              </p>
            </div>
            <button
              type="button"
              disabled={syncingRates}
              onClick={() => void handleSyncRates()}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {syncingRates ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>مزامنة فورية من open.er-api.com</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 text-start">العملة</th>
                  <th className="py-2 text-start">المصدر</th>
                  <th className="py-2 text-start">سعر الصرف مقابل 1 USD</th>
                  <th className="py-2 text-end">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {overview.currencies.map((c) => (
                  <tr key={c.code}>
                    <td className="py-2.5 pe-3 font-semibold text-white">
                      {c.code} ({c.symbol}) — {c.nameAr}
                    </td>
                    <td className="py-2.5 px-2 text-slate-400">
                      {c.isManualOverride ? 'تعديل يدوي (Admin)' : c.source}
                    </td>
                    <td className="py-2.5 px-2">
                      {c.code === 'USD' ? (
                        <span className="font-mono text-sky-300">1.000000 (Base)</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="any"
                            value={rateEdits[c.code] ?? String(c.ratePerUsd)}
                            onChange={(e) =>
                              setRateEdits((prev) => ({ ...prev, [c.code]: e.target.value }))
                            }
                            className="w-28 rounded-lg border border-white/15 bg-slate-950/70 px-2.5 py-1 text-white tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateCurrency(c.code, {
                                ratePerUsd: Number(rateEdits[c.code]),
                                isManualOverride: true,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-200 font-semibold cursor-pointer"
                          >
                            حفظ
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 ps-2 text-end">
                      {c.code !== 'USD' && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateCurrency(c.code, { isEnabled: !c.isEnabled })}
                          className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                            c.isEnabled
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {c.isEnabled ? 'مفعّلة' : 'معطّلة'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 6: USER WALLETS & MANUAL ADJUSTMENT */}
      {subTab === 'users' && (
        <div className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">محافظ وأرصدة المستخدمين</h3>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="بحث بالبريد أو الاسم..."
                className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => void loadUsers()}
                className="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-bold cursor-pointer"
              >
                بحث
              </button>
            </div>
          </div>

          {adjustingUser && (
            <form
              onSubmit={handleAdjustUserBalance}
              className="rounded-xl border border-amber-400/35 bg-amber-950/25 p-4 space-y-3 text-xs"
            >
              <div className="font-bold text-amber-200">
                تعديل رصيد يدوي موثّق للمستخدم: {adjustingUser.displayName} ({adjustingUser.email})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <select
                  value={adjustForm.direction}
                  onChange={(e) =>
                    setAdjustForm((p) => ({ ...p, direction: e.target.value as 'credit' | 'debit' }))
                  }
                  className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
                >
                  <option value="credit">إضافة رصيد (+ Credit)</option>
                  <option value="debit">خصم رصيد (- Debit)</option>
                </select>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={adjustForm.amount}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, amount: e.target.value }))}
                  className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
                />
                <select
                  value={adjustForm.currency}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, currency: e.target.value }))}
                  className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
                >
                  {(overview?.currencies || []).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  minLength={4}
                  placeholder="السبب الإلزامي للتعديل..."
                  value={adjustForm.reason}
                  onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))}
                  className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold cursor-pointer"
                >
                  تنفيذ وتوثيق في السجل
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustingUser(null)}
                  className="px-3 py-1.5 text-slate-300 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 text-start">المستخدم</th>
                  <th className="py-2 text-end">الرصيد (USD)</th>
                  <th className="py-2 text-end">الإيداعات</th>
                  <th className="py-2 text-end">المصروفات</th>
                  <th className="py-2 text-end">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {userWallets.map((u) => (
                  <tr key={u.userId}>
                    <td className="py-2.5 pe-3">
                      <div className="font-semibold text-white">{u.displayName}</div>
                      <div className="text-[11px] text-slate-400">
                        {u.email} · {u.planTier.toUpperCase()} · {u.preferredCurrency}
                        {u.isFrozen && <span className="ms-1 text-rose-400">(مجمّدة)</span>}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-end font-bold text-white tabular-nums">
                      {fmtUsd(u.balanceUsdCents)}
                    </td>
                    <td className="py-2.5 px-2 text-end text-emerald-300 tabular-nums">
                      {fmtUsd(u.totalDepositedUsdCents)}
                    </td>
                    <td className="py-2.5 px-2 text-end text-amber-300 tabular-nums">
                      {fmtUsd(u.totalSpentUsdCents)}
                    </td>
                    <td className="py-2.5 ps-2 text-end">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAdjustingUser(u)}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-200 font-semibold cursor-pointer"
                        >
                          إضافة / خصم
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleFreeze(u.userId, !u.isFrozen)}
                          className="p-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-white cursor-pointer"
                          title={u.isFrozen ? 'فك التجميد' : 'تجميد المحفظة'}
                        >
                          {u.isFrozen ? <Unlock className="w-3.5 h-3.5 text-emerald-400" /> : <Lock className="w-3.5 h-3.5 text-rose-400" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 7: CENTRAL IMMUTABLE LEDGER */}
      {subTab === 'ledger' && (
        <div className="rounded-2xl border border-sky-400/18 bg-[#0B1730]/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">السجل المحاسبي المركزي غير القابل للحذف</h3>
              <p className="text-xs text-slate-400">
                يُمنع حذف أي قيد؛ يُعالَج أي خطأ عبر «قيد عكسي موثّق» يحفظ التاريخ المحاسبي بالكامل.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ledgerTypeFilter}
                onChange={(e) => setLedgerTypeFilter(e.target.value)}
                className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-1.5 text-xs text-white"
              >
                <option value="all">كل الأنواع</option>
                <option value="deposit">إيداعات</option>
                <option value="gift_card">بطاقات هدايا</option>
                <option value="promo_gift">هدايا ترويجية</option>
                <option value="reward">مكافآت</option>
                <option value="subscription_purchase">شراء اشتراك</option>
                <option value="admin_credit">إضافة إدارية</option>
                <option value="admin_debit">خصم إداري</option>
                <option value="reversal">قيود عكسية</option>
              </select>
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="بحث برقم المعاملة أو البريد..."
                className="rounded-xl border border-white/15 bg-slate-950/70 px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => void handleDownloadCsv('/api/wallet/admin/ledger/export.csv', 'daberha-financial-ledger.csv')}
                className="px-3 py-1.5 rounded-xl border border-sky-400/25 text-xs font-semibold text-sky-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 text-start">المرجع / الوصف</th>
                  <th className="py-2 text-start">المستخدم</th>
                  <th className="py-2 text-end">المبلغ (USD)</th>
                  <th className="py-2 text-end">قبل ← بعد</th>
                  <th className="py-2 text-end">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {ledgerRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pe-3">
                      <div className="font-mono font-bold text-white">{row.txReference}</div>
                      <div className="text-[11px] text-slate-300">{row.descriptionAr}</div>
                      <div className="text-[10px] text-slate-400">
                        {row.txType} · {row.originalAmount} {row.originalCurrency} (Rate: {row.exchangeRateUsed})
                        {row.adminActorEmail ? ` · Admin: ${row.adminActorEmail}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-slate-300">{row.userEmail}</td>
                    <td
                      className={`py-2.5 px-2 text-end font-bold tabular-nums ${
                        row.direction === 'credit' ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {row.direction === 'credit' ? '+' : '-'}
                      {fmtUsd(row.amountUsdCents)}
                    </td>
                    <td className="py-2.5 px-2 text-end text-slate-300 tabular-nums whitespace-nowrap">
                      {fmtUsd(row.balanceBeforeUsdCents)} ← {fmtUsd(row.balanceAfterUsdCents)}
                    </td>
                    <td className="py-2.5 ps-2 text-end">
                      {row.status === 'reversed' ? (
                        <span className="text-[11px] text-amber-300 font-semibold">تم عكسه</span>
                      ) : row.txType === 'reversal' ? (
                        <span className="text-[11px] text-slate-400">قيد عكسي</span>
                      ) : reversingLedgerId === row.id ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <input
                            type="text"
                            value={reverseReason}
                            onChange={(e) => setReverseReason(e.target.value)}
                            placeholder="سبب القيد العكسي..."
                            className="w-36 rounded-lg border border-amber-400/30 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          />
                          <button
                            type="button"
                            onClick={() => void handleReverseLedger(row.id)}
                            className="px-2 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                          >
                            تأكيد
                          </button>
                          <button
                            type="button"
                            onClick={() => setReversingLedgerId(null)}
                            className="text-slate-400 text-[11px] cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setReversingLedgerId(row.id);
                            setReverseReason('');
                          }}
                          className="px-2.5 py-1 rounded-lg border border-amber-400/25 text-amber-200 hover:bg-amber-400/10 text-[11px] font-semibold cursor-pointer"
                        >
                          قيد عكسي
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
