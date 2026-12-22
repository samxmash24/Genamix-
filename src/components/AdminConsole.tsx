import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, Lock, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  AuditLogEntry,
  PaymentGatewayStatus,
  PaymentRecord,
  PlanConfig,
  PlanId,
  RefundRecord,
  SubscriptionRecord,
  SupportTicket,
} from '../lib/types';

interface AdminOverview {
  metrics: {
    totalActiveSessions: number;
    paidSubscriptions: number;
    mrrUsd: number;
    arrUsd: number;
    grossRevenueUsd: number;
    netRevenueUsd: number;
    totalRefundedUsd: number;
    pendingTransactions: number;
    refundCount: number;
    pendingRefunds: number;
    canceledSubscriptions: number;
    failedPayments: number;
    generationsCompleted: number;
    researchCompleted: number;
    apiErrors: number;
    totalApiRequests: number;
  };
  revenueByPlan: Record<string, number>;
  revenueByChannel: Record<string, number>;
  providers: {
    geminiConfigured: boolean;
    githubTokenConfigured: boolean;
    tavilyConfigured: boolean;
    tavilyStatus: 'unconfigured' | 'operational' | 'quota_limited' | 'error';
    tavilyNote?: string | null;
    rdapStatus: string;
    cache: { totalEntries: number; validEntries: number; ttlMinutes: number };
  };
  gateway: PaymentGatewayStatus;
  plans: PlanConfig[];
  subscriptions: SubscriptionRecord[];
  payments: PaymentRecord[];
  refunds: RefundRecord[];
  tickets: SupportTicket[];
  auditLogs: AuditLogEntry[];
}

export function AdminConsole() {
  const { getIdToken, user, setAuthModalOpen, refreshBilling, pushToast } = useApp();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draftPrices, setDraftPrices] = useState<Record<string, { price: string; discount: string; gens: string; res: string }>>({});
  const [ticketReply, setTicketReply] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getIdToken();
      if (!token) {
        setError('Sign in with an authorized administrator account to access server-verified admin operations.');
        setData(null);
        setLoading(false);
        return;
      }
      const resp = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as AdminOverview & { error?: string };
      if (!resp.ok) {
        setError(json.error || `Access denied (HTTP ${resp.status}).`);
        setData(null);
        return;
      }
      setData(json);
      const drafts: typeof draftPrices = {};
      for (const p of json.plans) {
        drafts[p.planId] = {
          price: String(p.monthlyPriceUsd),
          discount: String(p.annualDiscountPercent),
          gens: String(p.entitlements.generationsPerMonth),
          res: String(p.entitlements.researchChecksPerMonth),
        };
      }
      setDraftPrices(drafts);
    } catch {
      setError('Unable to reach admin endpoint.');
    } finally {
      setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSavePlan = async (planId: PlanId) => {
    const draft = draftPrices[planId];
    if (!draft) return;
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/plans/${planId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          monthlyPriceUsd: Number(draft.price),
          annualDiscountPercent: Number(draft.discount),
          generationsPerMonth: Number(draft.gens),
          researchChecksPerMonth: Number(draft.res),
        }),
      });
      const json = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        pushToast(json.error || 'Could not update plan.', 'error');
        return;
      }
      pushToast(`Updated ${planId} plan configuration & recorded audit log`, 'success');
      await Promise.all([loadOverview(), refreshBilling()]);
    } catch {
      pushToast('Network error saving plan configuration.', 'error');
    }
  };

  const handleProcessRefund = async (refundId: string, action: 'approve' | 'reject') => {
    setBusyId(refundId);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/refunds/${refundId}/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const json = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        pushToast(json.error || 'Refund action failed.', 'warning');
        return;
      }
      pushToast(action === 'approve' ? 'Refund processed via DPO refundToken' : 'Refund request rejected', 'success');
      await loadOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleChargeRecurring = async (subscriptionId: string) => {
    setBusyId(subscriptionId);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/subscriptions/${subscriptionId}/charge-recurring`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as { error?: string; outcome?: string };
      if (!resp.ok) {
        pushToast(json.error || 'Recurring charge could not execute.', 'warning');
        return;
      }
      pushToast(`Recurring charge result: ${json.outcome}`, 'success');
      await loadOverview();
    } finally {
      setBusyId(null);
    }
  };

  const handleReplyTicket = async (ticketId: string) => {
    const text = (ticketReply[ticketId] || '').trim();
    if (!text) return;
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/tickets/${ticketId}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: 'resolved', adminResponse: text }),
      });
      if (!resp.ok) {
        pushToast('Failed to send ticket reply.', 'error');
        return;
      }
      pushToast('Support ticket resolved & logged', 'success');
      setTicketReply((prev) => ({ ...prev, [ticketId]: '' }));
      await loadOverview();
    } catch {
      pushToast('Network error replying to ticket.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-8 space-y-4">
        <div className="flex items-center gap-2.5 text-amber-700 dark:text-amber-400">
          {user ? <ShieldAlert className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          <h1 className="text-lg font-bold">Server-Verified Administrator Area</h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {error || 'Administrator authorization could not be verified.'}
        </p>
        <p className="text-xs text-slate-500 font-mono">
          Security rule: Admin routes verify signed Firebase ID tokens with verified email against ADMIN_EMAILS on the server.
        </p>
        {!user ? (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-4 py-2 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg"
          >
            Sign In as Admin
          </button>
        ) : (
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-lg"
          >
            <RefreshCw className="w-4 h-4" />
            Retry Verification
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Admin Revenue Dashboard</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            DPO Pay by Network revenue metrics, refunds, recurring card controls, plan configuration, provider health, and audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Revenue KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        {[
          { label: 'Gross Revenue', value: `$${data.metrics.grossRevenueUsd.toFixed(2)}` },
          { label: 'Net Revenue', value: `$${data.metrics.netRevenueUsd.toFixed(2)}` },
          { label: 'Total Refunded', value: `$${data.metrics.totalRefundedUsd.toFixed(2)}` },
          { label: 'MRR (USD)', value: `$${data.metrics.mrrUsd.toFixed(2)}` },
          { label: 'Paid Subs', value: data.metrics.paidSubscriptions },
          { label: 'Pending Refunds', value: data.metrics.pendingRefunds },
        ].map((m) => (
          <div key={m.label} className="p-4">
            <p className="text-xs text-slate-500">{m.label}</p>
            <p className="text-lg font-bold font-mono tabular-nums mt-1">{m.value}</p>
          </div>
        ))}
      </div>

      {/* Revenue Breakdown by Plan & Channel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 space-y-3">
          <h2 className="text-base font-semibold">Revenue by Plan</h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {Object.entries(data.revenueByPlan).map(([plan, total]) => (
              <div key={plan} className="py-2.5 flex justify-between font-mono tabular-nums">
                <span className="capitalize font-sans font-medium">{plan}</span>
                <span>${total.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 space-y-3">
          <h2 className="text-base font-semibold">Revenue by DPO Channel</h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {Object.entries(data.revenueByChannel).map(([channel, total]) => (
              <div key={channel} className="py-2.5 flex justify-between font-mono tabular-nums">
                <span>{channel}</span>
                <span>${total.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Refund Requests Queue */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Refund Requests ({data.refunds.length})</h2>
        {data.refunds.length === 0 ? (
          <p className="text-xs text-slate-500">No refund requests recorded.</p>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">CompanyRef</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                {data.refunds.map((r) => (
                  <tr key={r.refundId}>
                    <td className="px-4 py-2.5">{r.companyRef}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.amount} {r.currency}</td>
                    <td className="px-4 py-2.5 font-sans">{r.reason}</td>
                    <td className="px-4 py-2.5">{r.status}</td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      {r.status === 'requested' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === r.refundId}
                            onClick={() => handleProcessRefund(r.refundId, 'approve')}
                            className="px-2.5 py-1 text-[11px] font-sans font-medium bg-[#1D4ED8] text-white rounded"
                          >
                            Process via DPO
                          </button>
                          <button
                            type="button"
                            disabled={busyId === r.refundId}
                            onClick={() => handleProcessRefund(r.refundId, 'reject')}
                            className="px-2.5 py-1 text-[11px] font-sans font-medium border border-slate-300 dark:border-slate-700 rounded"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Subscriptions Table */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Subscriptions ({data.subscriptions.length})</h2>
        {data.subscriptions.length === 0 ? (
          <p className="text-xs text-slate-500">No active paid subscriptions recorded yet.</p>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Subscription</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5">Channel</th>
                  <th className="px-4 py-2.5">Renewal Mode</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Card Recurring</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                {data.subscriptions.map((s) => (
                  <tr key={s.subscriptionId}>
                    <td className="px-4 py-2.5">{s.subscriptionId}</td>
                    <td className="px-4 py-2.5">{s.planId} ({s.billingCycle})</td>
                    <td className="px-4 py-2.5">{s.paymentChannel}</td>
                    <td className="px-4 py-2.5">{s.renewalMode}</td>
                    <td className="px-4 py-2.5">{s.status}</td>
                    <td className="px-4 py-2.5 text-right">
                      {s.renewalMode === 'card_recurring' && s.dpoSubscriptionToken ? (
                        <button
                          type="button"
                          disabled={busyId === s.subscriptionId}
                          onClick={() => handleChargeRecurring(s.subscriptionId)}
                          className="px-2.5 py-1 text-[11px] font-sans font-medium bg-[#1D4ED8] text-white rounded"
                        >
                          Charge Recurring
                        </button>
                      ) : (
                        <span className="text-slate-500">Manual / MoMo</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Plan & Quota Configuration */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Plan Pricing &amp; Quota Configuration</h2>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium">Monthly ($)</th>
                <th className="px-4 py-3 font-medium">Annual Disc (%)</th>
                <th className="px-4 py-3 font-medium">Gen Limit / mo</th>
                <th className="px-4 py-3 font-medium">Research Limit / mo</th>
                <th className="px-4 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.plans.map((p) => {
                const draft = draftPrices[p.planId] || {
                  price: String(p.monthlyPriceUsd),
                  discount: String(p.annualDiscountPercent),
                  gens: String(p.entitlements.generationsPerMonth),
                  res: String(p.entitlements.researchChecksPerMonth),
                };
                return (
                  <tr key={p.planId}>
                    <td className="px-4 py-3 font-semibold">{p.name}</td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min={0}
                        aria-label={`${p.name} monthly price`}
                        value={draft.price}
                        onChange={(e) =>
                          setDraftPrices((prev) => ({
                            ...prev,
                            [p.planId]: { ...draft, price: e.target.value },
                          }))
                        }
                        className="w-24 px-2 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min={0}
                        max={60}
                        aria-label={`${p.name} annual discount`}
                        value={draft.discount}
                        onChange={(e) =>
                          setDraftPrices((prev) => ({
                            ...prev,
                            [p.planId]: { ...draft, discount: e.target.value },
                          }))
                        }
                        className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min={1}
                        aria-label={`${p.name} generations limit`}
                        value={draft.gens}
                        onChange={(e) =>
                          setDraftPrices((prev) => ({
                            ...prev,
                            [p.planId]: { ...draft, gens: e.target.value },
                          }))
                        }
                        className="w-24 px-2 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min={1}
                        aria-label={`${p.name} research limit`}
                        value={draft.res}
                        onChange={(e) =>
                          setDraftPrices((prev) => ({
                            ...prev,
                            [p.planId]: { ...draft, res: e.target.value },
                          }))
                        }
                        className="w-24 px-2 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSavePlan(p.planId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-md"
                      >
                        <Save className="w-3 h-3" />
                        Save
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Provider Health, DPO Activation Checklist & Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 space-y-3">
          <h2 className="text-base font-semibold">Research &amp; DPO Merchant Status</h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            <div className="py-2.5 flex justify-between">
              <span>Gemini AI API</span>
              <span className="font-mono">{data.providers.geminiConfigured ? 'Configured' : 'Missing key'}</span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span>GitHub REST Token</span>
              <span className="font-mono">{data.providers.githubTokenConfigured ? 'Configured' : 'Anonymous (rate-limited)'}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span>Tavily Search API</span>
              <span className="font-mono">
                {data.providers.tavilyStatus === 'quota_limited'
                  ? 'Quota reached (fallback active)'
                  : data.providers.tavilyStatus === 'operational'
                  ? 'Operational'
                  : data.providers.tavilyStatus === 'error'
                  ? 'Unavailable (fallback active)'
                  : 'Not configured'}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span>RDAP Cache</span>
              <span className="font-mono tabular-nums">{data.providers.cache.validEntries} valid · {data.providers.cache.ttlMinutes}m TTL</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span>DPO Pay by Network ({data.gateway.environment})</span>
              <span className="font-mono">{data.gateway.configured ? 'Live keys set' : `Missing: ${data.gateway.missingEnvVars.join(', ')}`}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span>Channels</span>
              <span className="font-mono">
                Card · MoMo:{data.gateway.mtnMomoEnabled ? 'on' : 'off'} · Airtel:{data.gateway.airtelMoneyEnabled ? 'on' : 'off'} · Recur:{data.gateway.recurringEnabled ? 'on' : 'off'}
              </span>
            </div>
          </div>
          {!data.gateway.configured && (
            <ul className="list-disc pl-5 text-[11px] text-amber-700 dark:text-amber-400 space-y-1 pt-2">
              {data.gateway.setupChecklist.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 space-y-3">
          <h2 className="text-base font-semibold">Support Tickets ({data.tickets.length})</h2>
          {data.tickets.length === 0 ? (
            <p className="text-xs text-slate-500">No support tickets submitted in this session yet.</p>
          ) : (
            <div className="space-y-3 max-h-64 overflow-y-auto">
              {data.tickets.map((t) => (
                <div key={t.ticketId} className="border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs space-y-2">
                  <div className="flex justify-between font-medium">
                    <span>{t.subject}</span>
                    <span className="text-slate-500">{t.status}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{t.message}</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Write response..."
                      value={ticketReply[t.ticketId] || ''}
                      onChange={(e) => setTicketReply((prev) => ({ ...prev, [t.ticketId]: e.target.value }))}
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                    />
                    <button
                      type="button"
                      onClick={() => handleReplyTicket(t.ticketId)}
                      className="px-3 py-1.5 bg-[#1D4ED8] text-white rounded font-medium"
                    >
                      Resolve
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Audit Log */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Audit Trail</h2>
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">Actor</th>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-4 py-2.5 font-medium">Resource</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
              {data.auditLogs.map((log) => (
                <tr key={log.logId}>
                  <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">{new Date(log.timestamp).toLocaleString()}</td>
                  <td className="px-4 py-2.5">{log.actorEmail || log.actorId}</td>
                  <td className="px-4 py-2.5">{log.action}</td>
                  <td className="px-4 py-2.5">{log.resource}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
