import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertOctagon,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FlaskConical,
  GraduationCap,
  LayoutDashboard,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  ScrollText,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  GovernanceCompliancePanel,
  GovernanceDashboardPanel,
  GovernanceRisksAndRolesPanel,
} from './governance/GovernanceDashboardPanel';
import { GovernanceProvidersVendorsPanel } from './governance/GovernanceProvidersVendorsPanel';
import {
  GovernanceModelTestingPanel,
  GovernancePoliciesPanel,
} from './governance/GovernancePoliciesTestingPanel';
import {
  GovernanceAccessControlPanel,
  GovernanceAuditLogsPanel,
  GovernanceIncidentsPanel,
  GovernanceTrainingPanel,
} from './governance/GovernanceIncidentsAccessAuditPanel';
import type { GovernanceSectionId, GovernanceSnapshot } from './governance/types';

export function AdminGovernanceCenterTab() {
  const { apiFetch } = useAuth();
  const [section, setSection] = useState<GovernanceSectionId>('dashboard');
  const [snapshot, setSnapshot] = useState<GovernanceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await apiFetch('/api/governance/admin/dashboard');
        const parsed = await parseJsonResponse<GovernanceSnapshot>(
          res,
          'تعذّر تحميل بيانات مركز حوكمة الذكاء الاصطناعي.'
        );
        if (!parsed.ok || !parsed.data) {
          setError(parsed.errorAr || 'تعذّر تحميل بيانات مركز حوكمة الذكاء الاصطناعي.');
        } else {
          setSnapshot(parsed.data);
          setError(null);
        }
      } catch {
        setError('تعذّر الاتصال بخدمة الحوكمة.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    void loadSnapshot(false);
  }, [loadSnapshot]);

  const handleNotify = (msg: string) => {
    setError(null);
    setNotice(msg);
  };

  const handleError = (msg: string) => {
    setNotice(null);
    setError(msg);
  };

  const navItems: Array<{
    id: GovernanceSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    counter?: number;
  }> = [
    { id: 'dashboard', label: 'Governance Dashboard', icon: LayoutDashboard },
    {
      id: 'providers',
      label: 'AI Providers Registry',
      icon: Server,
      counter: snapshot?.liveCounters.haltedProvidersCount || undefined,
    },
    { id: 'risks', label: 'AI Risk Management', icon: Scale },
    { id: 'access', label: 'Security & Access Control', icon: Lock },
    {
      id: 'incidents',
      label: 'AI Incident Management',
      icon: AlertOctagon,
      counter: snapshot?.liveCounters.openIncidentsCount || undefined,
    },
    {
      id: 'audit',
      label: 'AI Audit Logs',
      icon: ScrollText,
      counter: snapshot?.liveCounters.totalAuditEntries || undefined,
    },
    {
      id: 'vendors',
      label: 'Vendor Assessment',
      icon: Building2,
      counter: snapshot?.liveCounters.pendingVendorsCount || undefined,
    },
    {
      id: 'testing',
      label: 'Quality & Bias Testing',
      icon: FlaskConical,
      counter: snapshot?.liveCounters.failedModelTestsCount || undefined,
    },
    { id: 'policies', label: 'AI Policies & Documents', icon: FileText },
    {
      id: 'training',
      label: 'Staff Training Records',
      icon: GraduationCap,
      counter: snapshot?.liveCounters.completedTrainingCount,
    },
    { id: 'compliance', label: 'Compliance Progress Tracker', icon: ClipboardCheck },
  ];

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/30">
            <ShieldCheck className="w-5 h-5 text-sky-300" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
              DABERHA AI GOVERNANCE CENTER
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              إدارة المجالات الـ12 لحوكمة الذكاء الاصطناعي بضوابط تقنية وإدارية حقيقية مدعومة بقاعدة البيانات وسجل التدقيق التشفيري.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadSnapshot(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {/* Inline Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-300 hover:text-white text-[11px]"
          >
            إغلاق
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-300 hover:text-white text-[11px]"
          >
            إغلاق
          </button>
        </div>
      )}

      {loading && !snapshot ? (
        <div className="rounded-xl bg-[#0d1424] border border-white/10 py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>جارٍ تحميل مركز حوكمة الذكاء الاصطناعي...</span>
        </div>
      ) : !snapshot ? (
        <div className="rounded-xl bg-[#0d1424] border border-rose-500/30 p-8 text-center text-xs text-rose-200">
          تعذّر تحميل بيانات مركز الحوكمة. تحقق من صلاحيات المدير ثم أعد المحاولة.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] gap-5 items-start">
          {/* Navigation Rail (Horizontal scrollable on mobile, sticky sidebar on desktop) */}
          <nav
            aria-label="أقسام مركز حوكمة الذكاء الاصطناعي"
            className="rounded-xl bg-[#0d1424] border border-white/10 p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible lg:sticky lg:top-20"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs transition-colors whitespace-nowrap text-right shrink-0 lg:shrink lg:w-full ${
                    active
                      ? 'bg-sky-500/15 border border-sky-400/35 text-white font-semibold'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.counter !== undefined && (
                    <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-300">
                      {item.counter}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Active Section Content */}
          <div className="min-w-0">
            {section === 'dashboard' && (
              <GovernanceDashboardPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'providers' && (
              <GovernanceProvidersVendorsPanel
                mode="providers"
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'risks' && (
              <GovernanceRisksAndRolesPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'access' && (
              <GovernanceAccessControlPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'incidents' && (
              <GovernanceIncidentsPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'audit' && (
              <GovernanceAuditLogsPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'vendors' && (
              <GovernanceProvidersVendorsPanel
                mode="vendors"
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'testing' && (
              <GovernanceModelTestingPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'policies' && (
              <GovernancePoliciesPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'training' && (
              <GovernanceTrainingPanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
            {section === 'compliance' && (
              <GovernanceCompliancePanel
                snapshot={snapshot}
                apiFetch={apiFetch}
                onRefresh={() => loadSnapshot(true)}
                onNotify={handleNotify}
                onError={handleError}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
