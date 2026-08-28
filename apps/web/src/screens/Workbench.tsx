import { useState } from 'react';
import { api, ApiError } from '../api.js';
import { AllocationEditor, type AvailableInvoice } from '../components/AllocationEditor.js';
import { useAsync } from '../hooks/useAsync.js';
import { formatMinor } from '../lib/money.js';
import type { EditableLine } from '../lib/allocation.js';

interface PaymentRow {
  id: string;
  payerName: string;
  currency: string;
  amountMinor: string;
  status: string;
  confidence: string | null;
  externalId: string | null;
}

interface Detail {
  payment: { id: string; payerName: string; currency: string; amountMinor: string; status: string; bankReference: string | null };
  remittanceLines: Array<{ reference: string | null; amountMinor: string | null; note: string | null }>;
  currentRevision: null | {
    id: string;
    revisionNumber: number;
    digest: string;
    confidence: string;
    residualMinor: string;
    residualType: string;
    approved: boolean;
    evidence: Array<{ rule: string; detail: string }>;
    lines: Array<{ invoiceId: string; reference: string; amountMinor: string; outstandingMinor: string }>;
  };
  exceptions: Array<{ id: string; code: string; reason: string; status: string }>;
}

export function Workbench(): JSX.Element {
  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const query = `?${new URLSearchParams({ ...(statusFilter ? { status: statusFilter } : {}), ...(q ? { q } : {}) })}`;
  const list = useAsync(() => api.get<PaymentRow[]>(`/payments${query}`), [query]);

  return (
    <section aria-labelledby="wb-title" className="workbench">
      <h1 id="wb-title">Review workbench</h1>
      <div className="row filters">
        <label>
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All</option>
            <option value="matched">Matched</option>
            <option value="review">Review</option>
            <option value="approved">Approved</option>
            <option value="exported">Exported</option>
            <option value="exception">Exception</option>
          </select>
        </label>
        <label>
          Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="payer, reference, id" />
        </label>
      </div>

      <div className="split">
        <div className="list-pane">
          {list.loading && <p>Loading…</p>}
          {list.error && <p role="alert" className="field-error">{list.error}</p>}
          <table>
            <caption className="sr-only">Payments</caption>
            <thead>
              <tr>
                <th scope="col">Payer</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Confidence</th>
              </tr>
            </thead>
            <tbody>
              {(list.data ?? []).map((p) => (
                <tr key={p.id} className={selected === p.id ? 'selected' : ''}>
                  <td>
                    <button type="button" className="linklike" onClick={() => setSelected(p.id)}>
                      {p.payerName} <span className="muted">{p.externalId}</span>
                    </button>
                  </td>
                  <td>{formatMinor(p.amountMinor, p.currency)}</td>
                  <td><span className={`badge ${p.status}`}>{p.status}</span></td>
                  <td>{p.confidence ? <span className={`badge ${p.confidence}`}>{p.confidence}</span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="detail-pane">
          {selected ? <PaymentDetail paymentId={selected} onChanged={() => list.reload()} /> : <p className="muted">Select a payment to review.</p>}
        </div>
      </div>
    </section>
  );
}

function PaymentDetail({ paymentId, onChanged }: { paymentId: string; onChanged: () => void }): JSX.Element {
  const detail = useAsync(() => api.get<Detail>(`/payments/${paymentId}`), [paymentId]);
  const invoices = useAsync(() => api.get<AvailableInvoice[]>(`/invoices?status=open`), []);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (detail.loading) return <p>Loading payment…</p>;
  if (detail.error) return <p role="alert" className="field-error">{detail.error}</p>;
  if (!detail.data) return <p>Not found.</p>;

  const d = detail.data;
  const rev = d.currentRevision;
  const currency = d.payment.currency;

  const editableLines: EditableLine[] = (rev?.lines ?? []).map((l) => ({
    invoiceId: l.invoiceId,
    reference: l.reference,
    amountInput: formatMinor(l.amountMinor, currency),
    outstandingMinor: l.outstandingMinor,
  }));

  const save = async (lines: Array<{ invoiceId: string; amount: string }>): Promise<void> => {
    setErr(null);
    setMsg(null);
    try {
      await api.put(`/payments/${paymentId}/allocation`, {
        lines,
        expectedRevisionNumber: rev?.revisionNumber,
      });
      setMsg('Allocation saved. It now needs approval.');
      detail.reload();
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Save failed');
    }
  };

  const approve = async (): Promise<void> => {
    if (!rev) return;
    setErr(null);
    setMsg(null);
    try {
      await api.post(`/revisions/${rev.id}/approve`, { digest: rev.digest });
      setMsg('Approved.');
      detail.reload();
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Approval failed');
    }
  };

  return (
    <article aria-labelledby="detail-title">
      <h2 id="detail-title">
        {d.payment.payerName} — {formatMinor(d.payment.amountMinor, currency)} {currency}
      </h2>
      <p className="muted">Status: {d.payment.status}{d.payment.bankReference ? ` · ${d.payment.bankReference}` : ''}</p>

      {err && <p role="alert" className="field-error">{err}</p>}
      {msg && <p role="status" className="ok-msg">{msg}</p>}

      {d.remittanceLines.length > 0 && (
        <>
          <h3>Remittance advice</h3>
          <ul className="evidence">
            {d.remittanceLines.map((r, i) => (
              <li key={i}>
                {r.reference ?? '(no reference)'} {r.amountMinor ? `— ${formatMinor(r.amountMinor, currency)}` : ''}
                {r.note ? ` — ${r.note}` : ''}
              </li>
            ))}
          </ul>
        </>
      )}

      {rev ? (
        <>
          <h3>
            Suggested allocation{' '}
            <span className={`badge ${rev.confidence}`}>{rev.confidence}</span>{' '}
            {rev.approved && <span className="badge approved">approved</span>}
          </h3>
          <h4>Why this suggestion?</h4>
          <ul className="evidence">
            {rev.evidence.map((e, i) => (
              <li key={i}>
                <code>{e.rule}</code> — {e.detail}
              </li>
            ))}
          </ul>
          <AllocationEditor
            currency={currency}
            paymentMinor={d.payment.amountMinor}
            initialLines={editableLines}
            availableInvoices={invoices.data ?? []}
            readOnly={rev.approved}
            onSave={save}
          />
          {!rev.approved && (
            <button type="button" className="primary" onClick={() => void approve()}>
              Approve revision r{rev.revisionNumber}
            </button>
          )}
        </>
      ) : (
        <p className="muted">No allocation suggestion — see exceptions below.</p>
      )}

      {d.exceptions.length > 0 && (
        <>
          <h3>Exceptions</h3>
          <ul className="evidence">
            {d.exceptions.map((e) => (
              <li key={e.id}>
                <span className={`badge ${e.status}`}>{e.code}</span> {e.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
