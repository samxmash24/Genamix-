import { useState } from 'react';
import { ArrowLeft, Mail, CheckCircle2 } from 'lucide-react';
import { useApp, type AppView } from '../context/AppContext';
import { RESEARCH_DISCLAIMER } from '../lib/types';

const LEGAL_COPY: Record<
  Exclude<AppView, 'landing' | 'app' | 'admin' | 'support'>,
  { title: string; updated: string; sections: Array<{ heading: string; body: string }> }
> = {
  privacy: {
    title: 'Privacy Policy',
    updated: 'December 2026',
    sections: [
      {
        heading: '1. Data We Collect',
        body: 'Genamix collects only the information required to provide the service: account email, display name, workspace and project records, saved name candidates, research report snapshots, and subscription billing metadata. Payment card numbers are never stored on Genamix servers.',
      },
      {
        heading: '2. How Data Is Used',
        body: 'Your account and project data power name generation, availability research history, quota enforcement, billing administration, and customer support. Privacy-conscious conversion events exclude emails, tokens, and candidate names.',
      },
      {
        heading: '3. Data Isolation & Deletion',
        body: 'Records stored in Firestore are isolated per authenticated user ID using strict server-side security rules. You can delete your account and request removal of associated data at any time from Account Settings.',
      },
      {
        heading: '4. Third-Party Processors',
        body: 'Name generation uses server-side Gemini AI processing. Domain and social checks query public RDAP endpoints and the GitHub REST API. Payments are processed via DPO Pay by Network hosted checkout once merchant credentials are configured; card details never touch Genamix servers.',
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    updated: 'December 2026',
    sections: [
      {
        heading: '1. Service Scope',
        body: 'Genamix provides AI-assisted brand name generation and informational digital availability research. By creating an account or subscribing to a paid plan, you agree to comply with these terms and our Acceptable Use Policy.',
      },
      {
        heading: '2. Subscriptions & Billing',
        body: 'Paid plans (Starter, Pro, Business) are billed monthly or annually with configured discounts. Subscriptions renew automatically unless canceled prior to renewal. Failed renewals enter a grace period before reverting to the Free tier.',
      },
      {
        heading: '3. Informational Research Only',
        body: RESEARCH_DISCLAIMER,
      },
      {
        heading: '4. Limitation of Liability',
        body: 'Genamix is provided on an "as available" basis. We do not guarantee uninterrupted access to third-party RDAP, social, or trademark registries, and we are not liable for registration or intellectual property disputes.',
      },
    ],
  },
  cookies: {
    title: 'Cookie Policy',
    updated: 'December 2026',
    sections: [
      {
        heading: '1. Essential Storage',
        body: 'Genamix uses browser storage solely for strictly necessary functionality: theme preference (Light/Dark), authenticated session persistence, and local workspace drafts when exploring prior to sign-in.',
      },
      {
        heading: '2. Analytics',
        body: 'We do not deploy third-party cross-site advertising trackers. Funnel event tracking records anonymized milestone counts without personal identifiers.',
      },
    ],
  },
  aup: {
    title: 'Acceptable Use Policy',
    updated: 'December 2026',
    sections: [
      {
        heading: '1. Prohibited Activity',
        body: 'You may not use Genamix to automate bulk domain scraping beyond plan limits, attempt to bypass quota enforcement or rate limits, probe other users’ accounts, impersonate payment webhooks, or generate unlawful, infringing, or deceptive brand identities.',
      },
      {
        heading: '2. Rate Limits & Enforcement',
        body: 'API routes enforce per-account and per-IP rate limits. Accounts engaged in abuse may be suspended after review and audit logging.',
      },
    ],
  },
  disclaimer: {
    title: 'Research & Legal Disclaimer',
    updated: 'December 2026',
    sections: [
      {
        heading: 'No Legal Clearance Guarantee',
        body: RESEARCH_DISCLAIMER,
      },
      {
        heading: 'How Status Labels Work',
        body: 'Failed, timed-out, or rate-limited API checks are strictly marked as "Unverified" and are never reported as available. When fewer than 15% of modular checks complete with live confirmation, the overall report is classified as "Insufficient data".',
      },
      {
        heading: 'Subjective AI Metrics',
        body: 'Brandability, pronunciation, memorability, and industry suitability scores inside the comparison tool are heuristic AI estimates intended to support creative judgment, not objective legal or market measurements.',
      },
    ],
  },
};

export function LegalPageView({ page }: { page: AppView }) {
  const { setView, user, getIdToken, pushToast } = useApp();
  const [subject, setSubject] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ subject, email, message, priority: 'normal' }),
      });
      const data = (await resp.json()) as { ticket?: { ticketId: string }; error?: string };
      if (!resp.ok) {
        setError(data.error || 'Could not submit ticket.');
      } else {
        setSubmittedId(data.ticket?.ticketId || 'received');
        setSubject('');
        setMessage('');
        pushToast('Support request submitted', 'success');
      }
    } catch {
      setError('Network error while submitting request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (page === 'support') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
        <div className="max-w-3xl mx-auto px-6 py-14">
          <button
            type="button"
            onClick={() => setView('landing')}
            className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 mb-10 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Genamix
          </button>
          <h1 className="text-3xl font-bold tracking-tight mb-3">Contact &amp; Support</h1>
          <p className="text-slate-600 dark:text-slate-400 mb-10 leading-relaxed">
            Questions about naming reports, billing, Rwanda-compatible payment setup, or account access? Send a ticket directly to our operations team.
          </p>

          {submittedId ? (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-8">
              <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400 mb-2">
                <CheckCircle2 className="w-5 h-5" />
                <span className="font-semibold">Support request received</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 tabular-nums">
                Reference ID: {submittedId}. Our team reviews requests in the admin console.
              </p>
              <button
                type="button"
                onClick={() => setSubmittedId(null)}
                className="px-4 py-2 text-sm font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors"
              >
                Submit another request
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSupportSubmit}
              className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 md:p-8 space-y-5"
            >
              <div>
                <label htmlFor="support-email" className="block text-sm font-medium mb-1.5">
                  Email address
                </label>
                <input
                  id="support-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  placeholder="you@company.com"
                />
              </div>
              <div>
                <label htmlFor="support-subject" className="block text-sm font-medium mb-1.5">
                  Subject
                </label>
                <input
                  id="support-subject"
                  type="text"
                  required
                  minLength={3}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  placeholder="Question about Starter plan or research evidence"
                />
              </div>
              <div>
                <label htmlFor="support-message" className="block text-sm font-medium mb-1.5">
                  Message
                </label>
                <textarea
                  id="support-message"
                  required
                  minLength={10}
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  placeholder="Describe how we can help..."
                />
              </div>
              {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors disabled:opacity-60"
              >
                <Mail className="w-4 h-4" />
                {submitting ? 'Sending...' : 'Send Support Request'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const content = LEGAL_COPY[page as Exclude<AppView, 'landing' | 'app' | 'admin' | 'support'>] || LEGAL_COPY.disclaimer;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
      <div className="max-w-3xl mx-auto px-6 py-14">
        <button
          type="button"
          onClick={() => setView('landing')}
          className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 mb-10 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Genamix
        </button>
        <h1 className="text-3xl font-bold tracking-tight mb-2">{content.title}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-10">
          Last updated {content.updated} · Genamix SaaS
        </p>
        <div className="space-y-8 border-t border-slate-200 dark:border-slate-800 pt-8">
          {content.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-lg font-semibold mb-2">{section.heading}</h2>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {section.body}
              </p>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
