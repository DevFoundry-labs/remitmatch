import { useMemo, useState } from 'react';
import { computeTotals, type EditableLine } from '../lib/allocation.js';
import { formatMinor } from '../lib/money.js';

export interface AvailableInvoice {
  id: string;
  reference: string;
  outstandingMinor: string;
}

export interface AllocationEditorProps {
  currency: string;
  paymentMinor: string;
  initialLines: EditableLine[];
  availableInvoices?: AvailableInvoice[];
  readOnly?: boolean;
  onSave?: (lines: Array<{ invoiceId: string; amount: string }>) => Promise<void> | void;
}

/**
 * Editable allocation grid with live balance feedback. Enforces the finance invariants in the
 * UI (never lets an invalid allocation be submitted) and is keyboard/screen-reader friendly:
 * every input has an associated label, errors are announced via role="alert", and the running
 * residual is an aria-live region. Reviewers can change, remove, and add invoice lines.
 */
export function AllocationEditor({
  currency,
  paymentMinor,
  initialLines,
  availableInvoices = [],
  readOnly,
  onSave,
}: AllocationEditorProps): JSX.Element {
  const [lines, setLines] = useState<EditableLine[]>(initialLines);
  const [saving, setSaving] = useState(false);
  const [toAdd, setToAdd] = useState('');

  const totals = useMemo(() => computeTotals(paymentMinor, currency, lines), [paymentMinor, currency, lines]);

  const setAmount = (invoiceId: string, amountInput: string): void => {
    setLines((prev) => prev.map((l) => (l.invoiceId === invoiceId ? { ...l, amountInput } : l)));
  };
  const removeLine = (invoiceId: string): void => {
    setLines((prev) => prev.filter((l) => l.invoiceId !== invoiceId));
  };
  const addLine = (): void => {
    const inv = availableInvoices.find((i) => i.id === toAdd);
    if (!inv || lines.some((l) => l.invoiceId === inv.id)) return;
    setLines((prev) => [
      ...prev,
      { invoiceId: inv.id, reference: inv.reference, amountInput: '0.00', outstandingMinor: inv.outstandingMinor },
    ]);
    setToAdd('');
  };

  const addable = availableInvoices.filter((i) => !lines.some((l) => l.invoiceId === i.id));
  const residualClass = totals.residualMinor === 0n ? 'ok' : totals.residualMinor > 0n ? 'warn' : 'error';

  return (
    <div className="allocation-editor">
      <table>
        <caption className="sr-only">Allocation lines</caption>
        <thead>
          <tr>
            <th scope="col">Invoice</th>
            <th scope="col">Outstanding</th>
            <th scope="col">Allocate ({currency})</th>
            {!readOnly && <th scope="col">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const err = totals.errors[line.invoiceId];
            const inputId = `alloc-${line.invoiceId}`;
            return (
              <tr key={line.invoiceId}>
                <th scope="row">{line.reference}</th>
                <td>{formatMinor(line.outstandingMinor, currency)}</td>
                <td>
                  <label className="sr-only" htmlFor={inputId}>
                    Amount to allocate to invoice {line.reference}
                  </label>
                  <input
                    id={inputId}
                    inputMode="decimal"
                    value={line.amountInput}
                    disabled={readOnly}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `${inputId}-err` : undefined}
                    onChange={(e) => setAmount(line.invoiceId, e.target.value)}
                  />
                  {err && (
                    <span role="alert" id={`${inputId}-err`} className="field-error">
                      {err}
                    </span>
                  )}
                </td>
                {!readOnly && (
                  <td>
                    <button type="button" className="linklike" onClick={() => removeLine(line.invoiceId)}>
                      Remove
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {!readOnly && addable.length > 0 && (
        <div className="row add-line">
          <label>
            Add invoice
            <select value={toAdd} onChange={(e) => setToAdd(e.target.value)}>
              <option value="">Select an invoice…</option>
              {addable.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.reference} ({formatMinor(i.outstandingMinor, currency)})
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={addLine} disabled={!toAdd}>
            Add
          </button>
        </div>
      )}

      <p className={`residual ${residualClass}`} aria-live="polite">
        Allocated {formatMinor(totals.allocatedMinor, currency)} of {formatMinor(paymentMinor, currency)} {currency}.{' '}
        Residual: <strong>{formatMinor(totals.residualMinor, currency)}</strong>{' '}
        {totals.residualMinor === 0n ? '(fully applied)' : totals.residualMinor > 0n ? '(unapplied)' : '(over-allocated)'}
      </p>
      {totals.errors.__total && (
        <p role="alert" className="field-error">
          {totals.errors.__total}
        </p>
      )}

      {!readOnly && onSave && (
        <button
          type="button"
          disabled={!totals.valid || saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(lines.map((l) => ({ invoiceId: l.invoiceId, amount: l.amountInput })));
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? 'Saving…' : 'Save allocation'}
        </button>
      )}
    </div>
  );
}
