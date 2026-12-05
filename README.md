[README_Strata-Studio.md](https://github.com/user-attachments/files/35908907/README_Strata-Studio.md)
# Strata Studio — AI Analytics Workbench

A full-stack analytics workbench that computes statistics **deterministically first** and only then asks a generative model to explain them. Descriptive stats, SQL aggregations, hypothesis tests, regressions and outlier fences are all calculated in TypeScript; the LLM never sees raw files and is instructed to cite only the verified figures it is given.

**Stack:** React 19 · TypeScript · Vite · Tailwind CSS 4 · Recharts · Express · Google Gemini (`@google/genai`)

---

## What it does

| View | Purpose |
| :--- | :--- |
| **Overview & Profile** | Row/column counts, completeness, duplicate rows, per-column type, missing values, distinct counts, mean / median / std dev, quartiles, IQR-based outlier counts and Pearson correlations. |
| **AI SQL Studio** | Ask a question in plain English; Gemini drafts a SQL query against the active table, and the app runs it locally and charts the result. You can also write SQL by hand. Recent queries are kept in a history panel. |
| **Hypothesis & Stats Lab** | Welch two-sample t-test and simple OLS regression, with an optional AI "peer review" of the result. |
| **Anomaly Inspector** | Flags outliers in any numeric column using either Z-score or Tukey IQR fences, with an adjustable threshold. |
| **Executive Brief** | Generates a structured brief (headline, key insights with confidence level, data-quality notes, prioritised recommendations) grounded in the computed profile, correlations and anomalies. |

Datasets can be loaded from the built-in samples or uploaded as **CSV / JSON**. Any session can be exported as a Markdown case study.

## Statistical methods (implemented from scratch in `src/analytics/statsLab.ts`)

- **Welch's t-test** — Welch–Satterthwaite degrees of freedom, two-tailed p-value via the regularized incomplete beta function, 95% confidence interval for the mean difference, relative lift, **Cohen's d** with an effect-size label.
- **OLS regression** — slope, intercept and R².
- **Anomaly detection** — Z-score and Tukey IQR fence methods.
- **Profiling** — quantiles, missingness, duplicate detection, Pearson correlation.

## How the AI is kept honest

1. All numbers are computed in the browser/server code, not by the model.
2. The model receives the computed profile, correlations and anomaly summary as JSON and is told to cite only those figures.
3. Responses use a **JSON response schema**, so the UI renders structured fields rather than free text.
4. Generated SQL is executed by the local SQL engine; a bad column or unsupported syntax returns a readable error instead of crashing.

## SQL engine

A purpose-built in-browser interpreter that runs against a single table called `dataset`. It supports:

`SELECT` with `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`, `ROUND` and aliases · `WHERE` (with `AND` / `OR`, `LIKE`, `IS NULL`) · `GROUP BY` · `HAVING` · `ORDER BY` · `LIMIT`

It is read-only (SELECT only) and does **not** support JOINs, CTEs, subqueries, `CASE WHEN` or window functions. It is not a full database engine.

## API (Express)

| Route | Description |
| :--- | :--- |
| `GET /api/health` | Health check |
| `POST /api/ai/nl2sql` | Natural-language question → SQL + explanation + follow-up question |
| `POST /api/ai/investigate` | Computed profile → executive brief |
| `POST /api/ai/explain-test` | Welch / regression output → plain-English review with caveats |

## Sample datasets

Three **synthetic** datasets are bundled for demonstration: a B2B SaaS revenue & churn cohort, an e-commerce A/B pricing experiment, and a supply-chain lead-time & quality set. They are generated in code (`src/analytics/sampleDatasets.ts`) and are not real business data.

## Getting started

```bash
npm install
cp .env.example .env      # then set GEMINI_API_KEY
npm run dev               # http://localhost:3000
```

Without a `GEMINI_API_KEY`, everything except the AI features (NL-to-SQL, brief, test review) still works.

Type-check and build:

```bash
npm run lint
npm run build
```

## Tests

Unit tests cover the CSV/JSON parsers, profiler, SQL engine, Welch t-test, OLS regression and anomaly detection (7 tests, Node's built-in test runner):

```bash
npx tsx --test src/analytics/analytics.test.ts
```

## Project structure

```
server.ts                      Express server + Gemini endpoints
src/
  App.tsx                      Workspace shell and navigation
  analytics/
    csvParser.ts               CSV / JSON ingestion and cleaning
    profiler.ts                Column profiling, quantiles, correlations
    sqlEngine.ts               In-browser SQL interpreter
    statsLab.ts                Welch t-test, OLS, anomaly detection
    reportExporter.ts          Markdown case-study export
    sampleDatasets.ts          Synthetic demo datasets
    analytics.test.ts          Unit tests
  components/                  One view per workspace tab
  services/aiClient.ts         Typed client for the AI endpoints
```

## Limitations

- The SQL engine covers a deliberately small grammar (see above).
- Statistical output is only as good as the data provided; the AI review is a sanity check, not a substitute for domain judgement.
- Bundled datasets are synthetic.
