import { useEffect, useState } from 'react';
import { X, AlertCircle, ShieldCheck, CreditCard, Smartphone } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getPlanPrice } from '../lib/plans';
import { trackConversionEvent } from '../lib/analytics';
import type { BillingCycle, PaymentChannel, PlanId } from '../lib/types';

export function UpgradeModal() {
  const {
    upgradeModalPlan,
    upgradeModalReason,
    closeUpgradeModal,
    plans,
    gateway,
    user,
    getIdToken,
    pushToast,
  } = useApp();

  const [selectedPlan, setSelectedPlan] = useState<PlanId>(upgradeModalPlan || 'starter');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel>('hosted_choice');
  const [email, setEmail] = useState(user?.email || '');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    error: string;
    missingEnvVars?: string[];
    setupChecklist?: string[];
  } | null>(null);

  useEffect(() => {
    if (upgradeModalPlan) {
      setSelectedPlan(upgradeModalPlan === 'free' ? 'starter' : upgradeModalPlan);
      setFeedback(null);
    }
  }, [upgradeModalPlan]);

  if (!upgradeModalPlan) return null;

  const activePlanId: PlanId =
    selectedPlan === 'free' ? upgradeModalPlan : selectedPlan;
  const plan = plans.find((p) => p.planId === activePlanId) || plans[1];
  const price = getPlanPrice(plan, billingCycle);
  const isMomo = paymentChannel === 'mtn_momo' || paymentChannel === 'airtel_money';

  const channels: Array<{
    id: PaymentChannel;
    label: string;
    detail: string;
    enabled: boolean;
    icon: typeof CreditCard;
  }> = [
    {
      id: 'hosted_choice',
      label: 'All DPO Methods',
      detail: 'Select on hosted page',
      enabled: true,
      icon: CreditCard,
    },
    {
      id: 'card',
      label: 'Visa / Mastercard',
      detail: gateway?.recurringEnabled ? 'Recurring eligible' : 'One-time / manual renewal',
      enabled: true,
      icon: CreditCard,
    },
    {
      id: 'mtn_momo',
      label: 'MTN MoMo',
      detail: gateway?.mtnMomoEnabled ? 'Customer-approved renewal' : 'Awaiting activation',
      enabled: Boolean(gateway?.mtnMomoEnabled),
      icon: Smartphone,
    },
    {
      id: 'airtel_money',
      label: 'Airtel Money',
      detail: gateway?.airtelMoneyEnabled ? 'Customer-approved renewal' : 'Awaiting activation',
      enabled: Boolean(gateway?.airtelMoneyEnabled),
      icon: Smartphone,
    },
  ];

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    trackConversionEvent('checkout_initiated', {
      planId: plan.planId,
      billingCycle,
      provider: 'dpo',
      channel: paymentChannel,
    });

    const parts = customerName.trim().split(/\s+/).filter(Boolean);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          planId: plan.planId,
          billingCycle,
          paymentChannel,
          customerEmail: email,
          customerFirstName: parts[0] || undefined,
          customerLastName: parts.slice(1).join(' ') || undefined,
          customerPhone: customerPhone.trim() || undefined,
        }),
      });
      const data = (await resp.json()) as {
        checkoutUrl?: string;
        error?: string;
        missingEnvVars?: string[];
        setupChecklist?: string[];
      };
      if (!resp.ok) {
        setFeedback({
          error: data.error || 'DPO checkout could not be started.',
          missingEnvVars: data.missingEnvVars,
          setupChecklist: data.setupChecklist,
        });
      } else if (data.checkoutUrl) {
        pushToast('Redirecting to DPO Pay by Network hosted checkout...', 'success');
        window.location.assign(data.checkoutUrl);
      }
    } catch {
      setFeedback({ error: 'Network error while initializing DPO checkout.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Upgrade Genamix Plan"
    >
      <div className="w-full max-w-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 pb-8 text-slate-900 dark:text-slate-100 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Upgrade your Genamix plan</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {upgradeModalReason || 'Unlock higher monthly generation limits, full modular research, and clean client-ready exports.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeUpgradeModal}
            aria-label="Close upgrade modal"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCheckout} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {plans
              .filter((p) => p.planId !== 'free')
              .map((p) => {
                const active = activePlanId === p.planId;
                const pPrice = getPlanPrice(p, billingCycle);
                return (
                  <button
                    key={p.planId}
                    type="button"
                    onClick={() => setSelectedPlan(p.planId)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold">{p.name}</div>
                    <div className="text-base font-bold font-mono tabular-nums mt-1">
                      ${Number.isInteger(pPrice.monthlyEquivalentUsd) ? pPrice.monthlyEquivalentUsd : pPrice.monthlyEquivalentUsd.toFixed(2)}
                      <span className="text-[11px] font-normal text-slate-500">/mo</span>
                    </div>
                  </button>
                );
              })}
          </div>

          <div className="flex items-center justify-between border-y border-slate-200 dark:border-slate-800 py-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#070B14] rounded-lg">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  billingCycle === 'annual'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Annual (-{plan.annualDiscountPercent}%)
              </button>
            </div>
            <div className="text-right font-mono tabular-nums">
              <span className="text-sm font-semibold">
                ${Number.isInteger(price.amountUsd) ? price.amountUsd : price.amountUsd.toFixed(2)}
              </span>
              <span className="text-xs text-slate-500">
                /{billingCycle === 'annual' ? 'year' : 'month'}
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                DPO Pay by Network Hosted Checkout
              </label>
              <span className="text-[11px] font-mono text-slate-500">
                {gateway?.configured ? gateway.environment : 'Setup required'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {channels.map((ch) => {
                const Icon = ch.icon;
                const active = paymentChannel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    disabled={!ch.enabled}
                    onClick={() => setPaymentChannel(ch.id)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/10'
                        : 'border-slate-200 dark:border-slate-800'
                    } ${!ch.enabled ? 'opacity-55 cursor-not-allowed' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA]" />
                      <span className="text-xs font-semibold">{ch.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {ch.detail}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="checkout-email" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Billing email
              </label>
              <input
                id="checkout-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="founder@company.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
            <div>
              <label htmlFor="checkout-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Full name (optional)
              </label>
              <input
                id="checkout-name"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Alex Founder"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          {isMomo && (
            <div>
              <label htmlFor="checkout-phone" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Mobile Money number
              </label>
              <input
                id="checkout-phone"
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+250 78X XXX XXX"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Mobile Money subscriptions renew via customer-approved DPO payment links at the end of each billing cycle.
              </p>
            </div>
          )}

          {feedback && (
            <div className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 text-xs space-y-2">
              <div className="flex items-start gap-2 font-medium text-amber-900 dark:text-amber-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feedback.error}</span>
              </div>
              {feedback.missingEnvVars && feedback.missingEnvVars.length > 0 && (
                <p className="font-mono text-[11px] text-amber-800 dark:text-amber-300 pl-6">
                  Missing secrets: {feedback.missingEnvVars.join(', ')}
                </p>
              )}
              {feedback.setupChecklist && feedback.setupChecklist.length > 0 && (
                <ul className="list-disc pl-10 space-y-1 text-[11px] text-amber-800/90 dark:text-amber-300/90">
                  {feedback.setupChecklist.slice(0, 4).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5" />
              Server-side verifyToken only
            </span>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {busy
                ? 'Creating DPO token...'
                : gateway?.configured
                ? 'Continue to DPO Checkout'
                : 'Check DPO Readiness'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
