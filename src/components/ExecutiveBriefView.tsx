import { useState } from 'react';
import { Check, Copy, Download, FileText } from 'lucide-react';
import {
  AnomalyReport,
  DatasetProfile,
  DatasetRecord,
  ExecutiveBrief,
  QueryHistoryEntry,
  RegressionResult,
  WelchTestResult,
} from '../analytics/types';
import { buildMarkdownReport } from '../analytics/reportExporter';
import { generateExecutiveBrief } from '../services/aiClient';

interface ExecutiveBriefViewProps {
  dataset: DatasetRecord;
  profile: DatasetProfile;
  brief: ExecutiveBrief | null;
  welchTest: WelchTestResult | null;
  regression: RegressionResult | null;
  anomalyReport: AnomalyReport | null;
  queryHistory: QueryHistoryEntry[];
  onBriefGenerated: (brief: ExecutiveBrief) => void;
}

export function ExecutiveBriefView({
  dataset,
  profile,
  brief,
  welchTest,
  regression,
  anomalyReport,
  queryHistory,
  onBriefGenerated,
}: ExecutiveBriefViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSynthesize = async () => {
    setLoading(true);
    setError(null);
    try {
      const generated = await generateExecutiveBrief(dataset, profile, anomalyReport);
      onBriefGenerated(generated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate executive brief.');
    } finally {
      setLoading(false);
    }
  };

  const markdownReport = buildMarkdownReport({
    dataset,
    profile,
    brief,
    welchTest,
    regression,
    anomalyReport,
    queryHistory,
  });

  const handleDownloadMarkdown = () => {
    const blob = new Blob([markdownReport], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dataset.id}_case_study.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownReport);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard access is unavailable in this browser context.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Executive Brief &amp; Case Study
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Synthesize a stakeholder-ready decision memo grounded strictly in computed statistics,
            correlations, and outliers, then export the complete case study as Markdown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSynthesize}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            {loading ? 'Synthesizing Brief...' : brief ? 'Regenerate AI Brief' : 'Generate AI Executive Brief'}
          </button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Markdown
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download .md
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Grounded Computed Evidence Digest */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-slate-900">
          Verified Analytical Inputs Included in Report
        </h2>
        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <dt className="text-slate-500">Dataset Scope</dt>
            <dd className="mt-1 font-mono font-medium tabular-nums text-slate-900">
              {profile.rowCount} rows × {profile.columnCount} cols ({profile.completenessPct.toFixed(1)}% complete)
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Top Linear Driver</dt>
            <dd className="mt-1 font-mono font-medium tabular-nums text-slate-900">
              {profile.correlations[0]
                ? `${profile.correlations[0].colA} ↔ ${profile.correlations[0].colB} (r=${profile.correlations[0].r.toFixed(2)})`
                : 'N/A'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Hypothesis Test Logged</dt>
            <dd className="mt-1 font-mono font-medium tabular-nums text-slate-900">
              {welchTest
                ? `${welchTest.metricCol} (p=${welchTest.pValue < 0.0001 ? '<0.0001' : welchTest.pValue.toFixed(4)})`
                : 'Run Stats Lab to attach'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">SQL Queries Logged</dt>
            <dd className="mt-1 font-mono font-medium tabular-nums text-slate-900">
              {queryHistory.length} executed queries
            </dd>
          </div>
        </dl>
      </section>

      {/* AI Generated Decision Memo */}
      {loading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 animate-pulse">
          <div className="h-6 w-2/3 rounded bg-slate-200" />
          <div className="h-4 w-full rounded bg-slate-100" />
          <div className="h-4 w-5/6 rounded bg-slate-100" />
          <div className="grid grid-cols-1 gap-4 pt-4 md:grid-cols-3">
            <div className="h-28 rounded bg-slate-100" />
            <div className="h-28 rounded bg-slate-100" />
            <div className="h-28 rounded bg-slate-100" />
          </div>
        </div>
      ) : brief ? (
        <article className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 sm:p-8">
          <header className="border-b border-slate-100 pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>AI Decision Memo</span>
              <span aria-hidden="true">·</span>
              <span>{dataset.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {new Date(brief.generatedAt).toLocaleString()}
              </span>
            </div>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 text-balance">
              {brief.headline}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-700">{brief.executiveSummary}</p>
          </header>

          {/* Key Insights */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Evidence-Backed Findings</h3>
            <div className="divide-y divide-slate-100">
              {brief.keyInsights.map((insight, idx) => (
                <div key={idx} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="text-sm font-semibold text-slate-900">
                      0{idx + 1}. {insight.title}
                    </h4>
                    <span className="text-xs font-medium text-slate-500">
                      {insight.confidence} confidence
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">
                    <strong className="font-medium text-slate-800">Statistical evidence:</strong>{' '}
                    {insight.evidence}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    <strong className="font-medium text-slate-800">Business implication:</strong>{' '}
                    {insight.businessImpact}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Recommendations */}
          <div className="space-y-3 border-t border-slate-100 pt-6">
            <h3 className="text-sm font-semibold text-slate-900">Prioritized Action Plan</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4 font-medium">Priority</th>
                    <th className="py-2 pr-4 font-medium">Recommended Action</th>
                    <th className="py-2 pr-4 font-medium">Target Segment</th>
                    <th className="py-2 font-medium">Expected Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {brief.recommendations.map((rec, idx) => (
                    <tr key={idx}>
                      <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">
                        {rec.priority}
                      </td>
                      <td className="py-3 pr-4 text-slate-800">{rec.action}</td>
                      <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">
                        {rec.targetSegment}
                      </td>
                      <td className="py-3 text-slate-600">{rec.expectedOutcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Data Quality Advisories */}
          {brief.dataQualityNotes.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-6">
              <h3 className="text-sm font-semibold text-slate-900">
                Data Quality &amp; Governance Advisories
              </h3>
              <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
                {brief.dataQualityNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}
        </article>
      ) : (
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            Ready to synthesize an executive narrative
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            Click &ldquo;Generate AI Executive Brief&rdquo; to have Gemini analyze your computed
            profile, top correlations, and flagged anomalies—or export the deterministic Markdown
            case study immediately.
          </p>
        </section>
      )}

      {/* Markdown Export Preview */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-xs font-semibold text-slate-800">
            Portfolio Case Study Export Preview (.md)
          </h2>
          <span className="font-mono text-xs text-slate-400">
            {markdownReport.split('\n').length} lines
          </span>
        </div>
        <pre className="max-h-72 overflow-auto bg-slate-50 p-5 font-mono text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
          {markdownReport}
        </pre>
      </section>
    </div>
  );
}
