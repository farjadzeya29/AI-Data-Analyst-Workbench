import {
  CategoryFrequency,
  ColumnProfile,
  ColumnType,
  CorrelationPair,
  DataRow,
  DatasetProfile,
  HistogramBin,
} from './types';

export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next !== undefined ? sorted[base] + rest * (next - sorted[base]) : sorted[base];
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < values.length; i += 1) total += values[i];
  return total / values.length;
}

export function sampleStdDev(values: number[], avg?: number): number {
  if (values.length < 2) return 0;
  const m = avg ?? mean(values);
  let sumSq = 0;
  for (let i = 0; i < values.length; i += 1) {
    const diff = values[i] - m;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / (values.length - 1));
}

export function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return 0;
  return num / denom;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T.*)?$/;

function inferColumnType(values: unknown[]): ColumnType {
  const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (nonNull.length === 0) return 'categorical';

  let numericCount = 0;
  let boolCount = 0;
  let dateCount = 0;

  for (const val of nonNull) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      numericCount += 1;
    } else if (typeof val === 'boolean') {
      boolCount += 1;
    } else if (typeof val === 'string' && ISO_DATE_RE.test(val.trim())) {
      dateCount += 1;
    }
  }

  const ratioNum = numericCount / nonNull.length;
  const ratioBool = boolCount / nonNull.length;
  const ratioDate = dateCount / nonNull.length;

  if (ratioBool >= 0.9) return 'boolean';
  if (ratioNum >= 0.85) return 'numeric';
  if (ratioDate >= 0.85) return 'date';
  return 'categorical';
}

function buildHistogram(sorted: number[], binCount = 8): HistogramBin[] {
  if (sorted.length === 0) return [];
  const minVal = sorted[0];
  const maxVal = sorted[sorted.length - 1];
  if (minVal === maxVal) {
    return [
      {
        label: formatCompact(minVal),
        start: minVal,
        end: maxVal,
        count: sorted.length,
      },
    ];
  }

  const effectiveBins = Math.min(binCount, Math.max(4, Math.ceil(Math.sqrt(sorted.length))));
  const width = (maxVal - minVal) / effectiveBins;
  const bins: HistogramBin[] = Array.from({ length: effectiveBins }, (_, idx) => {
    const start = minVal + idx * width;
    const end = idx === effectiveBins - 1 ? maxVal : start + width;
    return {
      label: `${formatCompact(start)}–${formatCompact(end)}`,
      start,
      end,
      count: 0,
    };
  });

  for (const val of sorted) {
    let idx = Math.floor((val - minVal) / width);
    if (idx >= effectiveBins) idx = effectiveBins - 1;
    if (idx < 0) idx = 0;
    bins[idx].count += 1;
  }

  return bins;
}

function formatCompact(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

export function profileDataset(columns: string[], rows: DataRow[]): DatasetProfile {
  const rowCount = rows.length;
  const columnCount = columns.length;

  // Duplicate row detection
  const rowHashes = new Set<string>();
  let duplicateRowCount = 0;
  for (const row of rows) {
    const key = columns.map((c) => String(row[c] ?? '')).join('\u241F');
    if (rowHashes.has(key)) {
      duplicateRowCount += 1;
    } else {
      rowHashes.add(key);
    }
  }

  let totalCells = rowCount * columnCount;
  let totalMissing = 0;
  const colProfiles: ColumnProfile[] = [];
  const numericColumns: string[] = [];
  const categoricalColumns: string[] = [];

  for (const col of columns) {
    const rawValues = rows.map((r) => r[col] ?? null);
    const nonNull = rawValues.filter((v) => v !== null && v !== undefined && v !== '');
    const missingCount = rowCount - nonNull.length;
    totalMissing += missingCount;

    const distinctSet = new Set(nonNull.map((v) => String(v)));
    const inferredType = inferColumnType(rawValues);

    const baseProfile: ColumnProfile = {
      name: col,
      type: inferredType,
      totalCount: rowCount,
      nonNullCount: nonNull.length,
      missingCount,
      missingPct: rowCount > 0 ? (missingCount / rowCount) * 100 : 0,
      distinctCount: distinctSet.size,
    };

    if (inferredType === 'numeric') {
      const nums = nonNull
        .map((v) => (typeof v === 'number' ? v : Number(v)))
        .filter((n) => Number.isFinite(n));
      const sorted = [...nums].sort((a, b) => a - b);

      if (sorted.length > 0) {
        const avg = mean(sorted);
        const sd = sampleStdDev(sorted, avg);
        const q1 = quantile(sorted, 0.25);
        const med = quantile(sorted, 0.5);
        const q3 = quantile(sorted, 0.75);
        const iqr = q3 - q1;
        const lowerFence = q1 - 1.5 * iqr;
        const upperFence = q3 + 1.5 * iqr;
        const outlierCount = sorted.filter((v) => v < lowerFence || v > upperFence).length;

        let skewness = 0;
        if (sd > 0 && sorted.length >= 3) {
          let m3 = 0;
          for (const v of sorted) {
            m3 += Math.pow((v - avg) / sd, 3);
          }
          skewness = m3 / sorted.length;
        }

        baseProfile.mean = avg;
        baseProfile.median = med;
        baseProfile.stdDev = sd;
        baseProfile.min = sorted[0];
        baseProfile.max = sorted[sorted.length - 1];
        baseProfile.q1 = q1;
        baseProfile.q3 = q3;
        baseProfile.iqr = iqr;
        baseProfile.skewness = skewness;
        baseProfile.outlierCount = outlierCount;
        baseProfile.histogram = buildHistogram(sorted, 8);
      }
      // Exclude ID-like monotonic columns from correlation if distinct == rowCount and name ends with _id
      numericColumns.push(col);
    } else {
      categoricalColumns.push(col);
      const freq = new Map<string, number>();
      for (const v of nonNull) {
        const s = String(v);
        freq.set(s, (freq.get(s) ?? 0) + 1);
      }
      const topValues: CategoryFrequency[] = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([value, count]) => ({
          value,
          count,
          pct: nonNull.length > 0 ? (count / nonNull.length) * 100 : 0,
        }));
      baseProfile.topValues = topValues;
    }

    colProfiles.push(baseProfile);
  }

  // Build Pearson correlation matrix for numeric columns
  const correlationMatrix: Record<string, Record<string, number>> = {};
  const correlations: CorrelationPair[] = [];

  for (const colA of numericColumns) {
    correlationMatrix[colA] = {};
    for (const colB of numericColumns) {
      if (colA === colB) {
        correlationMatrix[colA][colB] = 1;
        continue;
      }
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of rows) {
        const a = row[colA];
        const b = row[colB];
        if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
          xs.push(a);
          ys.push(b);
        }
      }
      const r = pearsonCorrelation(xs, ys);
      correlationMatrix[colA][colB] = r;
      if (colA < colB) {
        correlations.push({ colA, colB, r, n: xs.length });
      }
    }
  }

  correlations.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  return {
    rowCount,
    columnCount,
    completenessPct: totalCells > 0 ? ((totalCells - totalMissing) / totalCells) * 100 : 100,
    duplicateRowCount,
    numericColumns,
    categoricalColumns,
    columns: colProfiles,
    correlations,
    correlationMatrix,
  };
}
