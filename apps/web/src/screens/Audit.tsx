import { useState } from 'react';
import { api } from '../api.js';
import { useAsync } from '../hooks/useAsync.js';

interface Event {
  seq: number;
  action: string;
  entityType: string;
  entityId: string | null;
  actorId: string | null;
  createdAt: string;
}

export function Audit(): JSX.Element {
  const list = useAsync(() => api.get<Event[]>('/audit'), []);
  const [verify, setVerify] = useState<string | null>(null);

  const runVerify = async (): Promise<void> => {
    const res = await api.get<{ intact: boolean; brokenAtSeq: number | null }>('/audit/verify');
    setVerify(res.intact ? 'Audit chain is intact (tamper-evident).' : `Audit chain broken at seq ${res.brokenAtSeq}.`);
  };

  return (
    <section aria-labelledby="aud-title">
      <h1 id="aud-title">Audit &amp; provenance</h1>
      <div className="row">
        <button type="button" onClick={() => void runVerify()}>
          Verify audit chain
        </button>
        {verify && <span role="status" className="ok-msg">{verify}</span>}
      </div>
      {list.loading && <p>Loading…</p>}
      <table>
        <caption className="sr-only">Audit events</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Action</th>
            <th scope="col">Entity</th>
            <th scope="col">When</th>
          </tr>
        </thead>
        <tbody>
          {(list.data ?? []).map((e) => (
            <tr key={e.seq}>
              <td>{e.seq}</td>
              <td>{e.action}</td>
              <td>{e.entityType}</td>
              <td>{new Date(e.createdAt).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
