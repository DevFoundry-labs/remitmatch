import { useState } from 'react';
import { api, ApiError } from '../api.js';
import { useSession } from '../store.js';

export function Orgs(): JSX.Element {
  const session = useSession();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const org = await api.post<{ id: string }>('/orgs', { name });
      await session.refresh();
      session.selectOrg(org.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create organization');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="center" id="main">
      <div className="card">
        <h1>Choose an organization</h1>
        {session.memberships.length > 0 && (
          <ul className="org-list">
            {session.memberships.map((m) => (
              <li key={m.orgId}>
                <button type="button" onClick={() => session.selectOrg(m.orgId)}>
                  {m.orgName} <span className="muted">({m.role})</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={create} className="inline-form">
          <label>
            New organization name
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy}>
            Create organization
          </button>
        </form>
        <button type="button" className="linklike" onClick={() => void session.logout()}>
          Log out
        </button>
      </div>
    </main>
  );
}
