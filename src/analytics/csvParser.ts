import { CellValue, DataRow } from './types';

const NULL_TOKENS = new Set(['', 'null', 'na', 'n/a', 'nan', 'none', 'undefined', '-']);

export function coerceCellValue(raw: unknown): CellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return raw;

  const trimmed = String(raw).trim();
  if (NULL_TOKENS.has(trimmed.toLowerCase())) return null;

  const lower = trimmed.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;

  // Handle formatted numeric values such as "$1,250.50" or "12.4%"
  const cleanedNumeric = trimmed.replace(/^[$€£]\s*/, '').replace(/,/g, '').replace(/%$/, '');
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(cleanedNumeric)) {
    const parsed = Number(cleanedNumeric);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return trimmed;
}

export function sanitizeColumnName(name: string, index: number, existing: Set<string>): string {
  const base =
    name
      .trim()
      .replace(/[^a-zA-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase() || `col_${index + 1}`;
  let candidate = /^\d/.test(candidateName(base)) ? `c_${base}` : base;
  let suffix = 2;
  while (existing.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  existing.add(candidate);
  return candidate;
}

function candidateName(val: string): string {
  return val;
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, embedded commas, and escaped double quotes.
 */
export function parseCsvText(csvText: string): { columns: string[]; rows: DataRow[] } {
  const normalized = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    throw new Error('The CSV input is empty. Provide a header row and at least one data row.');
  }

  const parsedLines: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        parsedLines.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== '')) {
    parsedLines.push(currentRow);
  }

  if (parsedLines.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const seenCols = new Set<string>();
  const columns = parsedLines[0].map((rawHeader, idx) => sanitizeColumnName(rawHeader, idx, seenCols));

  const rows: DataRow[] = [];
  for (let r = 1; r < parsedLines.length; r += 1) {
    const line = parsedLines[r];
    const rowObj: DataRow = {};
    for (let c = 0; c < columns.length; c += 1) {
      rowObj[columns[c]] = coerceCellValue(line[c] ?? '');
    }
    rows.push(rowObj);
  }

  return { columns, rows };
}

export function parseJsonDataset(jsonText: string): { columns: string[]; rows: DataRow[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON format. Upload an array of objects.');
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('JSON dataset must be a non-empty array of row objects.');
  }

  const keySet = new Set<string>();
  const rawKeys: string[] = [];
  for (const item of parsed) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const k of Object.keys(item as Record<string, unknown>)) {
        if (!keySet.has(k)) {
          keySet.add(k);
          rawKeys.push(k);
        }
      }
    }
  }

  if (rawKeys.length === 0) {
    throw new Error('No tabular columns detected in JSON array.');
  }

  const seenCols = new Set<string>();
  const keyMap = new Map<string, string>();
  const columns = rawKeys.map((rawKey, idx) => {
    const clean = sanitizeColumnName(rawKey, idx, seenCols);
    keyMap.set(rawKey, clean);
    return clean;
  });

  const rows: DataRow[] = parsed
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item) => {
      const rowObj: DataRow = {};
      for (const rawKey of rawKeys) {
        const cleanCol = keyMap.get(rawKey)!;
        rowObj[cleanCol] = coerceCellValue(item[rawKey]);
      }
      return rowObj;
    });

  return { columns, rows };
}

export function toCsvString(columns: string[], rows: DataRow[]): string {
  const escapeCell = (val: CellValue): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = columns.map(escapeCell).join(',');
  const dataLines = rows.map((row) => columns.map((col) => escapeCell(row[col] ?? null)).join(','));
  return [headerLine, ...dataLines].join('\n');
}
