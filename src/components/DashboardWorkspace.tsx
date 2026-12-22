import { useState } from 'react';
import {
  LayoutDashboard,
  Sparkles,
  Search,
  Scale,
  FolderKanban,
  CreditCard,
  LifeBuoy,
  UserCog,
  Shield,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Plus,
  Trash2,
  Bookmark,
  ArrowRight,
  Bell,
} from 'lucide-react';
import { useApp, type AppTab } from '../context/AppContext';
import { getPlanPrice } from '../lib/plans';
import { trackConversionEvent } from '../lib/analytics';
import {
  auth,
  sendPasswordResetEmail,
  updateProfile,
  deleteUser,
} from '../lib/firebase';
import type { BillingCycle, GeneratedNameCandidate } from '../lib/types';
import { ResearchPanel } from './ResearchPanel';
import { AdminConsole } from './AdminConsole';

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'generator', label: 'Name Generator', icon: Sparkles },
  { id: 'research', label: 'Availability Research', icon: Search },
  { id: 'compare', label: 'Compare Names', icon: Scale },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'billing', label: 'Billing & Plans', icon: CreditCard },
  { id: 'support', label: 'Support', icon: LifeBuoy },
  { id: 'account', label: 'Account', icon: UserCog },
  { id: 'admin', label: 'Admin', icon: Shield },
];

export function DashboardWorkspace() {
  const {
    theme,
    toggleTheme,
    view,
    setView,
    activeTab,
    setActiveTab,
    user,
    isAdmin,
    getIdToken,
    logout,
    setAuthModalOpen,
    plans,
    currentPlan,
    subscription,
    usage,
    payments,
    refunds,
    gateway,
    refreshBilling,
    setUsageDirect,
    localData,
    activeProjectId,
    setActiveProjectId,
    setActiveResearchCandidate,
    createWorkspace,
    createProject,
    renameProject,
    deleteProject,
    saveGeneratedName,
    deleteSavedName,
    toggleCompareName,
    markNotificationRead,
    openUpgradeModal,
    pushToast,
  } = useApp();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Generator state
  const [businessType, setBusinessType] = useState('SaaS Platform');
  const [industry, setIndustry] = useState(localData.preferredIndustry || 'SaaS & Software');
  const [audience, setAudience] = useState('Global founders and product teams');
  const [style, setStyle] = useState('Modern & Invented');
  const [keywords, setKeywords] = useState('');
  const [desiredLength, setDesiredLength] = useState<'short' | 'medium' | 'flexible'>('short');
  const [language, setLanguage] = useState('English');
  const [personality, setPersonality] = useState('Clear, confident, intelligent');
  const [count, setCount] = useState(8);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [generatedResults, setGeneratedResults] = useState<GeneratedNameCandidate[]>([]);

  // Projects state
  const [newWsName, setNewWsName] = useState('');
  const [newPrjName, setNewPrjName] = useState('');
  const [newPrjIndustry, setNewPrjIndustry] = useState('SaaS & Software');
  const [prjSearch, setPrjSearch] = useState('');
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  // Billing state
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [canceling, setCanceling] = useState(false);
  const [momoPhone, setMomoPhone] = useState('');
  const [momoChannel, setMomoChannel] = useState<'mtn_momo' | 'airtel_money'>('mtn_momo');
  const [momoBusy, setMomoBusy] = useState(false);
  const [refundTargetId, setRefundTargetId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  // Support state
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketEmail, setTicketEmail] = useState(user?.email || '');
  const [ticketBusy, setTicketBusy] = useState(false);

  // Account state
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const currentTab: AppTab = view === 'admin' ? 'admin' : activeTab;

  const activeProject = localData.projects.find((p) => p.projectId === activeProjectId) || localData.projects[0];

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError('');
    setGenerating(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/ai/generate-names', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          businessType,
          industry,
          audience,
          style,
          keywords,
          desiredLength,
          language,
          personality,
          count,
          projectId: activeProject?.projectId || 'prj_launch',
        }),
      });
      const data = (await resp.json()) as {
        candidates?: GeneratedNameCandidate[];
        usage?: Parameters<typeof setUsageDirect>[0];
        error?: string;
        quotaExceeded?: boolean;
        recommendedPlan?: 'starter' | 'pro' | 'business';
      };
      if (!resp.ok) {
        if (data.quotaExceeded) {
          openUpgradeModal(data.recommendedPlan || 'starter', data.error);
        }
        setGenError(data.error || 'Generation failed.');
        return;
      }
      setGeneratedResults(data.candidates || []);
      if (data.usage) setUsageDirect(data.usage);
      trackConversionEvent('first_generation', { count: (data.candidates || []).length });
      pushToast(`Generated ${(data.candidates || []).length} brand name candidates`, 'success');
    } catch {
      setGenError('Unable to reach the generation service. Your quota was not consumed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleInvestigate = (candidateName: string) => {
    setActiveResearchCandidate(candidateName);
    setView('app');
    setActiveTab('research');
  };

  const handleCancelSubscription = async () => {
    setCanceling(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/billing/cancel', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        pushToast('No active subscription available to cancel.', 'info');
        return;
      }
      trackConversionEvent('subscription_canceled', { planId: currentPlan.planId });
      pushToast('Subscription set to cancel at end of current billing period.', 'success');
      await refreshBilling();
    } finally {
      setCanceling(false);
    }
  };

  const handleRenewMomo = async (e: React.FormEvent) => {
    e.preventDefault();
    setMomoBusy(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/billing/renew-momo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          paymentChannel: momoChannel,
          customerEmail: user?.email || 'billing@genamix.app',
          customerPhone: momoPhone.trim(),
        }),
      });
      const data = (await resp.json()) as { checkoutUrl?: string; error?: string };
      if (!resp.ok) {
        pushToast(data.error || 'Could not create Mobile Money renewal link.', 'warning');
        return;
      }
      if (data.checkoutUrl) {
        pushToast('Redirecting to DPO for customer-approved renewal...', 'success');
        window.location.assign(data.checkoutUrl);
      }
    } finally {
      setMomoBusy(false);
    }
  };

  const handleRequestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTargetId) return;
    setRefundBusy(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/billing/refunds/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          paymentId: refundTargetId,
          reason: refundReason.trim(),
        }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        pushToast(data.error || 'Refund request could not be submitted.', 'error');
        return;
      }
      pushToast('Refund request submitted for admin review via DPO.', 'success');
      setRefundTargetId(null);
      setRefundReason('');
      await refreshBilling();
    } finally {
      setRefundBusy(false);
    }
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketBusy(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          subject: ticketSubject,
          message: ticketMessage,
          email: ticketEmail || user?.email || 'founder@example.com',
          priority: 'normal',
        }),
      });
      if (!resp.ok) {
        const d = (await resp.json()) as { error?: string };
        pushToast(d.error || 'Could not submit ticket.', 'error');
        return;
      }
      setTicketSubject('');
      setTicketMessage('');
      pushToast('Support ticket submitted to the admin queue.', 'success');
    } finally {
      setTicketBusy(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!auth.currentUser || !displayName.trim()) return;
    try {
      await updateProfile(auth.currentUser, { displayName: displayName.trim() });
      pushToast('Profile name updated.', 'success');
    } catch {
      pushToast('Could not update profile.', 'error');
    }
  };

  const handleResetPassword = async () => {
    if (!user?.email) return;
    try {
      await sendPasswordResetEmail(auth, user.email);
      pushToast('Password reset email sent.', 'success');
    } catch {
      pushToast('Could not send reset email.', 'error');
    }
  };

  const handleDeleteAccount = async () => {
    if (!auth.currentUser) return;
    try {
      await deleteUser(auth.currentUser);
      setConfirmDelete(false);
      pushToast('Account deleted.', 'info');
      setView('landing');
    } catch {
      pushToast('Recent login required before deleting account. Sign out and sign back in first.', 'warning');
    }
  };

  const renderSidebar = () => (
    <div className="flex flex-col h-full bg-white dark:bg-[#0C1222] border-r border-slate-200 dark:border-slate-800">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setView('landing')}
          className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white"
        >
          Genamix
        </button>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
        {NAV_ITEMS.filter((item) => item.id !== 'admin' || isAdmin || view === 'admin').map((item) => {
          const Icon = item.icon;
          const active = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setView(item.id === 'admin' ? 'admin' : 'app');
                setActiveTab(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors text-left ${
                active
                  ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Plan Usage Footer */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="text-xs space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span>{currentPlan.name} Plan</span>
          </div>
          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Generations</span>
              <span className="font-mono tabular-nums">
                {usage.generationsUsed}/{currentPlan.entitlements.generationsPerMonth}
              </span>
            </div>
            <div className="h-1 mt-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#1D4ED8]"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (usage.generationsUsed / Math.max(1, currentPlan.entitlements.generationsPerMonth)) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Research</span>
              <span className="font-mono tabular-nums">
                {usage.researchChecksUsed}/{currentPlan.entitlements.researchChecksPerMonth}
              </span>
            </div>
            <div className="h-1 mt-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#6D28D9]"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (usage.researchChecksUsed / Math.max(1, currentPlan.entitlements.researchChecksPerMonth)) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openUpgradeModal(currentPlan.planId === 'free' ? 'starter' : 'pro')}
          className="w-full py-2 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white transition-colors"
        >
          {currentPlan.planId === 'business' ? 'Manage Billing' : 'Upgrade Plan'}
        </button>
      </div>
    </div>
  );

  // Build comparison entries
  const comparedEntries = localData.comparisonList.map((name) => {
    const rpt = localData.reports.find((r) => r.candidateName.toLowerCase() === name.toLowerCase());
    const availDom = rpt ? rpt.domainResults.filter((d) => d.status === 'available').length : 0;
    const totalDom = rpt ? Math.max(1, rpt.domainResults.length) : 1;
    const availSoc = rpt ? rpt.socialResults.filter((s) => s.status === 'available').length : 0;
    const totalSoc = rpt ? Math.max(1, rpt.socialResults.length) : 1;
    const cleanLen = name.replace(/[^a-zA-Z]/g, '').length;
    const syllables = Math.max(1, (name.toLowerCase().match(/[aeiouy]+/g) || []).length);
    return {
      name,
      hasReport: Boolean(rpt),
      domainRatio: rpt ? `${availDom}/${totalDom} RDAP avail` : 'Not researched',
      socialRatio: rpt ? `${availSoc}/${totalSoc} live avail` : 'Not researched',
      trademark: rpt ? rpt.trademarkResults.map((t) => `${t.registry}:${t.status === 'unverified' ? 'Review' : t.status}`).join(', ') : 'Pending',
      similarCount: rpt ? rpt.similarNames.length : 0,
      coverage: rpt ? `${rpt.coveragePercentage}%` : '0%',
      riskCategory: rpt ? rpt.riskCategory : 'Insufficient data',
      // Subjective heuristic estimates clearly labeled as non-factual
      brandabilityEst: Math.max(55, Math.min(94, 96 - Math.abs(cleanLen - 6) * 6)),
      pronunciationEst: Math.max(60, Math.min(95, 98 - Math.max(0, syllables - 2) * 10)),
      memorabilityEst: Math.max(58, Math.min(93, 92 - Math.max(0, cleanLen - 7) * 5)),
    };
  });

  const filteredProjects = localData.projects.filter((p) =>
    p.projectName.toLowerCase().includes(prjSearch.trim().toLowerCase()) ||
    p.industry.toLowerCase().includes(prjSearch.trim().toLowerCase())
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
        {renderSidebar()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full shadow-2xl">{renderSidebar()}</div>
          <div
            className="flex-1 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 md:px-8 border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC]/95 dark:bg-[#070B14]/95 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open workspace navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium truncate">
              <span className="text-slate-500 dark:text-slate-400">
                {activeProject?.projectName || 'Workspace'}
              </span>
              <span className="mx-2 text-slate-400">/</span>
              <span className="font-semibold capitalize">{currentTab}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {user ? (
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white whitespace-nowrap"
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 md:p-8 max-w-6xl w-full mx-auto">
          {/* OVERVIEW */}
          {currentTab === 'overview' && (
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
                    Welcome{user?.displayName ? `, ${user.displayName.split(' ')[0]}` : ' to Genamix'}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    {user
                      ? `Signed in on ${currentPlan.name} plan · Billing period ${usage.billingPeriod}`
                      : `Guest exploration mode · ${currentPlan.name} plan limits enforced server-side`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('generator')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg whitespace-nowrap"
                  >
                    Generate Names
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('research')}
                    className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Research a Name
                  </button>
                </div>
              </div>

              {/* Usage Overview Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {[
                  { label: 'AI Generations', used: usage.generationsUsed, limit: currentPlan.entitlements.generationsPerMonth },
                  { label: 'Research Reports', used: usage.researchChecksUsed, limit: currentPlan.entitlements.researchChecksPerMonth },
                  { label: 'Exports', used: usage.exportsUsed, limit: currentPlan.entitlements.exportsPerMonth },
                  { label: 'Saved Projects', used: localData.projects.length, limit: currentPlan.entitlements.maxProjects },
                ].map((m) => (
                  <div key={m.label} className="p-5">
                    <p className="text-xs text-slate-500">{m.label}</p>
                    <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                      {m.used}
                      <span className="text-sm font-normal text-slate-400">/{m.limit}</span>
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">Recent Research Reports</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('research')}
                      className="text-xs text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                    >
                      Run new check
                    </button>
                  </div>
                  {localData.reports.length === 0 ? (
                    <p className="text-sm text-slate-500 py-4">
                      No research reports saved yet. Investigate a candidate name to view domains, social handles, and trademark evidence.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {localData.reports.slice(0, 5).map((r) => (
                        <div key={r.reportId} className="py-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold">{r.candidateName}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              {r.riskCategory} · {r.coveragePercentage}% coverage
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleInvestigate(r.candidateName)}
                            className="text-xs text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                          >
                            Open
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-4">
                  <h2 className="text-base font-semibold flex items-center gap-2">
                    <Bell className="w-4 h-4 text-slate-400" />
                    Notifications
                  </h2>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {localData.notifications.slice(0, 4).map((n) => (
                      <div key={n.notificationId} className="py-3 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className={`font-semibold ${n.read ? 'text-slate-500' : ''}`}>{n.title}</span>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(n.notificationId)}
                              className="text-[#1D4ED8] dark:text-[#60A5FA] hover:underline shrink-0"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                        <p className="text-slate-500 dark:text-slate-400">{n.message}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* AI NAME GENERATOR */}
          {currentTab === 'generator' && (
            <div className="space-y-8">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">AI Name Generator</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Generate tailored brand names powered by server-side Gemini AI. Generated names are creative suggestions—always run Availability Research next.
                </p>
              </div>

              <form
                onSubmit={handleGenerate}
                className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="gen-type" className="block text-xs font-medium mb-1">Business type</label>
                    <input
                      id="gen-type"
                      type="text"
                      required
                      value={businessType}
                      onChange={(e) => setBusinessType(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-industry" className="block text-xs font-medium mb-1">Industry</label>
                    <input
                      id="gen-industry"
                      type="text"
                      required
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-style" className="block text-xs font-medium mb-1">Naming style</label>
                    <select
                      id="gen-style"
                      value={style}
                      onChange={(e) => setStyle(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    >
                      <option>Modern &amp; Invented</option>
                      <option>Descriptive &amp; Clear</option>
                      <option>Compound / Mashup</option>
                      <option>Abstract / Evocative</option>
                      <option>Heritage / Editorial</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="gen-keywords" className="block text-xs font-medium mb-1">Keywords / themes</label>
                    <input
                      id="gen-keywords"
                      type="text"
                      value={keywords}
                      onChange={(e) => setKeywords(e.target.value)}
                      placeholder="clarity, craft, speed, global"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-audience" className="block text-xs font-medium mb-1">Target audience</label>
                    <input
                      id="gen-audience"
                      type="text"
                      value={audience}
                      onChange={(e) => setAudience(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-personality" className="block text-xs font-medium mb-1">Brand personality</label>
                    <input
                      id="gen-personality"
                      type="text"
                      value={personality}
                      onChange={(e) => setPersonality(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="gen-length" className="block text-xs font-medium mb-1">Desired length</label>
                    <select
                      id="gen-length"
                      value={desiredLength}
                      onChange={(e) => setDesiredLength(e.target.value as 'short' | 'medium' | 'flexible')}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    >
                      <option value="short">Short (4–7 chars)</option>
                      <option value="medium">Medium (8–11 chars)</option>
                      <option value="flexible">Flexible</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="gen-lang" className="block text-xs font-medium mb-1">Language / roots</label>
                    <input
                      id="gen-lang"
                      type="text"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-count" className="block text-xs font-medium mb-1">Candidates ({count})</label>
                    <select
                      id="gen-count"
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    >
                      <option value={5}>5 names</option>
                      <option value={8}>8 names</option>
                      <option value={12}>12 names</option>
                    </select>
                  </div>
                </div>

                {genError && <p className="text-sm text-rose-600 dark:text-rose-400">{genError}</p>}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Quota: {usage.generationsUsed}/{currentPlan.entitlements.generationsPerMonth} used this month
                  </span>
                  <button
                    type="submit"
                    disabled={generating}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    {generating ? 'Generating with Gemini...' : 'Generate Name Candidates'}
                  </button>
                </div>
              </form>

              {generatedResults.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {generatedResults.map((cand) => (
                    <div
                      key={cand.nameId}
                      className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-lg font-bold tracking-tight">{cand.name}</h3>
                          <span className="text-xs font-mono text-slate-500">{cand.pronunciation}</span>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300 mt-2">{cand.explanation}</p>
                        <p className="text-xs text-slate-500 mt-2">
                          Meaning: {cand.meaning} · Positioning: {cand.positioning}
                        </p>
                        <p className="text-xs text-amber-700 dark:text-amber-400 mt-2">
                          Similarity note: {cand.similarNotes}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => handleInvestigate(cand.name)}
                          className="flex-1 px-3 py-2 text-xs font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg"
                        >
                          Research Availability
                        </button>
                        <button
                          type="button"
                          onClick={() => saveGeneratedName(cand)}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCompareName(cand.name)}
                          className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Compare
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* AVAILABILITY RESEARCH */}
          {currentTab === 'research' && <ResearchPanel />}

          {/* COMPARE NAMES */}
          {currentTab === 'compare' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Compare Candidates</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Compare factual availability coverage alongside subjective creative estimates. Brandability, pronunciation, and memorability scores are heuristic estimates, not objective facts.
                </p>
              </div>

              {comparedEntries.length === 0 ? (
                <div className="border border-dashed border-slate-300 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    No candidate names added to comparison yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('research')}
                    className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-lg"
                  >
                    Research &amp; Add Candidates
                  </button>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <tr>
                        <th className="px-4 py-3 font-medium">Candidate</th>
                        <th className="px-4 py-3 font-medium">Domains (Factual)</th>
                        <th className="px-4 py-3 font-medium">Social (Live)</th>
                        <th className="px-4 py-3 font-medium">Similar Hits</th>
                        <th className="px-4 py-3 font-medium">Coverage</th>
                        <th className="px-4 py-3 font-medium">Risk Summary</th>
                        <th className="px-4 py-3 font-medium text-right">Brandability (Est.)</th>
                        <th className="px-4 py-3 font-medium text-right">Pronounce (Est.)</th>
                        <th className="px-4 py-3 font-medium text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {comparedEntries.map((row) => (
                        <tr key={row.name}>
                          <td className="px-4 py-3 font-semibold">{row.name}</td>
                          <td className="px-4 py-3 text-xs font-mono">{row.domainRatio}</td>
                          <td className="px-4 py-3 text-xs font-mono">{row.socialRatio}</td>
                          <td className="px-4 py-3 text-xs font-mono tabular-nums">{row.similarCount}</td>
                          <td className="px-4 py-3 text-xs font-mono tabular-nums">{row.coverage}</td>
                          <td className="px-4 py-3 text-xs font-medium">{row.riskCategory}</td>
                          <td className="px-4 py-3 text-xs font-mono tabular-nums text-right">{row.brandabilityEst}</td>
                          <td className="px-4 py-3 text-xs font-mono tabular-nums text-right">{row.pronunciationEst}</td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              aria-label={`Remove ${row.name} from comparison`}
                              onClick={() => toggleCompareName(row.name)}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="w-4 h-4 inline" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* PROJECTS & WORKSPACES */}
          {currentTab === 'projects' && (
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight">Workspaces &amp; Projects</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Organize naming campaigns, shortlists, and historical research reports. Limits enforced by plan tier.
                  </p>
                </div>
                <input
                  type="search"
                  placeholder="Search projects..."
                  value={prjSearch}
                  onChange={(e) => setPrjSearch(e.target.value)}
                  className="px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0C1222]"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newWsName.trim()) return;
                    createWorkspace(newWsName, newPrjIndustry, '');
                    setNewWsName('');
                  }}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 flex gap-2"
                >
                  <input
                    type="text"
                    placeholder="New workspace name..."
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-lg whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Workspace
                  </button>
                </form>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newPrjName.trim()) return;
                    createProject(localData.workspaces[0]?.workspaceId || 'ws_default', newPrjName, newPrjIndustry, '');
                    setNewPrjName('');
                  }}
                  className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 flex gap-2"
                >
                  <input
                    type="text"
                    placeholder="New project name..."
                    value={newPrjName}
                    onChange={(e) => setNewPrjName(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                  />
                  <input
                    type="text"
                    aria-label="Project industry"
                    placeholder="Industry"
                    value={newPrjIndustry}
                    onChange={(e) => setNewPrjIndustry(e.target.value)}
                    className="w-28 px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-lg whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Project
                  </button>
                </form>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {filteredProjects.map((p) => (
                  <div key={p.projectId} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      {renameId === p.projectId ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            className="px-2.5 py-1 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              renameProject(p.projectId, renameText);
                              setRenameId(null);
                            }}
                            className="text-xs font-semibold text-[#1D4ED8]"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveProjectId(p.projectId)}
                          className="text-left"
                        >
                          <p className="text-sm font-semibold">{p.projectName}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {p.industry} · {localData.savedNames.filter((n) => n.projectId === p.projectId).length} saved names · {localData.reports.filter((r) => r.projectId === p.projectId).length} reports
                          </p>
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setRenameId(p.projectId);
                          setRenameText(p.projectName);
                        }}
                        className="text-slate-600 dark:text-slate-300 hover:underline"
                      >
                        Rename
                      </button>
                      {localData.projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteProject(p.projectId)}
                          className="text-rose-600 dark:text-rose-400 hover:underline"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {localData.savedNames.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold">Saved Candidates ({localData.savedNames.length})</h2>
                  <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                    {localData.savedNames.map((n) => (
                      <div key={n.nameId} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">{n.name}</p>
                          <p className="text-xs text-slate-500">{n.namingStyle} · {n.industry}</p>
                        </div>
                        <div className="flex items-center gap-3 text-xs">
                          <button type="button" onClick={() => handleInvestigate(n.name)} className="text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
                            Research
                          </button>
                          <button type="button" onClick={() => deleteSavedName(n.nameId)} className="text-rose-600 dark:text-rose-400 hover:underline">
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* BILLING & PLANS */}
          {currentTab === 'billing' && (
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight">Billing &amp; Subscription</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Current plan: <strong className="text-slate-900 dark:text-white">{currentPlan.name}</strong> · Status: {subscription?.status || 'active'}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-[#0C1222] rounded-lg border border-slate-300/70 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                      billingCycle === 'monthly' ? 'bg-white dark:bg-slate-800' : 'text-slate-500'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('annual')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                      billingCycle === 'annual' ? 'bg-white dark:bg-slate-800' : 'text-slate-500'
                    }`}
                  >
                    Annual
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {plans.map((p) => {
                  const pr = getPlanPrice(p, billingCycle);
                  const isCurrent = p.planId === currentPlan.planId;
                  return (
                    <div
                      key={p.planId}
                      className={`border rounded-xl p-5 flex flex-col ${
                        isCurrent
                          ? 'border-[#1D4ED8] bg-white dark:bg-[#0F172A]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222]'
                      }`}
                    >
                      <h3 className="text-sm font-bold">{p.name}</h3>
                      <p className="text-2xl font-bold font-mono tabular-nums mt-2">
                        ${Number.isInteger(pr.monthlyEquivalentUsd) ? pr.monthlyEquivalentUsd : pr.monthlyEquivalentUsd.toFixed(2)}
                        <span className="text-xs font-normal text-slate-500">/mo</span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1 mb-4 font-mono tabular-nums">
                        {p.entitlements.generationsPerMonth} gens · {p.entitlements.researchChecksPerMonth} research
                      </p>
                      <button
                        type="button"
                        disabled={isCurrent}
                        onClick={() => openUpgradeModal(p.planId, `Upgrade to Genamix ${p.name} (${billingCycle}).`)}
                        className="mt-auto w-full py-2 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800"
                      >
                        {isCurrent ? 'Current Plan' : `Select ${p.name}`}
                      </button>
                    </div>
                  );
                })}
              </div>

              {subscription && (
                <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="text-xs space-y-1">
                      <p className="font-semibold text-sm">
                        Active subscription · DPO Pay by Network ({subscription.planId})
                      </p>
                      <p className="text-slate-500 font-mono tabular-nums">
                        Status: {subscription.status} · Channel: {subscription.paymentChannel} · Renewal: {subscription.renewalMode}
                      </p>
                      <p className="text-slate-500 font-mono tabular-nums">
                        Period ends: {subscription.currentPeriodEnd.slice(0, 10)} · Cancel at period end: {subscription.cancelAtPeriodEnd ? 'Yes' : 'No'}
                      </p>
                    </div>
                    {!subscription.cancelAtPeriodEnd && (
                      <button
                        type="button"
                        disabled={canceling}
                        onClick={handleCancelSubscription}
                        className="px-4 py-2 text-xs font-medium border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 rounded-lg self-start whitespace-nowrap"
                      >
                        Cancel Renewal
                      </button>
                    )}
                  </div>

                  {(subscription.renewalMode === 'customer_approved_momo' || subscription.status === 'renewal_required') && (
                    <form onSubmit={handleRenewMomo} className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
                      <select
                        aria-label="Mobile Money channel"
                        value={momoChannel}
                        onChange={(e) => setMomoChannel(e.target.value as 'mtn_momo' | 'airtel_money')}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                      >
                        <option value="mtn_momo">MTN MoMo</option>
                        <option value="airtel_money">Airtel Money</option>
                      </select>
                      <input
                        type="tel"
                        required
                        value={momoPhone}
                        onChange={(e) => setMomoPhone(e.target.value)}
                        placeholder="+250 78X XXX XXX"
                        className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                      />
                      <button
                        type="submit"
                        disabled={momoBusy}
                        className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg whitespace-nowrap"
                      >
                        {momoBusy ? 'Generating link...' : 'Renew via Mobile Money'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* DPO Pay by Network Readiness Card */}
              <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">DPO Pay by Network (Sole Production Provider)</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Hosted checkout keeps cardholder data off Genamix servers; entitlements activate only after server-side verifyToken confirmation.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300 shrink-0">
                    {gateway?.configured ? `Live (${gateway.environment})` : 'Awaiting credentials'}
                  </span>
                </div>
                {gateway && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs border-y border-slate-200 dark:border-slate-800 py-3">
                    <div>
                      <span className="text-slate-500 block">Card Recurring</span>
                      <span className="font-mono font-semibold">{gateway.recurringEnabled ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">MTN MoMo</span>
                      <span className="font-mono font-semibold">{gateway.mtnMomoEnabled ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Airtel Money</span>
                      <span className="font-mono font-semibold">{gateway.airtelMoneyEnabled ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Callback Secret</span>
                      <span className="font-mono font-semibold">{gateway.callbackSecretConfigured ? 'Set' : 'Optional / unset'}</span>
                    </div>
                  </div>
                )}
                {gateway && !gateway.configured && (
                  <div className="space-y-2 text-xs">
                    <p className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
                      Missing required secrets: {gateway.missingEnvVars.join(', ')}
                    </p>
                    <ul className="list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-400">
                      {gateway.setupChecklist.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* Payment History */}
              <section className="space-y-3">
                <h2 className="text-base font-semibold">Payment History</h2>
                {payments.length === 0 ? (
                  <p className="text-xs text-slate-500">No DPO payment transactions recorded yet.</p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">CompanyRef</th>
                          <th className="px-4 py-2.5">Channel</th>
                          <th className="px-4 py-2.5">Plan</th>
                          <th className="px-4 py-2.5 text-right">Amount</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Refund</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                        {payments.map((pay) => (
                          <tr key={pay.paymentId}>
                            <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">{pay.createdAt.slice(0, 10)}</td>
                            <td className="px-4 py-2.5">{pay.companyRef}</td>
                            <td className="px-4 py-2.5">{pay.paymentChannel}</td>
                            <td className="px-4 py-2.5">{pay.planId} ({pay.billingCycle})</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{pay.amount} {pay.currency}</td>
                            <td className="px-4 py-2.5">{pay.status}</td>
                            <td className="px-4 py-2.5 text-right">
                              {pay.status === 'succeeded' && pay.refundStatus === 'none' ? (
                                <button
                                  type="button"
                                  onClick={() => setRefundTargetId(pay.paymentId)}
                                  className="text-[11px] font-sans font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                                >
                                  Request
                                </button>
                              ) : (
                                <span className="text-slate-500">{pay.refundStatus}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {refundTargetId && (
                  <form onSubmit={handleRequestRefund} className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold">Request Refund ({refundTargetId})</p>
                      <button
                        type="button"
                        onClick={() => setRefundTargetId(null)}
                        className="text-xs text-slate-500 hover:underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      minLength={5}
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder="Explain reason for refund request..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                    <button
                      type="submit"
                      disabled={refundBusy}
                      className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-lg"
                    >
                      {refundBusy ? 'Submitting...' : 'Submit Refund Request'}
                    </button>
                  </form>
                )}
              </section>

              {/* Refund Requests */}
              {refunds.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold">Refund Tracking</h2>
                  <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">CompanyRef</th>
                          <th className="px-4 py-2.5 text-right">Amount</th>
                          <th className="px-4 py-2.5">Reason</th>
                          <th className="px-4 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                        {refunds.map((r) => (
                          <tr key={r.refundId}>
                            <td className="px-4 py-2.5 tabular-nums">{r.createdAt.slice(0, 10)}</td>
                            <td className="px-4 py-2.5">{r.companyRef}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{r.amount} {r.currency}</td>
                            <td className="px-4 py-2.5 font-sans">{r.reason}</td>
                            <td className="px-4 py-2.5">{r.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* SUPPORT */}
          {currentTab === 'support' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Support</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Submit a ticket directly to the Genamix admin queue.
                </p>
              </div>
              <form
                onSubmit={handleSupportSubmit}
                className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-4"
              >
                <div>
                  <label htmlFor="dash-tkt-email" className="block text-xs font-medium mb-1">Email</label>
                  <input
                    id="dash-tkt-email"
                    type="email"
                    required
                    value={ticketEmail}
                    onChange={(e) => setTicketEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                  />
                </div>
                <div>
                  <label htmlFor="dash-tkt-subj" className="block text-xs font-medium mb-1">Subject</label>
                  <input
                    id="dash-tkt-subj"
                    type="text"
                    required
                    minLength={3}
                    value={ticketSubject}
                    onChange={(e) => setTicketSubject(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                  />
                </div>
                <div>
                  <label htmlFor="dash-tkt-msg" className="block text-xs font-medium mb-1">Message</label>
                  <textarea
                    id="dash-tkt-msg"
                    rows={5}
                    required
                    minLength={10}
                    value={ticketMessage}
                    onChange={(e) => setTicketMessage(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={ticketBusy}
                  className="px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg disabled:opacity-60"
                >
                  {ticketBusy ? 'Submitting...' : 'Submit Support Ticket'}
                </button>
              </form>
            </div>
          )}

          {/* ACCOUNT */}
          {currentTab === 'account' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Account Settings</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Manage your profile, theme preference, security, and account deletion.
                </p>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-5">
                {!user ? (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      You are currently exploring as a guest. Sign in to enable cloud profiles, email verification, and password management.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="px-4 py-2 text-sm font-semibold bg-[#1D4ED8] text-white rounded-lg"
                    >
                      Sign In or Create Account
                    </button>
                  </div>
                ) : (
                  <>
                    <div>
                      <label htmlFor="acc-name" className="block text-xs font-medium mb-1">Display name</label>
                      <div className="flex gap-2">
                        <input
                          id="acc-name"
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveProfile}
                          className="px-4 py-2 text-xs font-semibold bg-[#1D4ED8] text-white rounded-lg"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      Email: {user.email} · Verified: {user.emailVerified ? 'Yes' : 'No'}
                    </div>
                    <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={handleResetPassword}
                        className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        Send Password Reset Email
                      </button>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="px-4 py-2 text-xs font-medium border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 rounded-lg"
                        >
                          Delete Account
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-rose-600">Confirm permanent deletion?</span>
                          <button
                            type="button"
                            onClick={handleDeleteAccount}
                            className="px-3 py-1.5 text-xs font-semibold bg-rose-600 text-white rounded-lg"
                          >
                            Yes, Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="text-xs text-slate-500"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ADMIN */}
          {currentTab === 'admin' && <AdminConsole />}
        </main>
      </div>
    </div>
  );
}
