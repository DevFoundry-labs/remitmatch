import { describe, expect, it } from 'vitest';
import { matchPayment } from './matching.js';
import { Money } from './money.js';
import { normalizeAlias, normalizeInvoiceRef } from './normalize.js';
import type { CustomerRecord, InvoiceRecord, PaymentRecord } from './types.js';

const acme: CustomerRecord = {
  id: 'c-acme',
  name: 'Acme, Inc.',
  normalizedAliases: [normalizeAlias('Acme, Inc.'), normalizeAlias('Acme')],
};
const globex: CustomerRecord = {
  id: 'c-globex',
  name: 'Globex LLC',
  normalizedAliases: [normalizeAlias('Globex LLC')],
};

function inv(
  id: string,
  ref: string,
  outstanding: string,
  customerId: string | null = 'c-acme',
  currency = 'USD',
): InvoiceRecord {
  return {
    id,
    customerId,
    reference: ref,
    normalizedRef: normalizeInvoiceRef(ref),
    currency,
    amount: Money.parse(outstanding, currency),
    outstanding: Money.parse(outstanding, currency),
  };
}

function pay(partial: Partial<PaymentRecord> & { amount: string }): PaymentRecord {
  return {
    id: 'p1',
    payerName: 'Acme Inc',
    currency: 'USD',
    ...partial,
    amount: Money.parse(partial.amount, partial.currency ?? 'USD'),
  };
}

describe('matchPayment — one to one', () => {
  it('exact reference + resolved customer = high confidence, fully applied', () => {
    const invoices = [inv('i1', 'INV-1001', '500.00'), inv('i2', 'INV-1002', '250.00')];
    const result = matchPayment({
      payment: pay({ amount: '500.00', remittanceLines: [{ reference: 'INV-1001' }] }),
      invoices,
      customers: [acme, globex],
    });
    expect(result.best).not.toBeNull();
    expect(result.best!.confidence).toBe('high');
    expect(result.best!.lines).toHaveLength(1);
    expect(result.best!.lines[0]!.invoiceId).toBe('i1');
    expect(result.best!.residual.toString()).toBe('0.00');
    expect(result.best!.evidence.some((e) => e.rule === 'exact_reference_match')).toBe(true);
  });
});

describe('matchPayment — one to many via remittance', () => {
  it('multiple references reconcile to the payment total', () => {
    const invoices = [inv('i1', 'INV-1001', '300.00'), inv('i2', 'INV-1002', '200.00')];
    const result = matchPayment({
      payment: pay({
        amount: '500.00',
        remittanceLines: [
          { reference: 'INV-1001', amount: Money.parse('300.00', 'USD') },
          { reference: 'INV-1002', amount: Money.parse('200.00', 'USD') },
        ],
      }),
      invoices,
      customers: [acme],
    });
    expect(result.best!.lines).toHaveLength(2);
    expect(result.best!.residual.toString()).toBe('0.00');
    expect(result.best!.confidence).toBe('high');
  });
});

describe('matchPayment — subset sum', () => {
  it('finds the unique paying subset when no references given', () => {
    const invoices = [
      inv('i1', 'INV-1', '120.00'),
      inv('i2', 'INV-2', '380.00'),
      inv('i3', 'INV-3', '999.00'),
    ];
    const result = matchPayment({
      payment: pay({ amount: '500.00', payerName: 'Acme' }),
      invoices,
      customers: [acme],
    });
    expect(result.best).not.toBeNull();
    const ids = result.best!.lines.map((l) => l.invoiceId).sort();
    expect(ids).toEqual(['i1', 'i2']);
  });

  it('flags ambiguous equivalent subsets as an exception rather than guessing', () => {
    const invoices = [
      inv('i1', 'A', '250.00'),
      inv('i2', 'B', '250.00'),
      inv('i3', 'C', '500.00'),
    ];
    const result = matchPayment({
      payment: pay({ amount: '500.00', payerName: 'Acme' }),
      invoices,
      customers: [acme],
    });
    // {i1,i2} and {i3} both sum to 500 => competing subsets.
    expect(result.exceptions.some((e) => e.code === 'ambiguous_allocation')).toBe(true);
    expect(result.best!.confidence).not.toBe('high');
  });
});

describe('matchPayment — exceptions', () => {
  it('unknown payer with no remittance yields an exception', () => {
    const invoices = [inv('i1', 'INV-1', '100.00', 'c-acme')];
    const result = matchPayment({
      payment: pay({ amount: '100.00', payerName: 'Totally Unknown Buyer' }),
      invoices,
      customers: [acme],
    });
    expect(result.exceptions.some((e) => e.code === 'unknown_payer')).toBe(true);
  });

  it('currency mismatch is never silently converted', () => {
    const invoices = [inv('i1', 'INV-1', '100.00', 'c-acme', 'EUR')];
    const result = matchPayment({
      payment: pay({ amount: '100.00', currency: 'USD', payerName: 'Acme' }),
      invoices,
      customers: [acme],
    });
    expect(result.exceptions.some((e) => e.code === 'currency_mismatch')).toBe(true);
    expect(result.best).toBeNull();
  });

  it('rejects a non-positive payment amount', () => {
    const result = matchPayment({
      payment: pay({ amount: '0.00' }),
      invoices: [inv('i1', 'A', '10.00')],
      customers: [acme],
    });
    expect(result.exceptions.some((e) => e.code === 'invalid_amount')).toBe(true);
  });

  it('overpayment is routed to review, not auto-approved', () => {
    const invoices = [inv('i1', 'INV-1', '100.00')];
    const result = matchPayment({
      payment: pay({ amount: '150.00', remittanceLines: [{ reference: 'INV-1' }] }),
      invoices,
      customers: [acme],
    });
    expect(result.best!.residualType).toBe('overpayment_or_unapplied');
    expect(result.best!.confidence).toBe('review');
  });
});

describe('matchPayment — determinism', () => {
  it('produces identical output for identical input', () => {
    const build = () =>
      matchPayment({
        payment: pay({ amount: '500.00', remittanceLines: [{ reference: 'INV-1001' }] }),
        invoices: [inv('i1', 'INV-1001', '500.00'), inv('i2', 'INV-1002', '500.00')],
        customers: [acme],
      });
    expect(JSON.stringify(build())).toBe(JSON.stringify(build()));
  });
});
