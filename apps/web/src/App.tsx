import { NavLink, Route, Routes } from 'react-router-dom';
import { Login } from './screens/Login.js';
import { Orgs } from './screens/Orgs.js';
import { Dashboard } from './screens/Dashboard.js';
import { Imports } from './screens/Imports.js';
import { Workbench } from './screens/Workbench.js';
import { Exceptions } from './screens/Exceptions.js';
import { Exports } from './screens/Exports.js';
import { Audit } from './screens/Audit.js';
import { useSession } from './store.js';

export function App(): JSX.Element {
  const session = useSession();

  if (session.loading) return <main className="center">Loading…</main>;
  if (!session.user) return <Login />;
  if (!session.activeOrg) return <Orgs />;

  return (
    <div className="app">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <header className="topbar">
        <div className="brand">RemitMatch</div>
        <nav aria-label="Primary" className="tabs">
          <NavLink to="/">Dashboard</NavLink>
          <NavLink to="/imports">Imports</NavLink>
          <NavLink to="/workbench">Workbench</NavLink>
          <NavLink to="/exceptions">Exceptions</NavLink>
          <NavLink to="/exports">Exports</NavLink>
          <NavLink to="/audit">Audit</NavLink>
        </nav>
        <div className="org-switch">
          <label htmlFor="org-select" className="sr-only">
            Active organization
          </label>
          <select
            id="org-select"
            value={session.activeOrg.orgId}
            onChange={(e) => session.selectOrg(e.target.value)}
          >
            {session.memberships.map((m) => (
              <option key={m.orgId} value={m.orgId}>
                {m.orgName} ({m.role})
              </option>
            ))}
          </select>
          <span className="user">{session.user.name}</span>
          <button type="button" onClick={() => void session.logout()}>
            Log out
          </button>
        </div>
      </header>
      <main id="main" className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/imports" element={<Imports />} />
          <Route path="/workbench" element={<Workbench />} />
          <Route path="/exceptions" element={<Exceptions />} />
          <Route path="/exports" element={<Exports />} />
          <Route path="/audit" element={<Audit />} />
        </Routes>
      </main>
    </div>
  );
}
