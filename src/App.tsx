import { useCallback, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Database,
  FileText,
  FlaskConical,
  Menu,
  Upload,
  X,
} from 'lucide-react';
import { profileDataset } from './analytics/profiler';
import { buildMarkdownReport } from './analytics/reportExporter';
import { SAMPLE_DATASETS } from './analytics/sampleDatasets';
import {
  AnomalyReport,
  DatasetRecord,
  ExecutiveBrief,
  QueryHistoryEntry,
  RegressionResult,
  WelchTestResult,
} from './analytics/types';
import { AiSqlStudioView } from './components/AiSqlStudioView';
import { AnomalyInspectorView } from './components/AnomalyInspectorView';
import { ExecutiveBriefView } from './components/ExecutiveBriefView';
import { OverviewProfileView } from './components/OverviewProfileView';
import { StatsLabView } from './components/StatsLabView';
import { UploadDatasetModal } from './components/UploadDatasetModal';

type WorkspaceView = 'overview' | 'sql' | 'stats' | 'anomalies' | 'brief';

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string; icon: typeof BarChart3 }> = [
  { id: 'overview', label: 'Overview & Profile', icon: BarChart3 },
  { id: 'sql', label: 'AI SQL Studio', icon: Database },
  { id: 'stats', label: 'Hypothesis & Stats Lab', icon: FlaskConical },
  { id: 'anomalies', label: 'Anomaly Inspector', icon: Activity },
  { id: 'brief', label: 'Executive Brief', icon: FileText },
];

export default function App() {
  const [datasets, setDatasets] = useState<DatasetRecord[]>(SAMPLE_DATASETS);
  const [activeDatasetId, setActiveDatasetId] = useState<string>(SAMPLE_DATASETS[0].id);
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  // Per-dataset artifacts retained while switching tabs
  const [briefsByDataset, setBriefsByDataset] = useState<Record<string, ExecutiveBrief>>({});
  const [historyByDataset, setHistoryByDataset] = useState<Record<string, QueryHistoryEntry[]>>({});
  const [latestWelch, setLatestWelch] = useState<WelchTestResult | null>(null);
  const [latestRegression, setLatestRegression] = useState<RegressionResult | null>(null);
  const [latestAnomaly, setLatestAnomaly] = useState<AnomalyReport | null>(null);

  // Cross-view drilldown selections
  const [jumpRegression, setJumpRegression] = useState<{ xCol: string; yCol: string } | null>(null);
  const [jumpAnomalyCol, setJumpAnomalyCol] = useState<string | null>(null);

  const activeDataset = useMemo(
    () => datasets.find((d) => d.id === activeDatasetId) ?? datasets[0],
    [datasets, activeDatasetId]
  );

  const profile = useMemo(
    () => profileDataset(activeDataset.columns, activeDataset.rows),
    [activeDataset]
  );

  const activeBrief = briefsByDataset[activeDataset.id] ?? null;
  const activeHistory = historyByDataset[activeDataset.id] ?? [];

  const handleSelectDataset = (id: string) => {
    setActiveDatasetId(id);
    setJumpRegression(null);
    setJumpAnomalyCol(null);
    setLatestWelch(null);
    setLatestRegression(null);
    setLatestAnomaly(null);
    setMobileMenuOpen(false);
  };

  const handleDatasetUploaded = (newDs: DatasetRecord) => {
    setDatasets((prev) => [newDs, ...prev]);
    handleSelectDataset(newDs.id);
    setActiveView('overview');
  };

  const handleRecordHistory = useCallback(
    (entry: QueryHistoryEntry) => {
      setHistoryByDataset((prev) => {
        const current = prev[activeDataset.id] ?? [];
        // Avoid duplicating identical consecutive SQL entries
        if (current[0]?.sql.trim() === entry.sql.trim()) return prev;
        return {
          ...prev,
          [activeDataset.id]: [entry, ...current].slice(0, 12),
        };
      });
    },
    [activeDataset.id]
  );

  const handleBriefGenerated = useCallback(
    (brief: ExecutiveBrief) => {
      setBriefsByDataset((prev) => ({
        ...prev,
        [activeDataset.id]: brief,
      }));
    },
    [activeDataset.id]
  );

  const handleExportReport = () => {
    const md = buildMarkdownReport({
      dataset: activeDataset,
      profile,
      brief: activeBrief,
      welchTest: latestWelch,
      regression: latestRegression,
      anomalyReport: latestAnomaly,
      queryHistory: activeHistory,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDataset.id}_case_study.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Overview & Profile';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div className="space-y-6">
        {/* Brand */}
        <div className="flex items-center justify-between px-4 pt-5">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Strata Studio
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Workspace Navigation */}
        <nav aria-label="Workspace modules" className="px-3 space-y-1">
          <div className="px-2 pb-1 text-xs font-medium text-slate-400">Workbench</div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Dataset Switcher */}
        <div className="px-3 space-y-1.5">
          <div className="flex items-center justify-between px-2">
            <span className="text-xs font-medium text-slate-400">Datasets</span>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setUploadModalOpen(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              Import
            </button>
          </div>
          <div className="space-y-1">
            {datasets.map((ds) => {
              const selected = ds.id === activeDataset.id;
              return (
                <button
                  key={ds.id}
                  type="button"
                  onClick={() => handleSelectDataset(ds.id)}
                  className={`flex w-full flex-col rounded-md px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'bg-blue-50 text-blue-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="truncate text-xs font-semibold">{ds.name}</span>
                  <span className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    {ds.rows.length} rows · {ds.columns.length} cols
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Upload Action */}
      <div className="border-t border-slate-200 p-3">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setUploadModalOpen(true);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          Upload CSV / JSON
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, Single Primary CTA on Right */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
              <span className="hidden font-medium text-slate-500 sm:inline whitespace-nowrap">
                {activeDataset.name}
              </span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900">{activeNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportReport}
            className="rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Export Case Study
          </button>
        </header>

        {/* Active View Canvas */}
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {activeView === 'overview' && (
            <OverviewProfileView
              dataset={activeDataset}
              profile={profile}
              onJumpToRegression={(xCol, yCol) => {
                setJumpRegression({ xCol, yCol });
                setActiveView('stats');
              }}
              onJumpToAnomaly={(col) => {
                setJumpAnomalyCol(col);
                setActiveView('anomalies');
              }}
            />
          )}

          {activeView === 'sql' && (
            <AiSqlStudioView
              dataset={activeDataset}
              profile={profile}
              queryHistory={activeHistory}
              onRecordHistory={handleRecordHistory}
            />
          )}

          {activeView === 'stats' && (
            <StatsLabView
              dataset={activeDataset}
              profile={profile}
              initialRegression={jumpRegression}
              onWelchComputed={setLatestWelch}
              onRegressionComputed={setLatestRegression}
            />
          )}

          {activeView === 'anomalies' && (
            <AnomalyInspectorView
              dataset={activeDataset}
              profile={profile}
              initialColumn={jumpAnomalyCol}
              onReportComputed={setLatestAnomaly}
            />
          )}

          {activeView === 'brief' && (
            <ExecutiveBriefView
              dataset={activeDataset}
              profile={profile}
              brief={activeBrief}
              welchTest={latestWelch}
              regression={latestRegression}
              anomalyReport={latestAnomaly}
              queryHistory={activeHistory}
              onBriefGenerated={handleBriefGenerated}
            />
          )}
        </main>
      </div>

      <UploadDatasetModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onDatasetLoaded={handleDatasetUploaded}
      />
    </div>
  );
}
