import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MODEL_NAME = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Open Settings > Secrets in AI Studio to attach a Gemini API key.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API key was rejected. Verify your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Wait a moment and retry.',
    };
  }
  return { status: 500, message: raw || 'Unexpected error calling Gemini API.' };
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, model: MODEL_NAME });
});

// 1. Natural Language to Verified SQL synthesis
app.post('/api/ai/nl2sql', async (req, res) => {
  try {
    const { question, datasetName, schema, sampleRows } = req.body as {
      question?: string;
      datasetName?: string;
      schema?: Array<{ name: string; type: string; distinctCount: number; sampleValues?: string[] }>;
      sampleRows?: Array<Record<string, unknown>>;
    };

    if (!question || !question.trim()) {
      res.status(400).json({ error: 'Please provide an analytical question.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = [
      `Dataset: ${datasetName ?? 'dataset'}`,
      `Table name (MUST use exactly): dataset`,
      `Columns:\n${JSON.stringify(schema ?? [], null, 2)}`,
      `Sample rows (first 4):\n${JSON.stringify((sampleRows ?? []).slice(0, 4), null, 2)}`,
      `User analytical question: "${question.trim()}"`,
      '',
      'Generate a single valid SQL query supported by this grammar:',
      'SELECT <col | COUNT(*) | COUNT(col) | SUM(col) | AVG(col) | MIN(col) | MAX(col) | ROUND(agg, digits)> [AS alias], ...',
      'FROM dataset',
      '[WHERE <col op literal> [AND|OR ...]]',
      '[GROUP BY col1, ...]',
      '[HAVING <alias_or_col op literal>]',
      '[ORDER BY col [ASC|DESC]]',
      '[LIMIT n]',
      'Rules: Never use CTEs, subqueries, CASE WHEN, JOINs, or window functions. Use only exact column names from the schema.',
    ].join('\n');

    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction:
          'You are a Principal Analytics Engineer. Translate plain-English business questions into clean, minimal, strictly valid SQL for a single table named "dataset". Keep explanations concise (2-3 sentences).',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sql: {
              type: Type.STRING,
              description: 'Single executable SQL SELECT query targeting FROM dataset.',
            },
            explanation: {
              type: Type.STRING,
              description: 'Concise 2-sentence explanation of what the query measures and why.',
            },
            followUpQuestion: {
              type: Type.STRING,
              description: 'One sharp follow-up question an analyst should investigate next.',
            },
          },
          required: ['sql', 'explanation', 'followUpQuestion'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Grounded Executive Investigation & Root-Cause Brief
app.post('/api/ai/investigate', async (req, res) => {
  try {
    const { datasetName, domain, description, profileSummary, topCorrelations, anomalySummary, sampleBreakdown } =
      req.body as Record<string, unknown>;

    const ai = getGeminiClient();
    const prompt = [
      `Dataset: ${String(datasetName ?? 'Uploaded Dataset')} (${String(domain ?? 'General Analytics')})`,
      `Context: ${String(description ?? '')}`,
      '',
      'Computed Statistical Profile (ground truth — cite ONLY these verified figures):',
      JSON.stringify(profileSummary ?? {}, null, 2),
      '',
      'Top Linear Correlations (Pearson r):',
      JSON.stringify(topCorrelations ?? [], null, 2),
      '',
      'Detected Outliers / Anomalies:',
      JSON.stringify(anomalySummary ?? {}, null, 2),
      '',
      'Segment Breakdowns:',
      JSON.stringify(sampleBreakdown ?? [], null, 2),
    ].join('\n');

    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction:
          'You are a Staff Data Analyst writing an executive decision memo. Ground every single claim strictly in the provided computed statistics, correlations, and breakdowns. Never invent metrics not present in the input. Be direct, quantitative, and business-oriented.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: {
              type: Type.STRING,
              description: 'One crisp executive headline summarizing the primary finding.',
            },
            executiveSummary: {
              type: Type.STRING,
              description: '3-4 sentence executive synthesis citing concrete figures from the profile.',
            },
            keyInsights: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  evidence: { type: Type.STRING },
                  businessImpact: { type: Type.STRING },
                  confidence: { type: Type.STRING, enum: ['High', 'Medium', 'Directional'] },
                },
                required: ['title', 'evidence', 'businessImpact', 'confidence'],
              },
            },
            dataQualityNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            recommendations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  action: { type: Type.STRING },
                  targetSegment: { type: Type.STRING },
                  expectedOutcome: { type: Type.STRING },
                  priority: { type: Type.STRING, enum: ['Immediate', 'Near-Term', 'Exploratory'] },
                },
                required: ['action', 'targetSegment', 'expectedOutcome', 'priority'],
              },
            },
          },
          required: ['headline', 'executiveSummary', 'keyInsights', 'dataQualityNotes', 'recommendations'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json({
      ...parsed,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Statistical Test & Regression Peer Review
app.post('/api/ai/explain-test', async (req, res) => {
  try {
    const { testType, datasetName, statsPayload } = req.body as {
      testType?: 'welch' | 'regression';
      datasetName?: string;
      statsPayload?: Record<string, unknown>;
    };

    const ai = getGeminiClient();
    const prompt = [
      `Dataset: ${datasetName ?? 'dataset'}`,
      `Statistical Procedure: ${testType === 'regression' ? 'OLS Simple Linear Regression' : 'Welch Two-Sample t-Test'}`,
      `Computed Output:\n${JSON.stringify(statsPayload ?? {}, null, 2)}`,
      '',
      'Provide a rigorous, plain-English interpretation covering:',
      '1. Practical vs. statistical significance (referencing exact p-value, effect size or R²).',
      '2. Potential confounders, selection bias, or assumptions to check before acting.',
      '3. Recommended follow-up experiment or segmentation check.',
    ].join('\n');

    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction:
          'You are a Senior Decision Scientist reviewing a colleague’s statistical test. Be concise, precise, and never exaggerate causality from observational data.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verdict: { type: Type.STRING, description: '1-sentence executive verdict.' },
            interpretation: { type: Type.STRING, description: '2-3 sentence statistical & business interpretation.' },
            caveats: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            nextStep: { type: Type.STRING, description: 'Concrete next analytical or experimental step.' },
          },
          required: ['verdict', 'interpretation', 'caveats', 'nextStep'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err) {
    const formatted = formatApiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Strata Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
