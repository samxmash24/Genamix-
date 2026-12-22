import { useState } from 'react';
import { X, ArrowRight, CheckCircle2 } from 'lucide-react';
import {
  auth,
  activeFirebaseProjectId,
  activeFirebaseAuthDomain,
  googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
} from '../lib/firebase';
import { formatFirebaseAuthError } from '../lib/firebaseAuthHelpers';
import { useApp } from '../context/AppContext';
import { trackConversionEvent } from '../lib/analytics';

type Mode = 'login' | 'signup' | 'reset';

export function AuthOnboardingModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    user,
    localData,
    completeOnboarding,
    currentPlan,
    usage,
    setView,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<Mode>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Onboarding wizard state
  const [onboardStep, setOnboardStep] = useState(1);
  const [nameType, setNameType] = useState(localData.preferredNameType || 'Startup / SaaS');
  const [industry, setIndustry] = useState(localData.preferredIndustry || 'SaaS & Software');
  const [workspaceName, setWorkspaceName] = useState('My Brand Studio');

  if (!authModalOpen) return null;

  const showOnboarding = Boolean(user && !localData.onboardingCompleted);

  const handleGoogleSignIn = async () => {
    setError('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      trackConversionEvent('registration', { method: 'google' });
      pushToast('Signed in with Google', 'success');
      if (localData.onboardingCompleted) {
        setAuthModalOpen(false);
        setView('app');
      }
    } catch (err) {
      setError(
        formatFirebaseAuthError(err, {
          hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
          projectId: activeFirebaseProjectId,
          authDomain: activeFirebaseAuthDomain,
        })
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email);
        setNotice('Password reset instructions sent. Check your inbox.');
        return;
      }
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim() });
        }
        await sendEmailVerification(cred.user);
        trackConversionEvent('registration', { method: 'email' });
        setNotice('Account created. We sent a verification link to your email.');
        pushToast('Account created — verify your email to sync cloud records.', 'success');
      } else {
        await signInWithEmailAndPassword(auth, email, password);
        pushToast('Welcome back to Genamix', 'success');
        if (localData.onboardingCompleted) {
          setAuthModalOpen(false);
          setView('app');
        }
      }
    } catch (err) {
      setError(
        formatFirebaseAuthError(err, {
          hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
          projectId: activeFirebaseProjectId,
          authDomain: activeFirebaseAuthDomain,
        })
      );
    } finally {
      setBusy(false);
    }
  };

  const finishOnboarding = () => {
    completeOnboarding(industry, nameType, workspaceName);
    setAuthModalOpen(false);
    setView('app');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={showOnboarding ? 'Genamix Onboarding' : 'Sign in to Genamix'}
    >
      <div className="w-full max-w-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 md:p-8 text-slate-900 dark:text-slate-100 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight">
              {showOnboarding
                ? `Welcome to Genamix (${onboardStep}/6)`
                : mode === 'signup'
                ? 'Create your Genamix account'
                : mode === 'login'
                ? 'Sign in to Genamix'
                : 'Reset your password'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {showOnboarding
                ? 'Set up your naming studio in under a minute.'
                : 'Save research reports, manage quotas, and access cloud workspaces.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Close authentication modal"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showOnboarding ? (
          <div className="space-y-5">
            {onboardStep === 1 && (
              <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  Genamix pairs Gemini AI name creation with evidence-based availability research across 8 RDAP domain areas, 6 social platforms, and 3 trademark registries.
                </p>
                <p className="text-xs text-slate-500">
                  Availability research is informational and never guarantees legal clearance.
                </p>
              </div>
            )}
            {onboardStep === 2 && (
              <div>
                <label className="block text-sm font-medium mb-2">
                  What kind of name are you building?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {['Startup / SaaS', 'Product / App', 'Agency / Studio', 'E-commerce Brand'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setNameType(opt)}
                      className={`px-3 py-2.5 text-sm rounded-lg border text-left transition-colors ${
                        nameType === opt
                          ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 font-medium'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {onboardStep === 3 && (
              <div>
                <label htmlFor="onboard-industry" className="block text-sm font-medium mb-2">
                  Primary industry context
                </label>
                <input
                  id="onboard-industry"
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g., Fintech, Developer Tools, Wellness"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
            )}
            {onboardStep === 4 && (
              <div className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                <p className="font-medium text-slate-900 dark:text-white">How every check is classified:</p>
                <p>· Available — Confirmed 404 from live RDAP or GitHub REST API.</p>
                <p>· Occupied — Active record returned with verifiable evidence.</p>
                <p>· Unverified — API blocked, rate-limited, or manual lookup required (never marked available).</p>
                <p>· Insufficient data — Assigned automatically when live coverage is below 15%.</p>
              </div>
            )}
            {onboardStep === 5 && (
              <div>
                <label htmlFor="onboard-ws" className="block text-sm font-medium mb-2">
                  Name your first workspace
                </label>
                <input
                  id="onboard-ws"
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
            )}
            {onboardStep === 6 && (
              <div className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-sm">
                <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Current Plan: {currentPlan.name} (${currentPlan.monthlyPriceUsd}/mo)
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  AI Generations: {usage.generationsUsed}/{currentPlan.entitlements.generationsPerMonth} · Research Checks: {usage.researchChecksUsed}/{currentPlan.entitlements.researchChecksPerMonth} · Exports: {usage.exportsUsed}/{currentPlan.entitlements.exportsPerMonth}
                </p>
              </div>
            )}

            <div className="flex items-center justify-between pt-3">
              <button
                type="button"
                onClick={() => (onboardStep > 1 ? setOnboardStep(onboardStep - 1) : setAuthModalOpen(false))}
                className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                {onboardStep > 1 ? 'Back' : 'Skip for now'}
              </button>
              <button
                type="button"
                onClick={() => (onboardStep < 6 ? setOnboardStep(onboardStep + 1) : finishOnboarding())}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors"
              >
                {onboardStep < 6 ? 'Continue' : 'Enter Workspace'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={busy}
              className="w-full px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              Continue with Google
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span>or use email</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium mb-1">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium mb-1">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@startup.com"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              {mode !== 'reset' && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium mb-1">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              )}

              {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
              {notice && <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors disabled:opacity-60"
              >
                {busy
                  ? 'Processing...'
                  : mode === 'signup'
                  ? 'Create Free Account'
                  : mode === 'login'
                  ? 'Sign In'
                  : 'Send Reset Link'}
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-2">
              {mode === 'signup' ? (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setMode('login');
                  }}
                  className="hover:underline"
                >
                  Already have an account? Sign in
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setMode('signup');
                  }}
                  className="hover:underline"
                >
                  Need an account? Sign up
                </button>
              )}
              {mode !== 'reset' && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setMode('reset');
                  }}
                  className="hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-center">
              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  setView('app');
                }}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 underline underline-offset-4"
              >
                Explore workspace as guest (Free limits apply)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
