import { AnomalyReport, DatasetProfile, DatasetRecord, ExecutiveBrief, RegressionResult, WelchTestResult } from '../analytics/types';

export interface Nl2SqlResponse {
  sql: string;
  explanation: string;
  followUpQuestion: string;
}

export interface StatCritiqueResponse {
  verdict: string;
  interpretation: string;
  caveats: string[];
  nextStep: string;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export async function generateSqlFromQuestion(
  question: string,
  dataset: DatasetRecord,
  profile: DatasetProfile
): Promise<Nl2SqlResponse> {
  const schema = profile.columns.map((c) => ({
    name: c.name,
    type: c.type,
    distinctCount: c.distinctCount,
    sampleValues: c.topValues?.slice(0, 4).map((t) => t.value),
  }));

  return postJson<Nl2SqlResponse>('/api/ai/nl2sql', {
    question,
    datasetName: dataset.name,
    schema,
    sampleRows: dataset.rows.slice(0, 4),
  });
}

export async function generateExecutiveBrief(
  dataset: DatasetRecord,
  profile: DatasetProfile,
  anomalyReport: AnomalyReport | null
): Promise<ExecutiveBrief> {
  const profileSummary = {
    rowCount: profile.rowCount,
    columnCount: profile.columnCount,
    completenessPct: Number(profile.completenessPct.toFixed(2)),
    duplicateRowCount: profile.duplicateRowCount,
    columns: profile.columns.map((c) => ({
      name: c.name,
      type: c.type,
      missingCount: c.missingCount,
      distinctCount: c.distinctCount,
      mean: c.mean !== undefined ? Number(c.mean.toFixed(2)) : undefined,
      median: c.median !== undefined ? Number(c.median.toFixed(2)) : undefined,
      stdDev: c.stdDev !== undefined ? Number(c.stdDev.toFixed(2)) : undefined,
      min: c.min,
      max: c.max,
      outlierCount: c.outlierCount,
      topValues: c.topValues?.slice(0, 4),
    })),
  };

  // Compute compact group breakdown on first categorical + first key numeric column for grounded context
  const sampleBreakdown: Array<Record<string, unknown>> = [];
  const catCol = profile.columns.find((c) => c.type === 'categorical' && c.distinctCount >= 2 && c.distinctCount <= 6);
  const numCol = profile.columns.find((c) => c.type === 'numeric');
  if (catCol && numCol) {
    const buckets = new Map<string, number[]>();
    for (const row of dataset.rows) {
      const k = String(row[catCol.name] ?? 'Missing');
      const v = row[numCol.name];
      if (typeof v === 'number') {
        const list = buckets.get(k);
        if (list) list.push(v);
        else buckets.set(k, [v]);
      }
    }
    for (const [segment, vals] of buckets.entries()) {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      sampleBreakdown.push({
        dimension: catCol.name,
        segment,
        metric: numCol.name,
        count: vals.length,
        mean: Number(avg.toFixed(2)),
      });
    }
  }

  return postJson<ExecutiveBrief>('/api/ai/investigate', {
    datasetName: dataset.name,
    domain: dataset.domain,
    description: dataset.description,
    profileSummary,
    topCorrelations: profile.correlations.slice(0, 6).map((c) => ({
      colA: c.colA,
      colB: c.colB,
      pearsonR: Number(c.r.toFixed(3)),
      n: c.n,
    })),
    anomalySummary: anomalyReport
      ? {
          column: anomalyReport.column,
          method: anomalyReport.method,
          threshold: anomalyReport.threshold,
          flaggedCount: anomalyReport.anomalies.length,
          upperBound: Number(anomalyReport.upperBound.toFixed(2)),
          lowerBound: Number(anomalyReport.lowerBound.toFixed(2)),
          topOutliers: anomalyReport.anomalies.slice(0, 3).map((a) => ({
            rowIndex: a.rowIndex,
            value: a.value,
            reason: a.reason,
          })),
        }
      : null,
    sampleBreakdown,
  });
}

export async function explainStatisticalTest(
  datasetName: string,
  testType: 'welch' | 'regression',
  result: WelchTestResult | RegressionResult
): Promise<StatCritiqueResponse> {
  // Strip raw point arrays before sending regression payload
  const sanitized =
    testType === 'regression'
      ? {
          ...(result as RegressionResult),
          points: undefined,
        }
      : result;

  return postJson<StatCritiqueResponse>('/api/ai/explain-test', {
    testType,
    datasetName,
    statsPayload: sanitized,
  });
}
