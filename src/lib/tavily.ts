import type { AvailabilityStatus, ResearchEvidence, WebIntelItem } from './types';

export type TavilyHealthStatus = 'unconfigured' | 'operational' | 'quota_limited' | 'error';

export interface TavilySearchResultItem {
  title?: string;
  url?: string;
  content?: string;
  score?: number;
}

export interface TavilyApiResponse {
  query?: string;
  results?: TavilySearchResultItem[];
  detail?: { error?: string } | string;
  error?: string;
  message?: string;
}

export interface TavilyFallbackClassification {
  kind: 'quota_exceeded' | 'auth_error' | 'unavailable';
  healthStatus: TavilyHealthStatus;
  userNote: string;
  cooldownMs: number;
}

export const TAVILY_SEARCH_ENDPOINT = 'https://api.tavily.com/search';
export const TAVILY_QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour cooldown after free monthly quota hit

export function buildTavilySearchPayload(query: string, maxResults = 5) {
  return {
    query: query.trim().slice(0, 240),
    search_depth: 'basic' as const,
    max_results: Math.max(1, Math.min(10, Math.floor(maxResults))),
    include_answer: false,
    include_raw_content: false,
  };
}

export function sanitizeWebResultUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function classifyTavilyFailure(
  httpStatus: number | undefined,
  errorText = ''
): TavilyFallbackClassification {
  const lower = errorText.toLowerCase();
  const mentionsQuota =
    lower.includes('limit') ||
    lower.includes('quota') ||
    lower.includes('credit') ||
    lower.includes('usage') ||
    lower.includes('exceeded') ||
    lower.includes('rate');

  // Tavily uses HTTP 432 for plan/monthly usage limit exceeded, plus standard 429 / 402
  if (httpStatus === 432 || httpStatus === 429 || httpStatus === 402 || mentionsQuota) {
    return {
      kind: 'quota_exceeded',
      healthStatus: 'quota_limited',
      userNote:
        'Tavily Search monthly free limit reached — falling back gracefully to manual web evidence link. Domain, social, and trademark checks completed normally.',
      cooldownMs: TAVILY_QUOTA_COOLDOWN_MS,
    };
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return {
      kind: 'auth_error',
      healthStatus: 'error',
      userNote:
        'Tavily Search authentication could not be verified. Falling back to manual web evidence link.',
      cooldownMs: 10 * 60 * 1000,
    };
  }

  return {
    kind: 'unavailable',
    healthStatus: 'error',
    userNote:
      'Live web search is temporarily unavailable. Falling back to manual web evidence link; never marked available.',
    cooldownMs: 0,
  };
}

export function extractTavilyErrorText(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const obj = body as TavilyApiResponse;
  if (typeof obj.detail === 'string') return obj.detail;
  if (obj.detail && typeof obj.detail === 'object' && typeof obj.detail.error === 'string') {
    return obj.detail.error;
  }
  if (typeof obj.error === 'string') return obj.error;
  if (typeof obj.message === 'string') return obj.message;
  return '';
}

export function mapTavilyResultsToWebIntel(params: {
  source: string;
  query: string;
  candidateSlug: string;
  fallbackSearchUrl: string;
  results: TavilySearchResultItem[];
  checkedAt: string;
  httpStatus?: number;
}): {
  item: WebIntelItem;
  exactMatches: Array<{ name: string; source: string; industry?: string }>;
} {
  const safeResults = params.results
    .map((r) => ({
      title: String(r.title || '').trim().slice(0, 140),
      url: sanitizeWebResultUrl(r.url),
      content: String(r.content || '').trim().slice(0, 220),
    }))
    .filter((r): r is { title: string; url: string; content: string } => Boolean(r.url))
    .slice(0, 5);

  const normalizedSlug = params.candidateSlug.toLowerCase();
  const matchedResults = safeResults.filter((r) => {
    const compactTitle = r.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const compactHost = (() => {
      try {
        return new URL(r.url).hostname.toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]/g, '');
      } catch {
        return '';
      }
    })();
    return Boolean(normalizedSlug) && (compactTitle.includes(normalizedSlug) || compactHost.includes(normalizedSlug));
  });

  const evidence: ResearchEvidence[] =
    safeResults.length > 0
      ? safeResults.map((r) => ({
          source: 'Tavily Search API',
          label: r.title || r.url,
          url: r.url,
          checkedAt: params.checkedAt,
          httpStatus: params.httpStatus ?? 200,
          summary: r.content || 'Web result returned by Tavily Search.',
        }))
      : [
          {
            source: 'Tavily Search API',
            label: `Inspect "${params.query}"`,
            url: params.fallbackSearchUrl,
            checkedAt: params.checkedAt,
            httpStatus: params.httpStatus ?? 200,
            summary: 'Live web search returned no indexed results for this query.',
          },
        ];

  let status: AvailabilityStatus = 'available';
  let note = 'Tavily live search found no elevated web presence for this query. Informational only; verify manually.';

  if (matchedResults.length > 0) {
    status = 'potential_conflict';
    note = `Tavily live search found ${safeResults.length} result(s), including ${matchedResults.length} close brand match(es). Review evidence links.`;
  } else if (safeResults.length > 0) {
    status = 'unverified';
    note = `Tavily live search returned ${safeResults.length} related result(s); review evidence links for industry overlap.`;
  }

  const exactMatches = matchedResults.slice(0, 3).map((r) => ({
    name: r.title.split(/[|\-–—:]/)[0].trim().slice(0, 60) || r.url,
    source: 'Tavily Web Search',
  }));

  return {
    item: {
      source: params.source,
      query: params.query,
      searchUrl: safeResults[0]?.url || params.fallbackSearchUrl,
      status,
      resultCount: safeResults.length,
      note,
      evidence,
    },
    exactMatches,
  };
}
