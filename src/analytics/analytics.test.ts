import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvText, parseJsonDataset, toCsvString } from './csvParser';
import { profileDataset, pearsonCorrelation } from './profiler';
import { executeSqlQuery } from './sqlEngine';
import { detectAnomalies, runOlsRegression, runWelchTTest } from './statsLab';
import { SAMPLE_DATASETS } from './sampleDatasets';

test('CSV parser handles quoted commas, currency formatting, booleans, and nulls', () => {
  const csv = [
    'Account Name,Monthly Revenue,Discount %,Active,Notes',
    '"Acme, Corp","$1,250.50",15%,true,VIP',
    '"Beta Labs",$800.00,N/A,false,"Escaped ""quote"" here"',
  ].join('\n');

  const { columns, rows } = parseCsvText(csv);
  assert.deepEqual(columns, ['account_name', 'monthly_revenue', 'discount', 'active', 'notes']);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].account_name, 'Acme, Corp');
  assert.equal(rows[0].monthly_revenue, 1250.5);
  assert.equal(rows[0].discount, 15);
  assert.equal(rows[0].active, true);
  assert.equal(rows[1].discount, null);
  assert.equal(rows[1].notes, 'Escaped "quote" here');

  const roundTrip = toCsvString(columns, rows);
  assert.match(roundTrip, /"Acme, Corp"/);
});

test('JSON dataset parser rejects empty inputs and parses arrays of objects', () => {
  assert.throws(() => parseJsonDataset('[]'), /non-empty array/i);
  const parsed = parseJsonDataset('[{"Plan Tier":"Pro","MRR":500},{"Plan Tier":"Free","MRR":0}]');
  assert.deepEqual(parsed.columns, ['plan_tier', 'mrr']);
  assert.equal(parsed.rows[0].mrr, 500);
});

test('Dataset profiler computes accurate quantiles, missingness, and Pearson correlation', () => {
  const ds = SAMPLE_DATASETS[0];
  const profile = profileDataset(ds.columns, ds.rows);
  assert.equal(profile.rowCount, 120);
  assert.equal(profile.columnCount, 12);
  assert.ok(profile.completenessPct > 95 && profile.completenessPct < 100);
  assert.ok(profile.numericColumns.includes('monthly_mrr'));
  assert.ok(profile.correlations.length > 0);

  // Exact correlation sanity check
  const perfectR = pearsonCorrelation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
  assert.ok(Math.abs(perfectR - 1) < 1e-9);
});

test('SQL engine executes WHERE, GROUP BY, aggregations, HAVING, ORDER BY, and LIMIT', () => {
  const ds = SAMPLE_DATASETS[0];
  const res = executeSqlQuery(
    `SELECT plan_tier, COUNT(*) AS cnt, ROUND(AVG(monthly_mrr), 1) AS avg_mrr
     FROM dataset
     WHERE seats >= 5
     GROUP BY plan_tier
     HAVING cnt >= 5
     ORDER BY avg_mrr DESC
     LIMIT 2`,
    ds.columns,
    ds.rows
  );

  assert.equal(res.error, undefined);
  assert.equal(res.rowCount, 2);
  assert.equal(res.rows[0].plan_tier, 'Enterprise');
  assert.equal(res.chartType, 'bar');
  assert.ok(Number(res.rows[0].avg_mrr) > Number(res.rows[1].avg_mrr));

  // Invalid column returns helpful error instead of crashing
  const bad = executeSqlQuery('SELECT nonexistent_col FROM dataset', ds.columns, ds.rows);
  assert.ok(bad.error && bad.error.includes('nonexistent_col'));
});

test('Welch two-sample t-test detects statistically significant treatment lift', () => {
  const ecom = SAMPLE_DATASETS[1];
  const result = runWelchTTest(ecom.rows, 'order_value', 'ab_variant', 'Control', 'Free_Shipping_75');
  assert.equal(result.groupA.n + result.groupB.n, 150);
  assert.ok(result.meanDiff > 10, `Expected positive treatment lift, got ${result.meanDiff}`);
  assert.ok(result.pValue < 0.05, `Expected significant p < 0.05, got ${result.pValue}`);
  assert.equal(result.significantAt05, true);
});

test('OLS regression fits exact slope, intercept, and R-squared on linear data', () => {
  const synthetic = [
    { x: 1, y: 5 },
    { x: 2, y: 8 },
    { x: 3, y: 11 },
    { x: 4, y: 14 },
    { x: 5, y: 17 },
  ];
  const reg = runOlsRegression(synthetic, 'x', 'y');
  assert.ok(Math.abs(reg.slope - 3) < 1e-9);
  assert.ok(Math.abs(reg.intercept - 2) < 1e-9);
  assert.ok(Math.abs(reg.rSquared - 1) < 1e-9);
});

test('Anomaly detector flags planted high-MRR outliers in SaaS dataset', () => {
  const ds = SAMPLE_DATASETS[0];
  const report = detectAnomalies(ds.rows, 'monthly_mrr', 'zscore', 2.5);
  assert.ok(report.anomalies.length >= 2);
  assert.equal(report.anomalies[0].direction, 'high');
  assert.ok(report.anomalies[0].value >= 13000);
});
