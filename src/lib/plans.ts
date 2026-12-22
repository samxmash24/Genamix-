import type { BillingCycle, PlanConfig, PlanId, UsageSnapshot } from './types';

export const DEFAULT_PLAN_CONFIGS: Record<PlanId, PlanConfig> = {
  free: {
    planId: 'free',
    name: 'Free',
    tagline: 'For early exploration and testing initial ideas',
    monthlyPriceUsd: 0,
    annualDiscountPercent: 0,
    enabled: true,
    entitlements: {
      generationsPerMonth: 25,
      researchChecksPerMonth: 5,
      socialChecksPerResearch: 3,
      domainChecksPerResearch: 4,
      trademarkChecksPerResearch: 1,
      comparisonsPerMonth: 3,
      exportsPerMonth: 2,
      maxWorkspaces: 1,
      maxProjects: 2,
      maxTeamSeats: 1,
      advancedAiNaming: false,
      detailedEvidence: false,
      pdfExport: true,
      csvExport: true,
      genamixWatermark: true,
      teamCollaboration: false,
      priorityProcessing: false,
      historyDays: 7,
    },
    highlights: [
      '25 AI name generations / month',
      '5 availability research reports / month',
      '4 core domain/RDAP checks per report',
      '2 saved projects & 1 workspace',
      'Genamix watermark on exports',
    ],
  },
  starter: {
    planId: 'starter',
    name: 'Starter',
    tagline: 'For solo founders narrowing down a launch name',
    monthlyPriceUsd: 5,
    annualDiscountPercent: 20,
    enabled: true,
    entitlements: {
      generationsPerMonth: 150,
      researchChecksPerMonth: 30,
      socialChecksPerResearch: 6,
      domainChecksPerResearch: 8,
      trademarkChecksPerResearch: 3,
      comparisonsPerMonth: 20,
      exportsPerMonth: 15,
      maxWorkspaces: 2,
      maxProjects: 10,
      maxTeamSeats: 1,
      advancedAiNaming: true,
      detailedEvidence: true,
      pdfExport: true,
      csvExport: true,
      genamixWatermark: false,
      teamCollaboration: false,
      priorityProcessing: false,
      historyDays: 90,
    },
    highlights: [
      '150 AI name generations / month',
      '30 full modular research reports / month',
      'All 8 domain/RDAP areas, 6 social platforms & 3 trademark registries',
      'Detailed evidence links & 90-day history',
      'Standard clean PDF & CSV exports',
    ],
  },
  pro: {
    planId: 'pro',
    name: 'Pro',
    tagline: 'For product builders and brand strategists',
    monthlyPriceUsd: 12,
    annualDiscountPercent: 20,
    enabled: true,
    entitlements: {
      generationsPerMonth: 600,
      researchChecksPerMonth: 120,
      socialChecksPerResearch: 6,
      domainChecksPerResearch: 8,
      trademarkChecksPerResearch: 3,
      comparisonsPerMonth: 80,
      exportsPerMonth: 60,
      maxWorkspaces: 5,
      maxProjects: 40,
      maxTeamSeats: 3,
      advancedAiNaming: true,
      detailedEvidence: true,
      pdfExport: true,
      csvExport: true,
      genamixWatermark: false,
      teamCollaboration: true,
      priorityProcessing: true,
      historyDays: 365,
    },
    highlights: [
      '600 AI name generations / month',
      '120 full research reports with priority queuing',
      'Advanced phonetic & similar-name risk analysis',
      '80 candidate comparisons & 60 clean exports / month',
      '5 workspaces & 1-year research history',
    ],
  },
  business: {
    planId: 'business',
    name: 'Business',
    tagline: 'For agencies, studios, and multi-brand teams',
    monthlyPriceUsd: 29,
    annualDiscountPercent: 25,
    enabled: true,
    entitlements: {
      generationsPerMonth: 2500,
      researchChecksPerMonth: 500,
      socialChecksPerResearch: 6,
      domainChecksPerResearch: 8,
      trademarkChecksPerResearch: 3,
      comparisonsPerMonth: 300,
      exportsPerMonth: 250,
      maxWorkspaces: 20,
      maxProjects: 200,
      maxTeamSeats: 15,
      advancedAiNaming: true,
      detailedEvidence: true,
      pdfExport: true,
      csvExport: true,
      genamixWatermark: false,
      teamCollaboration: true,
      priorityProcessing: true,
      historyDays: 1095,
    },
    highlights: [
      '2,500 AI name generations / month',
      '500 full research reports / month',
      'Up to 20 workspaces & 15 team seats',
      'Shared projects, client-ready reports & priority support',
      '3-year archived research history',
    ],
  },
};

export function getPlanPrice(
  plan: PlanConfig,
  cycle: BillingCycle
): { amountUsd: number; monthlyEquivalentUsd: number; savingsPercent: number } {
  if (plan.monthlyPriceUsd <= 0) {
    return { amountUsd: 0, monthlyEquivalentUsd: 0, savingsPercent: 0 };
  }
  if (cycle === 'annual') {
    const discount = Math.max(0, Math.min(60, plan.annualDiscountPercent));
    const yearly = Number((plan.monthlyPriceUsd * 12 * (1 - discount / 100)).toFixed(2));
    return {
      amountUsd: yearly,
      monthlyEquivalentUsd: Number((yearly / 12).toFixed(2)),
      savingsPercent: discount,
    };
  }
  return {
    amountUsd: plan.monthlyPriceUsd,
    monthlyEquivalentUsd: plan.monthlyPriceUsd,
    savingsPercent: 0,
  };
}

export function getCurrentBillingPeriod(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function createEmptyUsage(now: Date = new Date()): UsageSnapshot {
  return {
    billingPeriod: getCurrentBillingPeriod(now),
    generationsUsed: 0,
    researchChecksUsed: 0,
    socialChecksUsed: 0,
    domainChecksUsed: 0,
    trademarkChecksUsed: 0,
    comparisonsUsed: 0,
    exportsUsed: 0,
    updatedAt: now.toISOString(),
  };
}

export type QuotaMetric =
  | 'generations'
  | 'researchChecks'
  | 'comparisons'
  | 'exports';

export interface QuotaCheckResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  percentUsed: number;
  reason?: string;
  recommendedPlan?: PlanId;
}

export function getRecommendedUpgrade(currentPlan: PlanId): PlanId | undefined {
  if (currentPlan === 'free') return 'starter';
  if (currentPlan === 'starter') return 'pro';
  if (currentPlan === 'pro') return 'business';
  return undefined;
}

export function checkQuota(
  plan: PlanConfig,
  usage: UsageSnapshot,
  metric: QuotaMetric,
  amount = 1
): QuotaCheckResult {
  const safeAmount = Math.max(0, Math.floor(amount));
  const map: Record<QuotaMetric, { used: number; limit: number; label: string }> = {
    generations: {
      used: usage.generationsUsed,
      limit: plan.entitlements.generationsPerMonth,
      label: 'AI name generations',
    },
    researchChecks: {
      used: usage.researchChecksUsed,
      limit: plan.entitlements.researchChecksPerMonth,
      label: 'availability research checks',
    },
    comparisons: {
      used: usage.comparisonsUsed,
      limit: plan.entitlements.comparisonsPerMonth,
      label: 'name comparisons',
    },
    exports: {
      used: usage.exportsUsed,
      limit: plan.entitlements.exportsPerMonth,
      label: 'report exports',
    },
  };

  const entry = map[metric];
  const remaining = Math.max(0, entry.limit - entry.used);
  const percentUsed = entry.limit > 0 ? Math.min(100, Math.round((entry.used / entry.limit) * 100)) : 100;
  const allowed = entry.used + safeAmount <= entry.limit;

  return {
    allowed,
    used: entry.used,
    limit: entry.limit,
    remaining,
    percentUsed,
    reason: allowed
      ? undefined
      : `Monthly limit reached for ${entry.label} (${entry.used}/${entry.limit}) on the ${plan.name} plan.`,
    recommendedPlan: allowed ? undefined : getRecommendedUpgrade(plan.planId),
  };
}

export function consumeQuotaAtomic(
  usage: UsageSnapshot,
  plan: PlanConfig,
  metric: QuotaMetric,
  amount = 1,
  now: Date = new Date()
): { ok: boolean; usage: UsageSnapshot; check: QuotaCheckResult } {
  const period = getCurrentBillingPeriod(now);
  const currentUsage = usage.billingPeriod === period ? usage : createEmptyUsage(now);
  const check = checkQuota(plan, currentUsage, metric, amount);
  if (!check.allowed) {
    return { ok: false, usage: currentUsage, check };
  }

  const next: UsageSnapshot = {
    ...currentUsage,
    updatedAt: now.toISOString(),
  };

  if (metric === 'generations') next.generationsUsed += amount;
  if (metric === 'researchChecks') next.researchChecksUsed += amount;
  if (metric === 'comparisons') next.comparisonsUsed += amount;
  if (metric === 'exports') next.exportsUsed += amount;

  return {
    ok: true,
    usage: next,
    check: checkQuota(plan, next, metric, 0),
  };
}
