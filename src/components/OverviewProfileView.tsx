import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Search } from 'lucide-react';
import { ColumnProfile, ColumnType, DatasetProfile, DatasetRecord } from '../analytics/types';

interface OverviewProfileViewProps {
  dataset: DatasetRecord;
  profile: DatasetProfile;
  onJumpToRegression: (xCol: string, yCol: string) => void;
  onJumpToAnomaly: (col: string) => void;
}

function formatStat(val?: number): string {
  if (val === undefined || !Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 10_000) return val.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function corrCellColor(r: number): string {
  const abs = Math.abs(r);
  if (abs < 0.12) return 'bg-slate-50 text-slate-500';
  if (r > 0) {
    if (abs >= 0.7) return 'bg-blue-700 text-white';
    if (abs >= 0.45) return 'bg-blue-500 text-white';
    return 'bg-blue-100 text-blue-900';
  }
  if (abs >= 0.7) return 'bg-rose-700 text-white';
  if (abs >= 0.45) return 'bg-rose-500 text-white';
  return 'bg-rose-100 text-rose-900';
}

export function OverviewProfileView({
  dataset,
  profile,
  onJumpToRegression,
  onJumpToAnomaly,
}: OverviewProfileViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ColumnType>('all');
  const [selectedColName, setSelectedColName] = useState<string>(
    profile.numericColumns[0] ?? profile.columns[0]?.name ?? ''
  );

  const filteredColumns = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return profile.columns.filter((col) => {
      const matchesSearch = !q || col.name.toLowerCase().includes(q);
      const matchesType = typeFilter === 'all' || col.type === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [profile.columns, searchTerm, typeFilter]);

  const selectedCol: ColumnProfile | undefined = useMemo(() => {
    return (
      profile.columns.find((c) => c.name === selectedColName) ??
      profile.columns[0]
    );
  }, [profile.columns, selectedColName]);

  const topCorr = profile.correlations[0];
  const totalOutliers = profile.columns.reduce((sum, c) => sum + (c.outlierCount ?? 0), 0);

  return (
    <div className="space-y-8">
      {/* Dataset Lead */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>{dataset.domain}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{dataset.fileName}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{profile.rowCount.toLocaleString()} observations</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
          {dataset.name}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-600">{dataset.description}</p>
      </div>

      {/* 4-Column Metric Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Total Records</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {profile.rowCount.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {profile.columnCount} columns · {profile.numericColumns.length} numeric
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Data Completeness</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {profile.completenessPct.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {profile.duplicateRowCount === 0
              ? 'Zero duplicate rows'
              : `${profile.duplicateRowCount} duplicate rows`}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Strongest Correlation</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {topCorr ? `r = ${topCorr.r.toFixed(2)}` : '—'}
          </div>
          <div className="mt-1 truncate text-xs text-slate-500">
            {topCorr ? `${topCorr.colA} vs. ${topCorr.colB}` : 'Need ≥ 2 numeric cols'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">IQR Outliers Flagged</div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {totalOutliers}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Across {profile.numericColumns.length} numeric metrics
          </div>
        </div>
      </div>

      {/* Column Schema & Distribution Inspector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Schema Table */}
        <section className="xl:col-span-7 rounded-lg border border-slate-200 bg-white">
          <div className="space-y-3 border-b border-slate-200 p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Schema &amp; Quality Audit</h2>
              <p className="text-xs text-slate-500">
                Select any column to inspect its distribution, quartiles, and top linear drivers.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter columns..."
                  aria-label="Filter columns"
                  className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-center rounded-md bg-slate-100 p-0.5 text-xs">
                {(['all', 'numeric', 'categorical'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTypeFilter(mode)}
                    className={`rounded px-2.5 py-1 font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                      typeFilter === mode
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Column</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 text-right font-medium">Missing</th>
                  <th className="px-3 py-2.5 text-right font-medium">Distinct</th>
                  <th className="px-3 py-2.5 text-right font-medium">Mean</th>
                  <th className="px-4 py-2.5 text-right font-medium">Median</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredColumns.map((col) => {
                  const isSelected = selectedCol?.name === col.name;
                  return (
                    <tr
                      key={col.name}
                      onClick={() => setSelectedColName(col.name)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                        <button
                          type="button"
                          onClick={() => setSelectedColName(col.name)}
                          className="text-left hover:text-blue-700 focus:outline-none focus-visible:underline"
                        >
                          {col.name}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 capitalize text-slate-600">{col.type}</td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                          col.missingCount > 0 ? 'font-medium text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        {col.missingCount} ({col.missingPct.toFixed(1)}%)
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {col.distinctCount}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatStat(col.mean)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatStat(col.median)}
                      </td>
                    </tr>
                  );
                })}
                {filteredColumns.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No columns match your filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Distribution Inspector */}
        <section className="xl:col-span-5 flex flex-col rounded-lg border border-slate-200 bg-white p-5">
          {selectedCol ? (
            <div className="flex flex-1 flex-col justify-between gap-5">
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-xs text-slate-500 capitalize">
                      {selectedCol.type} distribution
                    </div>
                    <h3 className="mt-0.5 font-mono text-base font-semibold text-slate-900">
                      {selectedCol.name}
                    </h3>
                  </div>
                  {selectedCol.type === 'numeric' && (
                    <button
                      type="button"
                      onClick={() => onJumpToAnomaly(selectedCol.name)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      Inspect Outliers
                    </button>
                  )}
                </div>

                {selectedCol.type === 'numeric' && selectedCol.histogram ? (
                  <>
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={selectedCol.histogram}
                          margin={{ top: 8, right: 8, left: -16, bottom: 24 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: '#64748B' }}
                            angle={-25}
                            textAnchor="end"
                            interval={0}
                          />
                          <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#0F172A',
                              border: 'none',
                              borderRadius: '6px',
                              color: '#F8FAFC',
                              fontSize: '12px',
                            }}
                          />
                          <Bar
                            dataKey="count"
                            name="Records"
                            fill="#1D4ED8"
                            maxBarSize={42}
                            radius={[3, 3, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    <dl className="grid grid-cols-3 gap-x-4 gap-y-3 border-t border-slate-100 pt-4 text-xs">
                      <div>
                        <dt className="text-slate-500">Min / Max</dt>
                        <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                          {formatStat(selectedCol.min)} / {formatStat(selectedCol.max)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Q1 / Q3 (IQR)</dt>
                        <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                          {formatStat(selectedCol.q1)} / {formatStat(selectedCol.q3)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Std Dev / Skew</dt>
                        <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900">
                          {formatStat(selectedCol.stdDev)} / {formatStat(selectedCol.skewness)}
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <div className="space-y-3">
                    {(selectedCol.topValues ?? []).map((item) => (
                      <div key={item.value} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="truncate font-medium text-slate-800">{item.value}</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {item.count} ({item.pct.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-slate-800"
                            style={{ width: `${Math.max(3, item.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Strongest Correlations for Selected Numeric Column */}
              {selectedCol.type === 'numeric' && profile.numericColumns.length >= 2 && (
                <div className="border-t border-slate-100 pt-4">
                  <div className="text-xs font-medium text-slate-700">
                    Top linear relationships with <span className="font-mono">{selectedCol.name}</span>
                  </div>
                  <div className="mt-2.5 space-y-1.5">
                    {profile.numericColumns
                      .filter((other) => other !== selectedCol.name)
                      .map((other) => ({
                        other,
                        r: profile.correlationMatrix[selectedCol.name]?.[other] ?? 0,
                      }))
                      .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
                      .slice(0, 4)
                      .map(({ other, r }) => (
                        <button
                          key={other}
                          type="button"
                          onClick={() => onJumpToRegression(selectedCol.name, other)}
                          className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs hover:bg-slate-50 transition-colors"
                        >
                          <span className="font-mono text-slate-700">{other}</span>
                          <span
                            className={`font-mono font-medium tabular-nums ${
                              r >= 0.35
                                ? 'text-blue-700'
                                : r <= -0.35
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            r = {r >= 0 ? `+${r.toFixed(2)}` : r.toFixed(2)}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a column to inspect its profile.
            </div>
          )}
        </section>
      </div>

      {/* Correlation Heatmap Matrix */}
      {profile.numericColumns.length >= 2 && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Pearson Correlation Matrix
              </h2>
              <p className="text-xs text-slate-500">
                Click any off-diagonal cell to fit an OLS linear regression model in the Stats Lab.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span>Negative (−1.0)</span>
              <div className="flex items-center gap-0.5">
                <span className="h-3 w-4 rounded-xs bg-rose-700" />
                <span className="h-3 w-4 rounded-xs bg-rose-200" />
                <span className="h-3 w-4 rounded-xs bg-slate-100" />
                <span className="h-3 w-4 rounded-xs bg-blue-200" />
                <span className="h-3 w-4 rounded-xs bg-blue-700" />
              </div>
              <span>Positive (+1.0)</span>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th className="p-2 text-left font-medium text-slate-500">Metric</th>
                  {profile.numericColumns.map((col) => (
                    <th
                      key={col}
                      className="p-2 text-center font-mono font-medium text-slate-600"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {profile.numericColumns.map((rowCol) => (
                  <tr key={rowCol}>
                    <td className="p-2 font-mono font-medium text-slate-800 whitespace-nowrap">
                      {rowCol}
                    </td>
                    {profile.numericColumns.map((colCol) => {
                      const r = profile.correlationMatrix[rowCol]?.[colCol] ?? 0;
                      const isDiag = rowCol === colCol;
                      return (
                        <td key={colCol} className="p-1">
                          {isDiag ? (
                            <div className="flex h-9 items-center justify-center rounded bg-slate-100 font-mono text-slate-400 tabular-nums">
                              1.00
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onJumpToRegression(rowCol, colCol)}
                              title={`Fit OLS regression: ${rowCol} vs ${colCol}`}
                              className={`flex h-9 w-full items-center justify-center rounded font-mono font-medium tabular-nums transition-opacity hover:opacity-85 ${corrCellColor(r)}`}
                            >
                              {r >= 0 ? `+${r.toFixed(2)}` : r.toFixed(2)}
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
