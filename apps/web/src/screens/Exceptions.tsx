import { useState } from 'react';
import { api, ApiError } from '../api.js';
import { useAsync } from '../hooks/useAsync.js';
import { useSession } from '../store.js';

interface Exc {
  id: string;
  code: string;
  severity: string;
  reason: string;
  status: string;
  ownerId: string | null;
  notes: Array<{ body: string; createdAt: string }>;
}

export function Exceptions(): JSX.Element {
  const session = useSession();
  const [statusFilter, setStatusFilter] = useState('open');
  const q = `?${new URLSearchParams(statusFilter ? { status: statusFilter } : {})}`;
  const list = useAsync(() => api.get<Exc[]>(`/exceptions${q}`), [q]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canResolve = session.activeOrg?.role === 'accountant';
  const canManage = ['accountant', 'reviewer'].includes(session.activeOrg?.role ?? '');

  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    setErr(null);
    setBusy('x');
    try {
      await fn();
      list.reload();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="exc-title">
      <h1 id="exc-title">Exception queue</h1>
      <label>
        Status
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All</option>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>
        </select>
      </label>
      {err && <p role="alert" className="field-error">{err}</p>}
      {list.loading && <p>Loading…</p>}
      {list.data && list.data.length === 0 && <p className="muted">No exceptions.</p>}
      <ul className="exception-list">
        {(list.data ?? []).map((e) => (
          <li key={e.id} className="card">
            <div className="row between">
              <span>
                <span className={`badge ${e.severity}`}>{e.severity}</span> <strong>{e.code}</strong>{' '}
                <span className={`badge ${e.status}`}>{e.status}</span>
              </span>
            </div>
            <p>{e.reason}</p>
            {e.notes.length > 0 && (
              <ul className="notes">
                {e.notes.map((n, i) => (
                  <li key={i}>{n.body}</li>
                ))}
              </ul>
            )}
            <div className="row">
              {canManage && (
                <>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void act(() => api.post(`/exceptions/${e.id}/assign`, { ownerId: session.user!.userId }))}
                  >
                    Assign to me
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      const body = prompt('Note:');
                      if (body) void act(() => api.post(`/exceptions/${e.id}/notes`, { body }));
                    }}
                  >
                    Add note
                  </button>
                </>
              )}
              {canResolve && e.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void act(() => api.post(`/exceptions/${e.id}/resolve`, { status: 'resolved' }))}
                >
                  Resolve
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
