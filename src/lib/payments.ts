import crypto from 'node:crypto';
import type { PaymentChannel, SubscriptionStatus } from './types';

export interface DpoCreateTokenInput {
  companyToken: string;
  serviceType: string;
  amount: number;
  currency: string;
  companyRef: string;
  redirectUrl: string;
  backUrl: string;
  serviceDescription: string;
  serviceDate?: string;
  customerEmail: string;
  customerFirstName?: string;
  customerLastName?: string;
  customerPhone?: string;
  customerCountry?: string;
  paymentChannel?: PaymentChannel;
  allowRecurrent?: boolean;
  ptlMinutes?: number;
}

export interface DpoVerifyTokenInput {
  companyToken: string;
  transToken: string;
  companyRef?: string;
}

export interface DpoCancelTokenInput {
  companyToken: string;
  transToken: string;
}

export interface DpoRefundTokenInput {
  companyToken: string;
  transToken: string;
  refundAmount: number;
  refundDetails: string;
}

export interface DpoChargeRecurrentInput {
  companyToken: string;
  transToken: string;
  subscriptionToken: string;
}

export interface DpoParsedResponse {
  result: string;
  resultExplanation: string;
  transToken?: string;
  transRef?: string;
  transactionStatus?: string;
  transactionApproval?: string;
  transactionCurrency?: string;
  transactionAmount?: number;
  transactionFinalCurrency?: string;
  transactionFinalAmount?: number;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  subscriptionToken?: string;
  fraudAlert?: string;
  fraudExplanation?: string;
  settlementDate?: string;
  rawXml: string;
}

export function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatDpoDate(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())} ${pad(
    date.getUTCHours()
  )}:${pad(date.getUTCMinutes())}`;
}

export function isValidDpoToken(token: string | undefined): boolean {
  if (!token) return false;
  return /^[a-zA-Z0-9\-]{8,128}$/.test(token.trim());
}

export function buildCreateTokenXml(input: DpoCreateTokenInput): string {
  const amountStr = input.amount.toFixed(2);
  const currency = input.currency.toUpperCase().slice(0, 3);
  const ptl = Math.max(5, Math.min(1440, Math.floor(input.ptlMinutes ?? 30)));
  const serviceDate = input.serviceDate || formatDpoDate();

  let defaultPaymentTag = '';
  let defaultPaymentCountryTag = '';
  let defaultPaymentMnoTag = '';

  if (input.paymentChannel === 'card') {
    defaultPaymentTag = '<DefaultPayment>CC</DefaultPayment>';
  } else if (input.paymentChannel === 'mtn_momo') {
    defaultPaymentTag = '<DefaultPayment>MO</DefaultPayment>';
    defaultPaymentCountryTag = '<DefaultPaymentCountry>Rwanda</DefaultPaymentCountry>';
    defaultPaymentMnoTag = '<DefaultPaymentMNO>MTN</DefaultPaymentMNO>';
  } else if (input.paymentChannel === 'airtel_money') {
    defaultPaymentTag = '<DefaultPayment>MO</DefaultPayment>';
    defaultPaymentCountryTag = '<DefaultPaymentCountry>Rwanda</DefaultPaymentCountry>';
    defaultPaymentMnoTag = '<DefaultPaymentMNO>Airtel</DefaultPaymentMNO>';
  }

  const optionalFields = [
    `<customerEmail>${escapeXml(input.customerEmail)}</customerEmail>`,
    input.customerFirstName
      ? `<customerFirstName>${escapeXml(input.customerFirstName.slice(0, 60))}</customerFirstName>`
      : '',
    input.customerLastName
      ? `<customerLastName>${escapeXml(input.customerLastName.slice(0, 60))}</customerLastName>`
      : '',
    input.customerPhone
      ? `<customerPhone>${escapeXml(input.customerPhone.slice(0, 32))}</customerPhone>`
      : '',
    input.customerCountry
      ? `<customerCountry>${escapeXml(input.customerCountry.slice(0, 2).toUpperCase())}</customerCountry>`
      : '',
    defaultPaymentTag,
    defaultPaymentCountryTag,
    defaultPaymentMnoTag,
    input.allowRecurrent ? '<AllowRecurrent>1</AllowRecurrent>' : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  return `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <CompanyToken>${escapeXml(input.companyToken)}</CompanyToken>
  <Request>createToken</Request>
  <Transaction>
    <PaymentAmount>${escapeXml(amountStr)}</PaymentAmount>
    <PaymentCurrency>${escapeXml(currency)}</PaymentCurrency>
    <CompanyRef>${escapeXml(input.companyRef.slice(0, 64))}</CompanyRef>
    <RedirectURL>${escapeXml(input.redirectUrl)}</RedirectURL>
    <BackURL>${escapeXml(input.backUrl)}</BackURL>
    <CompanyRefUnique>1</CompanyRefUnique>
    <PTL>${ptl}</PTL>
    <PTLtype>minutes</PTLtype>
    ${optionalFields}
  </Transaction>
  <Services>
    <Service>
      <ServiceType>${escapeXml(input.serviceType)}</ServiceType>
      <ServiceDescription>${escapeXml(input.serviceDescription.slice(0, 120))}</ServiceDescription>
      <ServiceDate>${escapeXml(serviceDate)}</ServiceDate>
    </Service>
  </Services>
</API3G>`;
}

export function buildVerifyTokenXml(input: DpoVerifyTokenInput): string {
  const companyRefTag = input.companyRef
    ? `\n  <CompanyRef>${escapeXml(input.companyRef)}</CompanyRef>`
    : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <CompanyToken>${escapeXml(input.companyToken)}</CompanyToken>
  <Request>verifyToken</Request>
  <TransactionToken>${escapeXml(input.transToken)}</TransactionToken>${companyRefTag}
</API3G>`;
}

export function buildCancelTokenXml(input: DpoCancelTokenInput): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <CompanyToken>${escapeXml(input.companyToken)}</CompanyToken>
  <Request>cancelToken</Request>
  <TransactionToken>${escapeXml(input.transToken)}</TransactionToken>
</API3G>`;
}

export function buildRefundTokenXml(input: DpoRefundTokenInput): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <CompanyToken>${escapeXml(input.companyToken)}</CompanyToken>
  <Request>refundToken</Request>
  <TransactionToken>${escapeXml(input.transToken)}</TransactionToken>
  <refundAmount>${escapeXml(input.refundAmount.toFixed(2))}</refundAmount>
  <refundDetails>${escapeXml(input.refundDetails.slice(0, 250))}</refundDetails>
</API3G>`;
}

export function buildChargeTokenRecurrentXml(input: DpoChargeRecurrentInput): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <CompanyToken>${escapeXml(input.companyToken)}</CompanyToken>
  <Request>chargeTokenRecurrent</Request>
  <TransactionToken>${escapeXml(input.transToken)}</TransactionToken>
  <subscriptionToken>${escapeXml(input.subscriptionToken)}</subscriptionToken>
</API3G>`;
}

export function extractXmlTag(xml: string, tag: string): string | undefined {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`<${escaped}>\\s*([\\s\\S]*?)\\s*</${escaped}>`, 'i').exec(xml);
  if (!match) return undefined;
  return match[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

export function parseDpoResponse(rawXml: string): DpoParsedResponse {
  const result = extractXmlTag(rawXml, 'Result') || '';
  const resultExplanation = extractXmlTag(rawXml, 'ResultExplanation') || 'No explanation returned';
  const amountRaw = extractXmlTag(rawXml, 'TransactionAmount');
  const finalAmountRaw = extractXmlTag(rawXml, 'TransactionFinalAmount');

  return {
    result,
    resultExplanation,
    transToken: extractXmlTag(rawXml, 'TransToken'),
    transRef: extractXmlTag(rawXml, 'TransRef'),
    transactionStatus: extractXmlTag(rawXml, 'TransactionStatus'),
    transactionApproval: extractXmlTag(rawXml, 'TransactionApproval'),
    transactionCurrency: extractXmlTag(rawXml, 'TransactionCurrency'),
    transactionAmount: amountRaw !== undefined && !Number.isNaN(Number(amountRaw)) ? Number(amountRaw) : undefined,
    transactionFinalCurrency: extractXmlTag(rawXml, 'TransactionFinalCurrency'),
    transactionFinalAmount:
      finalAmountRaw !== undefined && !Number.isNaN(Number(finalAmountRaw)) ? Number(finalAmountRaw) : undefined,
    customerName: extractXmlTag(rawXml, 'CustomerName'),
    customerEmail: extractXmlTag(rawXml, 'CustomerEmail'),
    customerPhone: extractXmlTag(rawXml, 'CustomerPhone'),
    subscriptionToken: extractXmlTag(rawXml, 'SubscriptionToken') || extractXmlTag(rawXml, 'subscriptionToken'),
    fraudAlert: extractXmlTag(rawXml, 'FraudAlert'),
    fraudExplanation: extractXmlTag(rawXml, 'FraudExplination') || extractXmlTag(rawXml, 'FraudExplanation'),
    settlementDate: extractXmlTag(rawXml, 'TransactionSettlementDate'),
    rawXml,
  };
}

/**
 * Strictly confirms a verified DPO transaction response represents a paid/settled transaction.
 * Per DPO API v6, Result "000" indicates paid/successful verification.
 */
export function isDpoPaymentApproved(parsed: DpoParsedResponse): boolean {
  if (parsed.result !== '000') return false;
  if (parsed.transactionStatus && !['C', 'P', 'A'].includes(parsed.transactionStatus.toUpperCase())) {
    return false;
  }
  return true;
}

export function isDpoPaymentPending(parsed: DpoParsedResponse): boolean {
  return ['900', '901', '904'].includes(parsed.result) && !parsed.transactionStatus;
}

export function buildHostedCheckoutUrl(
  transToken: string,
  hostedPayBaseUrl = 'https://secure.3gdirectpay.com/payv3.php'
): string {
  if (!isValidDpoToken(transToken)) {
    throw new Error('Invalid DPO transaction token format.');
  }
  if (!isValidSafeHttpsUrl(hostedPayBaseUrl)) {
    throw new Error('DPO hosted checkout URL must be a valid public HTTPS endpoint.');
  }
  const url = new URL(hostedPayBaseUrl);
  url.searchParams.set('ID', transToken.trim());
  return url.toString();
}

export function verifyCallbackSecret(
  received: string | undefined,
  configured: string | undefined
): boolean {
  if (!configured) return true; // Optional extra layer when configured; verifyToken remains mandatory
  if (!received) return false;
  const a = Buffer.from(received, 'utf8');
  const b = Buffer.from(configured, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export type DpoLifecycleEvent =
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payment.canceled'
  | 'payment.refunded'
  | 'renewal.required'
  | 'subscription.canceled'
  | 'subscription.expired'
  | 'ignored';

export function applySubscriptionTransition(
  currentStatus: SubscriptionStatus,
  eventType: DpoLifecycleEvent
): SubscriptionStatus {
  switch (eventType) {
    case 'payment.succeeded':
      return 'active';
    case 'payment.failed':
      return currentStatus === 'active' ? 'grace_period' : 'past_due';
    case 'renewal.required':
      return 'renewal_required';
    case 'payment.refunded':
      return 'canceled';
    case 'subscription.canceled':
      return 'canceled';
    case 'subscription.expired':
      return 'expired';
    default:
      return currentStatus;
  }
}

export class IdempotencyStore {
  private processed = new Set<string>();
  private maxSize: number;

  constructor(maxSize = 5000) {
    this.maxSize = maxSize;
  }

  has(eventKey: string): boolean {
    return this.processed.has(eventKey);
  }

  mark(eventKey: string): boolean {
    if (this.processed.has(eventKey)) return false;
    if (this.processed.size >= this.maxSize) {
      const first = this.processed.values().next().value;
      if (first) this.processed.delete(first);
    }
    this.processed.add(eventKey);
    return true;
  }
}

export function isValidSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
