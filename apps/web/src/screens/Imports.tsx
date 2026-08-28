import { useState } from 'react';
import { api, ApiError } from '../api.js';

type Kind = 'customers' | 'invoices' | 'payments' | 'remittance';
interface Summary {
  accepted: number;
  rejected: number;
  idempotentReplay?: boolean;
  matchingQueued?: number;
  rows: Array<{ rowNumber: number; ok: boolean; message?: string }>;
}

const TEMPLATES: Record<Kind, string> = {
  customers: 'name,aliases\nAcme,Acme Inc;Acme Corporation',
  invoices: 'external_id,reference,currency,amount,outstanding,customer_name,due_date\nINV-1001,INV-1001,USD,500.00,500.00,Acme,2024-03-01',
  payments: 'external_id,payer_name,currency,amount,value_date,bank_reference\nPAY-1,Acme Inc,USD,500.00,2024-03-02,WIRE-1',
  remittance: 'payment_external_id,reference,amount\nPAY-1,INV-1001,500.00',
};

export function Imports(): JSX.Element {
  const [kind, setKind] = useState<Kind>('customers');
  const [content, setContent] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const run = async (mode: 'preview' | 'commit'): Promise<void> => {
    setError(null);
    setStatus(null);
    try {
      const path = mode === 'preview' ? '/imports/preview' : '/imports';
      const res = await api.post<Summary>(path, { kind, filename: `${kind}.csv`, content });
      setSummary(res);
      setPreview(mode === 'preview');
      if (mode === 'commit') {
        setStatus(
          res.idempotentReplay
            ? 'This file was already imported (no duplicates created).'
            : `Imported ${res.accepted} rows. ${res.matchingQueued ?? 0} payments queued for matching.`,
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import failed');
    }
  };

  const runMatching = async (): Promise<void> => {
    setStatus(null);
    setError(null);
    try {
      const res = await api.post<{ processed: number }>('/matching/run');
      setStatus(`Matching complete: processed ${res.processed} payments.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Matching failed');
    }
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    void file.text().then(setContent);
  };

  return (
    <section aria-labelledby="imp-title">
      <h1 id="imp-title">Import center</h1>
      <div className="row">
        <label>
          Data type
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="customers">Customers</option>
            <option value="invoices">Invoices</option>
            <option value="payments">Payments</option>
            <option value="remittance">Remittance advice</option>
          </select>
        </label>
        <button type="button" className="linklike" onClick={() => setContent(TEMPLATES[kind])}>
          Load {kind} template
        </button>
      </div>
      <label>
        Upload a CSV file
        <input type="file" accept=".csv,text/csv" onChange={onFile} />
      </label>
      <label>
        …or paste CSV content
        <textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
      </label>
      <div className="row">
        <button type="button" onClick={() => void run('preview')} disabled={!content.trim()}>
          Preview
        </button>
        <button type="button" onClick={() => void run('commit')} disabled={!content.trim()}>
          Import
        </button>
        <button type="button" onClick={() => void runMatching()}>
          Run matching
        </button>
      </div>

      {error && <p role="alert" className="field-error">{error}</p>}
      {status && <p role="status" className="ok-msg">{status}</p>}

      {summary && (
        <div aria-live="polite">
          <h2>{preview ? 'Preview' : 'Result'}</h2>
          <p>
            {summary.accepted} accepted, {summary.rejected} rejected.
          </p>
          {summary.rows.some((r) => !r.ok) && (
            <table>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Problem</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows
                  .filter((r) => !r.ok)
                  .map((r) => (
                    <tr key={r.rowNumber}>
                      <td>{r.rowNumber}</td>
                      <td>{r.message}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
