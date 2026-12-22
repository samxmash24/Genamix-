import type { AvailabilityStatus, RiskCategory, SimilarNameMatch } from './types';

export function normalizeBrandName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;

  const prev = new Array<number>(t.length + 1);
  const curr = new Array<number>(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function soundex(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return '';
  const map: Record<string, string> = {
    B: '1', F: '1', P: '1', V: '1',
    C: '2', G: '2', J: '2', K: '2', Q: '2', S: '2', X: '2', Z: '2',
    D: '3', T: '3',
    L: '4',
    M: '5', N: '5',
    R: '6',
  };
  let out = clean[0];
  let prevCode = map[clean[0]] || '';
  for (let i = 1; i < clean.length && out.length < 4; i++) {
    const code = map[clean[i]] || '';
    if (code && code !== prevCode) {
      out += code;
    }
    prevCode = code;
  }
  return out.padEnd(4, '0');
}

export function phoneticSkeleton(input: string): string {
  return normalizeBrandName(input)
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/[aeiouy]/g, '')
    .replace(/(.)\1+/g, '$1');
}

export function findSharedAffix(a: string, b: string): string | undefined {
  const s = normalizeBrandName(a);
  const t = normalizeBrandName(b);
  if (s.length < 4 || t.length < 4) return undefined;

  let prefix = '';
  const minLen = Math.min(s.length, t.length);
  for (let i = 0; i < minLen; i++) {
    if (s[i] === t[i]) prefix += s[i];
    else break;
  }
  if (prefix.length >= 4) return `prefix "${prefix}"`;

  let suffix = '';
  for (let i = 1; i <= minLen; i++) {
    if (s[s.length - i] === t[t.length - i]) suffix = s[s.length - i] + suffix;
    else break;
  }
  if (suffix.length >= 4) return `suffix "${suffix}"`;
  return undefined;
}

export interface ComparisonCandidateRef {
  name: string;
  source: string;
  industry?: string;
}

export function analyzeSimilarNames(
  target: string,
  candidates: ComparisonCandidateRef[],
  targetIndustry?: string
): SimilarNameMatch[] {
  const normTarget = normalizeBrandName(target);
  if (!normTarget) return [];
  const targetSx = soundex(normTarget);
  const targetSk = phoneticSkeleton(normTarget);
  const normIndustry = (targetIndustry || '').trim().toLowerCase();

  const seen = new Set<string>();
  const matches: SimilarNameMatch[] = [];

  for (const cand of candidates) {
    const normCand = normalizeBrandName(cand.name);
    if (!normCand || normCand === normTarget || seen.has(normCand)) continue;
    seen.add(normCand);

    const dist = levenshteinDistance(normTarget, normCand);
    const maxLen = Math.max(normTarget.length, normCand.length);
    const editRatio = maxLen > 0 ? 1 - dist / maxLen : 0;
    const sameSoundex = Boolean(targetSx) && targetSx === soundex(normCand);
    const sameSkeleton = Boolean(targetSk) && targetSk.length >= 2 && targetSk === phoneticSkeleton(normCand);
    const phoneticMatch = sameSoundex || sameSkeleton;
    const sharedAffix = findSharedAffix(normTarget, normCand);
    const sameIndustry =
      Boolean(normIndustry) &&
      Boolean(cand.industry) &&
      cand.industry!.toLowerCase().includes(normIndustry);

    let score = Math.round(editRatio * 55);
    if (phoneticMatch) score += 28;
    if (sharedAffix) score += 14;
    if (sameIndustry) score += 12;
    score = Math.min(100, Math.max(0, score));

    if (score >= 42 || phoneticMatch || dist <= 2) {
      const riskLevel: 'high' | 'moderate' | 'low' =
        score >= 72 || dist === 1 ? 'high' : score >= 52 ? 'moderate' : 'low';
      const reasons: string[] = [];
      if (dist <= 2) reasons.push(`edit distance ${dist}`);
      if (phoneticMatch) reasons.push('phonetic similarity');
      if (sharedAffix) reasons.push(`shared ${sharedAffix}`);
      if (sameIndustry) reasons.push('overlapping industry');
      matches.push({
        name: cand.name,
        source: cand.source,
        industry: cand.industry,
        phoneticMatch,
        editDistance: dist,
        sharedAffix,
        similarityScore: score,
        riskLevel,
        explanation: `Flagged via ${reasons.join(', ') || 'lexical overlap'}.`,
      });
    }
  }

  return matches.sort((a, b) => b.similarityScore - a.similarityScore).slice(0, 12);
}

export function classifyRiskFromCoverage(params: {
  domainStatuses: AvailabilityStatus[];
  socialStatuses: AvailabilityStatus[];
  trademarkStatuses: AvailabilityStatus[];
  similarMatches: SimilarNameMatch[];
  checksCompleted: number;
  checksTotal: number;
}): { riskScore: number; riskCategory: RiskCategory; coveragePercentage: number } {
  const coveragePercentage =
    params.checksTotal > 0
      ? Math.round((params.checksCompleted / params.checksTotal) * 100)
      : 0;

  if (coveragePercentage < 15) {
    return {
      riskScore: 0,
      riskCategory: 'Insufficient data',
      coveragePercentage,
    };
  }

  let risk = 0;

  // Domain occupancy (failed/unverified checks do NOT count as available or occupied, only raise uncertainty gently)
  const occupiedDomains = params.domainStatuses.filter((s) => s === 'occupied').length;
  if (params.domainStatuses[0] === 'occupied') risk += 28; // primary .com
  risk += Math.min(20, Math.max(0, occupiedDomains - 1) * 6);

  // Social handles
  const occupiedSocials = params.socialStatuses.filter((s) => s === 'occupied').length;
  risk += Math.min(18, occupiedSocials * 4);

  // Trademarks
  const tmConflicts = params.trademarkStatuses.filter(
    (s) => s === 'potential_conflict' || s === 'occupied'
  ).length;
  risk += Math.min(35, tmConflicts * 18);

  // Similar names
  const highSimilar = params.similarMatches.filter((m) => m.riskLevel === 'high').length;
  const modSimilar = params.similarMatches.filter((m) => m.riskLevel === 'moderate').length;
  risk += Math.min(22, highSimilar * 10 + modSimilar * 4);

  const riskScore = Math.min(100, Math.max(0, risk));
  const riskCategory: RiskCategory =
    riskScore >= 60 ? 'High risk' : riskScore >= 30 ? 'Moderate risk' : 'Low risk';

  return { riskScore, riskCategory, coveragePercentage };
}
