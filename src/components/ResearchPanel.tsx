import { useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Download,
  Scale,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AvailabilityStatus, ResearchReport } from '../lib/types';
import { exportReportToCsv, exportReportToPdf, safeExternalHref } from '../lib/exports';
import { trackConversionEvent } from '../lib/analytics';

function statusMeta(status: AvailabilityStatus): { label: string; color: string } {
  switch (status) {
    case 'available':
      return { label: 'Available (unregistered)', color: 'text-emerald-700 dark:text-emerald-400' };
    case 'occupied':
      return { label: 'Occupied / Registered', color: 'text-rose-700 dark:text-rose-400' };
    case 'potential_conflict':
      return { label: 'Potential conflict', color: 'text-amber-700 dark:text-amber-400' };
    case 'insufficient_data':
      return { label: 'Insufficient data', color: 'text-slate-500 dark:text-slate-400' };
    default:
      return { label: 'Unverified', color: 'text-slate-600 dark:text-slate-400' };
  }
}

export function ResearchPanel() {
  const {
    activeResearchCandidate,
    setActiveResearchCandidate,
    localData,
    activeProjectId,
    saveResearchReport,
    toggleCompareName,
    getIdToken,
    setUsageDirect,
    currentPlan,
    openUpgradeModal,
    pushToast,
  } = useApp();

  const activeProject = localData.projects.find((p) => p.projectId === activeProjectId);
  const [nameInput, setNameInput] = useState(activeResearchCandidate || '');
  const [industry, setIndustry] = useState(activeProject?.industry || localData.preferredIndustry || 'SaaS & Software');
  const [loading, setLoading] = useState(false);
  const [progressStage, setProgressStage] = useState(0);
  const [error, setError] = useState('');
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [currentReport, setCurrentReport] = useState<ResearchReport | null>(
    localData.reports[0] || null
  );

  useEffect(() => {
    if (activeResearchCandidate) {
      setNameInput(activeResearchCandidate);
    }
  }, [activeResearchCandidate]);

  const toggleRow = (key: string) => {
    setExpandedRows((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const runResearch = async (forceRefresh = false) => {
    const clean = nameInput.trim();
    if (!clean) {
      setError('Enter a candidate brand name to research.');
      return;
    }
    setError('');
    setLoading(true);
    setProgressStage(1);
    setActiveResearchCandidate(clean);

    const timer = window.setInterval(() => {
      setProgressStage((s) => (s < 4 ? s + 1 : s));
    }, 550);

    try {
      const token = await getIdToken();
      const resp = await fetch('/api/research/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          candidateName: clean,
          industry,
          projectId: activeProjectId,
          forceRefresh,
          includeAiSummary: true,
        }),
      });
      const data = (await resp.json()) as {
        report?: ResearchReport;
        usage?: Parameters<typeof setUsageDirect>[0];
        error?: string;
        quotaExceeded?: boolean;
        recommendedPlan?: 'starter' | 'pro' | 'business';
      };

      if (!resp.ok) {
        if (data.quotaExceeded) {
          openUpgradeModal(data.recommendedPlan || 'starter', data.error);
        }
        setError(data.error || 'Research request failed.');
        return;
      }

      if (data.report) {
        setCurrentReport(data.report);
        saveResearchReport(data.report);
        trackConversionEvent('first_research', { coverage: data.report.coveragePercentage });
        if (data.usage) setUsageDirect(data.usage);
        pushToast(
          data.report.fromCache
            ? `Loaded cached report for "${data.report.candidateName}"`
            : `Completed live research for "${data.report.candidateName}"`,
          'success'
        );
      }
    } catch {
      setError('Unable to reach the research server. Try again shortly.');
    } finally {
      window.clearInterval(timer);
      setProgressStage(0);
      setLoading(false);
    }
  };

  const handleExport = async (format: 'pdf' | 'csv') => {
    if (!currentReport) return;
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/usage/consume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ metric: 'exports' }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        usage?: Parameters<typeof setUsageDirect>[0];
        quotaExceeded?: boolean;
        recommendedPlan?: 'starter' | 'pro' | 'business';
        error?: string;
      };
      if (!resp.ok) {
        if (data.quotaExceeded) {
          openUpgradeModal(data.recommendedPlan || 'starter', data.error);
        } else {
          pushToast(data.error || 'Export limit reached.', 'warning');
        }
        return;
      }
      if (data.usage) setUsageDirect(data.usage);
      const projName = activeProject?.projectName || 'Genamix Project';
      if (format === 'pdf') exportReportToPdf(currentReport, projName, currentPlan);
      else exportReportToCsv(currentReport, projName, currentPlan);
      pushToast(`Exported ${format.toUpperCase()} research report`, 'success');
    } catch {
      pushToast('Export failed due to network error.', 'error');
    }
  };

  const stages = [
    '8 RDAP Domain Areas',
    'GitHub & 5 Social Platforms',
    'WIPO / USPTO / EUIPO Registries',
    'Phonetic & Edit-Distance Engine',
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Availability Intelligence</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Live modular checks across RDAP domains, GitHub REST API, trademark registries, and phonetic similarity.
          </p>
        </div>
        {currentReport && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => toggleCompareName(currentReport.candidateName)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Scale className="w-3.5 h-3.5" />
              Add to Compare
            </button>
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </div>
        )}
      </div>

      {/* Research Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runResearch(false);
        }}
        className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-5">
          <label htmlFor="research-name" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Candidate brand name
          </label>
          <input
            id="research-name"
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="e.g., Kivora, Veridian, Velox"
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>
        <div className="md:col-span-4">
          <label htmlFor="research-industry" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            Industry context (optional)
          </label>
          <input
            id="research-industry"
            type="text"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="e.g., Fintech, Developer Tools"
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>
        <div className="md:col-span-3 flex items-center gap-2">
          <button
            type="submit"
            disabled={loading}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <Search className="w-4 h-4" />
            {loading ? 'Checking...' : 'Run Research'}
          </button>
          <button
            type="button"
            disabled={loading || !nameInput.trim()}
            onClick={() => runResearch(true)}
            title="Bypass TTL cache and re-check live registries"
            aria-label="Refresh research bypassing cache"
            className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-lg border border-rose-300 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Per-Section Progress */}
      {loading && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-6 space-y-3">
          <p className="text-sm font-medium">Querying live registries for “{nameInput.trim()}”</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {stages.map((stage, idx) => {
              const active = progressStage >= idx + 1;
              return (
                <div key={stage} className="space-y-1.5">
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full bg-[#1D4ED8] transition-all duration-500 ${
                        active ? 'w-full' : 'w-1/4 opacity-40'
                      }`}
                    />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{stage}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loading && !currentReport && (
        <div className="border border-dashed border-slate-300 dark:border-slate-800 rounded-xl p-12 text-center">
          <h2 className="text-base font-semibold mb-1.5">No research report loaded yet</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Enter a candidate name above to execute live RDAP lookups across 8 domain areas, GitHub handle verification, trademark registry links, and phonetic conflict analysis.
          </p>
        </div>
      )}

      {/* Results View */}
      {!loading && currentReport && (
        <div className="space-y-8">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="bg-white dark:bg-[#0C1222] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Candidate</p>
              <p className="text-lg font-bold mt-1 truncate">{currentReport.candidateName}</p>
              <p className="text-xs text-slate-500 mt-0.5">{currentReport.industry}</p>
            </div>
            <div className="bg-white dark:bg-[#0C1222] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Risk classification</p>
              <p
                className={`text-lg font-bold mt-1 ${
                  currentReport.riskCategory === 'High risk'
                    ? 'text-rose-700 dark:text-rose-400'
                    : currentReport.riskCategory === 'Moderate risk'
                    ? 'text-amber-700 dark:text-amber-400'
                    : currentReport.riskCategory === 'Low risk'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {currentReport.riskCategory}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                Score {currentReport.riskScore}/100
              </p>
            </div>
            <div className="bg-white dark:bg-[#0C1222] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Live coverage</p>
              <p className="text-lg font-bold font-mono tabular-nums mt-1">
                {currentReport.coveragePercentage}%
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {currentReport.checksCompleted}/{currentReport.checksTotal} live verified
              </p>
            </div>
            <div className="bg-white dark:bg-[#0C1222] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Snapshot freshness</p>
              <p className="text-sm font-semibold mt-1.5">
                {currentReport.fromCache ? 'TTL cached' : 'Live fetch'}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {new Date(currentReport.researchedAt).toLocaleTimeString()}
              </p>
            </div>
          </div>

          {currentReport.aiSummary && (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5">
              <p className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] mb-1.5">
                Research summary
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {currentReport.aiSummary}
              </p>
            </div>
          )}

          {/* Domains Table (Expandable Evidence Rows) */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold">
              Domain &amp; RDAP Areas ({currentReport.domainResults.length})
            </h2>
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
              {currentReport.domainResults.map((d) => {
                const meta = statusMeta(d.status);
                const rowKey = `dom_${d.domain}`;
                const open = Boolean(expandedRows[rowKey]);
                const href = safeExternalHref(d.evidence[0]?.url);
                return (
                  <div key={d.domain}>
                    <button
                      type="button"
                      onClick={() => toggleRow(rowKey)}
                      aria-expanded={open}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {open ? (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span className="font-mono text-sm font-medium truncate">{d.domain}</span>
                        <span className="hidden sm:inline text-xs text-slate-500 truncate">
                          {d.area}
                        </span>
                      </div>
                      <span className={`text-xs font-medium whitespace-nowrap ${meta.color}`}>
                        {meta.label}
                      </span>
                    </button>
                    {open && (
                      <div className="px-11 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-400 space-y-2 bg-slate-50/70 dark:bg-[#070B14]/60">
                        <p>{d.note}</p>
                        <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
                          <span>Confidence: {d.confidence}</span>
                          {d.expiresAt && <span>Expiry: {d.expiresAt.slice(0, 10)}</span>}
                          {href && (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                            >
                              Verify on ICANN <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Social Platforms & Trademark Registries */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="space-y-3">
              <h2 className="text-base font-semibold">
                Social Platforms ({currentReport.socialResults.length})
              </h2>
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {currentReport.socialResults.map((s) => {
                  const meta = statusMeta(s.status);
                  const href = safeExternalHref(s.profileUrl);
                  return (
                    <div key={s.platform} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <span>{s.platform}</span>
                          <span className="text-xs font-mono text-slate-500">@{s.handle}</span>
                          {s.liveVerified && (
                            <span className="text-[11px] text-slate-500">· Live API</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {s.note}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`text-xs font-medium whitespace-nowrap ${meta.color}`}>
                          {s.status === 'available' ? 'Available' : s.status === 'occupied' ? 'Occupied' : 'Unverified'}
                        </span>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${s.platform} profile evidence`}
                            className="text-slate-400 hover:text-[#1D4ED8] dark:hover:text-[#60A5FA]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-base font-semibold">
                Trademark Registries &amp; Web Intel
              </h2>
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {currentReport.trademarkResults.map((t) => {
                  const href = safeExternalHref(t.searchUrl);
                  return (
                    <div key={t.registry} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {t.registry} · <span className="font-normal text-slate-500">{t.jurisdiction}</span>
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {t.note}
                        </p>
                      </div>
                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline shrink-0"
                        >
                          Search <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
                {currentReport.webResults.map((w) => {
                  const href = safeExternalHref(w.searchUrl);
                  return (
                    <div key={w.source} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{w.source}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {w.note}
                        </p>
                      </div>
                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline shrink-0"
                        >
                          Inspect <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Similar Names Analysis */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold">
              Similar-Name Analysis (Phonetic, Edit Distance &amp; Affixes)
            </h2>
            {currentReport.similarNames.length === 0 ? (
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-5 text-sm text-slate-600 dark:text-slate-400">
                No elevated phonetic or lexical overlaps flagged against the checked reference corpus. Always verify with official trademark registries before launch.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Similar Brand</th>
                      <th className="px-4 py-3 font-medium">Source</th>
                      <th className="px-4 py-3 font-medium text-right">Edit Dist</th>
                      <th className="px-4 py-3 font-medium text-right">Similarity</th>
                      <th className="px-4 py-3 font-medium">Risk Signal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {currentReport.similarNames.map((m) => (
                      <tr key={`${m.name}-${m.source}`}>
                        <td className="px-4 py-3 font-medium">{m.name}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">{m.source}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                          {m.editDistance}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                          {m.similarityScore}%
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {m.riskLevel.toUpperCase()} · {m.explanation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-200 dark:border-slate-800">
            {currentReport.disclaimer}
          </p>
        </div>
      )}
    </div>
  );
}
