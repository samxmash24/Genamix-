import { X } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import { LegalPageView } from './components/LegalPages';
import { AuthOnboardingModal } from './components/AuthOnboardingModal';
import { UpgradeModal } from './components/UpgradeModal';

function ToastShelf() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-5 right-5 z-[60] space-y-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-xs font-medium shadow-sm ${
            t.tone === 'success'
              ? 'bg-white dark:bg-[#0C1222] border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : t.tone === 'error'
              ? 'bg-white dark:bg-[#0C1222] border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300'
              : t.tone === 'warning'
              ? 'bg-white dark:bg-[#0C1222] border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
              : 'bg-white dark:bg-[#0C1222] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
          }`}
        >
          <span>{t.title}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

function AppShell() {
  const { view } = useApp();
  return (
    <>
      {view === 'landing' && <LandingPage />}
      {(view === 'app' || view === 'admin') && <DashboardWorkspace />}
      {['privacy', 'terms', 'cookies', 'aup', 'disclaimer', 'support'].includes(view) && (
        <LegalPageView page={view} />
      )}
      <AuthOnboardingModal />
      <UpgradeModal />
      <ToastShelf />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
