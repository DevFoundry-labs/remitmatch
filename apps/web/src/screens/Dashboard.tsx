import { api } from '../api.js';
import { useAsync } from '../hooks/useAsync.js';

interface Report {
  paymentCount: number;
  paymentsByStatus: Record<string, number>;
  revisionsByConfidence: Record<string, number>;
  straightThroughSuggestionRate: number;
  exceptionsByCode: Array<{ code: string; status: string; count: number }>;
  exportBatches: number;
  jobsByStatus: Record<string, number>;
  note: string;
}

export function Dashboard(): JSX.Element {
  const { data, error, loading } = useAsync(() => api.get<Report>('/reports/summary'), []);

  if (loading) return <p>Loading metrics…</p>;
  if (error) return <p role="alert" className="field-error">{error}</p>;
  if (!data) return <p>No data.</p>;

  return (
    <section aria-labelledby="dash-title">
      <h1 id="dash-title">Dashboard</h1>
      <div className="cards">
        <Stat label="Payments" value={data.paymentCount} />
        <Stat label="Approved" value={data.paymentsByStatus.approved ?? 0} />
        <Stat label="Exported" value={data.paymentsByStatus.exported ?? 0} />
        <Stat label="In exception" value={data.paymentsByStatus.exception ?? 0} />
        <Stat label="High-confidence rate" value={`${Math.round(data.straightThroughSuggestionRate * 100)}%`} />
        <Stat label="Export batches" value={data.exportBatches} />
      </div>

      <h2>Payments by status</h2>
      <KeyVals data={data.paymentsByStatus} />

      <h2>Suggestion confidence</h2>
      <KeyVals data={data.revisionsByConfidence} />

      <h2>Open exceptions by type</h2>
      {data.exceptionsByCode.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Status</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            {data.exceptionsByCode.map((e, i) => (
              <tr key={i}>
                <td>{e.code}</td>
                <td>{e.status}</td>
                <td>{e.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">{data.note}</p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number }): JSX.Element {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function KeyVals({ data }: { data: Record<string, number> }): JSX.Element {
  const entries = Object.entries(data);
  if (entries.length === 0) return <p className="muted">None.</p>;
  return (
    <ul className="keyvals">
      {entries.map(([k, v]) => (
        <li key={k}>
          <span>{k}</span>
          <strong>{v}</strong>
        </li>
      ))}
    </ul>
  );
}
