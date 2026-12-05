import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { detectAnomalies } from '../analytics/statsLab';
import { AnomalyMethod, AnomalyReport, DatasetProfile, DatasetRecord } from '../analytics/types';

interface AnomalyInspectorViewProps {
  dataset: DatasetRecord;
  profile: DatasetProfile;
  initialColumn?: string | null;
  onReportComputed: (report: AnomalyReport | null) => void;
}

export function AnomalyInspectorView({
  dataset,
  profile,
  initialColumn,
  onReportComputed,
}: AnomalyInspectorViewProps) {
  const [selectedCol, setSelectedCol] = useState<string>(
    initialColumn ?? dataset.defaultAnomalyCol ?? profile.numericColumns[0] ?? ''
  );
  const [method, setMethod] = useState<AnomalyMethod>('zscore');
  const [threshold, setThreshold] = useState<number>(2.2);

  useEffect(() => {
    setSelectedCol(initialColumn ?? dataset.defaultAnomalyCol ?? profile.numericColumns[0] ?? '');
  }, [dataset, initialColumn, profile.numericColumns]);

  const handleMethodChange = (nextMethod: AnomalyMethod) => {
    setMethod(nextMethod);
    setThreshold(nextMethod === 'zscore' ? 2.2 : 1.5);
  };

  const evaluation = useMemo<{ report: AnomalyReport | null; error: string | null }>(() => {
    if (!selectedCol) {
      return { report: null, error: 'No numeric columns are available in this dataset.' };
    }
    try {
      return {
        report: detectAnomalies(dataset.rows, selectedCol, method, threshold),
        error: null,
      };
    } catch (err) {
      return {
        report: null,
        error: err instanceof Error ? err.message : 'Unable to run anomaly detection.',
      };
    }
  }, [dataset.rows, selectedCol, method, threshold]);

  useEffect(() => {
    onReportComputed(evaluation.report);
  }, [evaluation.report, onReportComputed]);

  const plotData = useMemo(() => {
    if (!evaluation.report) return [];
    const flaggedSet = new Set(evaluation.report.anomalies.map((a) => a.rowIndex));
    const points: Array<{ rowIndex: number; value: number; isAnomaly: boolean }> = [];
    dataset.rows.forEach((row, idx) => {
      const val = row[selectedCol];
      if (typeof val === 'number' && Number.isFinite(val)) {
        points.push({
          rowIndex: idx + 1,
          value: val,
          isAnomaly: flaggedSet.has(idx + 1),
        });
      }
    });
    return points;
  }, [dataset.rows, selectedCol, evaluation.report]);

  // Display key identifier columns alongside the flagged value
  const previewCols = useMemo(() => {
    const firstId = dataset.columns.find((c) => c !== selectedCol);
    const secondCtx = dataset.columns.find((c) => c !== selectedCol && c !== firstId);
    return [firstId, secondCtx].filter((c): c is string => Boolean(c));
  }, [dataset.columns, selectedCol]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Anomaly Inspector</h1>
        <p className="mt-1 text-sm text-slate-600">
          Identify statistical outliers across any numeric metric using standardized Z-score bands
          or Tukey IQR fences.
        </p>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-3">
        <div>
          <label htmlFor="anomaly-col" className="block text-xs font-medium text-slate-600">
            Target Numeric Metric
          </label>
          <select
            id="anomaly-col"
            value={selectedCol}
            onChange={(e) => setSelectedCol(e.target.value)}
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
          <span className="block text-xs font-medium text-slate-600">Detection Method</span>
          <div className="mt-1.5 flex h-10 items-center rounded-md bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => handleMethodChange('zscore')}
              className={`flex-1 rounded py-1.5 transition-colors whitespace-nowrap ${
                method === 'zscore'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Z-Score (σ)
            </button>
            <button
              type="button"
              onClick={() => handleMethodChange('iqr')}
              className={`flex-1 rounded py-1.5 transition-colors whitespace-nowrap ${
                method === 'iqr'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tukey IQR Fence
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="anomaly-threshold" className="font-medium text-slate-600">
              Sensitivity Threshold
            </label>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {method === 'zscore' ? `±${threshold.toFixed(1)}σ` : `${threshold.toFixed(1)}× IQR`}
            </span>
          </div>
          <input
            id="anomaly-threshold"
            type="range"
            min={method === 'zscore' ? 1.5 : 1.0}
            max={method === 'zscore' ? 4.0 : 3.0}
            step={0.1}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="mt-3.5 w-full accent-blue-700"
          />
        </div>
      </div>

      {evaluation.error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          {evaluation.error}
        </div>
      ) : (
        evaluation.report && (
          <>
            {/* Summary Strip */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Anomalies Flagged</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-rose-700">
                  {evaluation.report.anomalies.length}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {((evaluation.report.anomalies.length / evaluation.report.totalNumeric) * 100).toFixed(1)}% of{' '}
                  {evaluation.report.totalNumeric} records
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Lower Normal Fence</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {evaluation.report.lowerBound.toFixed(2)}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  Q1 = {evaluation.report.q1.toFixed(2)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Upper Normal Fence</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {evaluation.report.upperBound.toFixed(2)}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  Q3 = {evaluation.report.q3.toFixed(2)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Mean / Std Dev</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
                  {evaluation.report.mean.toFixed(1)}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  SD = {evaluation.report.stdDev.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Observation Scatter Plot with Threshold Bounds */}
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Observation Control Chart ({selectedCol})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Dashed lines mark the computed normal band; crimson points exceed the selected
                    threshold.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span>Normal observation</span>
                  <span className="font-medium text-rose-700">Flagged outlier</span>
                </div>
              </div>

              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 12, right: 20, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis
                      dataKey="rowIndex"
                      type="number"
                      name="Row"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                    />
                    <YAxis
                      dataKey="value"
                      type="number"
                      name={selectedCol}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                    />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <ReferenceLine
                      y={evaluation.report.upperBound}
                      stroke="#B91C1C"
                      strokeDasharray="4 4"
                    />
                    {evaluation.report.lowerBound > 0 && (
                      <ReferenceLine
                        y={evaluation.report.lowerBound}
                        stroke="#B91C1C"
                        strokeDasharray="4 4"
                      />
                    )}
                    <ReferenceLine y={evaluation.report.mean} stroke="#64748B" strokeDasharray="2 2" />
                    <Scatter data={plotData} name={selectedCol}>
                      {plotData.map((entry) => (
                        <Cell
                          key={entry.rowIndex}
                          fill={entry.isAnomaly ? '#DC2626' : '#64748B'}
                          fillOpacity={entry.isAnomaly ? 0.95 : 0.45}
                        />
                      ))}
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Flagged Records Table */}
            <section className="rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="text-sm font-semibold text-slate-900">Flagged Outlier Records</h2>
              </div>

              {evaluation.report.anomalies.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                        <th className="px-4 py-2.5 font-medium">Row #</th>
                        {previewCols.map((c) => (
                          <th key={c} className="px-4 py-2.5 font-mono font-medium">
                            {c}
                          </th>
                        ))}
                        <th className="px-4 py-2.5 text-right font-mono font-medium">{selectedCol}</th>
                        <th className="px-4 py-2.5 font-medium">Direction</th>
                        <th className="px-4 py-2.5 font-medium">Statistical Evidence</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {evaluation.report.anomalies.map((rec) => (
                        <tr key={rec.rowIndex} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                            #{rec.rowIndex}
                          </td>
                          {previewCols.map((c) => (
                            <td key={c} className="px-4 py-2.5 text-slate-800 whitespace-nowrap">
                              {String(rec.row[c] ?? '—')}
                            </td>
                          ))}
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-700">
                            {rec.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-2.5 capitalize font-medium text-slate-700">
                            {rec.direction} outlier
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{rec.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-5 py-10 text-center text-sm text-slate-500">
                  No observations exceed the current{' '}
                  {method === 'zscore'
                    ? `±${threshold.toFixed(1)}σ`
                    : `${threshold.toFixed(1)}× IQR`}{' '}
                  threshold. Lower the sensitivity slider to inspect borderline records.
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}
