import crypto from 'node:crypto';
import type {
  AvailabilityStatus,
  DomainCheckItem,
  PlanConfig,
  ResearchReport,
  SocialCheckItem,
  TrademarkCheckItem,
  WebIntelItem,
} from '../src/lib/types';
import { RESEARCH_DISCLAIMER } from '../src/lib/types';
import {
  analyzeSimilarNames,
  classifyRiskFromCoverage,
  normalizeBrandName,
  type ComparisonCandidateRef,
} from '../src/lib/similarity';
import {
  TAVILY_SEARCH_ENDPOINT,
  buildTavilySearchPayload,
  classifyTavilyFailure,
  extractTavilyErrorText,
  mapTavilyResultsToWebIntel,
  type TavilyApiResponse,
  type TavilyHealthStatus,
} from '../src/lib/tavily';

interface CacheEntry {
  report: ResearchReport;
  expiresAtMs: number;
}

const TTL_MS = 30 * 60 * 1000;
const researchCache = new Map<string, CacheEntry>();

let tavilyCooldownUntilMs = 0;
let tavilyLastStatus: TavilyHealthStatus = 'unconfigured';
let tavilyLastFallbackNote: string | null = null;

export function getTavilyStatus(): {
  configured: boolean;
  status: TavilyHealthStatus;
  cooldownActive: boolean;
  note: string | null;
} {
  const configured = Boolean((process.env.TAVILY_API_KEY || '').trim());
  if (!configured) {
    return {
      configured: false,
      status: 'unconfigured',
      cooldownActive: false,
      note: 'TAVILY_API_KEY not set; using manual web evidence links.',
    };
  }
  const cooldownActive = Date.now() < tavilyCooldownUntilMs;
  return {
    configured: true,
    status: cooldownActive ? tavilyLastStatus : tavilyLastStatus === 'unconfigured' ? 'operational' : tavilyLastStatus,
    cooldownActive,
    note: cooldownActive ? tavilyLastFallbackNote : null,
  };
}

async function runTavilyWebCheck(params: {
  source: string;
  query: string;
  candidateSlug: string;
  industry?: string;
  fallbackSearchUrl: string;
  summaryLabel: string;
}): Promise<{ item: WebIntelItem; liveChecked: boolean; similarRefs: ComparisonCandidateRef[] }> {
  const checkedAt = new Date().toISOString();
  const apiKey = (process.env.TAVILY_API_KEY || '').trim();

  const buildFallback = (note: string, httpStatus?: number): {
    item: WebIntelItem;
    liveChecked: boolean;
    similarRefs: ComparisonCandidateRef[];
  } => ({
    liveChecked: false,
    similarRefs: [],
    item: {
      source: params.source,
      query: params.query,
      searchUrl: params.fallbackSearchUrl,
      status: 'unverified',
      note,
      evidence: [
        {
          source: 'Web Intelligence',
          label: params.summaryLabel,
          url: params.fallbackSearchUrl,
          checkedAt,
          ...(httpStatus ? { httpStatus } : {}),
          summary: note,
        },
      ],
    },
  });

  if (!apiKey) {
    tavilyLastStatus = 'unconfigured';
    return buildFallback(
      'Tavily Search API key not configured; open evidence link to inspect live web search results.'
    );
  }

  // Respect cooldown after monthly quota exhaustion so we never hammer Tavily
  if (Date.now() < tavilyCooldownUntilMs) {
    return buildFallback(
      tavilyLastFallbackNote ||
        'Tavily Search monthly limit reached — using manual web evidence link until quota resets.'
    );
  }

  try {
    const resp = await fetch(TAVILY_SEARCH_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(buildTavilySearchPayload(params.query, 5)),
      signal: AbortSignal.timeout(5000),
    });

    if (!resp.ok) {
      let errText = '';
      try {
        errText = extractTavilyErrorText(await resp.json());
      } catch {
        errText = '';
      }
      const classified = classifyTavilyFailure(resp.status, errText);
      tavilyLastStatus = classified.healthStatus;
      tavilyLastFallbackNote = classified.userNote;
      if (classified.cooldownMs > 0) {
        tavilyCooldownUntilMs = Date.now() + classified.cooldownMs;
      }
      return buildFallback(classified.userNote, resp.status);
    }

    const body = (await resp.json()) as TavilyApiResponse;
    const rawResults = Array.isArray(body.results) ? body.results : [];
    tavilyLastStatus = 'operational';
    tavilyLastFallbackNote = null;
    tavilyCooldownUntilMs = 0;

    const mapped = mapTavilyResultsToWebIntel({
      source: params.source,
      query: params.query,
      candidateSlug: params.candidateSlug,
      fallbackSearchUrl: params.fallbackSearchUrl,
      results: rawResults,
      checkedAt,
      httpStatus: resp.status,
    });

    return {
      item: mapped.item,
      liveChecked: true,
      similarRefs: mapped.exactMatches.map((m) => ({
        name: m.name,
        source: m.source,
        industry: params.industry,
      })),
    };
  } catch {
    const classified = classifyTavilyFailure(undefined);
    tavilyLastStatus = classified.healthStatus;
    tavilyLastFallbackNote = classified.userNote;
    return buildFallback(classified.userNote);
  }
}

const DOMAIN_AREAS: Array<{ area: string; tld: string; rdapUrl: string }> = [
  { area: 'Primary Global (.com)', tld: '.com', rdapUrl: 'https://rdap.verisign.com/com/v1/domain/' },
  { area: 'Tech & SaaS (.io)', tld: '.io', rdapUrl: 'https://rdap.org/domain/' },
  { area: 'Commercial Alt (.co)', tld: '.co', rdapUrl: 'https://rdap.org/domain/' },
  { area: 'AI & Software (.ai)', tld: '.ai', rdapUrl: 'https://rdap.org/domain/' },
  { area: 'Web App (.app)', tld: '.app', rdapUrl: 'https://rdap.org/domain/' },
  { area: 'Organization (.org)', tld: '.org', rdapUrl: 'https://rdap.publicinterestregistry.org/rdap/domain/' },
  { area: 'Network (.net)', tld: '.net', rdapUrl: 'https://rdap.verisign.com/net/v1/domain/' },
  { area: 'Developer (.dev)', tld: '.dev', rdapUrl: 'https://rdap.org/domain/' },
];

const REFERENCE_BRANDS: ComparisonCandidateRef[] = [
  { name: 'Stripe', source: 'Global Fintech Index', industry: 'Fintech' },
  { name: 'Notion', source: 'Global SaaS Index', industry: 'Productivity' },
  { name: 'Linear', source: 'Global SaaS Index', industry: 'Software' },
  { name: 'Figma', source: 'Global Design Index', industry: 'Design' },
  { name: 'Vercel', source: 'Global Cloud Index', industry: 'Developer Tools' },
  { name: 'Slack', source: 'Global SaaS Index', industry: 'Communication' },
  { name: 'Shopify', source: 'Global Commerce Index', industry: 'E-commerce' },
  { name: 'Flutterwave', source: 'Africa Fintech Index', industry: 'Fintech' },
  { name: 'Paystack', source: 'Africa Fintech Index', industry: 'Fintech' },
  { name: 'Canva', source: 'Global Design Index', industry: 'Design' },
  { name: 'Supabase', source: 'Global Cloud Index', industry: 'Developer Tools' },
  { name: 'Airtable', source: 'Global SaaS Index', industry: 'Productivity' },
  { name: 'Clarity', source: 'Software Trademark Ref', industry: 'Analytics' },
  { name: 'Kora', source: 'Africa Fintech Index', industry: 'Fintech' },
  { name: 'Noma', source: 'Global Hospitality Ref', industry: 'Food & Hospitality' },
  { name: 'Vela', source: 'Global Tech Ref', industry: 'Software' },
  { name: 'Mina', source: 'Global Web Ref', industry: 'Fintech' },
  { name: 'Tova', source: 'Consumer Brand Ref', industry: 'E-commerce' },
  { name: 'Kinetix', source: 'Tech Brand Ref', industry: 'Health & Wellness' },
  { name: 'Luminary', source: 'Media Brand Ref', industry: 'Media' },
];

async function checkSingleDomainRdap(
  slug: string,
  area: { area: string; tld: string; rdapUrl: string }
): Promise<{ item: DomainCheckItem; liveChecked: boolean }> {
  const domain = `${slug}${area.tld}`;
  const checkedAt = new Date().toISOString();
  const endpoint = `${area.rdapUrl}${encodeURIComponent(domain)}`;
  const whoisEvidenceUrl = `https://lookup.icann.org/en/lookup?name=${encodeURIComponent(domain)}`;

  try {
    const resp = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: AbortSignal.timeout(4500),
    });

    if (resp.status === 404) {
      return {
        liveChecked: true,
        item: {
          area: area.area,
          tld: area.tld,
          domain,
          status: 'available',
          confidence: 'medium',
          note: 'No active RDAP registration record found (HTTP 404). Verify with a registrar before purchase.',
          evidence: [
            {
              source: 'RDAP Registry',
              label: `RDAP lookup for ${domain}`,
              url: whoisEvidenceUrl,
              checkedAt,
              httpStatus: 404,
              summary: 'Registry returned 404 Not Found; domain may be unregistered or reserved.',
            },
          ],
        },
      };
    }

    if (resp.ok) {
      const data = (await resp.json()) as {
        entities?: Array<{ vcardArray?: unknown[] }>;
        events?: Array<{ eventAction?: string; eventDate?: string }>;
        ldhName?: string;
      };
      const expiryEvent = data.events?.find((e) => e.eventAction === 'expiration');
      return {
        liveChecked: true,
        item: {
          area: area.area,
          tld: area.tld,
          domain,
          status: 'occupied',
          confidence: 'high',
          expiresAt: expiryEvent?.eventDate,
          note: expiryEvent?.eventDate
            ? `Active registration found in RDAP. Registry expiry: ${expiryEvent.eventDate.slice(0, 10)}.`
            : 'Active registration record found in RDAP registry.',
          evidence: [
            {
              source: 'RDAP Registry',
              label: `ICANN WHOIS / RDAP for ${domain}`,
              url: whoisEvidenceUrl,
              checkedAt,
              httpStatus: resp.status,
              summary: `Confirmed active domain record for ${data.ldhName || domain}.`,
            },
          ],
        },
      };
    }

    return {
      liveChecked: false,
      item: {
        area: area.area,
        tld: area.tld,
        domain,
        status: 'unverified',
        confidence: 'low',
        note: `Registry returned HTTP ${resp.status}; failed lookups are never reported as available.`,
        evidence: [
          {
            source: 'RDAP Registry',
            label: `Manual lookup for ${domain}`,
            url: whoisEvidenceUrl,
            checkedAt,
            httpStatus: resp.status,
            summary: 'Automated RDAP check was inconclusive or rate-limited.',
          },
        ],
      },
    };
  } catch {
    return {
      liveChecked: false,
      item: {
        area: area.area,
        tld: area.tld,
        domain,
        status: 'unverified',
        confidence: 'low',
        note: 'RDAP endpoint unreachable or timed out; treated as unverified, never available.',
        evidence: [
          {
            source: 'RDAP Registry',
            label: `Manual ICANN lookup for ${domain}`,
            url: whoisEvidenceUrl,
            checkedAt,
            summary: 'Direct automated connection timed out; verify manually.',
          },
        ],
      },
    };
  }
}

async function checkGithubHandle(
  slug: string
): Promise<{ item: SocialCheckItem; liveChecked: boolean; similarRefs: ComparisonCandidateRef[] }> {
  const checkedAt = new Date().toISOString();
  const profileUrl = `https://github.com/${encodeURIComponent(slug)}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Genamix-Research-Engine',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const resp = await fetch(`https://api.github.com/users/${encodeURIComponent(slug)}`, {
      headers,
      signal: AbortSignal.timeout(4500),
    });

    if (resp.status === 404) {
      return {
        liveChecked: true,
        similarRefs: [],
        item: {
          platform: 'GitHub',
          handle: slug,
          profileUrl,
          status: 'available',
          liveVerified: true,
          note: 'Live GitHub REST API returned 404 (no existing user or organization at this handle).',
          evidence: [
            {
              source: 'GitHub REST API',
              label: `github.com/${slug}`,
              url: profileUrl,
              checkedAt,
              httpStatus: 404,
              summary: 'Confirmed unregistered handle on GitHub REST API.',
            },
          ],
        },
      };
    }

    if (resp.ok) {
      const data = (await resp.json()) as { login?: string; type?: string; public_repos?: number };
      return {
        liveChecked: true,
        similarRefs: [{ name: data.login || slug, source: 'GitHub Live Account', industry: 'Software' }],
        item: {
          platform: 'GitHub',
          handle: slug,
          profileUrl,
          status: 'occupied',
          liveVerified: true,
          note: `Occupied by GitHub ${data.type || 'Account'} "@${data.login || slug}" (${data.public_repos ?? 0} public repos).`,
          evidence: [
            {
              source: 'GitHub REST API',
              label: `Inspect @${data.login || slug}`,
              url: profileUrl,
              checkedAt,
              httpStatus: 200,
              summary: 'Live profile confirmed active on GitHub.',
            },
          ],
        },
      };
    }

    return {
      liveChecked: false,
      similarRefs: [],
      item: {
        platform: 'GitHub',
        handle: slug,
        profileUrl,
        status: 'unverified',
        liveVerified: false,
        note: `GitHub API returned HTTP ${resp.status} (possibly rate-limited); not marked available.`,
        evidence: [
          {
            source: 'GitHub REST API',
            label: `Manual check github.com/${slug}`,
            url: profileUrl,
            checkedAt,
            httpStatus: resp.status,
            summary: 'Automated lookup inconclusive.',
          },
        ],
      },
    };
  } catch {
    return {
      liveChecked: false,
      similarRefs: [],
      item: {
        platform: 'GitHub',
        handle: slug,
        profileUrl,
        status: 'unverified',
        liveVerified: false,
        note: 'GitHub API lookup timed out; treated as unverified.',
        evidence: [
          {
            source: 'GitHub REST API',
            label: `Manual check github.com/${slug}`,
            url: profileUrl,
            checkedAt,
            summary: 'Timeout prevented live confirmation.',
          },
        ],
      },
    };
  }
}

export async function runModularResearch(params: {
  candidateName: string;
  industry: string;
  projectId: string;
  ownerId: string;
  plan: PlanConfig;
  forceRefresh?: boolean;
}): Promise<ResearchReport> {
  const cleanName = params.candidateName.trim().slice(0, 80);
  const slug = normalizeBrandName(cleanName);
  const cacheKey = `${params.plan.planId}:${slug}:${params.industry.trim().toLowerCase()}`;

  if (!params.forceRefresh) {
    const cached = researchCache.get(cacheKey);
    if (cached && cached.expiresAtMs > Date.now()) {
      return {
        ...cached.report,
        reportId: `rpt_${crypto.randomBytes(6).toString('hex')}`,
        projectId: params.projectId,
        ownerId: params.ownerId,
        fromCache: true,
      };
    }
  }

  const maxDomains = Math.min(DOMAIN_AREAS.length, params.plan.entitlements.domainChecksPerResearch);
  const selectedDomainAreas = DOMAIN_AREAS.slice(0, maxDomains);
  const domainOutcomes = await Promise.all(
    selectedDomainAreas.map((area) => checkSingleDomainRdap(slug, area))
  );
  const domainResults = domainOutcomes.map((o) => o.item);

  const ghOutcome = await checkGithubHandle(slug);
  const checkedAt = new Date().toISOString();

  const otherSocials: SocialCheckItem[] = [
    {
      platform: 'Instagram',
      handle: slug,
      profileUrl: `https://www.instagram.com/${encodeURIComponent(slug)}/`,
      status: 'unverified',
      liveVerified: false,
      note: 'Requires manual confirmation due to Instagram anti-bot protections. Open evidence link to verify.',
      evidence: [
        {
          source: 'Instagram',
          label: `instagram.com/${slug}`,
          url: `https://www.instagram.com/${encodeURIComponent(slug)}/`,
          checkedAt,
          summary: 'Direct automated scraping restricted; verify manually.',
        },
      ],
    },
    {
      platform: 'TikTok',
      handle: slug,
      profileUrl: `https://www.tiktok.com/@${encodeURIComponent(slug)}`,
      status: 'unverified',
      liveVerified: false,
      note: 'Requires manual confirmation due to TikTok platform restrictions.',
      evidence: [
        {
          source: 'TikTok',
          label: `tiktok.com/@${slug}`,
          url: `https://www.tiktok.com/@${encodeURIComponent(slug)}`,
          checkedAt,
          summary: 'Manual profile review recommended.',
        },
      ],
    },
    {
      platform: 'YouTube',
      handle: slug,
      profileUrl: `https://www.youtube.com/@${encodeURIComponent(slug)}`,
      status: 'unverified',
      liveVerified: false,
      note: 'Handle link prepared for verification; automated availability is not guaranteed.',
      evidence: [
        {
          source: 'YouTube',
          label: `youtube.com/@${slug}`,
          url: `https://www.youtube.com/@${encodeURIComponent(slug)}`,
          checkedAt,
          summary: 'Direct handle verification link.',
        },
      ],
    },
    {
      platform: 'X',
      handle: slug,
      profileUrl: `https://x.com/${encodeURIComponent(slug)}`,
      status: 'unverified',
      liveVerified: false,
      note: 'X blocks anonymous handle probing; use official profile link to confirm.',
      evidence: [
        {
          source: 'X',
          label: `x.com/${slug}`,
          url: `https://x.com/${encodeURIComponent(slug)}`,
          checkedAt,
          summary: 'Manual check required.',
        },
      ],
    },
    {
      platform: 'Facebook',
      handle: slug,
      profileUrl: `https://www.facebook.com/${encodeURIComponent(slug)}`,
      status: 'unverified',
      liveVerified: false,
      note: 'Facebook page slug requires authenticated manual review.',
      evidence: [
        {
          source: 'Facebook',
          label: `facebook.com/${slug}`,
          url: `https://www.facebook.com/${encodeURIComponent(slug)}`,
          checkedAt,
          summary: 'Manual check required.',
        },
      ],
    },
  ];

  const socialResults: SocialCheckItem[] = [ghOutcome.item, ...otherSocials].slice(
    0,
    params.plan.entitlements.socialChecksPerResearch
  );

  const allTrademarks: TrademarkCheckItem[] = [
    {
      registry: 'WIPO',
      jurisdiction: 'Global (Madrid System)',
      searchUrl: `https://branddb.wipo.int/en/quicksearch?by=brandName&v=${encodeURIComponent(cleanName)}`,
      status: 'unverified',
      potentialMatches: 0,
      note: 'Official WIPO Global Brand Database link generated. Direct registry clearance requires manual or attorney search.',
      evidence: [
        {
          source: 'WIPO',
          label: `Search "${cleanName}" in WIPO Brand DB`,
          url: `https://branddb.wipo.int/en/quicksearch?by=brandName&v=${encodeURIComponent(cleanName)}`,
          checkedAt,
          summary: 'Official international trademark registry search link.',
        },
      ],
    },
    {
      registry: 'USPTO',
      jurisdiction: 'United States',
      searchUrl: `https://tmsearch.uspto.gov/search/search-results?q=${encodeURIComponent(cleanName)}`,
      status: 'unverified',
      potentialMatches: 0,
      note: 'Official USPTO Trademark Search link prepared. Never rely on automated summaries as legal clearance.',
      evidence: [
        {
          source: 'USPTO',
          label: `Search "${cleanName}" at USPTO`,
          url: `https://tmsearch.uspto.gov/search/search-results?q=${encodeURIComponent(cleanName)}`,
          checkedAt,
          summary: 'Official US federal trademark registry search link.',
        },
      ],
    },
    {
      registry: 'EUIPO',
      jurisdiction: 'European Union',
      searchUrl: `https://euipo.europa.eu/eSearch/#basic/1+1+1+1/100+100+100+100/${encodeURIComponent(cleanName)}`,
      status: 'unverified',
      potentialMatches: 0,
      note: 'Official EUIPO eSearch Plus link prepared for EU trademark review.',
      evidence: [
        {
          source: 'EUIPO',
          label: `Search "${cleanName}" at EUIPO`,
          url: `https://euipo.europa.eu/eSearch/#basic/1+1+1+1/100+100+100+100/${encodeURIComponent(cleanName)}`,
          checkedAt,
          summary: 'Official European Union Intellectual Property Office search link.',
        },
      ],
    },
  ];
  const trademarkResults = allTrademarks.slice(0, params.plan.entitlements.trademarkChecksPerResearch);

  const primaryWebQuery = `"${cleanName}" ${params.industry || ''}`.trim();
  const appDirQuery = `${cleanName} app OR software`;
  const [webPresenceOutcome, appDirectoryOutcome] = await Promise.all([
    runTavilyWebCheck({
      source: 'Web Brand Presence',
      query: primaryWebQuery,
      candidateSlug: slug,
      industry: params.industry,
      fallbackSearchUrl: `https://duckduckgo.com/?q=${encodeURIComponent(primaryWebQuery)}`,
      summaryLabel: `Search exact match "${cleanName}"`,
    }),
    runTavilyWebCheck({
      source: 'App & Product Directories',
      query: `${cleanName} app`,
      candidateSlug: slug,
      industry: params.industry,
      fallbackSearchUrl: `https://duckduckgo.com/?q=${encodeURIComponent(appDirQuery)}`,
      summaryLabel: `Check "${cleanName}" apps`,
    }),
  ]);
  const webResults: WebIntelItem[] = [webPresenceOutcome.item, appDirectoryOutcome.item];

  // Similarity engine runs deterministically against known global brands + live GitHub & Tavily finds
  const similarNames = analyzeSimilarNames(
    cleanName,
    [
      ...REFERENCE_BRANDS,
      ...ghOutcome.similarRefs,
      ...webPresenceOutcome.similarRefs,
      ...appDirectoryOutcome.similarRefs,
    ],
    params.industry
  );

  // Coverage counts genuinely live-completed checks
  const checksTotal = domainResults.length + socialResults.length + trademarkResults.length + webResults.length;
  const liveDomainCount = domainOutcomes.filter((o) => o.liveChecked).length;
  const liveSocialCount = ghOutcome.liveChecked ? 1 : 0;
  const liveWebCount = (webPresenceOutcome.liveChecked ? 1 : 0) + (appDirectoryOutcome.liveChecked ? 1 : 0);
  const checksCompleted = liveDomainCount + liveSocialCount + liveWebCount;

  const { riskScore, riskCategory, coveragePercentage } = classifyRiskFromCoverage({
    domainStatuses: domainResults.map((d) => d.status as AvailabilityStatus),
    socialStatuses: socialResults.map((s) => s.status),
    trademarkStatuses: trademarkResults.map((t) => t.status),
    similarMatches: similarNames,
    checksCompleted,
    checksTotal,
  });

  const researchedAt = new Date().toISOString();
  const expiresAtMs = Date.now() + TTL_MS;
  const report: ResearchReport = {
    reportId: `rpt_${crypto.randomBytes(6).toString('hex')}`,
    ownerId: params.ownerId,
    projectId: params.projectId,
    candidateName: cleanName,
    industry: params.industry || 'General',
    domainResults,
    socialResults,
    trademarkResults,
    webResults,
    similarNames,
    riskScore,
    riskCategory,
    coveragePercentage,
    checksCompleted,
    checksTotal,
    disclaimer: RESEARCH_DISCLAIMER,
    researchedAt,
    expiresAt: new Date(expiresAtMs).toISOString(),
    fromCache: false,
  };

  researchCache.set(cacheKey, { report, expiresAtMs });
  return report;
}

export function getResearchCacheStats() {
  let valid = 0;
  const now = Date.now();
  for (const [, entry] of researchCache.entries()) {
    if (entry.expiresAtMs > now) valid++;
  }
  return { totalEntries: researchCache.size, validEntries: valid, ttlMinutes: TTL_MS / 60000 };
}
