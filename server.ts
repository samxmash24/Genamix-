import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_PLAN_CONFIGS,
  consumeQuotaAtomic,
  createEmptyUsage,
  getPlanPrice,
} from './src/lib/plans';
import {
  IdempotencyStore,
  applySubscriptionTransition,
  buildCancelTokenXml,
  buildChargeTokenRecurrentXml,
  buildCreateTokenXml,
  buildHostedCheckoutUrl,
  buildRefundTokenXml,
  buildVerifyTokenXml,
  isDpoPaymentApproved,
  isDpoPaymentPending,
  isValidDpoToken,
  isValidSafeHttpsUrl,
  parseDpoResponse,
  verifyCallbackSecret,
  type DpoParsedResponse,
} from './src/lib/payments';
import type {
  AuditLogEntry,
  BillingCycle,
  PaymentChannel,
  PaymentGatewayStatus,
  PaymentRecord,
  PlanConfig,
  PlanId,
  RefundRecord,
  RenewalMode,
  SubscriptionRecord,
  SupportTicket,
  UsageSnapshot,
} from './src/lib/types';
import {
  optionalAuth,
  requireAdmin,
  type AuthenticatedRequest,
} from './server/authVerify';
import {
  getResearchCacheStats,
  getTavilyStatus,
  runModularResearch,
} from './server/researchEngine';

const PORT = Number(process.env.PORT || 3000);
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// ---- Mutable Server-Authoritative Business Store (configurable from Admin) ----
const planConfigs: Record<PlanId, PlanConfig> = structuredClone(DEFAULT_PLAN_CONFIGS);
const usageStore = new Map<string, UsageSnapshot>();
const subscriptions = new Map<string, SubscriptionRecord>();
const paymentHistory: PaymentRecord[] = [];
const paymentsByRef = new Map<string, PaymentRecord>();
const paymentsByToken = new Map<string, PaymentRecord>();
const refunds: RefundRecord[] = [];
const auditLogs: AuditLogEntry[] = [
  {
    logId: `log_${crypto.randomBytes(4).toString('hex')}`,
    actorId: 'system',
    actorEmail: 'system@genamix.app',
    action: 'server.initialized',
    resource: 'plans/default',
    metadata: { plans: Object.keys(planConfigs) },
    timestamp: new Date().toISOString(),
  },
];
const apiMetrics = {
  totalRequests: 0,
  generationsCompleted: 0,
  researchCompleted: 0,
  apiErrors: 0,
  lastErrorAt: null as string | null,
};
const supportTickets: SupportTicket[] = [];
const idempotency = new IdempotencyStore(5000);

function getSubjectKey(req: AuthenticatedRequest): string {
  if (req.authUser?.uid) return `uid:${req.authUser.uid}`;
  const ip = (req.ip || 'anon').replace(/[^a-zA-Z0-9_.:-]/g, '');
  return `guest:${ip}`;
}

function getEffectivePlan(subjectKey: string): PlanConfig {
  const sub = subscriptions.get(subjectKey);
  if (sub && (sub.status === 'active' || sub.status === 'trialing' || sub.status === 'grace_period')) {
    return planConfigs[sub.planId] || planConfigs.free;
  }
  return planConfigs.free;
}

function getOrCreateUsage(subjectKey: string): UsageSnapshot {
  const existing = usageStore.get(subjectKey);
  if (existing) return existing;
  const fresh = createEmptyUsage();
  usageStore.set(subjectKey, fresh);
  return fresh;
}

const DEFAULT_DPO_API_URL = 'https://secure.3gdirectpay.com/API/v6/';
const DEFAULT_DPO_HOSTED_PAY_URL = 'https://secure.3gdirectpay.com/payv3.php';

function isPlaceholderSecret(val: string): boolean {
  if (!val) return true;
  return /^(my_|your_|placeholder|changeme|example|test_|todo|<)/i.test(val.trim());
}

function getDpoConfig() {
  const environment: 'sandbox' | 'production' =
    process.env.DPO_ENVIRONMENT === 'production' ? 'production' : 'sandbox';
  const explicitDisabled = process.env.DPO_ENABLED === 'false';
  const companyToken = (process.env.DPO_COMPANY_TOKEN || '').trim();
  const serviceType = (process.env.DPO_SERVICE_TYPE || '').trim();
  const apiBaseUrl = (process.env.DPO_API_BASE_URL || DEFAULT_DPO_API_URL).trim();
  const hostedPayUrl = (process.env.DPO_HOSTED_PAY_URL || DEFAULT_DPO_HOSTED_PAY_URL).trim();
  const callbackSecret = (process.env.DPO_CALLBACK_SECRET || '').trim();
  const defaultCurrency = (process.env.DPO_DEFAULT_CURRENCY || 'USD').trim().toUpperCase().slice(0, 3);
  const recurringEnabled = process.env.DPO_RECURRING_ENABLED === 'true';
  const mtnMomoEnabled = process.env.DPO_MTN_MOMO_ENABLED === 'true';
  const airtelMoneyEnabled = process.env.DPO_AIRTEL_MONEY_ENABLED === 'true';
  const missingEnvVars: string[] = [];
  if (isPlaceholderSecret(companyToken)) missingEnvVars.push('DPO_COMPANY_TOKEN');
  if (isPlaceholderSecret(serviceType)) missingEnvVars.push('DPO_SERVICE_TYPE');
  if (explicitDisabled) missingEnvVars.push('DPO_ENABLED=true');

  return {
    environment,
    companyToken,
    serviceType,
    apiBaseUrl,
    hostedPayUrl,
    callbackSecret,
    defaultCurrency,
    recurringEnabled,
    mtnMomoEnabled,
    airtelMoneyEnabled,
    missingEnvVars,
    configured: !explicitDisabled && missingEnvVars.length === 0,
  };
}

function getDpoGatewayStatus(): PaymentGatewayStatus {
  const cfg = getDpoConfig();
  const supportedMethods = ['Visa / Mastercard (Hosted Checkout)'];
  if (cfg.mtnMomoEnabled) supportedMethods.push('MTN MoMo (Customer-approved renewal)');
  if (cfg.airtelMoneyEnabled) supportedMethods.push('Airtel Money (Customer-approved renewal)');

  return {
    provider: 'dpo',
    name: 'DPO Pay by Network',
    environment: cfg.environment,
    configured: cfg.configured,
    apiBaseUrl: cfg.apiBaseUrl,
    hostedPayUrl: cfg.hostedPayUrl,
    defaultCurrency: cfg.defaultCurrency,
    recurringEnabled: cfg.recurringEnabled,
    mtnMomoEnabled: cfg.mtnMomoEnabled,
    airtelMoneyEnabled: cfg.airtelMoneyEnabled,
    callbackSecretConfigured: Boolean(cfg.callbackSecret),
    supportedMethods,
    currencies: [cfg.defaultCurrency, 'USD', 'RWF', 'EUR', 'GBP'].filter((v, i, a) => a.indexOf(v) === i),
    missingEnvVars: cfg.missingEnvVars,
    setupChecklist: [
      'Provision DPO Pay by Network CompanyToken (set DPO_COMPANY_TOKEN)',
      'Configure DPO ServiceType ID for Genamix SaaS subscriptions (set DPO_SERVICE_TYPE)',
      'Confirm live vs sandbox environment and settlement currency (DPO_ENVIRONMENT, DPO_DEFAULT_CURRENCY)',
      'Register Push Notification URL (/api/webhooks/dpo) and optional callback secret (DPO_CALLBACK_SECRET)',
      'Whitelist HTTPS RedirectURL (/api/billing/dpo/callback) and BackURL (/api/billing/dpo/back) in DPO merchant portal',
      'Request DPO merchant activation for Card Recurring Billing if enabling DPO_RECURRING_ENABLED=true',
      'Request DPO merchant activation for MTN MoMo / Airtel Money before enabling DPO_MTN_MOMO_ENABLED / DPO_AIRTEL_MONEY_ENABLED',
    ],
  };
}

function isChannelEnabled(channel: PaymentChannel): { ok: boolean; reason?: string } {
  const cfg = getDpoConfig();
  if (channel === 'mtn_momo' && !cfg.mtnMomoEnabled) {
    return { ok: false, reason: 'MTN MoMo is not yet enabled on this DPO merchant account (DPO_MTN_MOMO_ENABLED=true).' };
  }
  if (channel === 'airtel_money' && !cfg.airtelMoneyEnabled) {
    return { ok: false, reason: 'Airtel Money is not yet enabled on this DPO merchant account (DPO_AIRTEL_MONEY_ENABLED=true).' };
  }
  return { ok: true };
}

async function callDpoApi(xmlBody: string): Promise<DpoParsedResponse> {
  const cfg = getDpoConfig();
  if (!isValidSafeHttpsUrl(cfg.apiBaseUrl)) {
    throw new Error('DPO_API_BASE_URL must be a valid public HTTPS endpoint.');
  }
  const resp = await fetch(cfg.apiBaseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      Accept: 'application/xml',
    },
    body: xmlBody,
    signal: AbortSignal.timeout(12000),
  });
  const rawXml = await resp.text();
  if (!resp.ok) {
    throw new Error(`DPO API HTTP ${resp.status}`);
  }
  return parseDpoResponse(rawXml);
}

function getSafeAppUrl(): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  return `http://localhost:${PORT}`;
}

function getSafeBillingRedirectUrl(status: 'verified' | 'pending' | 'cancelled' | 'failed', companyRef?: string): string {
  const base = new URL(getSafeAppUrl());
  base.pathname = '/';
  base.searchParams.set('billing', status);
  if (companyRef && /^[a-zA-Z0-9_\-]{1,64}$/.test(companyRef)) {
    base.searchParams.set('ref', companyRef);
  }
  return base.toString();
}

function deriveRenewalMode(paymentChannel: PaymentChannel, recurringEnabled: boolean): RenewalMode {
  if (paymentChannel === 'mtn_momo' || paymentChannel === 'airtel_money') {
    return 'customer_approved_momo';
  }
  if (paymentChannel === 'card' && recurringEnabled) {
    return 'card_recurring';
  }
  return 'manual';
}

function getPaymentRecordOwnerKey(ownerId: string): string {
  return ownerId.startsWith('uid:') || ownerId.startsWith('guest:') ? ownerId : `uid:${ownerId}`;
}

async function verifyAndSettleDpoPayment(
  transToken: string,
  companyRefHint?: string,
  sourceActor = 'dpo:verifyToken'
): Promise<{ outcome: 'verified' | 'pending' | 'failed' | 'duplicate'; payment?: PaymentRecord; reason?: string }> {
  const cfg = getDpoConfig();
  if (!cfg.configured) {
    return { outcome: 'failed', reason: 'DPO merchant credentials are not configured.' };
  }
  if (!isValidDpoToken(transToken)) {
    return { outcome: 'failed', reason: 'Invalid DPO transaction token format.' };
  }

  const cleanToken = transToken.trim();
  const payment = paymentsByToken.get(cleanToken) || (companyRefHint ? paymentsByRef.get(companyRefHint) : undefined);

  // Always call DPO verifyToken server-side; never trust browser redirect params or raw push payloads.
  const verifyXml = buildVerifyTokenXml({
    companyToken: cfg.companyToken,
    transToken: cleanToken,
    companyRef: payment?.companyRef || companyRefHint,
  });
  const verified = await callDpoApi(verifyXml);

  if (isDpoPaymentPending(verified)) {
    if (payment) {
      payment.dpoResultCode = verified.result;
      payment.dpoResultExplanation = verified.resultExplanation;
      payment.updatedAt = new Date().toISOString();
    }
    return { outcome: 'pending', payment, reason: verified.resultExplanation };
  }

  if (!isDpoPaymentApproved(verified)) {
    if (payment && payment.status === 'pending') {
      payment.status = 'failed';
      payment.dpoResultCode = verified.result;
      payment.dpoResultExplanation = verified.resultExplanation;
      payment.updatedAt = new Date().toISOString();
      auditLogs.push({
        logId: `log_${crypto.randomBytes(4).toString('hex')}`,
        actorId: sourceActor,
        action: 'dpo.payment_verification_failed',
        resource: `payments/${payment.companyRef}`,
        metadata: { result: verified.result, explanation: verified.resultExplanation },
        timestamp: payment.updatedAt,
      });
    }
    return { outcome: 'failed', payment, reason: `${verified.result}: ${verified.resultExplanation}` };
  }

  if (!payment) {
    return { outcome: 'failed', reason: 'No matching server payment record found for this transaction token.' };
  }

  // Strictly confirm amount and currency match the pending server order
  const returnedAmount = verified.transactionFinalAmount ?? verified.transactionAmount;
  const returnedCurrency = (verified.transactionFinalCurrency || verified.transactionCurrency || '').toUpperCase();
  if (returnedAmount !== undefined && Math.abs(returnedAmount - payment.amount) > 0.01) {
    auditLogs.push({
      logId: `log_${crypto.randomBytes(4).toString('hex')}`,
      actorId: sourceActor,
      action: 'dpo.amount_mismatch_blocked',
      resource: `payments/${payment.companyRef}`,
      metadata: { expected: payment.amount, received: returnedAmount, currency: returnedCurrency },
      timestamp: new Date().toISOString(),
    });
    return { outcome: 'failed', payment, reason: 'Verified transaction amount does not match expected plan amount.' };
  }
  if (returnedCurrency && returnedCurrency !== payment.currency.toUpperCase()) {
    auditLogs.push({
      logId: `log_${crypto.randomBytes(4).toString('hex')}`,
      actorId: sourceActor,
      action: 'dpo.currency_mismatch_blocked',
      resource: `payments/${payment.companyRef}`,
      metadata: { expected: payment.currency, received: returnedCurrency },
      timestamp: new Date().toISOString(),
    });
    return { outcome: 'failed', payment, reason: 'Verified transaction currency does not match expected currency.' };
  }

  // Idempotent settlement
  const idemKey = `dpo:settle:${cleanToken}`;
  if (!idempotency.mark(idemKey) || payment.status === 'succeeded') {
    return { outcome: 'duplicate', payment };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  payment.status = 'succeeded';
  payment.transRef = verified.transRef || payment.transRef;
  payment.dpoResultCode = verified.result;
  payment.dpoResultExplanation = verified.resultExplanation;
  payment.verifiedAt = nowIso;
  payment.updatedAt = nowIso;

  const subjectKey = getPaymentRecordOwnerKey(payment.ownerId);
  const existing = subscriptions.get(subjectKey);
  const nextStatus = applySubscriptionTransition(existing?.status || 'expired', 'payment.succeeded');
  const periodDays = payment.billingCycle === 'annual' ? 365 : 30;
  const periodStart =
    existing && existing.status === 'active' && new Date(existing.currentPeriodEnd).getTime() > now.getTime()
      ? new Date(existing.currentPeriodEnd)
      : now;
  const periodEnd = new Date(periodStart.getTime() + periodDays * 86400000);
  const renewalMode = deriveRenewalMode(payment.paymentChannel, cfg.recurringEnabled);

  const subscriptionId = existing?.subscriptionId || `sub_${crypto.randomBytes(6).toString('hex')}`;
  payment.subscriptionId = subscriptionId;

  subscriptions.set(subjectKey, {
    subscriptionId,
    ownerId: payment.ownerId,
    planId: payment.planId,
    provider: 'dpo',
    paymentChannel: payment.paymentChannel,
    renewalMode,
    dpoSubscriptionToken: verified.subscriptionToken || existing?.dpoSubscriptionToken,
    lastTransToken: cleanToken,
    pendingRenewalRef: undefined,
    status: nextStatus,
    billingCycle: payment.billingCycle,
    currentPeriodStart: nowIso,
    currentPeriodEnd: periodEnd.toISOString(),
    cancelAtPeriodEnd: false,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  });

  auditLogs.push({
    logId: `log_${crypto.randomBytes(4).toString('hex')}`,
    actorId: sourceActor,
    action: 'dpo.payment_verified',
    resource: `subscriptions/${subscriptionId}`,
    metadata: {
      companyRef: payment.companyRef,
      planId: payment.planId,
      billingCycle: payment.billingCycle,
      channel: payment.paymentChannel,
      amount: payment.amount,
      currency: payment.currency,
      renewalMode,
    },
    timestamp: nowIso,
  });

  return { outcome: 'verified', payment };
}

// ---- Express App Setup ----
const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false, // Allows Vite dev assets & AI Studio iframe embedding
    crossOriginEmbedderPolicy: false,
    frameguard: false,
  })
);

function normalizeOrigin(raw: string): string | null {
  try {
    return new URL(raw.trim()).origin.toLowerCase();
  } catch {
    return null;
  }
}

const allowedOrigins = new Set(
  [...(process.env.ALLOWED_ORIGINS || '').split(','), process.env.APP_URL || '']
    .map((entry) => normalizeOrigin(entry))
    .filter((entry): entry is string => Boolean(entry))
);

app.use(
  cors((req, callback) => {
    const rawOrigin = req.header('origin');
    if (!rawOrigin) {
      return callback(null, { origin: true, credentials: true });
    }

    const normalized = normalizeOrigin(rawOrigin);
    if (!normalized) {
      return callback(null, { origin: false });
    }

    if (allowedOrigins.has(normalized)) {
      return callback(null, { origin: true, credentials: true });
    }

    // Allow true same-origin requests (covers dev, preview, shared URL, and custom domains behind proxies)
    const originHost = new URL(normalized).host.toLowerCase();
    const requestHosts = [
      ...(req.header('x-forwarded-host') || '').split(','),
      req.header('host') || '',
    ]
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);

    if (requestHosts.includes(originHost)) {
      return callback(null, { origin: true, credentials: true });
    }

    // Allow local loopback dev origins outside production
    if (
      process.env.NODE_ENV !== 'production' &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)
    ) {
      return callback(null, { origin: true, credentials: true });
    }

    // Reject disallowed cross-origin requests cleanly without throwing a 500 error
    return callback(null, { origin: false });
  })
);

// Preserve raw body and accept XML push notifications from DPO Pay by Network
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  })
);
app.use(
  express.text({
    type: ['application/xml', 'text/xml'],
    limit: '256kb',
  })
);

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'AI generation rate limit reached. Wait a moment before retrying.' },
});

app.use('/api/', apiLimiter, (_req, _res, next) => {
  apiMetrics.totalRequests++;
  next();
});

// ---- Health Check ----
app.get('/api/health', (_req, res) => {
  const gateway = getDpoGatewayStatus();
  const tavily = getTavilyStatus();
  res.json({
    status: 'ok',
    service: 'genamix-api',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    tavilyConfigured: tavily.configured,
    tavilyStatus: tavily.status,
    paymentProvider: 'dpo',
    paymentConfigured: gateway.configured,
    cache: getResearchCacheStats(),
    timestamp: new Date().toISOString(),
  });
});

// ---- Public Plans & DPO Gateway Status ----
app.get('/api/billing/plans', (_req, res) => {
  res.json({
    plans: Object.values(planConfigs),
    gateway: getDpoGatewayStatus(),
  });
});

app.get('/api/billing/status', optionalAuth, (req: AuthenticatedRequest, res) => {
  const key = getSubjectKey(req);
  const ownerId = req.authUser?.uid || key;
  const sub = subscriptions.get(key) || null;
  const plan = getEffectivePlan(key);
  const usage = getOrCreateUsage(key);
  const userPayments = paymentHistory.filter((p) => p.ownerId === ownerId);
  const userRefunds = refunds.filter((r) => r.ownerId === ownerId);

  res.json({
    authenticated: Boolean(req.authUser),
    isAdmin: Boolean(req.authUser?.isAdmin),
    plan,
    subscription: sub,
    usage,
    payments: userPayments.slice(-30).reverse(),
    refunds: userRefunds.slice(-20).reverse(),
    gateway: getDpoGatewayStatus(),
  });
});

// ---- AI Name Generator (Server-Side Gemini API via Interactions API) ----
const generateNamesSchema = z.object({
  businessType: z.string().min(1).max(120),
  industry: z.string().min(1).max(120),
  audience: z.string().max(200).optional().default('Global customers'),
  style: z.string().min(1).max(80).default('Modern & Invented'),
  keywords: z.string().max(240).optional().default(''),
  desiredLength: z.enum(['short', 'medium', 'flexible']).optional().default('short'),
  language: z.string().max(60).optional().default('English'),
  personality: z.string().max(120).optional().default('Trustworthy, clear, modern'),
  count: z.number().int().min(3).max(12).optional().default(8),
  projectId: z.string().max(128).optional().default('default'),
});

app.post('/api/ai/generate-names', aiLimiter, optionalAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = generateNamesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input parameters.', details: parsed.error.flatten() });
    return;
  }

  const key = getSubjectKey(req);
  const plan = getEffectivePlan(key);
  const currentUsage = getOrCreateUsage(key);

  // Atomically check & reserve quota BEFORE calling Gemini
  const reserved = consumeQuotaAtomic(currentUsage, plan, 'generations', 1);
  if (!reserved.ok) {
    res.status(402).json({
      error: reserved.check.reason,
      quotaExceeded: true,
      metric: 'generations',
      recommendedPlan: reserved.check.recommendedPlan,
      usage: currentUsage,
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Configure it to generate brand names with AI.',
    });
    return;
  }

  const d = parsed.data;
  try {
    const prompt = [
      `Generate exactly ${d.count} original, memorable brand name candidates.`,
      `Business type: ${d.businessType}`,
      `Industry: ${d.industry}`,
      `Target audience: ${d.audience}`,
      `Naming style: ${d.style}`,
      `Keywords / concepts: ${d.keywords || 'None specified'}`,
      `Desired length: ${d.desiredLength}`,
      `Language / roots: ${d.language}`,
      `Brand personality: ${d.personality}`,
      'Important: Do NOT claim any name is legally cleared, trademark-free, or guaranteed available.',
      'Return structured JSON matching the requested schema.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a senior global brand naming strategist for Genamix. Invent sharp, distinct, pronounceable names tailored to the user industry. Never include generic cliché words like Synergy, Nexus, Apex, or Nova unless specifically requested. Never claim a name is legally cleared.',
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            candidates: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  explanation: { type: 'string' },
                  meaning: { type: 'string' },
                  pronunciation: { type: 'string' },
                  positioning: { type: 'string' },
                  similarNotes: { type: 'string' },
                },
                required: ['name', 'explanation', 'meaning', 'pronunciation', 'positioning', 'similarNotes'],
              },
            },
          },
          required: ['candidates'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{"candidates":[]}';
    const json = JSON.parse(rawText) as {
      candidates: Array<{
        name: string;
        explanation: string;
        meaning: string;
        pronunciation: string;
        positioning: string;
        similarNotes: string;
      }>;
    };

    // Only commit quota AFTER successful Gemini generation (failed calls never consume quota)
    usageStore.set(key, reserved.usage);
    apiMetrics.generationsCompleted++;

    const now = new Date().toISOString();
    const candidates = (json.candidates || []).slice(0, d.count).map((c) => ({
      nameId: `nm_${crypto.randomBytes(6).toString('hex')}`,
      projectId: d.projectId,
      name: String(c.name || '').slice(0, 80),
      explanation: String(c.explanation || '').slice(0, 1000),
      meaning: String(c.meaning || '').slice(0, 400),
      namingStyle: d.style,
      industry: d.industry,
      pronunciation: String(c.pronunciation || '').slice(0, 120),
      positioning: String(c.positioning || '').slice(0, 500),
      similarNotes: String(c.similarNotes || '').slice(0, 500),
      language: d.language,
      personality: d.personality,
      createdAt: now,
    }));

    res.json({ candidates, usage: reserved.usage, plan: plan.planId });
  } catch (err) {
    apiMetrics.apiErrors++;
    apiMetrics.lastErrorAt = new Date().toISOString();
    res.status(502).json({
      error: 'AI name generation failed upstream. Your quota was not consumed.',
      detail: err instanceof Error ? err.message : 'Upstream error',
    });
  }
});

// ---- Live Availability Intelligence Research ----
const researchSchema = z.object({
  candidateName: z.string().min(1).max(80),
  industry: z.string().max(120).optional().default('General'),
  projectId: z.string().max(128).optional().default('default'),
  forceRefresh: z.boolean().optional().default(false),
  includeAiSummary: z.boolean().optional().default(true),
});

app.post('/api/research/run', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = researchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid research request.', details: parsed.error.flatten() });
    return;
  }

  const key = getSubjectKey(req);
  const plan = getEffectivePlan(key);
  const currentUsage = getOrCreateUsage(key);

  const reserved = consumeQuotaAtomic(currentUsage, plan, 'researchChecks', 1);
  if (!reserved.ok) {
    res.status(402).json({
      error: reserved.check.reason,
      quotaExceeded: true,
      metric: 'researchChecks',
      recommendedPlan: reserved.check.recommendedPlan,
      usage: currentUsage,
    });
    return;
  }

  try {
    const report = await runModularResearch({
      candidateName: parsed.data.candidateName,
      industry: parsed.data.industry,
      projectId: parsed.data.projectId,
      ownerId: req.authUser?.uid || key,
      plan,
      forceRefresh: parsed.data.forceRefresh,
    });

    if (parsed.data.includeAiSummary && process.env.GEMINI_API_KEY) {
      try {
        const occupiedDomains = report.domainResults.filter((d) => d.status === 'occupied').map((d) => d.domain);
        const availableDomains = report.domainResults.filter((d) => d.status === 'available').map((d) => d.domain);
        const gh = report.socialResults.find((s) => s.platform === 'GitHub');
        const summaryResp = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'Summarize brand availability evidence in 2-3 concise, neutral sentences. Always remind the reader that automated checks are informational and not legal clearance.',
          input: `Candidate: ${report.candidateName} (${report.industry}). Coverage: ${report.coveragePercentage}%. Risk category: ${report.riskCategory}. Occupied domains: ${occupiedDomains.join(', ') || 'none confirmed'}. Available RDAP domains: ${availableDomains.join(', ') || 'none confirmed'}. GitHub: ${gh?.status || 'unverified'}. Similar matches: ${report.similarNames.slice(0, 3).map((m) => `${m.name} (${m.similarityScore}%)`).join(', ') || 'none elevated'}.`,
          store: false,
          generation_config: { thinking_level: 'minimal' },
        });
        report.aiSummary = summaryResp.output_text?.trim();
      } catch {
        // Non-fatal: report still returns full factual evidence without crashing
      }
    }

    // Consume quota once research succeeded (do not double-count if cached)
    if (!report.fromCache) {
      usageStore.set(key, reserved.usage);
    }
    apiMetrics.researchCompleted++;

    res.json({ report, usage: report.fromCache ? currentUsage : reserved.usage, plan: plan.planId });
  } catch (err) {
    apiMetrics.apiErrors++;
    apiMetrics.lastErrorAt = new Date().toISOString();
    res.status(502).json({
      error: 'Availability research encountered an error. Your quota was not consumed.',
      detail: err instanceof Error ? err.message : 'Research failure',
    });
  }
});

// ---- Server-Enforced Quota Consumption for Exports & Comparisons ----
const quotaConsumeSchema = z.object({
  metric: z.enum(['comparisons', 'exports']),
});

app.post('/api/usage/consume', optionalAuth, (req: AuthenticatedRequest, res) => {
  const parsed = quotaConsumeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quota metric.' });
    return;
  }
  const key = getSubjectKey(req);
  const plan = getEffectivePlan(key);
  const currentUsage = getOrCreateUsage(key);
  const result = consumeQuotaAtomic(currentUsage, plan, parsed.data.metric, 1);
  if (!result.ok) {
    res.status(402).json({
      error: result.check.reason,
      quotaExceeded: true,
      metric: parsed.data.metric,
      recommendedPlan: result.check.recommendedPlan,
      usage: currentUsage,
    });
    return;
  }
  usageStore.set(key, result.usage);
  res.json({ ok: true, usage: result.usage });
});

// ---- DPO Pay by Network Hosted Checkout (NEVER simulates paid success) ----
const checkoutSchema = z.object({
  planId: z.enum(['starter', 'pro', 'business']),
  billingCycle: z.enum(['monthly', 'annual']),
  paymentChannel: z.enum(['hosted_choice', 'card', 'mtn_momo', 'airtel_money']).optional().default('hosted_choice'),
  customerEmail: z.string().email().max(254),
  customerFirstName: z.string().max(60).optional(),
  customerLastName: z.string().max(60).optional(),
  customerPhone: z.string().max(32).optional(),
  customerCountry: z.string().max(2).optional(),
});

app.post('/api/billing/checkout', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid checkout request.', details: parsed.error.flatten() });
    return;
  }

  const {
    planId,
    billingCycle,
    paymentChannel,
    customerEmail,
    customerFirstName,
    customerLastName,
    customerPhone,
    customerCountry,
  } = parsed.data;

  const plan = planConfigs[planId];
  if (!plan || !plan.enabled) {
    res.status(400).json({ error: 'Selected plan is currently unavailable.' });
    return;
  }

  const gateway = getDpoGatewayStatus();
  if (!gateway.configured) {
    res.status(503).json({
      error: 'DPO Pay by Network is not yet configured with live merchant credentials. Payments are never simulated.',
      configurationRequired: true,
      provider: 'dpo',
      missingEnvVars: gateway.missingEnvVars,
      setupChecklist: gateway.setupChecklist,
    });
    return;
  }

  const channelCheck = isChannelEnabled(paymentChannel);
  if (!channelCheck.ok) {
    res.status(400).json({ error: channelCheck.reason, channelDisabled: true });
    return;
  }

  const cfg = getDpoConfig();
  const pricing = getPlanPrice(plan, billingCycle);
  const currency = cfg.defaultCurrency;
  const appUrl = getSafeAppUrl();
  const companyRef = `gnx_${planId}_${billingCycle}_${crypto.randomBytes(6).toString('hex')}`;
  const ownerId = req.authUser?.uid || getSubjectKey(req);
  const allowRecurrent = cfg.recurringEnabled && paymentChannel === 'card';

  try {
    const createXml = buildCreateTokenXml({
      companyToken: cfg.companyToken,
      serviceType: cfg.serviceType,
      amount: pricing.amountUsd,
      currency,
      companyRef,
      redirectUrl: `${appUrl}/api/billing/dpo/callback?ref=${encodeURIComponent(companyRef)}`,
      backUrl: `${appUrl}/api/billing/dpo/back?ref=${encodeURIComponent(companyRef)}`,
      serviceDescription: `Genamix ${plan.name} (${billingCycle})`,
      customerEmail,
      customerFirstName,
      customerLastName,
      customerPhone,
      customerCountry,
      paymentChannel,
      allowRecurrent,
      ptlMinutes: 30,
    });

    const dpoRes = await callDpoApi(createXml);
    if (dpoRes.result !== '000' || !dpoRes.transToken || !isValidDpoToken(dpoRes.transToken)) {
      res.status(502).json({
        error: `DPO createToken failed (${dpoRes.result || 'unknown'}): ${dpoRes.resultExplanation}`,
      });
      return;
    }

    const checkoutUrl = buildHostedCheckoutUrl(dpoRes.transToken, cfg.hostedPayUrl);
    const nowIso = new Date().toISOString();
    const pendingRecord: PaymentRecord = {
      paymentId: `pay_${crypto.randomBytes(6).toString('hex')}`,
      ownerId,
      customerEmail,
      provider: 'dpo',
      paymentChannel,
      companyRef,
      transToken: dpoRes.transToken,
      transRef: dpoRes.transRef,
      amount: pricing.amountUsd,
      currency,
      status: 'pending',
      planId,
      billingCycle,
      dpoResultCode: dpoRes.result,
      dpoResultExplanation: dpoRes.resultExplanation,
      refundStatus: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    paymentHistory.push(pendingRecord);
    paymentsByRef.set(companyRef, pendingRecord);
    paymentsByToken.set(dpoRes.transToken, pendingRecord);

    auditLogs.push({
      logId: `log_${crypto.randomBytes(4).toString('hex')}`,
      actorId: ownerId,
      actorEmail: customerEmail,
      action: 'dpo.token_created',
      resource: `payments/${companyRef}`,
      metadata: { planId, billingCycle, paymentChannel, amount: pricing.amountUsd, currency, allowRecurrent },
      timestamp: nowIso,
    });

    res.json({
      provider: 'dpo',
      checkoutUrl,
      transToken: dpoRes.transToken,
      companyRef,
      amountUsd: pricing.amountUsd,
      currency,
      paymentChannel,
    });
  } catch (err) {
    res.status(502).json({
      error: 'Unable to reach DPO Pay by Network API.',
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }
});

// ---- DPO RedirectURL Callback (Server-side verifyToken required) ----
app.get('/api/billing/dpo/callback', async (req, res) => {
  const tokenParam = String(req.query.TransactionToken || req.query.TransToken || req.query.ID || '').trim();
  const refParam = String(req.query.CompanyRef || req.query.ref || '').trim();

  if (!tokenParam || !isValidDpoToken(tokenParam)) {
    res.redirect(302, getSafeBillingRedirectUrl('failed', refParam));
    return;
  }

  try {
    const result = await verifyAndSettleDpoPayment(tokenParam, refParam, 'dpo:callback');
    if (result.outcome === 'verified' || result.outcome === 'duplicate') {
      res.redirect(302, getSafeBillingRedirectUrl('verified', result.payment?.companyRef || refParam));
    } else if (result.outcome === 'pending') {
      res.redirect(302, getSafeBillingRedirectUrl('pending', result.payment?.companyRef || refParam));
    } else {
      res.redirect(302, getSafeBillingRedirectUrl('failed', result.payment?.companyRef || refParam));
    }
  } catch {
    res.redirect(302, getSafeBillingRedirectUrl('failed', refParam));
  }
});

// ---- DPO BackURL Handler (Customer canceled / clicked back on hosted checkout) ----
app.get('/api/billing/dpo/back', (req, res) => {
  const refParam = String(req.query.CompanyRef || req.query.ref || '').trim();
  const payment = refParam ? paymentsByRef.get(refParam) : undefined;
  if (payment && payment.status === 'pending') {
    payment.status = 'canceled';
    payment.updatedAt = new Date().toISOString();
    auditLogs.push({
      logId: `log_${crypto.randomBytes(4).toString('hex')}`,
      actorId: payment.ownerId,
      action: 'dpo.checkout_canceled_by_customer',
      resource: `payments/${payment.companyRef}`,
      timestamp: payment.updatedAt,
    });
  }
  res.redirect(302, getSafeBillingRedirectUrl('cancelled', refParam));
});

// ---- Explicit Server-Side Re-Verification Endpoint ----
const verifySchema = z.object({
  transToken: z.string().min(8).max(128).optional(),
  companyRef: z.string().min(1).max(64).optional(),
});

app.post('/api/billing/verify', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.transToken && !parsed.data.companyRef)) {
    res.status(400).json({ error: 'Provide transToken or companyRef to verify.' });
    return;
  }

  const gateway = getDpoGatewayStatus();
  if (!gateway.configured) {
    res.status(503).json({
      error: 'DPO Pay by Network credentials are not configured; server-side verification cannot run.',
      configurationRequired: true,
      missingEnvVars: gateway.missingEnvVars,
    });
    return;
  }

  const lookup = parsed.data.companyRef ? paymentsByRef.get(parsed.data.companyRef) : undefined;
  const token = parsed.data.transToken || lookup?.transToken;
  if (!token) {
    res.status(404).json({ error: 'Payment transaction record not found.' });
    return;
  }

  // Enforce ownership unless admin
  const callerOwner = req.authUser?.uid || getSubjectKey(req);
  const byTok = paymentsByToken.get(token) || lookup;
  if (byTok && byTok.ownerId !== callerOwner && !req.authUser?.isAdmin) {
    res.status(403).json({ error: 'Not authorized to verify this transaction.' });
    return;
  }

  try {
    const result = await verifyAndSettleDpoPayment(token, parsed.data.companyRef, `api:verify:${callerOwner}`);
    res.json({
      outcome: result.outcome,
      payment: result.payment || null,
      reason: result.reason,
      subscription: byTok ? subscriptions.get(getPaymentRecordOwnerKey(byTok.ownerId)) || null : null,
    });
  } catch (err) {
    res.status(502).json({
      error: 'Unable to verify payment with DPO API.',
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }
});

// ---- DPO Push Notification Webhook (XML or JSON; always verifies via verifyToken) ----
app.post('/api/webhooks/dpo', async (req, res) => {
  const cfg = getDpoConfig();
  const receivedSecret =
    (req.headers['x-dpo-callback-secret'] as string | undefined) ||
    (typeof req.query.secret === 'string' ? req.query.secret : undefined);

  if (!verifyCallbackSecret(receivedSecret, cfg.callbackSecret || undefined)) {
    res.status(401).json({ error: 'Invalid DPO callback secret.' });
    return;
  }

  if (!cfg.configured) {
    res.status(503).json({ error: 'DPO merchant credentials are not configured.' });
    return;
  }

  let transToken = '';
  let companyRef = '';

  if (typeof req.body === 'string') {
    const parsedXml = parseDpoResponse(req.body);
    transToken = parsedXml.transToken || '';
    const refMatch = /<CompanyRef>\s*([\s\S]*?)\s*<\/CompanyRef>/i.exec(req.body);
    companyRef = refMatch ? refMatch[1].trim() : '';
  } else if (req.body && typeof req.body === 'object') {
    const obj = req.body as Record<string, unknown>;
    transToken = String(obj.TransToken || obj.TransactionToken || obj.transToken || '').trim();
    companyRef = String(obj.CompanyRef || obj.companyRef || '').trim();
  }

  if (!transToken || !isValidDpoToken(transToken)) {
    res.status(400).json({ error: 'Missing or invalid TransToken in DPO notification.' });
    return;
  }

  try {
    const result = await verifyAndSettleDpoPayment(transToken, companyRef, 'webhook:dpo');
    res.status(200).json({
      ok: true,
      outcome: result.outcome,
      duplicate: result.outcome === 'duplicate',
    });
  } catch (err) {
    res.status(502).json({
      error: 'DPO webhook verification failed upstream.',
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }
});

// ---- Customer-Approved Mobile Money Renewal ----
const renewMomoSchema = z.object({
  paymentChannel: z.enum(['mtn_momo', 'airtel_money']),
  customerEmail: z.string().email().max(254),
  customerPhone: z.string().min(6).max(32),
  customerFirstName: z.string().max(60).optional(),
  customerLastName: z.string().max(60).optional(),
});

app.post('/api/billing/renew-momo', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = renewMomoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid Mobile Money channel, email, and phone number.' });
    return;
  }

  const key = getSubjectKey(req);
  const sub = subscriptions.get(key);
  if (!sub) {
    res.status(404).json({ error: 'No existing subscription found to renew.' });
    return;
  }

  const gateway = getDpoGatewayStatus();
  if (!gateway.configured) {
    res.status(503).json({
      error: 'DPO Pay by Network credentials are not configured. Renewal links cannot be simulated.',
      configurationRequired: true,
      missingEnvVars: gateway.missingEnvVars,
      setupChecklist: gateway.setupChecklist,
    });
    return;
  }

  const channelCheck = isChannelEnabled(parsed.data.paymentChannel);
  if (!channelCheck.ok) {
    res.status(400).json({ error: channelCheck.reason });
    return;
  }

  const cfg = getDpoConfig();
  const plan = planConfigs[sub.planId];
  const pricing = getPlanPrice(plan, sub.billingCycle);
  const appUrl = getSafeAppUrl();
  const companyRef = `gnx_ren_${sub.planId}_${crypto.randomBytes(6).toString('hex')}`;
  const ownerId = req.authUser?.uid || key;

  try {
    const createXml = buildCreateTokenXml({
      companyToken: cfg.companyToken,
      serviceType: cfg.serviceType,
      amount: pricing.amountUsd,
      currency: cfg.defaultCurrency,
      companyRef,
      redirectUrl: `${appUrl}/api/billing/dpo/callback?ref=${encodeURIComponent(companyRef)}`,
      backUrl: `${appUrl}/api/billing/dpo/back?ref=${encodeURIComponent(companyRef)}`,
      serviceDescription: `Genamix ${plan.name} Renewal (${sub.billingCycle})`,
      customerEmail: parsed.data.customerEmail,
      customerFirstName: parsed.data.customerFirstName,
      customerLastName: parsed.data.customerLastName,
      customerPhone: parsed.data.customerPhone,
      paymentChannel: parsed.data.paymentChannel,
      allowRecurrent: false,
      ptlMinutes: 45,
    });

    const dpoRes = await callDpoApi(createXml);
    if (dpoRes.result !== '000' || !dpoRes.transToken || !isValidDpoToken(dpoRes.transToken)) {
      res.status(502).json({
        error: `DPO Mobile Money renewal token failed (${dpoRes.result}): ${dpoRes.resultExplanation}`,
      });
      return;
    }

    const checkoutUrl = buildHostedCheckoutUrl(dpoRes.transToken, cfg.hostedPayUrl);
    const nowIso = new Date().toISOString();
    const record: PaymentRecord = {
      paymentId: `pay_${crypto.randomBytes(6).toString('hex')}`,
      ownerId,
      customerEmail: parsed.data.customerEmail,
      subscriptionId: sub.subscriptionId,
      provider: 'dpo',
      paymentChannel: parsed.data.paymentChannel,
      companyRef,
      transToken: dpoRes.transToken,
      amount: pricing.amountUsd,
      currency: cfg.defaultCurrency,
      status: 'pending',
      planId: sub.planId,
      billingCycle: sub.billingCycle,
      dpoResultCode: dpoRes.result,
      dpoResultExplanation: dpoRes.resultExplanation,
      refundStatus: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    paymentHistory.push(record);
    paymentsByRef.set(companyRef, record);
    paymentsByToken.set(dpoRes.transToken, record);

    sub.pendingRenewalRef = companyRef;
    sub.status = applySubscriptionTransition(sub.status, 'renewal.required');
    sub.updatedAt = nowIso;

    res.json({ checkoutUrl, transToken: dpoRes.transToken, companyRef, amountUsd: pricing.amountUsd });
  } catch (err) {
    res.status(502).json({
      error: 'Unable to create Mobile Money renewal link with DPO.',
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }
});

// ---- Cancel Renewal (calls DPO cancelToken if a pending token exists) ----
app.post('/api/billing/cancel', optionalAuth, async (req: AuthenticatedRequest, res) => {
  const key = getSubjectKey(req);
  const sub = subscriptions.get(key);
  if (!sub) {
    res.status(404).json({ error: 'No active paid subscription found for this account.' });
    return;
  }

  const cfg = getDpoConfig();
  if (cfg.configured && sub.pendingRenewalRef) {
    const pending = paymentsByRef.get(sub.pendingRenewalRef);
    if (pending && pending.status === 'pending' && isValidDpoToken(pending.transToken)) {
      try {
        await callDpoApi(buildCancelTokenXml({ companyToken: cfg.companyToken, transToken: pending.transToken }));
        pending.status = 'canceled';
        pending.updatedAt = new Date().toISOString();
      } catch {
        // Non-fatal: still flag cancelAtPeriodEnd locally
      }
    }
  }

  const updated: SubscriptionRecord = {
    ...sub,
    cancelAtPeriodEnd: true,
    pendingRenewalRef: undefined,
    updatedAt: new Date().toISOString(),
  };
  subscriptions.set(key, updated);
  auditLogs.push({
    logId: `log_${crypto.randomBytes(4).toString('hex')}`,
    actorId: req.authUser?.uid || key,
    action: 'subscription.cancel_requested',
    resource: `subscriptions/${sub.subscriptionId}`,
    timestamp: updated.updatedAt,
  });
  res.json({ subscription: updated });
});

// ---- Customer Refund Request ----
const refundRequestSchema = z.object({
  paymentId: z.string().min(4).max(64),
  reason: z.string().min(5).max(300),
});

app.post('/api/billing/refunds/request', optionalAuth, (req: AuthenticatedRequest, res) => {
  const parsed = refundRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide paymentId and a clear refund reason (min 5 chars).' });
    return;
  }
  const callerOwner = req.authUser?.uid || getSubjectKey(req);
  const payment = paymentHistory.find((p) => p.paymentId === parsed.data.paymentId && p.ownerId === callerOwner);
  if (!payment) {
    res.status(404).json({ error: 'Payment record not found for your account.' });
    return;
  }
  if (payment.status !== 'succeeded') {
    res.status(400).json({ error: 'Only verified succeeded payments are eligible for refund requests.' });
    return;
  }
  if (refunds.some((r) => r.paymentId === payment.paymentId && ['requested', 'processing', 'refunded'].includes(r.status))) {
    res.status(409).json({ error: 'A refund request already exists for this payment.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const refund: RefundRecord = {
    refundId: `rfd_${crypto.randomBytes(5).toString('hex')}`,
    paymentId: payment.paymentId,
    ownerId: payment.ownerId,
    companyRef: payment.companyRef,
    transToken: payment.transToken,
    amount: payment.amount,
    currency: payment.currency,
    reason: parsed.data.reason,
    status: 'requested',
    requestedBy: callerOwner,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  refunds.unshift(refund);
  payment.refundStatus = 'requested';
  payment.updatedAt = nowIso;

  auditLogs.push({
    logId: `log_${crypto.randomBytes(4).toString('hex')}`,
    actorId: callerOwner,
    action: 'refund.requested',
    resource: `refunds/${refund.refundId}`,
    metadata: { paymentId: payment.paymentId, amount: refund.amount, currency: refund.currency },
    timestamp: nowIso,
  });

  res.status(201).json({ refund });
});

// ---- Support Tickets ----
const ticketSchema = z.object({
  subject: z.string().min(3).max(160),
  message: z.string().min(10).max(2000),
  email: z.string().email().max(254),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional().default('normal'),
});

app.post('/api/support/tickets', optionalAuth, (req: AuthenticatedRequest, res) => {
  const parsed = ticketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete subject, message (min 10 chars), and valid email.' });
    return;
  }
  const now = new Date().toISOString();
  const ticket: SupportTicket = {
    ticketId: `tkt_${crypto.randomBytes(5).toString('hex')}`,
    ownerId: req.authUser?.uid || getSubjectKey(req),
    userEmail: parsed.data.email,
    subject: parsed.data.subject,
    message: parsed.data.message,
    status: 'open',
    priority: parsed.data.priority,
    createdAt: now,
    updatedAt: now,
  };
  supportTickets.unshift(ticket);
  res.status(201).json({ ticket });
});

// ---- Server-Authorized Admin Revenue & Operations Dashboard ----
app.get('/api/admin/overview', requireAdmin, (_req: AuthenticatedRequest, res) => {
  const subs = Array.from(subscriptions.values());
  const activeSubs = subs.filter((s) => s.status === 'active');
  const mrr = activeSubs.reduce((sum, s) => {
    const p = planConfigs[s.planId];
    return sum + (p ? getPlanPrice(p, s.billingCycle).monthlyEquivalentUsd : 0);
  }, 0);

  const succeededPayments = paymentHistory.filter((p) => p.status === 'succeeded' || p.status === 'refunded');
  const grossRevenueUsd = succeededPayments.reduce((sum, p) => sum + p.amount, 0);
  const totalRefundedUsd = refunds
    .filter((r) => r.status === 'refunded')
    .reduce((sum, r) => sum + r.amount, 0);
  const netRevenueUsd = Math.max(0, grossRevenueUsd - totalRefundedUsd);

  const revenueByPlan: Record<string, number> = { starter: 0, pro: 0, business: 0 };
  const revenueByChannel: Record<string, number> = {
    hosted_choice: 0,
    card: 0,
    mtn_momo: 0,
    airtel_money: 0,
  };
  for (const p of succeededPayments) {
    revenueByPlan[p.planId] = Number(((revenueByPlan[p.planId] || 0) + p.amount).toFixed(2));
    revenueByChannel[p.paymentChannel] = Number(((revenueByChannel[p.paymentChannel] || 0) + p.amount).toFixed(2));
  }

  res.json({
    metrics: {
      totalActiveSessions: usageStore.size,
      paidSubscriptions: activeSubs.length,
      mrrUsd: Number(mrr.toFixed(2)),
      arrUsd: Number((mrr * 12).toFixed(2)),
      grossRevenueUsd: Number(grossRevenueUsd.toFixed(2)),
      netRevenueUsd: Number(netRevenueUsd.toFixed(2)),
      totalRefundedUsd: Number(totalRefundedUsd.toFixed(2)),
      pendingTransactions: paymentHistory.filter((p) => p.status === 'pending').length,
      refundCount: refunds.filter((r) => r.status === 'refunded').length,
      pendingRefunds: refunds.filter((r) => r.status === 'requested').length,
      canceledSubscriptions: subs.filter((s) => s.status === 'canceled' || s.cancelAtPeriodEnd).length,
      failedPayments: paymentHistory.filter((p) => p.status === 'failed').length,
      generationsCompleted: apiMetrics.generationsCompleted,
      researchCompleted: apiMetrics.researchCompleted,
      apiErrors: apiMetrics.apiErrors,
      totalApiRequests: apiMetrics.totalRequests,
    },
    revenueByPlan,
    revenueByChannel,
    providers: {
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN),
      tavilyConfigured: getTavilyStatus().configured,
      tavilyStatus: getTavilyStatus().status,
      tavilyNote: getTavilyStatus().note,
      rdapStatus: 'operational',
      cache: getResearchCacheStats(),
    },
    gateway: getDpoGatewayStatus(),
    plans: Object.values(planConfigs),
    subscriptions: subs.slice(0, 50),
    payments: paymentHistory.slice(-50).reverse(),
    refunds: refunds.slice(0, 50),
    tickets: supportTickets.slice(0, 50),
    auditLogs: auditLogs.slice(-80).reverse(),
  });
});

// ---- Admin DPO Refund Processing ----
app.post('/api/admin/refunds/:refundId/process', requireAdmin, async (req: AuthenticatedRequest, res) => {
  const refund = refunds.find((r) => r.refundId === req.params.refundId);
  if (!refund) {
    res.status(404).json({ error: 'Refund record not found.' });
    return;
  }
  const parsed = z
    .object({
      action: z.enum(['approve', 'reject']),
      note: z.string().max(250).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid refund processing request.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const payment = paymentHistory.find((p) => p.paymentId === refund.paymentId);

  if (parsed.data.action === 'reject') {
    refund.status = 'rejected';
    refund.dpoExplanation = parsed.data.note || 'Rejected by administrator';
    refund.processedBy = req.authUser!.email || req.authUser!.uid;
    refund.updatedAt = nowIso;
    if (payment) {
      payment.refundStatus = 'none';
      payment.updatedAt = nowIso;
    }
    auditLogs.push({
      logId: `log_${crypto.randomBytes(4).toString('hex')}`,
      actorId: req.authUser!.uid,
      actorEmail: req.authUser!.email,
      action: 'refund.rejected',
      resource: `refunds/${refund.refundId}`,
      timestamp: nowIso,
    });
    res.json({ refund });
    return;
  }

  const cfg = getDpoConfig();
  if (!cfg.configured) {
    res.status(503).json({
      error: 'DPO Pay by Network credentials are not configured. Refunds are never simulated.',
      configurationRequired: true,
      missingEnvVars: cfg.missingEnvVars,
    });
    return;
  }

  try {
    const refundXml = buildRefundTokenXml({
      companyToken: cfg.companyToken,
      transToken: refund.transToken,
      refundAmount: refund.amount,
      refundDetails: parsed.data.note || refund.reason,
    });
    const dpoRes = await callDpoApi(refundXml);
    refund.dpoResultCode = dpoRes.result;
    refund.dpoExplanation = dpoRes.resultExplanation;
    refund.processedBy = req.authUser!.email || req.authUser!.uid;
    refund.updatedAt = nowIso;

    if (dpoRes.result !== '000') {
      refund.status = 'failed';
      if (payment) {
        payment.refundStatus = 'failed';
        payment.updatedAt = nowIso;
      }
      res.status(502).json({
        error: `DPO refundToken failed (${dpoRes.result}): ${dpoRes.resultExplanation}`,
        refund,
      });
      return;
    }

    refund.status = 'refunded';
    if (payment) {
      payment.status = 'refunded';
      payment.refundStatus = 'refunded';
      payment.refundAmount = refund.amount;
      payment.updatedAt = nowIso;
      const sub = subscriptions.get(getPaymentRecordOwnerKey(payment.ownerId));
      if (sub) {
        sub.status = applySubscriptionTransition(sub.status, 'payment.refunded');
        sub.updatedAt = nowIso;
      }
    }

    auditLogs.push({
      logId: `log_${crypto.randomBytes(4).toString('hex')}`,
      actorId: req.authUser!.uid,
      actorEmail: req.authUser!.email,
      action: 'refund.processed_dpo',
      resource: `refunds/${refund.refundId}`,
      metadata: { amount: refund.amount, currency: refund.currency, companyRef: refund.companyRef },
      timestamp: nowIso,
    });

    res.json({ refund });
  } catch (err) {
    res.status(502).json({
      error: 'Unable to reach DPO refundToken API.',
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }
});

// ---- Admin Card Recurring Charge (Guarded by DPO_RECURRING_ENABLED) ----
app.post('/api/admin/subscriptions/:subscriptionId/charge-recurring', requireAdmin, async (req: AuthenticatedRequest, res) => {
  const sub = Array.from(subscriptions.values()).find((s) => s.subscriptionId === req.params.subscriptionId);
  if (!sub) {
    res.status(404).json({ error: 'Subscription not found.' });
    return;
  }

  const cfg = getDpoConfig();
  if (!cfg.configured) {
    res.status(503).json({
      error: 'DPO merchant credentials are not configured.',
      configurationRequired: true,
      missingEnvVars: cfg.missingEnvVars,
    });
    return;
  }
  if (!cfg.recurringEnabled) {
    res.status(400).json({
      error: 'Card recurring billing is disabled. Activate recurring billing with DPO and set DPO_RECURRING_ENABLED=true.',
    });
    return;
  }
  if (!sub.dpoSubscriptionToken) {
    res.status(400).json({
      error: 'This subscription does not have a DPO card subscriptionToken. Use customer-approved renewal instead.',
    });
    return;
  }

  const plan = planConfigs[sub.planId];
  const pricing = getPlanPrice(plan, sub.billingCycle);
  const appUrl = getSafeAppUrl();
  const companyRef = `gnx_rec_${sub.planId}_${crypto.randomBytes(6).toString('hex')}`;

  try {
    const createXml = buildCreateTokenXml({
      companyToken: cfg.companyToken,
      serviceType: cfg.serviceType,
      amount: pricing.amountUsd,
      currency: cfg.defaultCurrency,
      companyRef,
      redirectUrl: `${appUrl}/api/billing/dpo/callback?ref=${encodeURIComponent(companyRef)}`,
      backUrl: `${appUrl}/api/billing/dpo/back?ref=${encodeURIComponent(companyRef)}`,
      serviceDescription: `Genamix ${plan.name} Recurring (${sub.billingCycle})`,
      customerEmail: req.authUser?.email || 'billing@genamix.app',
      paymentChannel: 'card',
      allowRecurrent: true,
    });
    const tokenRes = await callDpoApi(createXml);
    if (tokenRes.result !== '000' || !tokenRes.transToken) {
      res.status(502).json({ error: `DPO createToken failed (${tokenRes.result}): ${tokenRes.resultExplanation}` });
      return;
    }

    const chargeRes = await callDpoApi(
      buildChargeTokenRecurrentXml({
        companyToken: cfg.companyToken,
        transToken: tokenRes.transToken,
        subscriptionToken: sub.dpoSubscriptionToken,
      })
    );
    const nowIso = new Date().toISOString();
    const record: PaymentRecord = {
      paymentId: `pay_${crypto.randomBytes(6).toString('hex')}`,
      ownerId: sub.ownerId,
      subscriptionId: sub.subscriptionId,
      provider: 'dpo',
      paymentChannel: 'card',
      companyRef,
      transToken: tokenRes.transToken,
      amount: pricing.amountUsd,
      currency: cfg.defaultCurrency,
      status: chargeRes.result === '000' ? 'pending' : 'failed',
      planId: sub.planId,
      billingCycle: sub.billingCycle,
      dpoResultCode: chargeRes.result,
      dpoResultExplanation: chargeRes.resultExplanation,
      refundStatus: 'none',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    paymentHistory.push(record);
    paymentsByRef.set(companyRef, record);
    paymentsByToken.set(tokenRes.transToken, record);

    if (chargeRes.result !== '000') {
      sub.status = applySubscriptionTransition(sub.status, 'payment.failed');
      sub.updatedAt = nowIso;
      res.status(502).json({
        error: `DPO recurring charge declined (${chargeRes.result}): ${chargeRes.resultExplanation}`,
        payment: record,
      });
      return;
    }

    const settled = await verifyAndSettleDpoPayment(tokenRes.transToken, companyRef, `admin:recurring:${req.authUser!.uid}`);
    res.json({ outcome: settled.outcome, payment: settled.payment || record, subscription: sub });
  } catch (err) {
    res.status(502).json({
      error: 'Unable to execute DPO recurring card charge.',
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }
});

const updatePlanSchema = z.object({
  monthlyPriceUsd: z.number().min(0).max(999).optional(),
  annualDiscountPercent: z.number().min(0).max(60).optional(),
  enabled: z.boolean().optional(),
  generationsPerMonth: z.number().int().min(1).max(100000).optional(),
  researchChecksPerMonth: z.number().int().min(1).max(50000).optional(),
  exportsPerMonth: z.number().int().min(0).max(50000).optional(),
});

app.patch('/api/admin/plans/:planId', requireAdmin, (req: AuthenticatedRequest, res) => {
  const planId = req.params.planId as PlanId;
  const plan = planConfigs[planId];
  if (!plan) {
    res.status(404).json({ error: 'Plan not found.' });
    return;
  }
  const parsed = updatePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plan update payload.' });
    return;
  }
  const d = parsed.data;
  if (d.monthlyPriceUsd !== undefined) plan.monthlyPriceUsd = d.monthlyPriceUsd;
  if (d.annualDiscountPercent !== undefined) plan.annualDiscountPercent = d.annualDiscountPercent;
  if (d.enabled !== undefined) plan.enabled = d.enabled;
  if (d.generationsPerMonth !== undefined) plan.entitlements.generationsPerMonth = d.generationsPerMonth;
  if (d.researchChecksPerMonth !== undefined) plan.entitlements.researchChecksPerMonth = d.researchChecksPerMonth;
  if (d.exportsPerMonth !== undefined) plan.entitlements.exportsPerMonth = d.exportsPerMonth;

  auditLogs.push({
    logId: `log_${crypto.randomBytes(4).toString('hex')}`,
    actorId: req.authUser!.uid,
    actorEmail: req.authUser!.email,
    action: 'plan.updated',
    resource: `plan_configs/${planId}`,
    metadata: d as Record<string, unknown>,
    timestamp: new Date().toISOString(),
  });

  res.json({ plan });
});

app.post('/api/admin/tickets/:ticketId/reply', requireAdmin, (req: AuthenticatedRequest, res) => {
  const ticket = supportTickets.find((t) => t.ticketId === req.params.ticketId);
  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }
  const parsed = z
    .object({
      status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
      adminResponse: z.string().min(1).max(2000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reply payload.' });
    return;
  }
  ticket.status = parsed.data.status;
  ticket.adminResponse = parsed.data.adminResponse;
  ticket.updatedAt = new Date().toISOString();
  auditLogs.push({
    logId: `log_${crypto.randomBytes(4).toString('hex')}`,
    actorId: req.authUser!.uid,
    actorEmail: req.authUser!.email,
    action: 'ticket.replied',
    resource: `support_tickets/${ticket.ticketId}`,
    metadata: { status: ticket.status },
    timestamp: ticket.updatedAt,
  });
  res.json({ ticket });
});

// ---- Centralized JSON Error Handler ----
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  apiMetrics.apiErrors++;
  apiMetrics.lastErrorAt = new Date().toISOString();
  console.error('[Genamix API Error]', err.message);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

// ---- Export Express app for Vercel Serverless Functions ----
export default app;

// ---- Vite Middleware (Dev) or Static Dist (Prod) when running as standalone server ----
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Genamix server running on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  start().catch((err) => {
    console.error('Failed to start Genamix server:', err);
    process.exit(1);
  });
}
