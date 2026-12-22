import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Globe,
  Scale,
  Search,
  ShieldAlert,
  Sun,
  Moon,
  Check,
  Menu,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getPlanPrice } from '../lib/plans';
import { trackConversionEvent } from '../lib/analytics';
import type { BillingCycle } from '../lib/types';

const HERO_IMG = '/src/assets/images/genamix_hero_intelligence_1797883547632.jpg';
const LAYERS_IMG = '/src/assets/images/genamix_research_layers_1797883547848.jpg';
const STUDIO_IMG = '/src/assets/images/genamix_global_brand_1797883549151.jpg';

const FAQS = [
  {
    q: 'Does Genamix guarantee trademark clearance or legal rights?',
    a: 'No. Availability research is strictly informational. Genamix surfaces live RDAP records, GitHub handle occupancy, phonetic similarity signals, and direct links to WIPO, USPTO, and EUIPO registries. Always consult a qualified trademark attorney before committing to a brand.',
  },
  {
    q: 'What happens when a third-party API fails or times out?',
    a: 'A failed, blocked, or timed-out check is never reported as available. Genamix marks it as "Unverified" with a direct manual evidence link. Whenever live coverage falls below 15%, the overall report is classified as "Insufficient data".',
  },
  {
    q: 'How are payments processed securely?',
    a: 'Genamix uses DPO Pay by Network hosted checkout to reduce PCI scope. Card payments support recurring billing once activated by DPO, and MTN MoMo or Airtel Money renewals use customer-approved payment links where enabled on the merchant account.',
  },
  {
    q: 'Can I change plan limits or cancel my subscription anytime?',
    a: 'Yes. Subscriptions can be canceled from Billing & Plans and remain active through the current period. All plan limits, annual discounts, and quotas are enforced server-side and configurable in the Admin Console.',
  },
];

export function LandingPage() {
  const {
    theme,
    toggleTheme,
    plans,
    gateway,
    setView,
    setActiveTab,
    setAuthModalOpen,
    openUpgradeModal,
    user,
    setActiveResearchCandidate,
  } = useApp();

  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [previewName, setPreviewName] = useState('');

  useEffect(() => {
    trackConversionEvent('pricing_view', { surface: 'landing' });
  }, []);

  const handleOpenApp = (tab: 'overview' | 'research' | 'generator' = 'overview') => {
    setActiveTab(tab);
    setView('app');
  };

  const handleQuickInvestigate = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewName.trim()) {
      setActiveResearchCandidate(previewName.trim());
    }
    setActiveTab('research');
    setView('app');
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 dark:border-slate-800/90 bg-[#F8FAFC]/90 dark:bg-[#070B14]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-16 px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Genamix
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a href="#features" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#coverage" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Coverage
            </a>
            <a href="#pricing" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <a href="#faq" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
            <button
              type="button"
              onClick={() => setView('support')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Support
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => (user ? handleOpenApp('overview') : setAuthModalOpen(true))}
              className="hidden md:inline-flex items-center px-4 py-2 text-xs font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Open Workspace' : 'Get Started'}
            </button>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenu((m) => !m)}
              className="md:hidden p-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenu && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 px-6 py-4 space-y-3 bg-[#F8FAFC] dark:bg-[#070B14]">
            <a href="#features" onClick={() => setMobileMenu(false)} className="block text-sm py-1">
              Features
            </a>
            <a href="#coverage" onClick={() => setMobileMenu(false)} className="block text-sm py-1">
              Coverage
            </a>
            <a href="#pricing" onClick={() => setMobileMenu(false)} className="block text-sm py-1">
              Pricing
            </a>
            <a href="#faq" onClick={() => setMobileMenu(false)} className="block text-sm py-1">
              FAQ
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenu(false);
                setView('support');
              }}
              className="block text-sm py-1"
            >
              Support
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenu(false);
                if (user) handleOpenApp('overview');
                else setAuthModalOpen(true);
              }}
              className="w-full mt-2 px-4 py-2.5 text-sm font-semibold bg-[#1D4ED8] text-white rounded-lg"
            >
              {user ? 'Open Workspace' : 'Get Started'}
            </button>
          </div>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 pt-16 pb-20 lg:pt-24 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] mb-4">
                AI Naming Intelligence · Global SaaS
              </p>
              <h1 className="text-[clamp(2.5rem,4.4vw,3.85rem)] font-bold tracking-tight leading-[1.06] text-slate-900 dark:text-white">
                Find a name worth building around.
              </h1>
              <p className="mt-5 text-base md:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Generate distinct startup, product, and brand names with AI, then investigate RDAP domains, social handles, trademark registries, and phonetic conflicts before you commit.
              </p>

              {/* Inline quick research action */}
              <form
                onSubmit={handleQuickInvestigate}
                className="mt-8 flex flex-col sm:flex-row gap-2.5 max-w-xl"
              >
                <input
                  type="text"
                  aria-label="Enter a candidate brand name to check"
                  value={previewName}
                  onChange={(e) => setPreviewName(e.target.value)}
                  placeholder="Try a name (e.g. Kivora, Veridian)..."
                  className="flex-1 px-4 py-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0C1222] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Investigate Name
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => handleOpenApp('generator')}
                  className="underline underline-offset-4 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  Open AI Name Generator
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#0C1222]">
                <img
                  src={HERO_IMG}
                  alt="Layered architectural glass representing multi-registry brand naming clarity"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/85 via-[#070B14]/25 to-transparent flex items-end p-6">
                  <div className="text-white">
                    <p className="text-xs font-mono text-slate-300 tabular-nums">
                      8 RDAP domains · 6 social platforms · 3 trademark registries
                    </p>
                    <p className="text-sm font-medium mt-1">
                      Evidence-backed availability reporting with explicit confidence levels.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 4-column coverage proof strip below split */}
          <div className="mt-14 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-6">
              <p className="text-2xl font-bold font-mono tabular-nums">8</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Domain &amp; RDAP lookup areas (.com to .dev)</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-bold font-mono tabular-nums">6</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Social platforms with live GitHub REST API</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-bold font-mono tabular-nums">3</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Trademark registries (WIPO, USPTO, EUIPO)</p>
            </div>
            <div className="p-6">
              <p className="text-2xl font-bold font-mono tabular-nums">&lt; 15%</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Coverage threshold enforcing Insufficient data</p>
            </div>
          </div>
        </section>

        {/* How It Works & Features */}
        <section id="features" className="border-t border-slate-200 dark:border-slate-800 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-14">
              <p className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] mb-2">
                Platform Architecture
              </p>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight">
                Creativity paired with verifiable evidence.
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
                {[
                  {
                    num: '01.',
                    icon: Search,
                    title: 'Structured AI Name Generation',
                    body: 'Control industry, target audience, style, keywords, language roots, desired length, and brand personality. Every candidate returns meaning, positioning, and pronunciation cues.',
                  },
                  {
                    num: '02.',
                    icon: Globe,
                    title: 'Live Modular Research Engine',
                    body: 'Per-section progress checks across RDAP endpoints, GitHub REST API, web queries, and trademark links. Failed calls are marked Unverified—never falsely available.',
                  },
                  {
                    num: '03.',
                    icon: ShieldAlert,
                    title: 'Phonetic & Lexical Risk Analysis',
                    body: 'Detects Soundex phonetic collisions, Levenshtein edit distance, shared prefixes/suffixes, and overlapping industry names before you invest in design or legal filings.',
                  },
                  {
                    num: '04.',
                    icon: Scale,
                    title: 'Side-by-Side Comparison & Exports',
                    body: 'Compare candidates across factual availability and clearly labeled subjective estimates. Export PDF and CSV reports with timestamps, evidence URLs, and disclaimers.',
                  },
                ].map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <div
                      key={feat.title}
                      className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 flex flex-col"
                    >
                      <Icon className="w-5 h-5 text-[#1D4ED8] dark:text-[#60A5FA] mb-4" />
                      <h3 className="text-base font-semibold mb-2">
                        {feat.num} {feat.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {feat.body}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-5">
                <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0C1222]">
                  <img
                    src={LAYERS_IMG}
                    alt="Three optical prisms representing domains, social handles, and trademarks"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Research Coverage Section */}
        <section id="coverage" className="border-t border-slate-200 dark:border-slate-800 py-20 lg:py-24 bg-white dark:bg-[#0C1222]/60">
          <div className="max-w-7xl mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
              <div className="lg:col-span-5">
                <h2 className="text-3xl font-bold tracking-tight">
                  Honest coverage reporting at every step.
                </h2>
                <p className="mt-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Unlike tools that claim instant legal clearance, Genamix distinguishes confirmed registry responses from inconclusive or manual checks. Every report includes timestamps, HTTP source evidence, and a clear informational disclaimer.
                </p>
              </div>
              <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                {[
                  { group: 'Domains & RDAP', detail: '.com, .io, .co, .ai, .app, .org, .net, .dev · Live Verisign, PIR & RDAP.org lookups' },
                  { group: 'Social Platforms', detail: 'GitHub REST API (live), Instagram, TikTok, YouTube, X, Facebook (evidence links)' },
                  { group: 'Trademark Registries', detail: 'WIPO Global Brand DB, USPTO Trademark Search, EUIPO eSearch Plus' },
                  { group: 'Web & Similarity', detail: 'Exact-match web queries, Soundex phonetic match, edit distance, prefix/suffix overlap' },
                ].map((row) => (
                  <div key={row.group} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{row.group}</span>
                    <span className="text-xs text-slate-600 dark:text-slate-400 sm:text-right">{row.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Pricing Section */}
        <section id="pricing" className="border-t border-slate-200 dark:border-slate-800 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
              <div className="max-w-xl">
                <h2 className="text-3xl md:text-4xl font-bold tracking-tight">
                  Simple pricing for founders and teams.
                </h2>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
                  Start free and upgrade when you need full multi-registry research, clean exports, and team workspaces. Server-verified limits configurable from Admin.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-[#0C1222] rounded-lg border border-slate-300/70 dark:border-slate-800 self-start">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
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
                  className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    billingCycle === 'annual'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Annual (Save up to 25%)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {plans.map((plan) => {
                const p = getPlanPrice(plan, billingCycle);
                const featured = plan.planId === 'pro';
                return (
                  <div
                    key={plan.planId}
                    className={`rounded-xl border p-6 flex flex-col ${
                      featured
                        ? 'border-[#1D4ED8] bg-white dark:bg-[#0F172A]'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222]'
                    }`}
                  >
                    <h3 className="text-base font-bold">{plan.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 min-h-[32px]">
                      {plan.tagline}
                    </p>
                    <div className="mt-5 mb-5 flex items-baseline gap-1 font-mono tabular-nums">
                      <span className="text-3xl font-bold">
                        ${Number.isInteger(p.monthlyEquivalentUsd) ? p.monthlyEquivalentUsd : p.monthlyEquivalentUsd.toFixed(2)}
                      </span>
                      <span className="text-xs text-slate-500">/month</span>
                    </div>
                    {billingCycle === 'annual' && p.amountUsd > 0 && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 -mt-3 mb-4 font-mono tabular-nums">
                        ${Number.isInteger(p.amountUsd) ? p.amountUsd : p.amountUsd.toFixed(2)} billed yearly · Save {p.savingsPercent}%
                      </p>
                    )}

                    <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 flex-1 mb-6">
                      {plan.highlights.map((h) => (
                        <li key={h} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>

                    <button
                      type="button"
                      onClick={() => {
                        if (plan.planId === 'free') {
                          if (user) handleOpenApp('overview');
                          else setAuthModalOpen(true);
                        } else {
                          openUpgradeModal(plan.planId, `Start your ${plan.name} subscription (${billingCycle} billing).`);
                        }
                      }}
                      className={`w-full py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                        featured
                          ? 'bg-[#1D4ED8] hover:bg-[#1E40AF] text-white'
                          : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {plan.planId === 'free' ? 'Start Free' : `Choose ${plan.name}`}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Secured by DPO Pay by Network hosted checkout
                </p>
                <p className="mt-1">
                  Visa / Mastercard hosted checkout with optional card recurring billing, plus MTN MoMo and Airtel Money customer-approved renewals where enabled. Every payment is verified server-side via DPO verifyToken.
                </p>
              </div>
              <div className="flex items-center gap-4 shrink-0 font-mono">
                <span>
                  DPO ({gateway?.environment || 'sandbox'}): {gateway?.configured ? 'Live' : 'Awaiting credentials'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Brand Studio Visual Band */}
        <section className="border-t border-slate-200 dark:border-slate-800 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6">
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0C1222]">
                <img
                  src={STUDIO_IMG}
                  alt="Founder and brand strategist reviewing naming candidates together"
                  referrerPolicy="no-referrer"
                  className="w-full h-[320px] md:h-[380px] object-cover"
                />
              </div>
            </div>
            <div className="lg:col-span-6">
              <h2 className="text-3xl font-bold tracking-tight">
                Built for founders, agencies, and product teams worldwide.
              </h2>
              <p className="mt-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Keep naming rounds organized across client workspaces, save candidate shortlists, track monthly quotas transparently, and share crisp PDF or CSV evidence reports with stakeholders.
              </p>
              <button
                type="button"
                onClick={() => handleOpenApp('overview')}
                className="mt-7 inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors"
              >
                Launch Workspace
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-slate-200 dark:border-slate-800 py-20 lg:py-24 bg-white dark:bg-[#0C1222]/60">
          <div className="max-w-3xl mx-auto px-6">
            <h2 className="text-3xl font-bold tracking-tight mb-10">Frequently asked questions</h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {FAQS.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? null : idx)}
                      aria-expanded={open}
                      className="w-full py-5 flex items-center justify-between gap-4 text-left"
                    >
                      <span className="text-sm font-semibold">{item.q}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                          open ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {open && (
                      <p className="pb-5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-bold text-base">Genamix</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Find a name worth building around. · Availability checks are informational only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
            <button type="button" onClick={() => setView('privacy')} className="hover:underline">Privacy</button>
            <button type="button" onClick={() => setView('terms')} className="hover:underline">Terms</button>
            <button type="button" onClick={() => setView('cookies')} className="hover:underline">Cookies</button>
            <button type="button" onClick={() => setView('aup')} className="hover:underline">Acceptable Use</button>
            <button type="button" onClick={() => setView('disclaimer')} className="hover:underline">Research Disclaimer</button>
            <button type="button" onClick={() => setView('support')} className="hover:underline">Contact &amp; Support</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
