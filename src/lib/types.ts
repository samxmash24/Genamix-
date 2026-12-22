export type PlanId = 'free' | 'starter' | 'pro' | 'business';
export type SubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'grace_period'
  | 'renewal_required'
  | 'canceled'
  | 'expired';
export type BillingCycle = 'monthly' | 'annual';
export type PaymentProviderId = 'dpo';
export type PaymentChannel = 'hosted_choice' | 'card' | 'mtn_momo' | 'airtel_money';
export type RenewalMode = 'card_recurring' | 'customer_approved_momo' | 'manual';

export type AvailabilityStatus =
  | 'available'
  | 'occupied'
  | 'potential_conflict'
  | 'unverified'
  | 'insufficient_data';

export type RiskCategory =
  | 'Low risk'
  | 'Moderate risk'
  | 'High risk'
  | 'Insufficient data';

export interface PlanEntitlements {
  generationsPerMonth: number;
  researchChecksPerMonth: number;
  socialChecksPerResearch: number;
  domainChecksPerResearch: number;
  trademarkChecksPerResearch: number;
  comparisonsPerMonth: number;
  exportsPerMonth: number;
  maxWorkspaces: number;
  maxProjects: number;
  maxTeamSeats: number;
  advancedAiNaming: boolean;
  detailedEvidence: boolean;
  pdfExport: boolean;
  csvExport: boolean;
  genamixWatermark: boolean;
  teamCollaboration: boolean;
  priorityProcessing: boolean;
  historyDays: number;
}

export interface PlanConfig {
  planId: PlanId;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  annualDiscountPercent: number;
  enabled: boolean;
  entitlements: PlanEntitlements;
  highlights: string[];
}

export interface UsageSnapshot {
  billingPeriod: string;
  generationsUsed: number;
  researchChecksUsed: number;
  socialChecksUsed: number;
  domainChecksUsed: number;
  trademarkChecksUsed: number;
  comparisonsUsed: number;
  exportsUsed: number;
  updatedAt: string;
}

export interface ResearchEvidence {
  source: string;
  label: string;
  url?: string;
  checkedAt: string;
  httpStatus?: number;
  summary: string;
}

export interface DomainCheckItem {
  area: string;
  tld: string;
  domain: string;
  status: AvailabilityStatus;
  confidence: 'high' | 'medium' | 'low';
  registrar?: string;
  expiresAt?: string;
  note: string;
  evidence: ResearchEvidence[];
}

export interface SocialCheckItem {
  platform: 'Instagram' | 'TikTok' | 'YouTube' | 'X' | 'Facebook' | 'GitHub';
  handle: string;
  profileUrl: string;
  status: AvailabilityStatus;
  liveVerified: boolean;
  note: string;
  evidence: ResearchEvidence[];
}

export interface TrademarkCheckItem {
  registry: 'WIPO' | 'USPTO' | 'EUIPO';
  jurisdiction: string;
  searchUrl: string;
  status: AvailabilityStatus;
  potentialMatches: number;
  note: string;
  evidence: ResearchEvidence[];
}

export interface WebIntelItem {
  source: string;
  query: string;
  searchUrl: string;
  status: AvailabilityStatus;
  resultCount?: number;
  note: string;
  evidence: ResearchEvidence[];
}

export interface SimilarNameMatch {
  name: string;
  source: string;
  industry?: string;
  phoneticMatch: boolean;
  editDistance: number;
  sharedAffix?: string;
  similarityScore: number;
  riskLevel: 'high' | 'moderate' | 'low';
  explanation: string;
}

export interface ResearchReport {
  reportId: string;
  ownerId: string;
  projectId: string;
  candidateName: string;
  industry: string;
  domainResults: DomainCheckItem[];
  socialResults: SocialCheckItem[];
  trademarkResults: TrademarkCheckItem[];
  webResults: WebIntelItem[];
  similarNames: SimilarNameMatch[];
  riskScore: number;
  riskCategory: RiskCategory;
  coveragePercentage: number;
  checksCompleted: number;
  checksTotal: number;
  aiSummary?: string;
  disclaimer: string;
  researchedAt: string;
  expiresAt: string;
  fromCache?: boolean;
}

export interface GeneratedNameCandidate {
  nameId: string;
  projectId: string;
  name: string;
  explanation: string;
  meaning: string;
  namingStyle: string;
  industry: string;
  pronunciation: string;
  positioning: string;
  similarNotes: string;
  language: string;
  personality: string;
  createdAt: string;
}

export interface Workspace {
  workspaceId: string;
  ownerId: string;
  name: string;
  description: string;
  industry: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  projectId: string;
  workspaceId: string;
  ownerId: string;
  projectName: string;
  industry: string;
  description: string;
  status: 'active' | 'archived' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  subscriptionId: string;
  ownerId: string;
  planId: PlanId;
  provider: PaymentProviderId | 'manual';
  paymentChannel: PaymentChannel;
  renewalMode: RenewalMode;
  dpoSubscriptionToken?: string;
  lastTransToken?: string;
  pendingRenewalRef?: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  gracePeriodEnd?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  paymentId: string;
  ownerId: string;
  customerEmail?: string;
  subscriptionId?: string;
  provider: PaymentProviderId;
  paymentChannel: PaymentChannel;
  companyRef: string;
  transToken: string;
  transRef?: string;
  amount: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed' | 'canceled' | 'refunded';
  planId: PlanId;
  billingCycle: BillingCycle;
  dpoResultCode?: string;
  dpoResultExplanation?: string;
  refundStatus: 'none' | 'requested' | 'refunded' | 'failed';
  refundAmount?: number;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRecord {
  refundId: string;
  paymentId: string;
  ownerId: string;
  companyRef: string;
  transToken: string;
  amount: number;
  currency: string;
  reason: string;
  status: 'requested' | 'processing' | 'refunded' | 'failed' | 'rejected';
  dpoResultCode?: string;
  dpoExplanation?: string;
  requestedBy: string;
  processedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  notificationId: string;
  ownerId: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'billing' | 'research' | 'support';
  read: boolean;
  createdAt: string;
}

export interface SupportTicket {
  ticketId: string;
  ownerId: string;
  userEmail: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  adminResponse?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  logId: string;
  actorId: string;
  actorEmail?: string;
  action: string;
  resource: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface PaymentGatewayStatus {
  provider: 'dpo';
  name: string;
  environment: 'sandbox' | 'production';
  configured: boolean;
  apiBaseUrl: string;
  hostedPayUrl: string;
  defaultCurrency: string;
  recurringEnabled: boolean;
  mtnMomoEnabled: boolean;
  airtelMoneyEnabled: boolean;
  callbackSecretConfigured: boolean;
  supportedMethods: string[];
  currencies: string[];
  missingEnvVars: string[];
  setupChecklist: string[];
}

export const RESEARCH_DISCLAIMER =
  'Availability research is informational only and does not constitute legal advice, a guarantee of domain registration, or trademark clearance. Always consult a qualified intellectual property attorney before committing to a brand name.';
