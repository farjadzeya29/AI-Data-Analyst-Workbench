import { CellValue, ChartRecommendation, DataRow, SqlExecutionResult } from './types';

interface SelectItem {
  raw: string;
  alias: string;
  agg?: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
  col: string; // '*' for COUNT(*)
  roundDigits?: number;
}

interface OrderClause {
  col: string;
  direction: 'ASC' | 'DESC';
}

function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (depth === 0 && input.slice(i, i + delimiter.length).toUpperCase() === delimiter.toUpperCase()) {
        // Ensure word boundary for word delimiters like AND/OR
        if (/^[A-Z]+$/i.test(delimiter)) {
          const prev = i > 0 ? input[i - 1] : ' ';
          const next = input[i + delimiter.length] ?? ' ';
          if (/\s|\)/.test(prev) && /\s|\(/.test(next)) {
            parts.push(current.trim());
            current = '';
            i += delimiter.length - 1;
            continue;
          }
        } else {
          parts.push(current.trim());
          current = '';
          i += delimiter.length - 1;
          continue;
        }
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseLiteral(token: string): CellValue {
  const t = token.trim();
  if (/^'(.*)'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  if (/^"(.*)"$/.test(t)) return t.slice(1, -1);
  if (t.toLowerCase() === 'null') return null;
  if (t.toLowerCase() === 'true') return true;
  if (t.toLowerCase() === 'false') return false;
  const num = Number(t);
  if (!Number.isNaN(num) && t !== '') return num;
  return t;
}

function compareValues(left: CellValue, op: string, right: CellValue): boolean {
  if (op === 'IS') return left === right;
  if (op === 'IS NOT') return left !== right;
  if (left === null || right === null) {
    if (op === '!=' || op === '<>') return left !== right;
    return false;
  }

  const lNum = typeof left === 'number' ? left : Number(left);
  const rNum = typeof right === 'number' ? right : Number(right);
  const bothNumeric =
    typeof left === 'number' ||
    typeof right === 'number' ||
    (!Number.isNaN(lNum) && !Number.isNaN(rNum) && String(left).trim() !== '' && String(right).trim() !== '');

  if (op === 'LIKE') {
    const pattern = String(right)
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/%/g, '.*')
      .replace(/_/g, '.');
    return new RegExp(`^${pattern}$`, 'i').test(String(left));
  }

  if (bothNumeric && !Number.isNaN(lNum) && !Number.isNaN(rNum)) {
    switch (op) {
      case '=':
        return lNum === rNum;
      case '!=':
      case '<>':
        return lNum !== rNum;
      case '>':
        return lNum > rNum;
      case '>=':
        return lNum >= rNum;
      case '<':
        return lNum < rNum;
      case '<=':
        return lNum <= rNum;
      default:
        return false;
    }
  }

  const lStr = String(left).toLowerCase();
  const rStr = String(right).toLowerCase();
  switch (op) {
    case '=':
      return lStr === rStr;
    case '!=':
    case '<>':
      return lStr !== rStr;
    case '>':
      return lStr > rStr;
    case '>=':
      return lStr >= rStr;
    case '<':
      return lStr < rStr;
    case '<=':
      return lStr <= rStr;
    default:
      return false;
  }
}

function evaluateCondition(expr: string, row: DataRow): boolean {
  let trimmed = expr.trim();
  while (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    // Only strip outer parens if they match each other
    let depth = 0;
    let matchesOuter = true;
    for (let i = 0; i < trimmed.length - 1; i += 1) {
      if (trimmed[i] === '(') depth += 1;
      else if (trimmed[i] === ')') depth -= 1;
      if (depth === 0) {
        matchesOuter = false;
        break;
      }
    }
    if (matchesOuter) {
      trimmed = trimmed.slice(1, -1).trim();
    } else {
      break;
    }
  }

  const orParts = splitTopLevel(trimmed, 'OR');
  if (orParts.length > 1) {
    return orParts.some((part) => evaluateCondition(part, row));
  }

  const andParts = splitTopLevel(trimmed, 'AND');
  if (andParts.length > 1) {
    return andParts.every((part) => evaluateCondition(part, row));
  }

  // Handle IN (...)
  const inMatch = trimmed.match(/^([a-zA-Z0-9_]+)\s+(NOT\s+)?IN\s*\((.+)\)$/i);
  if (inMatch) {
    const colVal = row[inMatch[1]];
    const negated = Boolean(inMatch[2]);
    const list = splitTopLevel(inMatch[3], ',').map(parseLiteral);
    const found = list.some((item) => compareValues(colVal ?? null, '=', item));
    return negated ? !found : found;
  }

  // Handle IS NULL / IS NOT NULL
  const isNullMatch = trimmed.match(/^([a-zA-Z0-9_]+)\s+IS\s+(NOT\s+)?NULL$/i);
  if (isNullMatch) {
    const val = row[isNullMatch[1]] ?? null;
    return isNullMatch[2] ? val !== null : val === null;
  }

  // Handle standard binary operators
  const binMatch = trimmed.match(/^([a-zA-Z0-9_]+)\s*(>=|<=|!=|<>|=|>|<|LIKE)\s*(.+)$/i);
  if (!binMatch) {
    throw new Error(`Unsupported WHERE/HAVING expression: "${trimmed}"`);
  }

  const colName = binMatch[1];
  const op = binMatch[2].toUpperCase();
  const rhsRaw = binMatch[3].trim();
  const leftVal = row[colName] ?? null;
  const rightVal = parseLiteral(rhsRaw);

  return compareValues(leftVal, op, rightVal);
}

function parseSelectItem(rawItem: string): SelectItem {
  let working = rawItem.trim();
  let alias = '';

  const asMatch = working.match(/^(.+?)\s+AS\s+([a-zA-Z0-9_]+)$/i);
  if (asMatch) {
    working = asMatch[1].trim();
    alias = asMatch[2].trim();
  }

  let roundDigits: number | undefined;
  const roundMatch = working.match(/^ROUND\s*\((.+),\s*(\d+)\)$/i);
  if (roundMatch) {
    working = roundMatch[1].trim();
    roundDigits = Number(roundMatch[2]);
  }

  const aggMatch = working.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|[a-zA-Z0-9_]+)\s*\)$/i);
  if (aggMatch) {
    const agg = aggMatch[1].toUpperCase() as NonNullable<SelectItem['agg']>;
    const col = aggMatch[2];
    const defaultAlias =
      col === '*' ? `${agg.toLowerCase()}_all` : `${agg.toLowerCase()}_${col}`;
    return {
      raw: rawItem,
      alias: alias || defaultAlias,
      agg,
      col,
      roundDigits,
    };
  }

  return {
    raw: rawItem,
    alias: alias || working,
    col: working,
    roundDigits,
  };
}

function computeAggregate(agg: NonNullable<SelectItem['agg']>, col: string, groupRows: DataRow[]): CellValue {
  if (agg === 'COUNT') {
    if (col === '*') return groupRows.length;
    return groupRows.filter((r) => r[col] !== null && r[col] !== undefined).length;
  }

  const nums = groupRows
    .map((r) => r[col])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  if (nums.length === 0) return null;

  switch (agg) {
    case 'SUM':
      return nums.reduce((acc, v) => acc + v, 0);
    case 'AVG':
      return nums.reduce((acc, v) => acc + v, 0) / nums.length;
    case 'MIN':
      return Math.min(...nums);
    case 'MAX':
      return Math.max(...nums);
  }
}

function inferChartRecommendation(columns: string[], rows: DataRow[]): {
  chartType: ChartRecommendation;
  xKey?: string;
  yKeys?: string[];
} {
  if (rows.length === 0 || columns.length < 2) {
    return { chartType: 'table' };
  }

  const numericCols: string[] = [];
  const nonNumericCols: string[] = [];

  for (const col of columns) {
    const sample = rows.slice(0, 20).map((r) => r[col]).filter((v) => v !== null && v !== undefined);
    const isNum = sample.length > 0 && sample.every((v) => typeof v === 'number');
    if (isNum) numericCols.push(col);
    else nonNumericCols.push(col);
  }

  if (nonNumericCols.length >= 1 && numericCols.length >= 1 && rows.length <= 24) {
    const xKey = nonNumericCols[0];
    const looksTemporal = /date|month|quarter|year|week|day|time/i.test(xKey);
    return {
      chartType: looksTemporal ? 'line' : 'bar',
      xKey,
      yKeys: numericCols.slice(0, 2),
    };
  }

  if (nonNumericCols.length === 0 && numericCols.length >= 2 && rows.length >= 4) {
    return {
      chartType: 'scatter',
      xKey: numericCols[0],
      yKeys: [numericCols[1]],
    };
  }

  return { chartType: 'table' };
}

export function executeSqlQuery(
  rawSql: string,
  allColumns: string[],
  datasetRows: DataRow[]
): SqlExecutionResult {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    const cleaned = rawSql
      .replace(/--[^\n]*/g, ' ')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/;\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) {
      throw new Error('Enter a SQL SELECT query to execute.');
    }

    const match = cleaned.match(
      /^SELECT\s+(.+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+(.+?))?(?:\s+HAVING\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/i
    );

    if (!match) {
      throw new Error(
        'Query must follow standard SQL format: SELECT ... FROM dataset [WHERE ...] [GROUP BY ...] [HAVING ...] [ORDER BY ...] [LIMIT n]'
      );
    }

    const [, selectClause, , whereClause, groupByClause, havingClause, orderByClause, limitClause] = match;

    // 1. Filter WHERE
    let workingRows = datasetRows;
    if (whereClause) {
      workingRows = datasetRows.filter((row) => evaluateCondition(whereClause, row));
    }

    // 2. Parse SELECT items
    const rawSelectTokens = splitTopLevel(selectClause, ',');
    const selectItems: SelectItem[] = [];
    for (const token of rawSelectTokens) {
      if (token.trim() === '*') {
        for (const col of allColumns) {
          selectItems.push({ raw: col, alias: col, col });
        }
      } else {
        selectItems.push(parseSelectItem(token));
      }
    }

    // Validate referenced columns exist
    const validCols = new Set(allColumns);
    for (const item of selectItems) {
      if (item.col !== '*' && !validCols.has(item.col)) {
        throw new Error(`Column "${item.col}" does not exist in dataset. Available: ${allColumns.join(', ')}`);
      }
    }

    const hasAggregation = selectItems.some((item) => Boolean(item.agg));
    const groupByCols = groupByClause
      ? splitTopLevel(groupByClause, ',').map((c) => c.trim())
      : [];

    for (const gCol of groupByCols) {
      if (!validCols.has(gCol)) {
        throw new Error(`GROUP BY column "${gCol}" does not exist in dataset.`);
      }
    }

    let resultRows: DataRow[] = [];

    // 3. Group & Aggregate OR Project
    if (groupByCols.length > 0 || hasAggregation) {
      const groups = new Map<string, DataRow[]>();
      if (groupByCols.length === 0) {
        groups.set('__all__', workingRows);
      } else {
        for (const row of workingRows) {
          const key = groupByCols.map((c) => String(row[c] ?? 'NULL')).join('\u241F');
          const list = groups.get(key);
          if (list) list.push(row);
          else groups.set(key, [row]);
        }
      }

      for (const groupRows of groups.values()) {
        if (groupRows.length === 0 && groupByCols.length > 0) continue;
        const outRow: DataRow = {};
        const sampleRow = groupRows[0] ?? {};
        for (const item of selectItems) {
          let val: CellValue;
          if (item.agg) {
            val = computeAggregate(item.agg, item.col, groupRows);
          } else {
            val = sampleRow[item.col] ?? null;
          }
          if (typeof val === 'number' && item.roundDigits !== undefined) {
            const factor = Math.pow(10, item.roundDigits);
            val = Math.round(val * factor) / factor;
          } else if (typeof val === 'number' && !Number.isInteger(val)) {
            val = Math.round(val * 100) / 100;
          }
          outRow[item.alias] = val;
        }
        resultRows.push(outRow);
      }
    } else {
      resultRows = workingRows.map((row) => {
        const outRow: DataRow = {};
        for (const item of selectItems) {
          let val = row[item.col] ?? null;
          if (typeof val === 'number' && item.roundDigits !== undefined) {
            const factor = Math.pow(10, item.roundDigits);
            val = Math.round(val * factor) / factor;
          }
          outRow[item.alias] = val;
        }
        return outRow;
      });
    }

    // 4. Filter HAVING
    if (havingClause) {
      resultRows = resultRows.filter((row) => evaluateCondition(havingClause, row));
    }

    // 5. Sort ORDER BY
    if (orderByClause) {
      const orderSpecs: OrderClause[] = splitTopLevel(orderByClause, ',').map((part) => {
        const m = part.trim().match(/^([a-zA-Z0-9_]+)(?:\s+(ASC|DESC))?$/i);
        if (!m) throw new Error(`Invalid ORDER BY clause: "${part}"`);
        return {
          col: m[1],
          direction: (m[2]?.toUpperCase() as 'ASC' | 'DESC') ?? 'ASC',
        };
      });

      resultRows.sort((a, b) => {
        for (const spec of orderSpecs) {
          const av = a[spec.col] ?? null;
          const bv = b[spec.col] ?? null;
          if (av === bv) continue;
          if (av === null) return 1;
          if (bv === null) return -1;
          let cmp = 0;
          if (typeof av === 'number' && typeof bv === 'number') {
            cmp = av - bv;
          } else {
            cmp = String(av).localeCompare(String(bv));
          }
          if (cmp !== 0) return spec.direction === 'DESC' ? -cmp : cmp;
        }
        return 0;
      });
    }

    // 6. LIMIT
    if (limitClause) {
      const limitNum = Number(limitClause);
      if (Number.isFinite(limitNum) && limitNum >= 0) {
        resultRows = resultRows.slice(0, limitNum);
      }
    }

    const outCols = selectItems.map((i) => i.alias);
    const chartMeta = inferChartRecommendation(outCols, resultRows);
    const end = typeof performance !== 'undefined' ? performance.now() : Date.now();

    return {
      columns: outCols,
      rows: resultRows,
      rowCount: resultRows.length,
      executionMs: Math.max(0.1, Math.round((end - start) * 10) / 10),
      ...chartMeta,
    };
  } catch (err) {
    const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      executionMs: Math.max(0.1, Math.round((end - start) * 10) / 10),
      chartType: 'table',
      error: err instanceof Error ? err.message : 'Failed to execute SQL query.',
    };
  }
}
