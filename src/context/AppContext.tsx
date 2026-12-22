import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  db,
  testConnection,
  signOut as firebaseSignOut,
} from '../lib/firebase';
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { DEFAULT_PLAN_CONFIGS, createEmptyUsage } from '../lib/plans';
import type {
  GeneratedNameCandidate,
  NotificationItem,
  PaymentGatewayStatus,
  PaymentRecord,
  PlanConfig,
  PlanId,
  Project,
  RefundRecord,
  ResearchReport,
  SubscriptionRecord,
  UsageSnapshot,
  Workspace,
} from '../lib/types';

export type AppView = 'landing' | 'app' | 'admin' | 'privacy' | 'terms' | 'cookies' | 'aup' | 'disclaimer' | 'support';
export type AppTab =
  | 'overview'
  | 'generator'
  | 'research'
  | 'compare'
  | 'projects'
  | 'billing'
  | 'support'
  | 'account'
  | 'admin';

export interface ToastItem {
  id: string;
  title: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface LocalStoreState {
  workspaces: Workspace[];
  projects: Project[];
  savedNames: GeneratedNameCandidate[];
  reports: ResearchReport[];
  comparisonList: string[];
  notifications: NotificationItem[];
  onboardingCompleted: boolean;
  preferredIndustry: string;
  preferredNameType: string;
}

const LOCAL_DATA_KEY = 'genamix_workspace_v1';
const THEME_KEY = 'genamix_theme';

function loadInitialLocalState(): LocalStoreState {
  try {
    const raw = localStorage.getItem(LOCAL_DATA_KEY);
    if (raw) {
      return JSON.parse(raw) as LocalStoreState;
    }
  } catch {
    // Ignore storage issues
  }
  const now = new Date().toISOString();
  return {
    workspaces: [
      {
        workspaceId: 'ws_default',
        ownerId: 'local',
        name: 'Primary Brand Studio',
        description: 'Default workspace for brand naming experiments and availability research.',
        industry: 'SaaS & Software',
        createdAt: now,
        updatedAt: now,
      },
    ],
    projects: [
      {
        projectId: 'prj_launch',
        workspaceId: 'ws_default',
        ownerId: 'local',
        projectName: 'Flagship Launch',
        industry: 'SaaS & Software',
        description: 'Evaluating candidate names for an international software product launch.',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ],
    savedNames: [],
    reports: [],
    comparisonList: [],
    notifications: [
      {
        notificationId: 'ntf_welcome',
        ownerId: 'local',
        title: 'Welcome to Genamix',
        message: 'Start by generating brand names or running live domain, GitHub, and trademark registry checks.',
        type: 'info',
        read: false,
        createdAt: now,
      },
    ],
    onboardingCompleted: false,
    preferredIndustry: 'SaaS & Software',
    preferredNameType: 'Startup / SaaS',
  };
}

interface AppContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  view: AppView;
  setView: (v: AppView) => void;
  activeTab: AppTab;
  setActiveTab: (t: AppTab) => void;
  authReady: boolean;
  user: FirebaseUser | null;
  isAdmin: boolean;
  getIdToken: () => Promise<string | null>;
  logout: () => Promise<void>;
  plans: PlanConfig[];
  currentPlan: PlanConfig;
  subscription: SubscriptionRecord | null;
  usage: UsageSnapshot;
  payments: PaymentRecord[];
  refunds: RefundRecord[];
  gateway: PaymentGatewayStatus | null;
  refreshBilling: () => Promise<void>;
  setUsageDirect: (u: UsageSnapshot) => void;
  localData: LocalStoreState;
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  activeResearchCandidate: string;
  setActiveResearchCandidate: (name: string) => void;
  createWorkspace: (name: string, industry: string, description: string) => void;
  createProject: (workspaceId: string, projectName: string, industry: string, description: string) => void;
  renameProject: (projectId: string, newName: string) => void;
  deleteProject: (projectId: string) => void;
  saveGeneratedName: (candidate: GeneratedNameCandidate) => void;
  deleteSavedName: (nameId: string) => void;
  saveResearchReport: (report: ResearchReport) => void;
  toggleCompareName: (name: string) => void;
  markNotificationRead: (notificationId: string) => void;
  completeOnboarding: (industry: string, nameType: string, workspaceName?: string) => void;
  toasts: ToastItem[];
  pushToast: (title: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  upgradeModalPlan: PlanId | null;
  upgradeModalReason: string;
  openUpgradeModal: (recommended?: PlanId, reason?: string) => void;
  closeUpgradeModal: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // default dark navy
    }
    return 'dark';
  });

  const [view, setView] = useState<AppView>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return 'app';
    return 'landing';
  });
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [plans, setPlans] = useState<PlanConfig[]>(Object.values(DEFAULT_PLAN_CONFIGS));
  const [currentPlan, setCurrentPlan] = useState<PlanConfig>(DEFAULT_PLAN_CONFIGS.free);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null);
  const [usage, setUsage] = useState<UsageSnapshot>(createEmptyUsage());
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [gateway, setGateway] = useState<PaymentGatewayStatus | null>(null);
  const [localData, setLocalData] = useState<LocalStoreState>(loadInitialLocalState);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => loadInitialLocalState().projects[0]?.projectId || 'prj_launch'
  );
  const [activeResearchCandidate, setActiveResearchCandidate] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [upgradeModalPlan, setUpgradeModalPlan] = useState<PlanId | null>(null);
  const [upgradeModalReason, setUpgradeModalReason] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(localData));
    } catch {
      // ignore
    }
  }, [localData]);

  const pushToast = useCallback((title: string, tone: ToastItem['tone'] = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const refreshBilling = useCallback(async () => {
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const [plansRes, statusRes] = await Promise.all([
        fetch('/api/billing/plans'),
        fetch('/api/billing/status', { headers }),
      ]);
      if (plansRes.ok) {
        const pd = (await plansRes.json()) as { plans: PlanConfig[]; gateway: PaymentGatewayStatus };
        setPlans(pd.plans);
        setGateway(pd.gateway || null);
      }
      if (statusRes.ok) {
        const sd = (await statusRes.json()) as {
          isAdmin: boolean;
          plan: PlanConfig;
          subscription: SubscriptionRecord | null;
          usage: UsageSnapshot;
          payments: PaymentRecord[];
          refunds?: RefundRecord[];
          gateway: PaymentGatewayStatus;
        };
        setIsAdmin(Boolean(sd.isAdmin));
        setCurrentPlan(sd.plan);
        setSubscription(sd.subscription);
        setUsage(sd.usage);
        setPayments(sd.payments);
        setRefunds(sd.refunds || []);
        setGateway(sd.gateway || null);
      }
    } catch {
      // Backend unreachable; keep defaults gracefully
    }
  }, []);

  useEffect(() => {
    testConnection().catch(() => {});
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        // Ensure Firestore profile doc exists cleanly (email_verified required by rules for create)
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists() && firebaseUser.emailVerified) {
            await setDoc(userRef, {
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              displayName: firebaseUser.displayName || 'Genamix Member',
              photoURL: firebaseUser.photoURL || '',
              role: 'user',
              subscriptionPlan: 'free',
              subscriptionStatus: 'active',
              onboardingCompleted: false,
              accountStatus: 'active',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch {
          // Profile creation deferred until email verification or network ready
        }
      }
      await refreshBilling();
    });
    return unsub;
  }, [refreshBilling]);

  // Surface DPO RedirectURL / BackURL return status safely on page load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const billingOutcome = params.get('billing');
    const ref = params.get('ref');
    if (!billingOutcome) return;

    setView('app');
    setActiveTab('billing');

    if (billingOutcome === 'verified') {
      pushToast(`Payment verified via DPO Pay by Network${ref ? ` (${ref})` : ''}.`, 'success');
      refreshBilling().catch(() => {});
    } else if (billingOutcome === 'pending') {
      pushToast('Payment is pending confirmation from DPO. You can re-verify from Billing.', 'info');
    } else if (billingOutcome === 'cancelled') {
      pushToast('Checkout was canceled before payment completion.', 'info');
    } else if (billingOutcome === 'failed') {
      pushToast('Payment could not be verified. No plan changes were applied.', 'warning');
    }

    params.delete('billing');
    params.delete('ref');
    const nextSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  }, [pushToast, refreshBilling]);

  const logout = useCallback(async () => {
    await firebaseSignOut(auth);
    setIsAdmin(false);
    setView('landing');
    pushToast('Signed out of Genamix', 'info');
    await refreshBilling();
  }, [pushToast, refreshBilling]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const createWorkspace = useCallback(
    (name: string, industry: string, description: string) => {
      if (localData.workspaces.length >= currentPlan.entitlements.maxWorkspaces) {
        setUpgradeModalPlan(currentPlan.planId === 'free' ? 'starter' : 'pro');
        setUpgradeModalReason(
          `Your ${currentPlan.name} plan allows up to ${currentPlan.entitlements.maxWorkspaces} workspace(s).`
        );
        return;
      }
      const now = new Date().toISOString();
      const ws: Workspace = {
        workspaceId: `ws_${Date.now().toString(36)}`,
        ownerId: user?.uid || 'local',
        name: name.trim().slice(0, 100),
        industry: industry.trim().slice(0, 120) || 'General',
        description: description.trim().slice(0, 500),
        createdAt: now,
        updatedAt: now,
      };
      setLocalData((prev) => ({ ...prev, workspaces: [ws, ...prev.workspaces] }));
      pushToast(`Created workspace "${ws.name}"`, 'success');
    },
    [currentPlan, localData.workspaces.length, pushToast, user?.uid]
  );

  const createProject = useCallback(
    (workspaceId: string, projectName: string, industry: string, description: string) => {
      if (localData.projects.length >= currentPlan.entitlements.maxProjects) {
        setUpgradeModalPlan(currentPlan.planId === 'free' ? 'starter' : 'pro');
        setUpgradeModalReason(
          `Your ${currentPlan.name} plan allows up to ${currentPlan.entitlements.maxProjects} saved project(s).`
        );
        return;
      }
      const now = new Date().toISOString();
      const prj: Project = {
        projectId: `prj_${Date.now().toString(36)}`,
        workspaceId,
        ownerId: user?.uid || 'local',
        projectName: projectName.trim().slice(0, 120),
        industry: industry.trim().slice(0, 120) || 'General',
        description: description.trim().slice(0, 800),
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      setLocalData((prev) => ({ ...prev, projects: [prj, ...prev.projects] }));
      setActiveProjectId(prj.projectId);
      pushToast(`Created project "${prj.projectName}"`, 'success');
    },
    [currentPlan, localData.projects.length, pushToast, user?.uid]
  );

  const renameProject = useCallback(
    (projectId: string, newName: string) => {
      const clean = newName.trim().slice(0, 120);
      if (!clean) return;
      setLocalData((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.projectId === projectId ? { ...p, projectName: clean, updatedAt: new Date().toISOString() } : p
        ),
      }));
      pushToast(`Renamed project to "${clean}"`, 'success');
    },
    [pushToast]
  );

  const deleteProject = useCallback(
    (projectId: string) => {
      setLocalData((prev) => ({
        ...prev,
        projects: prev.projects.filter((p) => p.projectId !== projectId),
        savedNames: prev.savedNames.filter((n) => n.projectId !== projectId),
        reports: prev.reports.filter((r) => r.projectId !== projectId),
      }));
      pushToast('Project deleted', 'info');
    },
    [pushToast]
  );

  const saveGeneratedName = useCallback(
    (candidate: GeneratedNameCandidate) => {
      setLocalData((prev) => {
        if (prev.savedNames.some((n) => n.name.toLowerCase() === candidate.name.toLowerCase() && n.projectId === candidate.projectId)) {
          return prev;
        }
        return { ...prev, savedNames: [candidate, ...prev.savedNames] };
      });
      pushToast(`Saved "${candidate.name}" to project`, 'success');
    },
    [pushToast]
  );

  const deleteSavedName = useCallback((nameId: string) => {
    setLocalData((prev) => ({
      ...prev,
      savedNames: prev.savedNames.filter((n) => n.nameId !== nameId),
    }));
  }, []);

  const saveResearchReport = useCallback((report: ResearchReport) => {
    setLocalData((prev) => ({
      ...prev,
      reports: [report, ...prev.reports.filter((r) => r.reportId !== report.reportId)].slice(0, 60),
      notifications: [
        {
          notificationId: `ntf_${Date.now().toString(36)}`,
          ownerId: report.ownerId,
          title: `Research complete: ${report.candidateName}`,
          message: `${report.riskCategory} · ${report.coveragePercentage}% coverage across ${report.checksTotal} checks.`,
          type: 'research' as const,
          read: false,
          createdAt: new Date().toISOString(),
        },
        ...prev.notifications,
      ].slice(0, 20),
    }));
  }, []);

  const toggleCompareName = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      setLocalData((prev) => {
        const exists = prev.comparisonList.some((n) => n.toLowerCase() === clean.toLowerCase());
        if (exists) {
          return {
            ...prev,
            comparisonList: prev.comparisonList.filter((n) => n.toLowerCase() !== clean.toLowerCase()),
          };
        }
        if (prev.comparisonList.length >= 6) {
          pushToast('You can compare up to 6 candidates at a time.', 'warning');
          return prev;
        }
        pushToast(`Added "${clean}" to comparison`, 'info');
        return { ...prev, comparisonList: [...prev.comparisonList, clean] };
      });
    },
    [pushToast]
  );

  const markNotificationRead = useCallback((notificationId: string) => {
    setLocalData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.notificationId === notificationId ? { ...n, read: true } : n
      ),
    }));
  }, []);

  const completeOnboarding = useCallback(
    (industry: string, nameType: string, workspaceName?: string) => {
      setLocalData((prev) => {
        const updatedWorkspaces = workspaceName?.trim()
          ? prev.workspaces.map((w, i) =>
              i === 0 ? { ...w, name: workspaceName.trim().slice(0, 100), industry } : w
            )
          : prev.workspaces;
        return {
          ...prev,
          workspaces: updatedWorkspaces,
          onboardingCompleted: true,
          preferredIndustry: industry,
          preferredNameType: nameType,
        };
      });
      pushToast('Workspace ready. Let’s find a name worth building around.', 'success');
    },
    [pushToast]
  );

  const openUpgradeModal = useCallback((recommended: PlanId = 'starter', reason = '') => {
    setUpgradeModalPlan(recommended);
    setUpgradeModalReason(reason);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setUpgradeModalPlan(null);
    setUpgradeModalReason('');
  }, []);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        view,
        setView,
        activeTab,
        setActiveTab,
        authReady,
        user,
        isAdmin,
        getIdToken,
        logout,
        plans,
        currentPlan,
        subscription,
        usage,
        payments,
        refunds,
        gateway,
        refreshBilling,
        setUsageDirect: setUsage,
        localData,
        activeProjectId,
        setActiveProjectId,
        activeResearchCandidate,
        setActiveResearchCandidate,
        createWorkspace,
        createProject,
        renameProject,
        deleteProject,
        saveGeneratedName,
        deleteSavedName,
        saveResearchReport,
        toggleCompareName,
        markNotificationRead,
        completeOnboarding,
        toasts,
        pushToast,
        dismissToast,
        authModalOpen,
        setAuthModalOpen,
        upgradeModalPlan,
        upgradeModalReason,
        openUpgradeModal,
        closeUpgradeModal,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
