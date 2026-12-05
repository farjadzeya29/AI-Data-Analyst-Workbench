export type CellValue = string | number | boolean | null;

export type DataRow = Record<string, CellValue>;

export type ColumnType = 'numeric' | 'categorical' | 'boolean' | 'date';

export interface HistogramBin {
  label: string;
  start: number;
  end: number;
  count: number;
}

export interface CategoryFrequency {
  value: string;
  count: number;
  pct: number;
}

export interface ColumnProfile {
  name: string;
  type: ColumnType;
  totalCount: number;
  nonNullCount: number;
  missingCount: number;
  missingPct: number;
  distinctCount: number;
  // Numeric stats
  mean?: number;
  median?: number;
  stdDev?: number;
  min?: number;
  max?: number;
  q1?: number;
  q3?: number;
  iqr?: number;
  skewness?: number;
  outlierCount?: number;
  histogram?: HistogramBin[];
  // Categorical / Boolean / Date stats
  topValues?: CategoryFrequency[];
}

export interface CorrelationPair {
  colA: string;
  colB: string;
  r: number;
  n: number;
}

export interface DatasetProfile {
  rowCount: number;
  columnCount: number;
  completenessPct: number;
  duplicateRowCount: number;
  numericColumns: string[];
  categoricalColumns: string[];
  columns: ColumnProfile[];
  correlations: CorrelationPair[];
  correlationMatrix: Record<string, Record<string, number>>;
}

export interface StarterQuery {
  id: string;
  title: string;
  question: string;
  sql: string;
}

export interface DatasetRecord {
  id: string;
  name: string;
  fileName: string;
  domain: string;
  description: string;
  columns: string[];
  rows: DataRow[];
  starterQueries: StarterQuery[];
  defaultHypothesis?: {
    metricCol: string;
    groupCol: string;
    groupA: string;
    groupB: string;
  };
  defaultRegression?: {
    xCol: string;
    yCol: string;
  };
  defaultAnomalyCol?: string;
}

export type ChartRecommendation = 'bar' | 'line' | 'scatter' | 'table';

export interface SqlExecutionResult {
  columns: string[];
  rows: DataRow[];
  rowCount: number;
  executionMs: number;
  chartType: ChartRecommendation;
  xKey?: string;
  yKeys?: string[];
  error?: string;
}

export interface WelchTestResult {
  metricCol: string;
  groupCol: string;
  groupA: { label: string; n: number; mean: number; stdDev: number; median: number };
  groupB: { label: string; n: number; mean: number; stdDev: number; median: number };
  meanDiff: number;
  relativeLiftPct: number | null;
  tStatistic: number;
  degreesOfFreedom: number;
  pValue: number;
  ci95Low: number;
  ci95High: number;
  cohensD: number;
  effectLabel: 'Negligible' | 'Small' | 'Medium' | 'Large';
  significantAt05: boolean;
  significantAt01: boolean;
}

export interface RegressionPoint {
  x: number;
  y: number;
  predicted: number;
  residual: number;
  rowIndex: number;
}

export interface RegressionResult {
  xCol: string;
  yCol: string;
  n: number;
  slope: number;
  intercept: number;
  r: number;
  rSquared: number;
  stdErrorSlope: number;
  tStatistic: number;
  pValue: number;
  rmse: number;
  points: RegressionPoint[];
}

export type AnomalyMethod = 'zscore' | 'iqr';

export interface AnomalyRecord {
  rowIndex: number;
  value: number;
  score: number;
  direction: 'high' | 'low';
  reason: string;
  row: DataRow;
}

export interface AnomalyReport {
  column: string;
  method: AnomalyMethod;
  threshold: number;
  mean: number;
  stdDev: number;
  q1: number;
  q3: number;
  iqr: number;
  lowerBound: number;
  upperBound: number;
  totalNumeric: number;
  anomalies: AnomalyRecord[];
}

export interface ExecutiveInsight {
  title: string;
  evidence: string;
  businessImpact: string;
  confidence: 'High' | 'Medium' | 'Directional';
}

export interface ExecutiveRecommendation {
  action: string;
  targetSegment: string;
  expectedOutcome: string;
  priority: 'Immediate' | 'Near-Term' | 'Exploratory';
}

export interface ExecutiveBrief {
  headline: string;
  executiveSummary: string;
  keyInsights: ExecutiveInsight[];
  dataQualityNotes: string[];
  recommendations: ExecutiveRecommendation[];
  generatedAt: string;
}

export interface QueryHistoryEntry {
  id: string;
  question: string;
  sql: string;
  explanation?: string;
  rowCount: number;
  timestamp: string;
}
