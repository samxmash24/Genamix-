import { jsPDF } from 'jspdf';
import type { ResearchReport, PlanConfig } from './types';
import { RESEARCH_DISCLAIMER } from './types';

export function safeExternalHref(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function exportReportToCsv(
  report: ResearchReport,
  projectName: string,
  plan: PlanConfig
): void {
  const rows: string[][] = [
    ['Genamix Research Report', plan.entitlements.genamixWatermark ? '(Free Plan Watermark)' : ''],
    ['Project', projectName],
    ['Candidate Name', report.candidateName],
    ['Industry', report.industry || 'General'],
    ['Risk Category', report.riskCategory],
    ['Risk Score', String(report.riskScore)],
    ['Coverage %', `${report.coveragePercentage}%`],
    ['Researched At', report.researchedAt],
    ['Expires At', report.expiresAt],
    [],
    ['Section', 'Target', 'Status', 'Note', 'Evidence URL'],
  ];

  for (const d of report.domainResults) {
    rows.push(['Domain/RDAP', d.domain, d.status, d.note, d.evidence[0]?.url || '']);
  }
  for (const s of report.socialResults) {
    rows.push(['Social', `${s.platform} @${s.handle}`, s.status, s.note, s.profileUrl]);
  }
  for (const t of report.trademarkResults) {
    rows.push(['Trademark', t.registry, t.status, t.note, t.searchUrl]);
  }
  for (const w of report.webResults) {
    rows.push(['Web Intel', w.source, w.status, w.note, w.searchUrl]);
  }
  for (const sim of report.similarNames) {
    rows.push([
      'Similar Name',
      sim.name,
      sim.riskLevel,
      `${sim.similarityScore}% similarity (${sim.explanation})`,
      '',
    ]);
  }
  rows.push([]);
  rows.push(['Disclaimer', RESEARCH_DISCLAIMER]);

  const csvContent = rows
    .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `genamix-${report.candidateName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportReportToPdf(
  report: ResearchReport,
  projectName: string,
  plan: PlanConfig
): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 44;
  const maxWidth = 507;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > 790) {
      doc.addPage();
      y = 48;
    }
  };

  doc.setFillColor(7, 11, 20);
  doc.rect(0, 0, 595, 84, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('GENAMIX', margin, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Find a name worth building around.', margin, 56);
  if (plan.entitlements.genamixWatermark) {
    doc.setFontSize(9);
    doc.text('Generated on Genamix Free Plan', 390, 56);
  }

  y = 114;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`Availability Report: ${report.candidateName}`, margin, y);
  y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Project: ${projectName}  |  Industry: ${report.industry || 'General'}  |  Researched: ${new Date(report.researchedAt).toUTCString()}`,
    margin,
    y
  );
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(29, 78, 216);
  doc.text(
    `Risk Category: ${report.riskCategory} (${report.riskScore}/100)  |  Coverage: ${report.coveragePercentage}% (${report.checksCompleted}/${report.checksTotal} checks)`,
    margin,
    y
  );
  y += 24;

  if (report.aiSummary) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(report.aiSummary, maxWidth);
    ensureSpace(lines.length * 14 + 14);
    doc.text(lines, margin, y);
    y += lines.length * 14 + 12;
  }

  const writeSection = (title: string, items: string[]) => {
    ensureSpace(40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(title, margin, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    for (const item of items) {
      const wrapped = doc.splitTextToSize(item, maxWidth);
      ensureSpace(wrapped.length * 12 + 6);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 12 + 4;
    }
    y += 10;
  };

  writeSection(
    'Domains & RDAP Intelligence',
    report.domainResults.map((d) => `- ${d.domain} [${d.status.toUpperCase()}]: ${d.note}`)
  );
  writeSection(
    'Social Platforms',
    report.socialResults.map((s) => `- ${s.platform} (@${s.handle}) [${s.status.toUpperCase()}]: ${s.note}`)
  );
  writeSection(
    'Trademark Registries',
    report.trademarkResults.map((t) => `- ${t.registry} (${t.jurisdiction}) [${t.status.toUpperCase()}]: ${t.note}`)
  );
  writeSection(
    'Similar-Name Analysis',
    report.similarNames.length
      ? report.similarNames.map(
          (m) => `- ${m.name} (${m.riskLevel} risk, ${m.similarityScore}%): ${m.explanation}`
        )
      : ['- No elevated phonetic or lexical collisions detected in reference checks.']
  );

  ensureSpace(64);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, 551, y);
  y += 16;
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const disclaimerLines = doc.splitTextToSize(`Disclaimer: ${RESEARCH_DISCLAIMER}`, maxWidth);
  doc.text(disclaimerLines, margin, y);

  doc.save(`genamix-${report.candidateName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
}
