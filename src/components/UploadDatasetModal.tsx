import { useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { parseCsvText, parseJsonDataset } from '../analytics/csvParser';
import { DatasetRecord } from '../analytics/types';

interface UploadDatasetModalProps {
  open: boolean;
  onClose: () => void;
  onDatasetLoaded: (dataset: DatasetRecord) => void;
}

const SAMPLE_PASTE = `customer_id,segment,monthly_spend,tenure_months,support_cases,churned
C-01,Enterprise,4200,24,1,No
C-02,Enterprise,3900,19,2,No
C-03,Mid-Market,1450,8,7,Yes
C-04,Mid-Market,1620,15,2,No
C-05,SMB,410,4,6,Yes
C-06,SMB,380,12,1,No`;

export function UploadDatasetModal({ open, onClose, onDatasetLoaded }: UploadDatasetModalProps) {
  const [nameInput, setNameInput] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const finalizeDataset = (rawName: string, fileName: string, columns: string[], rows: DatasetRecord['rows']) => {
    const cleanName = rawName.trim() || fileName.replace(/\.(csv|json)$/i, '') || 'Uploaded Dataset';
    const firstCol = columns[0];
    const dataset: DatasetRecord = {
      id: `custom-${Date.now()}`,
      name: cleanName,
      fileName,
      domain: 'Custom Dataset',
      description: `User-uploaded dataset (${rows.length.toLocaleString()} records across ${columns.length} columns).`,
      columns,
      rows,
      starterQueries: [
        {
          id: 'custom-preview',
          title: 'Preview first 25 records',
          question: 'Inspect the first 25 rows of the uploaded dataset.',
          sql: `SELECT *\nFROM dataset\nLIMIT 25`,
        },
        ...(firstCol
          ? [
              {
                id: 'custom-group',
                title: `Row count by ${firstCol}`,
                question: `Count records grouped by ${firstCol}.`,
                sql: `SELECT ${firstCol}, COUNT(*) AS record_count\nFROM dataset\nGROUP BY ${firstCol}\nORDER BY record_count DESC\nLIMIT 15`,
              },
            ]
          : []),
      ],
    };
    onDatasetLoaded(dataset);
    setNameInput('');
    setPastedText('');
    setError(null);
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const content = await file.text();
      const parsed = file.name.toLowerCase().endsWith('.json')
        ? parseJsonDataset(content)
        : parseCsvText(content);
      finalizeDataset(nameInput, file.name, parsed.columns, parsed.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse uploaded file.');
    }
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!pastedText.trim()) {
      setError('Paste CSV or JSON content, or select a local file to import.');
      return;
    }
    try {
      const trimmed = pastedText.trim();
      const isJson = trimmed.startsWith('[') || trimmed.startsWith('{');
      const parsed = isJson ? parseJsonDataset(trimmed) : parseCsvText(trimmed);
      finalizeDataset(nameInput || 'Pasted Dataset', isJson ? 'pasted_data.json' : 'pasted_data.csv', parsed.columns, parsed.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse pasted data.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
    >
      <div className="w-full max-w-xl rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="upload-modal-title" className="text-base font-semibold text-slate-900">
            Import CSV or JSON Dataset
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handlePasteSubmit} className="space-y-5 p-6">
          <div>
            <label htmlFor="dataset-title-input" className="block text-xs font-medium text-slate-700">
              Dataset Name (optional)
            </label>
            <input
              id="dataset-title-input"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Q4 Customer Retention Audit"
              className="mt-1.5 h-10 w-full rounded-md border border-slate-300 px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
            <Upload className="mx-auto h-5 w-5 text-slate-500" aria-hidden="true" />
            <p className="mt-2 text-xs text-slate-600">
              Upload a local <span className="font-mono">.csv</span> or{' '}
              <span className="font-mono">.json</span> file (processed 100% in your browser).
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleFileChange}
              aria-label="Choose CSV or JSON file"
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors"
            >
              Choose File
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="paste-csv-area" className="text-xs font-medium text-slate-700">
                Or paste CSV / JSON rows directly
              </label>
              <button
                type="button"
                onClick={() => {
                  setPastedText(SAMPLE_PASTE);
                  setNameInput('Custom SaaS Cohort');
                  setError(null);
                }}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Insert sample CSV
              </button>
            </div>
            <textarea
              id="paste-csv-area"
              rows={5}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="col_a,col_b,metric&#10;North,120,45.2"
              className="mt-1.5 block w-full rounded-md border border-slate-300 p-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              Load Pasted Data
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
