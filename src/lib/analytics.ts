export type AnalyticsEventName =
  | 'registration'
  | 'first_generation'
  | 'first_research'
  | 'pricing_view'
  | 'checkout_initiated'
  | 'subscription_succeeded'
  | 'subscription_canceled';

export interface AnalyticsEvent {
  name: AnalyticsEventName;
  timestamp: string;
  meta?: Record<string, string | number | boolean>;
}

const STORAGE_KEY = 'genamix_privacy_events';

export function trackConversionEvent(
  name: AnalyticsEventName,
  meta?: Record<string, string | number | boolean>
): void {
  // Never store PII (email, name, tokens) inside analytics events
  const safeMeta: Record<string, string | number | boolean> = {};
  if (meta) {
    for (const [k, v] of Object.entries(meta)) {
      if (['email', 'password', 'token', 'uid', 'name'].includes(k.toLowerCase())) continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        safeMeta[k] = v;
      }
    }
  }

  const event: AnalyticsEvent = {
    name,
    timestamp: new Date().toISOString(),
    meta: safeMeta,
  };

  try {
    const existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as AnalyticsEvent[];
    const trimmed = [...existing.slice(-49), event];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts
  }
}

export function getTrackedEvents(): AnalyticsEvent[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as AnalyticsEvent[];
  } catch {
    return [];
  }
}
