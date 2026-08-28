import { describe, expect, it } from 'vitest';
import { computeTotals, type EditableLine } from './allocation.js';

function line(id: string, amount: string, outstanding: string): EditableLine {
  return { invoiceId: id, reference: id, amountInput: amount, outstandingMinor: outstanding };
}

describe('computeTotals', () => {
  it('balances a fully-applied allocation', () => {
    const r = computeTotals('50000', 'USD', [line('i1', '300.00', '30000'), line('i2', '200.00', '20000')]);
    expect(r.valid).toBe(true);
    expect(r.residualMinor).toBe(0n);
    expect(r.allocatedMinor).toBe(50000n);
  });

  it('reports a positive residual (unapplied)', () => {
    const r = computeTotals('50000', 'USD', [line('i1', '300.00', '30000')]);
    expect(r.residualMinor).toBe(20000n);
    expect(r.valid).toBe(true);
  });

  it('flags a line exceeding its outstanding balance', () => {
    const r = computeTotals('50000', 'USD', [line('i1', '400.00', '30000')]);
    expect(r.valid).toBe(false);
    expect(r.errors.i1).toMatch(/outstanding/);
  });

  it('flags total exceeding the payment', () => {
    const r = computeTotals('50000', 'USD', [line('i1', '300.00', '90000'), line('i2', '300.00', '90000')]);
    expect(r.valid).toBe(false);
    expect(r.errors.__total).toMatch(/exceeds the payment/);
  });

  it('rejects an invalid amount string', () => {
    const r = computeTotals('50000', 'USD', [line('i1', 'abc', '90000')]);
    expect(r.valid).toBe(false);
    expect(r.errors.i1).toMatch(/valid amount/);
  });
});
