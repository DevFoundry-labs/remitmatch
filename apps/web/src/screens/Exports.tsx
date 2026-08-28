import { useState } from 'react';
import { api, ApiError } from '../api.js';
import { useAsync } from '../hooks/useAsync.js';
import { useSession } from '../store.js';

interface Batch {
  id: string;
  name: string;
  format: string;
  itemCount: number;
  digest: string;
  createdAt: string;
}

export function Exports(): JSX.Element {
  const session = useSession();
  const list = useAsync(() => api.get<Batch[]>('/exports'), []);
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const canExport = session.activeOrg?.role === 'accountant';

  const create = async (): Promise<void> => {
    setErr(null);
    setMsg(null);
    try {
      const res = await api.post<{ itemCount: number; idempotentReplay: boolean }>('/exports', { format });
      setMsg(`Export created with ${res.itemCount} allocations.`);
      list.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Export failed');
    }
  };

  const download = async (id: string, fmt: string): Promise<void> => {
    setErr(null);
    try {
      const { content, digestVerified } = await api.download(`/exports/${id}/download`);
      const blob = new Blob([content], { type: fmt === 'json' ? 'application/json' : 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${id}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
      if (digestVerified === 'false') setErr('Warning: export digest did not verify.');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Download failed');
    }
  };

  return (
    <section aria-labelledby="exp-title">
      <h1 id="exp-title">Exports</h1>
      {canExport && (
        <div className="row">
          <label>
            Format
            <select value={format} onChange={(e) => setFormat(e.target.value as 'csv' | 'json')}>
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
          </label>
          <button type="button" onClick={() => void create()}>
            Export approved allocations
          </button>
        </div>
      )}
      {err && <p role="alert" className="field-error">{err}</p>}
      {msg && <p role="status" className="ok-msg">{msg}</p>}

      <table>
        <caption className="sr-only">Export history</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Format</th>
            <th scope="col">Items</th>
            <th scope="col">Digest</th>
            <th scope="col">Download</th>
          </tr>
        </thead>
        <tbody>
          {(list.data ?? []).map((b) => (
            <tr key={b.id}>
              <td>{b.name}</td>
              <td>{b.format}</td>
              <td>{b.itemCount}</td>
              <td><code>{b.digest.slice(0, 12)}…</code></td>
              <td>
                <button type="button" className="linklike" onClick={() => void download(b.id, b.format)}>
                  Download
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
