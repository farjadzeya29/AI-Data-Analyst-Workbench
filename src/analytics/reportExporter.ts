import {
  AnomalyReport,
  DatasetProfile,
  DatasetRecord,
  ExecutiveBrief,
  QueryHistoryEntry,
  RegressionResult,
  WelchTestResult,
} from './types';

export interface ReportExportPayload {
  dataset: DatasetRecord;
  profile: DatasetProfile;
  brief: ExecutiveBrief | null;
  welchTest: WelchTestResult | null;
  regression: RegressionResult | null;
  anomalyReport: AnomalyReport | null;
  queryHistory: QueryHistoryEntry[];
}

export function buildMarkdownReport(payload: ReportExportPayload): string {
  const { dataset, profile, brief, welchTest, regression, anomalyReport, queryHistory } = payload;
  const lines: string[] = [];

  lines.push(`# Analytical Case Study: ${dataset.name}`);
  lines.push('');
  lines.push(`- **Source File:** \`${dataset.fileName}\``);
  lines.push(`- **Domain:** ${dataset.domain}`);
  lines.push(`- **Observations:** ${profile.rowCount.toLocaleString()} rows × ${profile.columnCount} columns`);
  lines.push(`- **Data Completeness:** ${profile.completenessPct.toFixed(1)}% (${profile.duplicateRowCount} duplicate rows)`);
  lines.push(`- **Generated:** ${new Date().toISOString().slice(0, 10)}`);
  lines.push('');

  if (brief) {
    lines.push('## 1. Executive Brief');
    lines.push('');
    lines.push(`**${brief.headline}**`);
    lines.push('');
    lines.push(brief.executiveSummary);
    lines.push('');
    lines.push('### Key Findings');
    brief.keyInsights.forEach((item, idx) => {
      lines.push(`${idx + 1}. **${item.title}** (${item.confidence} confidence)`);
      lines.push(`   - *Evidence:* ${item.evidence}`);
      lines.push(`   - *Business Impact:* ${item.businessImpact}`);
    });
    lines.push('');
    lines.push('### Recommended Actions');
    brief.recommendations.forEach((rec, idx) => {
      lines.push(
        `${idx + 1}. **[${rec.priority}] ${rec.action}** — Target: ${rec.targetSegment}. Expected outcome: ${rec.expectedOutcome}`
      );
    });
    lines.push('');
  }

  lines.push('## 2. Dataset Quality & Numeric Summary');
  lines.push('');
  lines.push('| Column | Type | Missing | Distinct | Mean | Median | Std Dev |');
  lines.push('| :--- | :--- | ---: | ---: | ---: | ---: | ---: |');
  for (const col of profile.columns) {
    lines.push(
      `| \`${col.name}\` | ${col.type} | ${col.missingCount} (${col.missingPct.toFixed(1)}%) | ${col.distinctCount} | ${col.mean !== undefined ? col.mean.toFixed(2) : '—'} | ${col.median !== undefined ? col.median.toFixed(2) : '—'} | ${col.stdDev !== undefined ? col.stdDev.toFixed(2) : '—'} |`
    );
  }
  lines.push('');

  if (profile.correlations.length > 0) {
    lines.push('### Strongest Linear Correlations');
    lines.push('');
    profile.correlations.slice(0, 5).forEach((c) => {
      lines.push(`- \`${c.colA}\` vs. \`${c.colB}\`: Pearson **r = ${c.r.toFixed(3)}** (n = ${c.n})`);
    });
    lines.push('');
  }

  if (welchTest) {
    lines.push('## 3. Statistical Hypothesis Test (Welch Two-Sample t-Test)');
    lines.push('');
    lines.push(`- **Metric:** \`${welchTest.metricCol}\` segmented by \`${welchTest.groupCol}\``);
    lines.push(
      `- **${welchTest.groupA.label} (n=${welchTest.groupA.n}):** mean = ${welchTest.groupA.mean.toFixed(2)}, SD = ${welchTest.groupA.stdDev.toFixed(2)}`
    );
    lines.push(
      `- **${welchTest.groupB.label} (n=${welchTest.groupB.n}):** mean = ${welchTest.groupB.mean.toFixed(2)}, SD = ${welchTest.groupB.stdDev.toFixed(2)}`
    );
    lines.push(
      `- **Difference (B − A):** ${welchTest.meanDiff >= 0 ? '+' : ''}${welchTest.meanDiff.toFixed(2)} (95% CI: [${welchTest.ci95Low.toFixed(2)}, ${welchTest.ci95High.toFixed(2)}])`
    );
    lines.push(
      `- **Test Statistic:** t = ${welchTest.tStatistic.toFixed(3)}, df = ${welchTest.degreesOfFreedom.toFixed(1)}, **p = ${welchTest.pValue < 0.0001 ? '< 0.0001' : welchTest.pValue.toFixed(4)}**, Cohen's d = ${welchTest.cohensD.toFixed(2)} (${welchTest.effectLabel})`
    );
    lines.push('');
  }

  if (regression) {
    lines.push('## 4. OLS Linear Regression');
    lines.push('');
    lines.push(
      `- **Model:** \`${regression.yCol}\` = ${regression.intercept.toFixed(3)} + (${regression.slope.toFixed(3)} × \`${regression.xCol}\`)`
    );
    lines.push(
      `- **Goodness of Fit:** R² = ${(regression.rSquared * 100).toFixed(1)}%, Pearson r = ${regression.r.toFixed(3)}, RMSE = ${regression.rmse.toFixed(2)}, p = ${regression.pValue < 0.0001 ? '< 0.0001' : regression.pValue.toFixed(4)}`
    );
    lines.push('');
  }

  if (anomalyReport) {
    lines.push('## 5. Anomaly Detection Audit');
    lines.push('');
    lines.push(
      `- **Target Column:** \`${anomalyReport.column}\` (${anomalyReport.method.toUpperCase()} threshold: ${anomalyReport.threshold})`
    );
    lines.push(
      `- **Normal Band:** [${anomalyReport.lowerBound.toFixed(2)}, ${anomalyReport.upperBound.toFixed(2)}] — **${anomalyReport.anomalies.length} anomalous records flagged**`
    );
    lines.push('');
  }

  if (queryHistory.length > 0) {
    lines.push('## 6. Executed SQL Queries');
    lines.push('');
    queryHistory.slice(0, 5).forEach((q, idx) => {
      lines.push(`### Query ${idx + 1}: ${q.question || 'Custom SQL'}`);
      lines.push('```sql');
      lines.push(q.sql);
      lines.push('```');
      lines.push(`Returned ${q.rowCount} rows.`);
      lines.push('');
    });
  }

  return lines.join('\n');
}
