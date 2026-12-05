import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Play, Terminal } from 'lucide-react';
import { toCsvString } from '../analytics/csvParser';
import { executeSqlQuery } from '../analytics/sqlEngine';
import {
  ChartRecommendation,
  DatasetProfile,
  DatasetRecord,
  QueryHistoryEntry,
  SqlExecutionResult,
} from '../analytics/types';
import { generateSqlFromQuestion } from '../services/aiClient';

interface AiSqlStudioViewProps {
  dataset: DatasetRecord;
  profile: DatasetProfile;
  queryHistory: QueryHistoryEntry[];
  onRecordHistory: (entry: QueryHistoryEntry) => void;
}

const CHART_COLORS = ['#1D4ED8', '#0F766E'];

export function AiSqlStudioView({
  dataset,
  profile,
  queryHistory,
  onRecordHistory,
}: AiSqlStudioViewProps) {
  const initialStarter = dataset.starterQueries[0];
  const [questionInput, setQuestionInput] = useState(initialStarter?.question ?? '');
  const [sqlText, setSqlText] = useState(
    initialStarter?.sql ?? `SELECT * FROM dataset LIMIT 20`
  );
  const [aiExplanation, setAiExplanation] = useState<string>('');
  const [aiFollowUp, setAiFollowUp] = useState<string>('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'auto' | ChartRecommendation>('auto');

  const [result, setResult] = useState<SqlExecutionResult>(() =>
    executeSqlQuery(
      initialStarter?.sql ?? `SELECT * FROM dataset LIMIT 20`,
      dataset.columns,
      dataset.rows
    )
  );

  // Reset SQL workspace cleanly whenever the active dataset changes
  useEffect(() => {
    const starter = dataset.starterQueries[0];
    const nextSql = starter?.sql ?? `SELECT * FROM dataset LIMIT 20`;
    setQuestionInput(starter?.question ?? '');
    setSqlText(nextSql);
    setAiExplanation('');
    setAiFollowUp('');
    setAiError(null);
    setViewMode('auto');
    setResult(executeSqlQuery(nextSql, dataset.columns, dataset.rows));
  }, [dataset]);

  const runCurrentSql = (sqlOverride?: string, labelQuestion?: string, explanation?: string) => {
    const targetSql = sqlOverride ?? sqlText;
    const exec = executeSqlQuery(targetSql, dataset.columns, dataset.rows);
    setResult(exec);
    if (!exec.error) {
      onRecordHistory({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        question: labelQuestion ?? (questionInput.trim() || 'Custom SQL query'),
        sql: targetSql,
        explanation,
        rowCount: exec.rowCount,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    }
  };

  const handleAskAi = async (e?: React.FormEvent, customQuestion?: string) => {
    e?.preventDefault();
    const promptQ = (customQuestion ?? questionInput).trim();
    if (!promptQ) {
      setAiError('Enter an analytical question in plain English first.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const generated = await generateSqlFromQuestion(promptQ, dataset, profile);
      setSqlText(generated.sql);
      setAiExplanation(generated.explanation);
      setAiFollowUp(generated.followUpQuestion);
      setViewMode('auto');
      runCurrentSql(generated.sql, promptQ, generated.explanation);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate SQL from Gemini.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleDownloadCsv = () => {
    if (result.error || result.rows.length === 0) return;
    const csv = toCsvString(result.columns, result.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dataset.id}_query_result.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeChartMode: ChartRecommendation =
    viewMode === 'auto' ? result.chartType : viewMode;

  const canRenderChart =
    !result.error &&
    result.rows.length > 0 &&
    Boolean(result.xKey) &&
    Boolean(result.yKeys && result.yKeys.length > 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">AI SQL Studio</h1>
        <p className="mt-1 text-sm text-slate-600">
          Translate natural-language questions into verified SQL via Gemini, or write SQL directly
          against <span className="font-mono text-slate-800">dataset</span> with deterministic
          in-browser execution.
        </p>
      </div>

      {/* Natural Language Prompt Bar */}
      <form
        onSubmit={(e) => handleAskAi(e)}
        className="rounded-lg border border-slate-200 bg-white p-5 space-y-3"
      >
        <label htmlFor="nl-question-input" className="block text-xs font-medium text-slate-700">
          Ask an analytical question in plain English
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id="nl-question-input"
            type="text"
            value={questionInput}
            onChange={(e) => setQuestionInput(e.target.value)}
            placeholder={`e.g. Which segment drives the highest average ${profile.numericColumns[0] ?? 'value'}?`}
            className="h-11 flex-1 rounded-md border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
          <button
            type="submit"
            disabled={aiLoading}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-blue-700 px-5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Terminal className="h-4 w-4" aria-hidden="true" />
            {aiLoading ? 'Synthesizing SQL...' : 'Generate & Run SQL'}
          </button>
        </div>

        {/* Starter Question Buttons */}
        {dataset.starterQueries.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-500">Starter queries:</span>
            {dataset.starterQueries.map((sq) => (
              <button
                key={sq.id}
                type="button"
                onClick={() => {
                  setQuestionInput(sq.question);
                  setSqlText(sq.sql);
                  setAiExplanation('');
                  setAiFollowUp('');
                  setAiError(null);
                  setViewMode('auto');
                  runCurrentSql(sq.sql, sq.title);
                }}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                {sq.title}
              </button>
            ))}
          </div>
        )}

        {aiError && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {aiError}
          </div>
        )}

        {aiExplanation && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-2">
            <p className="leading-relaxed">{aiExplanation}</p>
            {aiFollowUp && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="font-medium text-slate-600">Suggested follow-up:</span>
                <button
                  type="button"
                  onClick={() => {
                    setQuestionInput(aiFollowUp);
                    void handleAskAi(undefined, aiFollowUp);
                  }}
                  className="text-left text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
                >
                  {aiFollowUp}
                </button>
              </div>
            )}
          </div>
        )}
      </form>

      {/* SQL Editor + Schema Quick Reference */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <label htmlFor="sql-editor" className="text-xs font-semibold text-slate-800">
              SQL Query Editor
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Table: dataset</span>
              <button
                type="button"
                onClick={() => runCurrentSql()}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Run Query
              </button>
            </div>
          </div>
          <textarea
            id="sql-editor"
            value={sqlText}
            onChange={(e) => setSqlText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                runCurrentSql();
              }
            }}
            rows={6}
            spellCheck={false}
            className="block min-h-[168px] flex-1 w-full resize-y bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none"
          />
          {result.error && (
            <div
              role="alert"
              className="border-t border-rose-200 bg-rose-50 px-4 py-3 font-mono text-xs text-rose-800"
            >
              SQL Error: {result.error}
            </div>
          )}
        </div>

        {/* Available Columns Reference */}
        <aside className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-xs font-semibold text-slate-800">Available Columns</h2>
          <p className="mt-0.5 text-xs text-slate-500">Click a column name to insert it.</p>
          <div className="mt-3 max-h-44 space-y-1 overflow-y-auto pr-1">
            {profile.columns.map((col) => (
              <button
                key={col.name}
                type="button"
                onClick={() => setSqlText((prev) => `${prev}${prev.endsWith(' ') ? '' : ' '}${col.name}`)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-slate-100 transition-colors"
              >
                <span className="font-mono text-slate-800">{col.name}</span>
                <span className="text-slate-400">{col.type}</span>
              </button>
            ))}
          </div>
        </aside>
      </div>

      {/* Results Visualization & Data Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">Query Results</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{result.rowCount} rows</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{result.executionMs} ms</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-md bg-slate-100 p-0.5 text-xs">
              {(['auto', 'bar', 'line', 'table'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  className={`rounded px-2.5 py-1 font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    viewMode === mode
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={result.rows.length === 0 || Boolean(result.error)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Auto-Rendered Chart */}
        {canRenderChart && activeChartMode !== 'table' && result.xKey && result.yKeys && (
          <div className="border-b border-slate-100 p-5">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {activeChartMode === 'line' ? (
                  <LineChart data={result.rows} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey={result.xKey} tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    {result.yKeys.map((yk, idx) => (
                      <Line
                        key={yk}
                        type="monotone"
                        dataKey={yk}
                        stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    ))}
                  </LineChart>
                ) : activeChartMode === 'scatter' ? (
                  <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey={result.xKey} name={result.xKey} type="number" tick={{ fontSize: 11 }} />
                    <YAxis dataKey={result.yKeys[0]} name={result.yKeys[0]} type="number" tick={{ fontSize: 11 }} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <Scatter data={result.rows} fill="#1D4ED8" />
                  </ScatterChart>
                ) : (
                  <BarChart data={result.rows} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey={result.xKey} tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    {result.yKeys.map((yk, idx) => (
                      <Bar
                        key={yk}
                        dataKey={yk}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        maxBarSize={56}
                        radius={[4, 4, 0, 0]}
                      />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Results Table */}
        <div className="overflow-x-auto">
          {result.rows.length > 0 ? (
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                  {result.columns.map((col) => (
                    <th key={col} className="px-4 py-2.5 font-mono font-medium whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.slice(0, 100).map((row, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-slate-50">
                    {result.columns.map((col) => {
                      const val = row[col];
                      const isNum = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`px-4 py-2.5 whitespace-nowrap ${
                            isNum
                              ? 'font-mono tabular-nums text-slate-900'
                              : 'text-slate-700'
                          }`}
                        >
                          {val === null || val === undefined
                            ? 'NULL'
                            : isNum
                              ? val.toLocaleString(undefined, { maximumFractionDigits: 2 })
                              : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="px-5 py-10 text-center text-sm text-slate-500">
              {result.error
                ? 'Fix the SQL syntax above and run the query again.'
                : 'Query executed successfully and returned 0 matching rows.'}
            </div>
          )}
        </div>
      </section>

      {/* Query Execution History */}
      {queryHistory.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Session Query Log</h2>
          <div className="mt-3 divide-y divide-slate-100">
            {queryHistory.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSqlText(item.sql);
                      setQuestionInput(item.question);
                      runCurrentSql(item.sql, item.question);
                    }}
                    className="truncate text-left text-xs font-medium text-slate-800 hover:text-blue-700"
                  >
                    {item.question}
                  </button>
                  <div className="truncate font-mono text-[11px] text-slate-400">
                    {item.sql.replace(/\s+/g, ' ')}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0 tabular-nums">
                  <span>{item.rowCount} rows</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.timestamp}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
