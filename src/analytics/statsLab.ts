import { mean, quantile, sampleStdDev } from './profiler';
import {
  AnomalyMethod,
  AnomalyRecord,
  AnomalyReport,
  DataRow,
  RegressionPoint,
  RegressionResult,
  WelchTestResult,
} from './types';

/**
 * Lanczos approximation for log-gamma function, used for exact regularized incomplete beta
 * so two-tailed Student-t p-values are statistically accurate across all degrees of freedom.
 */
function logGamma(z: number): number {
  const coeffs = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.1208650973866179e-2,
    -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < coeffs.length; j += 1) {
    y += 1;
    ser += coeffs[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-10;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= MAXIT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function regularizedIncompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function studentTTwoTailedPValue(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || df <= 0) return 1;
  const absT = Math.abs(tStat);
  if (absT === 0) return 1;
  const x = df / (df + absT * absT);
  const p = regularizedIncompleteBeta(df / 2, 0.5, x);
  return Math.max(0, Math.min(1, p));
}

/**
 * Critical t-value for 95% two-tailed confidence interval using Wilson-Hilferty / Cornish-Fisher expansion.
 */
function criticalT95(df: number): number {
  if (df <= 1) return 12.706;
  if (df === 2) return 4.303;
  const z = 1.959964;
  return (
    z +
    (Math.pow(z, 3) + z) / (4 * df) +
    (5 * Math.pow(z, 5) + 16 * Math.pow(z, 3) + 3 * z) / (96 * df * df)
  );
}

export function runWelchTTest(
  rows: DataRow[],
  metricCol: string,
  groupCol: string,
  groupALabel: string,
  groupBLabel: string
): WelchTestResult {
  const valsA: number[] = [];
  const valsB: number[] = [];

  for (const row of rows) {
    const g = row[groupCol];
    const m = row[metricCol];
    if (g === null || g === undefined || typeof m !== 'number' || !Number.isFinite(m)) continue;
    const gStr = String(g);
    if (gStr === groupALabel) valsA.push(m);
    else if (gStr === groupBLabel) valsB.push(m);
  }

  if (valsA.length < 2 || valsB.length < 2) {
    throw new Error(
      `Need at least 2 numeric observations in each group (${groupALabel}: ${valsA.length}, ${groupBLabel}: ${valsB.length}).`
    );
  }

  const sortedA = [...valsA].sort((a, b) => a - b);
  const sortedB = [...valsB].sort((a, b) => a - b);

  const meanA = mean(valsA);
  const meanB = mean(valsB);
  const sdA = sampleStdDev(valsA, meanA);
  const sdB = sampleStdDev(valsB, meanB);
  const varA = sdA * sdA;
  const varB = sdB * sdB;

  const seSq = varA / valsA.length + varB / valsB.length;
  const se = Math.sqrt(seSq);
  const meanDiff = meanB - meanA;

  const tStat = se > 0 ? meanDiff / se : 0;

  // Welch-Satterthwaite degrees of freedom
  const dfNum = seSq * seSq;
  const dfDen =
    Math.pow(varA / valsA.length, 2) / (valsA.length - 1) +
    Math.pow(varB / valsB.length, 2) / (valsB.length - 1);
  const df = dfDen > 0 ? dfNum / dfDen : valsA.length + valsB.length - 2;

  const pValue = se > 0 ? studentTTwoTailedPValue(tStat, df) : 1;
  const tCrit = criticalT95(df);
  const ci95Low = meanDiff - tCrit * se;
  const ci95High = meanDiff + tCrit * se;

  const pooledSd = Math.sqrt(
    ((valsA.length - 1) * varA + (valsB.length - 1) * varB) / (valsA.length + valsB.length - 2)
  );
  const cohensD = pooledSd > 0 ? meanDiff / pooledSd : 0;
  const absD = Math.abs(cohensD);
  const effectLabel: WelchTestResult['effectLabel'] =
    absD >= 0.8 ? 'Large' : absD >= 0.5 ? 'Medium' : absD >= 0.2 ? 'Small' : 'Negligible';

  return {
    metricCol,
    groupCol,
    groupA: {
      label: groupALabel,
      n: valsA.length,
      mean: meanA,
      stdDev: sdA,
      median: quantile(sortedA, 0.5),
    },
    groupB: {
      label: groupBLabel,
      n: valsB.length,
      mean: meanB,
      stdDev: sdB,
      median: quantile(sortedB, 0.5),
    },
    meanDiff,
    relativeLiftPct: meanA !== 0 ? (meanDiff / Math.abs(meanA)) * 100 : null,
    tStatistic: tStat,
    degreesOfFreedom: df,
    pValue,
    ci95Low,
    ci95High,
    cohensD,
    effectLabel,
    significantAt05: pValue < 0.05,
    significantAt01: pValue < 0.01,
  };
}

export function runOlsRegression(rows: DataRow[], xCol: string, yCol: string): RegressionResult {
  const pairs: { x: number; y: number; rowIndex: number }[] = [];
  rows.forEach((row, idx) => {
    const xv = row[xCol];
    const yv = row[yCol];
    if (typeof xv === 'number' && typeof yv === 'number' && Number.isFinite(xv) && Number.isFinite(yv)) {
      pairs.push({ x: xv, y: yv, rowIndex: idx + 1 });
    }
  });

  if (pairs.length < 3) {
    throw new Error('At least 3 numeric observation pairs are required for OLS linear regression.');
  }

  const xs = pairs.map((p) => p.x);
  const ys = pairs.map((p) => p.y);
  const mx = mean(xs);
  const my = mean(ys);

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx === 0) {
    throw new Error(`Predictor column "${xCol}" has zero variance; cannot fit a linear slope.`);
  }

  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r = syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const rSquared = r * r;

  let sse = 0;
  const points: RegressionPoint[] = pairs.map((p) => {
    const predicted = intercept + slope * p.x;
    const residual = p.y - predicted;
    sse += residual * residual;
    return {
      x: p.x,
      y: p.y,
      predicted,
      residual,
      rowIndex: p.rowIndex,
    };
  });

  const df = pairs.length - 2;
  const mse = sse / df;
  const rmse = Math.sqrt(sse / pairs.length);
  const stdErrorSlope = Math.sqrt(mse / sxx);
  const tStatistic = stdErrorSlope > 0 ? slope / stdErrorSlope : 0;
  const pValue = stdErrorSlope > 0 ? studentTTwoTailedPValue(tStatistic, df) : 1;

  return {
    xCol,
    yCol,
    n: pairs.length,
    slope,
    intercept,
    r,
    rSquared,
    stdErrorSlope,
    tStatistic,
    pValue,
    rmse,
    points,
  };
}

export function detectAnomalies(
  rows: DataRow[],
  column: string,
  method: AnomalyMethod,
  threshold: number
): AnomalyReport {
  const entries: { rowIndex: number; value: number; row: DataRow }[] = [];
  rows.forEach((row, idx) => {
    const v = row[column];
    if (typeof v === 'number' && Number.isFinite(v)) {
      entries.push({ rowIndex: idx + 1, value: v, row });
    }
  });

  if (entries.length < 4) {
    throw new Error(`Column "${column}" requires at least 4 numeric observations for anomaly detection.`);
  }

  const values = entries.map((e) => e.value);
  const sorted = [...values].sort((a, b) => a - b);
  const avg = mean(values);
  const sd = sampleStdDev(values, avg);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;

  let lowerBound: number;
  let upperBound: number;

  if (method === 'zscore') {
    lowerBound = avg - threshold * sd;
    upperBound = avg + threshold * sd;
  } else {
    lowerBound = q1 - threshold * iqr;
    upperBound = q3 + threshold * iqr;
  }

  const anomalies: AnomalyRecord[] = [];
  for (const entry of entries) {
    if (entry.value > upperBound || entry.value < lowerBound) {
      const direction = entry.value > upperBound ? 'high' : 'low';
      const score =
        method === 'zscore'
          ? sd > 0
            ? (entry.value - avg) / sd
            : 0
          : iqr > 0
            ? direction === 'high'
              ? (entry.value - q3) / iqr
              : (q1 - entry.value) / iqr
            : 0;

      const reason =
        method === 'zscore'
          ? `Z-score ${score >= 0 ? '+' : ''}${score.toFixed(2)}σ exceeds ±${threshold.toFixed(1)}σ band`
          : `${direction === 'high' ? 'Above Q3' : 'Below Q1'} by ${Math.abs(score).toFixed(2)}× IQR (fence ${threshold.toFixed(1)}×)`;

      anomalies.push({
        rowIndex: entry.rowIndex,
        value: entry.value,
        score: Math.abs(score),
        direction,
        reason,
        row: entry.row,
      });
    }
  }

  anomalies.sort((a, b) => b.score - a.score);

  return {
    column,
    method,
    threshold,
    mean: avg,
    stdDev: sd,
    q1,
    q3,
    iqr,
    lowerBound,
    upperBound,
    totalNumeric: entries.length,
    anomalies,
  };
}
