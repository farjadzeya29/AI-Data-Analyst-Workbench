import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileCheck2 } from 'lucide-react';
import { runOlsRegression, runWelchTTest } from '../analytics/statsLab';
import { DatasetProfile, DatasetRecord, RegressionResult, WelchTestResult } from '../analytics/types';
import { explainStatisticalTest, StatCritiqueResponse } from '../services/aiClient';

interface StatsLabViewProps {
  dataset: DatasetRecord;
  profile: DatasetProfile;
  initialRegression?: { xCol: string; yCol: string } | null;
  onWelchComputed: (res: WelchTestResult | null) => void;
  onRegressionComputed: (res: RegressionResult | null) => void;
}

export function StatsLabView({
  dataset,
  profile,
  initialRegression,
  onWelchComputed,
  onRegressionComputed,
}: StatsLabViewProps) {
  const [activeTab, setActiveTab] = useState<'welch' | 'regression'>(
    initialRegression ? 'regression' : 'welch'
  );

  // Categorical columns with 2..12 distinct values make valid grouping dimensions
  const groupableCols = useMemo(
    () =>
      profile.columns.filter(
        (c) => (c.type === 'categorical' || c.type === 'boolean') && c.distinctCount >= 2 && c.distinctCount <= 12
      ),
    [profile.columns]
  );

  const [metricCol, setMetricCol] = useState<string>(
    dataset.defaultHypothesis?.metricCol ?? profile.numericColumns[0] ?? ''
  );
  const [groupCol, setGroupCol] = useState<string>(
    dataset.defaultHypothesis?.groupCol ?? groupableCols[0]?.name ?? ''
  );

  const groupValues = useMemo(() => {
    const vals = new Set<string>();
    for (const row of dataset.rows) {
      const v = row[groupCol];
      if (v !== null && v !== undefined && v !== '') vals.add(String(v));
    }
    return Array.from(vals).sort();
  }, [dataset.rows, groupCol]);

  const [groupA, setGroupA] = useState<string>(
    dataset.defaultHypothesis?.groupA ?? groupValues[0] ?? ''
  );
  const [groupB, setGroupB] = useState<string>(
    dataset.defaultHypothesis?.groupB ?? groupValues[1] ?? ''
  );

  // Regression state
  const [xCol, setXCol] = useState<string>(
    initialRegression?.xCol ?? dataset.defaultRegression?.xCol ?? profile.numericColumns[0] ?? ''
  );
  const [yCol, setYCol] = useState<string>(
    initialRegression?.yCol ??
      dataset.defaultRegression?.yCol ??
      profile.numericColumns[1] ??
      profile.numericColumns[0] ??
      ''
  );
  const [predictXInput, setPredictXInput] = useState<string>('');

  // AI Peer Review state
  const [critique, setCritique] = useState<StatCritiqueResponse | null>(null);
  const [critiqueLoading, setCritiqueLoading] = useState(false);
  const [critiqueError, setCritiqueError] = useState<string | null>(null);

  // Sync defaults when dataset changes
  useEffect(() => {
    const nextMetric = dataset.defaultHypothesis?.metricCol ?? profile.numericColumns[0] ?? '';
    const nextGroup = dataset.defaultHypothesis?.groupCol ?? groupableCols[0]?.name ?? '';
    setMetricCol(nextMetric);
    setGroupCol(nextGroup);
    setGroupA(dataset.defaultHypothesis?.groupA ?? '');
    setGroupB(dataset.defaultHypothesis?.groupB ?? '');
    setXCol(initialRegression?.xCol ?? dataset.defaultRegression?.xCol ?? profile.numericColumns[0] ?? '');
    setYCol(
      initialRegression?.yCol ??
        dataset.defaultRegression?.yCol ??
        profile.numericColumns[1] ??
        profile.numericColumns[0] ??
        ''
    );
    setCritique(null);
    setCritiqueError(null);
  }, [dataset, profile.numericColumns, groupableCols, initialRegression]);

  // Ensure groupA and groupB remain valid when groupCol changes
  useEffect(() => {
    if (groupValues.length >= 2) {
      if (!groupValues.includes(groupA)) setGroupA(groupValues[0]);
      if (!groupValues.includes(groupB) || groupB === groupA) {
        const second = groupValues.find((v) => v !== (groupValues.includes(groupA) ? groupA : groupValues[0])) ?? groupValues[1];
        setGroupB(second);
      }
    }
  }, [groupValues, groupA, groupB]);

  useEffect(() => {
    if (initialRegression) {
      setActiveTab('regression');
      setXCol(initialRegression.xCol);
      setYCol(initialRegression.yCol);
    }
  }, [initialRegression]);

  const welchEvaluation = useMemo<{ result: WelchTestResult | null; error: string | null }>(() => {
    if (!metricCol || !groupCol || !groupA || !groupB) {
      return { result: null, error: 'Select a numeric metric and two distinct groups to test.' };
    }
    if (groupA === groupB) {
      return { result: null, error: 'Group A and Group B must be distinct segments.' };
    }
    try {
      return {
        result: runWelchTTest(dataset.rows, metricCol, groupCol, groupA, groupB),
        error: null,
      };
    } catch (err) {
      return { result: null, error: err instanceof Error ? err.message : 'Unable to compute t-test.' };
    }
  }, [dataset.rows, metricCol, groupCol, groupA, groupB]);

  const regressionEvaluation = useMemo<{ result: RegressionResult | null; error: string | null }>(() => {
    if (!xCol || !yCol) {
      return { result: null, error: 'Select predictor (X) and outcome (Y) numeric columns.' };
    }
    if (xCol === yCol) {
      return { result: null, error: 'Select two different numeric columns for regression.' };
    }
    try {
      return {
        result: runOlsRegression(dataset.rows, xCol, yCol),
        error: null,
      };
    } catch (err) {
      return { result: null, error: err instanceof Error ? err.message : 'Unable to fit OLS model.' };
    }
  }, [dataset.rows, xCol, yCol]);

  useEffect(() => {
    onWelchComputed(welchEvaluation.result);
  }, [welchEvaluation.result, onWelchComputed]);

  useEffect(() => {
    onRegressionComputed(regressionEvaluation.result);
  }, [regressionEvaluation.result, onRegressionComputed]);

  // Prepare scatter + fitted line points sorted by X
  const chartSeries = useMemo(() => {
    if (!regressionEvaluation.result) return [];
    return [...regressionEvaluation.result.points]
      .sort((a, b) => a.x - b.x)
      .map((pt) => ({
        x: pt.x,
        y: pt.y,
        fitted: Number(pt.predicted.toFixed(2)),
      }));
  }, [regressionEvaluation.result]);

  const handleRequestCritique = async () => {
    const activePayload = activeTab === 'welch' ? welchEvaluation.result : regressionEvaluation.result;
    if (!activePayload) return;
    setCritiqueLoading(true);
    setCritiqueError(null);
    try {
      const response = await explainStatisticalTest(dataset.name, activeTab, activePayload);
      setCritique(response);
    } catch (err) {
      setCritiqueError(err instanceof Error ? err.message : 'Unable to fetch AI peer review.');
    } finally {
      setCritiqueLoading(false);
    }
  };

  const predictedY = useMemo(() => {
    if (!regressionEvaluation.result) return null;
    const xVal = Number(predictXInput);
    if (predictXInput.trim() === '' || !Number.isFinite(xVal)) return null;
    return regressionEvaluation.result.intercept + regressionEvaluation.result.slope * xVal;
  }, [predictXInput, regressionEvaluation.result]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Hypothesis & Statistical Lab
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Run two-sample Welch&apos;s t-tests for A/B &amp; cohort comparisons or fit OLS linear
            regressions with exact p-values and confidence intervals.
          </p>
        </div>

        <div className="flex items-center rounded-lg bg-slate-200/70 p-1 text-xs font-medium self-start">
          <button
            type="button"
            onClick={() => {
              setActiveTab('welch');
              setCritique(null);
            }}
            className={`rounded-md px-3.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'welch'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Welch&apos;s t-Test (A/B)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('regression');
              setCritique(null);
            }}
            className={`rounded-md px-3.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'regression'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            OLS Linear Regression
          </button>
        </div>
      </div>

      {activeTab === 'welch' ? (
        <div className="space-y-6">
          {/* Controls */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="welch-metric" className="block text-xs font-medium text-slate-600">
                Numeric Metric
              </label>
              <select
                id="welch-metric"
                value={metricCol}
                onChange={(e) => {
                  setMetricCol(e.target.value);
                  setCritique(null);
                }}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {profile.numericColumns.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="welch-group-col" className="block text-xs font-medium text-slate-600">
                Segment Dimension
              </label>
              <select
                id="welch-group-col"
                value={groupCol}
                onChange={(e) => {
                  setGroupCol(e.target.value);
                  setCritique(null);
                }}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {groupableCols.map((col) => (
                  <option key={col.name} value={col.name}>
                    {col.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="welch-group-a" className="block text-xs font-medium text-slate-600">
                Baseline (Group A)
              </label>
              <select
                id="welch-group-a"
                value={groupA}
                onChange={(e) => {
                  setGroupA(e.target.value);
                  setCritique(null);
                }}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {groupValues.map((val) => (
                  <option key={val} value={val}>
                    {val}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="welch-group-b" className="block text-xs font-medium text-slate-600">
                Comparison (Group B)
              </label>
              <select
                id="welch-group-b"
                value={groupB}
                onChange={(e) => {
                  setGroupB(e.target.value);
                  setCritique(null);
                }}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {groupValues.map((val) => (
                  <option key={val} value={val}>
                    {val}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {welchEvaluation.error ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              {welchEvaluation.error}
            </div>
          ) : (
            welchEvaluation.result && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="text-xs text-slate-500">Two-tailed Welch&apos;s t-test verdict</div>
                      <h2 className="mt-1 text-lg font-semibold text-slate-900">
                        {welchEvaluation.result.significantAt05
                          ? 'Statistically Significant Difference (p < 0.05)'
                          : 'No Statistically Significant Difference (p ≥ 0.05)'}
                      </h2>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold ${
                        welchEvaluation.result.significantAt05
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      p ={' '}
                      {welchEvaluation.result.pValue < 0.0001
                        ? '< 0.0001'
                        : welchEvaluation.result.pValue.toFixed(4)}
                    </span>
                  </div>

                  {/* Group A vs Group B comparison */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-md bg-slate-50 p-4">
                      <div className="text-xs font-medium text-slate-500">
                        Baseline · {welchEvaluation.result.groupA.label}
                      </div>
                      <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                        {welchEvaluation.result.groupA.mean.toFixed(2)}
                      </div>
                      <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                        n = {welchEvaluation.result.groupA.n} · SD ={' '}
                        {welchEvaluation.result.groupA.stdDev.toFixed(2)} · Med ={' '}
                        {welchEvaluation.result.groupA.median.toFixed(2)}
                      </div>
                    </div>

                    <div className="rounded-md bg-slate-50 p-4">
                      <div className="text-xs font-medium text-slate-500">
                        Comparison · {welchEvaluation.result.groupB.label}
                      </div>
                      <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                        {welchEvaluation.result.groupB.mean.toFixed(2)}
                      </div>
                      <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                        n = {welchEvaluation.result.groupB.n} · SD ={' '}
                        {welchEvaluation.result.groupB.stdDev.toFixed(2)} · Med ={' '}
                        {welchEvaluation.result.groupB.median.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* Detailed Statistical Metrics */}
                  <dl className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-4 text-xs">
                    <div>
                      <dt className="text-slate-500">Mean Lift (B − A)</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {welchEvaluation.result.meanDiff >= 0 ? '+' : ''}
                        {welchEvaluation.result.meanDiff.toFixed(2)}
                        {welchEvaluation.result.relativeLiftPct !== null && (
                          <span className="ml-1 text-xs font-normal text-slate-500">
                            ({welchEvaluation.result.relativeLiftPct >= 0 ? '+' : ''}
                            {welchEvaluation.result.relativeLiftPct.toFixed(1)}%)
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">95% Confidence Int.</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        [{welchEvaluation.result.ci95Low.toFixed(2)},{' '}
                        {welchEvaluation.result.ci95High.toFixed(2)}]
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">t-Stat / df</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {welchEvaluation.result.tStatistic.toFixed(2)} /{' '}
                        {welchEvaluation.result.degreesOfFreedom.toFixed(1)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Effect Size (Cohen&apos;s d)</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {welchEvaluation.result.cohensD.toFixed(2)}{' '}
                        <span className="font-sans text-xs font-normal text-slate-500">
                          ({welchEvaluation.result.effectLabel})
                        </span>
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* AI Statistical Peer Review Panel */}
                <AiPeerReviewPanel
                  critique={critique}
                  loading={critiqueLoading}
                  error={critiqueError}
                  onRun={handleRequestCritique}
                  label="AI Statistical Peer Review"
                  diagnostics={[
                    `Sample balance: ${welchEvaluation.result.groupA.label} (n=${welchEvaluation.result.groupA.n}) vs. ${welchEvaluation.result.groupB.label} (n=${welchEvaluation.result.groupB.n})`,
                    `Unequal variance adjustment applied via Welch-Satterthwaite df = ${welchEvaluation.result.degreesOfFreedom.toFixed(1)}`,
                    welchEvaluation.result.ci95Low > 0 || welchEvaluation.result.ci95High < 0
                      ? '95% confidence interval excludes zero — rejects null hypothesis at α = 0.05'
                      : '95% confidence interval crosses zero — insufficient evidence to reject null',
                  ]}
                />
              </div>
            )
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Regression Selectors */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-3">
            <div>
              <label htmlFor="reg-x" className="block text-xs font-medium text-slate-600">
                Predictor Variable (X)
              </label>
              <select
                id="reg-x"
                value={xCol}
                onChange={(e) => {
                  setXCol(e.target.value);
                  setCritique(null);
                }}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {profile.numericColumns.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reg-y" className="block text-xs font-medium text-slate-600">
                Outcome Variable (Y)
              </label>
              <select
                id="reg-y"
                value={yCol}
                onChange={(e) => {
                  setYCol(e.target.value);
                  setCritique(null);
                }}
                className="mt-1.5 h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {profile.numericColumns.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="what-if-x" className="block text-xs font-medium text-slate-600">
                What-If Predictor ({xCol})
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="what-if-x"
                  type="number"
                  step="any"
                  value={predictXInput}
                  onChange={(e) => setPredictXInput(e.target.value)}
                  placeholder="Enter X value..."
                  className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                {predictedY !== null && (
                  <span className="font-mono text-xs font-semibold tabular-nums text-blue-700 whitespace-nowrap">
                    ŷ = {predictedY.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {regressionEvaluation.error ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              {regressionEvaluation.error}
            </div>
          ) : (
            regressionEvaluation.result && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-500">Fitted OLS Equation</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                        {regressionEvaluation.result.yCol} ={' '}
                        {regressionEvaluation.result.intercept.toFixed(2)}{' '}
                        {regressionEvaluation.result.slope >= 0 ? '+' : '−'}{' '}
                        {Math.abs(regressionEvaluation.result.slope).toFixed(3)} ×{' '}
                        {regressionEvaluation.result.xCol}
                      </div>
                    </div>
                    <div className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                      R² = {(regressionEvaluation.result.rSquared * 100).toFixed(1)}%
                    </div>
                  </div>

                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={chartSeries}
                        margin={{ top: 10, right: 16, left: 0, bottom: 10 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis
                          dataKey="x"
                          type="number"
                          domain={['auto', 'auto']}
                          name={xCol}
                          tick={{ fontSize: 11, fill: '#64748B' }}
                        />
                        <YAxis
                          dataKey="y"
                          type="number"
                          domain={['auto', 'auto']}
                          name={yCol}
                          tick={{ fontSize: 11, fill: '#64748B' }}
                        />
                        <Tooltip />
                        <Scatter name="Observed" dataKey="y" fill="#64748B" fillOpacity={0.65} />
                        <Line
                          name="OLS Trendline"
                          type="linear"
                          dataKey="fitted"
                          stroke="#1D4ED8"
                          strokeWidth={2.5}
                          dot={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>

                  <dl className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4 text-xs">
                    <div>
                      <dt className="text-slate-500">Pearson r</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {regressionEvaluation.result.r.toFixed(3)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Slope p-value</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {regressionEvaluation.result.pValue < 0.0001
                          ? '< 0.0001'
                          : regressionEvaluation.result.pValue.toFixed(4)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">RMSE</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {regressionEvaluation.result.rmse.toFixed(2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Sample Size (n)</dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {regressionEvaluation.result.n}
                      </dd>
                    </div>
                  </dl>
                </section>

                <AiPeerReviewPanel
                  critique={critique}
                  loading={critiqueLoading}
                  error={critiqueError}
                  onRun={handleRequestCritique}
                  label="AI Regression Critique"
                  diagnostics={[
                    `Variance explained: ${(regressionEvaluation.result.rSquared * 100).toFixed(1)}% of ${regressionEvaluation.result.yCol} variance`,
                    `Slope standard error: ±${regressionEvaluation.result.stdErrorSlope.toFixed(4)} (t = ${regressionEvaluation.result.tStatistic.toFixed(2)})`,
                    `Residual error (RMSE): ${regressionEvaluation.result.rmse.toFixed(2)} across n = ${regressionEvaluation.result.n} pairs`,
                  ]}
                />
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

function AiPeerReviewPanel({
  critique,
  loading,
  error,
  onRun,
  label,
  diagnostics,
}: {
  critique: StatCritiqueResponse | null;
  loading: boolean;
  error: string | null;
  onRun: () => void;
  label: string;
  diagnostics: string[];
}) {
  return (
    <aside className="lg:col-span-5 flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 space-y-5">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
          <button
            type="button"
            onClick={onRun}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
            {loading ? 'Analyzing...' : critique ? 'Re-evaluate' : 'Interpret with AI'}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {error}
          </div>
        )}

        {critique ? (
          <div className="space-y-4 text-xs leading-relaxed text-slate-700">
            <div className="rounded-md bg-slate-50 p-3.5">
              <div className="font-semibold text-slate-900">Executive Verdict</div>
              <p className="mt-1">{critique.verdict}</p>
            </div>

            <div>
              <div className="font-semibold text-slate-900">Statistical vs. Business Significance</div>
              <p className="mt-1">{critique.interpretation}</p>
            </div>

            {critique.caveats.length > 0 && (
              <div>
                <div className="font-semibold text-slate-900">Methodological Caveats</div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {critique.caveats.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3">
              <div className="font-semibold text-slate-900">Recommended Next Step</div>
              <p className="mt-1 text-slate-700">{critique.nextStep}</p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-600">
              Send these exact computed parameters to Gemini for an objective review of practical
              effect size, confounding risks, and follow-up experiment design.
            </p>
            <div className="border-t border-slate-100 pt-4">
              <div className="text-xs font-semibold text-slate-800">Automated Diagnostic Checks</div>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                {diagnostics.map((item, idx) => (
                  <li key={idx} className="leading-relaxed">
                    · {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
