import { describe, expect, it } from 'vitest';
import { allocationDigest, buildAllocation, validateAllocation } from './allocation.js';
import { Money } from './money.js';
import { normalizeInvoiceRef } from './normalize.js';
import type { InvoiceRecord, PaymentRecord } from './types.js';

function invoice(id: string, ref: string, outstanding: string, currency = 'USD'): InvoiceRecord {
  return {
    id,
    customerId: 'c1',
    reference: ref,
    normalizedRef: normalizeInvoiceRef(ref),
    currency,
    amount: Money.parse(outstanding, currency),
    outstanding: Money.parse(outstanding, currency),
  };
}

function payment(id: string, amount: string, currency = 'USD'): PaymentRecord {
  return { id, payerName: 'Acme', currency, amount: Money.parse(amount, currency) };
}

describe('buildAllocation', () => {
  it('caps at outstanding and remaining payment', () => {
    const inv = invoice('i1', 'INV-1', '100.00');
    const built = buildAllocation(payment('p1', '150.00'), [{ invoice: inv, intended: Money.parse('150.00', 'USD') }]);
    expect(built.lines[0]!.amount.toString()).toBe('100.00'); // capped at outstanding
    expect(built.residual.toString()).toBe('50.00'); // overpayment
  });

  it('never allocates more than the payment across invoices', () => {
    const built = buildAllocation(payment('p1', '120.00'), [
      { invoice: invoice('i1', 'A', '100.00'), intended: Money.parse('100.00', 'USD') },
      { invoice: invoice('i2', 'B', '100.00'), intended: Money.parse('100.00', 'USD') },
    ]);
    expect(built.totalAllocated.toString()).toBe('120.00');
    expect(built.residual.toString()).toBe('0.00');
    expect(built.lines[1]!.amount.toString()).toBe('20.00'); // second capped at remaining
  });

  it('records shortfall for partial settlement (deduction case)', () => {
    const built = buildAllocation(payment('p1', '98.00'), [
      { invoice: invoice('i1', 'A', '100.00'), intended: Money.parse('98.00', 'USD') },
    ]);
    expect(built.lines[0]!.amount.toString()).toBe('98.00');
    expect(built.lines[0]!.shortfall.toString()).toBe('2.00');
    expect(built.residual.toString()).toBe('0.00');
  });

  it('rejects duplicate invoices and cross-currency', () => {
    const inv = invoice('i1', 'A', '10.00');
    expect(() =>
      buildAllocation(payment('p1', '10.00'), [
        { invoice: inv, intended: Money.parse('5.00', 'USD') },
        { invoice: inv, intended: Money.parse('5.00', 'USD') },
      ]),
    ).toThrow(/Duplicate/);
    expect(() =>
      buildAllocation(payment('p1', '10.00', 'USD'), [
        { invoice: invoice('i2', 'B', '10.00', 'EUR'), intended: Money.parse('10.00', 'EUR') },
      ]),
    ).toThrow(/Cannot allocate/);
  });
});

describe('validateAllocation', () => {
  it('passes a balanced allocation', () => {
    const inv = invoice('i1', 'A', '100.00');
    const built = buildAllocation(payment('p1', '100.00'), [{ invoice: inv, intended: Money.parse('100.00', 'USD') }]);
    const violations = validateAllocation(payment('p1', '100.00'), built.lines, new Map([['i1', inv]]), built.residual);
    expect(violations).toEqual([]);
  });

  it('flags an unbalanced hand-crafted allocation', () => {
    const inv = invoice('i1', 'A', '100.00');
    const violations = validateAllocation(
      payment('p1', '100.00'),
      [{ invoiceId: 'i1', reference: 'A', amount: Money.parse('60.00', 'USD'), shortfall: Money.parse('40.00', 'USD') }],
      new Map([['i1', inv]]),
      Money.parse('30.00', 'USD'), // 60 + 30 != 100
    );
    expect(violations.some((v) => v.code === 'unbalanced')).toBe(true);
  });

  it('flags allocation exceeding outstanding', () => {
    const inv = invoice('i1', 'A', '50.00');
    const violations = validateAllocation(
      payment('p1', '80.00'),
      [{ invoiceId: 'i1', reference: 'A', amount: Money.parse('80.00', 'USD'), shortfall: Money.zero('USD') }],
      new Map([['i1', inv]]),
      Money.zero('USD'),
    );
    expect(violations.some((v) => v.code === 'exceeds_outstanding')).toBe(true);
  });
});

describe('allocationDigest', () => {
  it('is stable regardless of line order', () => {
    const a = [
      { invoiceId: 'i1', reference: 'A', amount: Money.parse('10.00', 'USD'), shortfall: Money.zero('USD') },
      { invoiceId: 'i2', reference: 'B', amount: Money.parse('20.00', 'USD'), shortfall: Money.zero('USD') },
    ];
    const b = [a[1]!, a[0]!];
    expect(allocationDigest('p1', a, Money.zero('USD'))).toBe(allocationDigest('p1', b, Money.zero('USD')));
  });

  it('changes when an amount changes (stale-approval detection)', () => {
    const base = [{ invoiceId: 'i1', reference: 'A', amount: Money.parse('10.00', 'USD'), shortfall: Money.zero('USD') }];
    const edited = [{ invoiceId: 'i1', reference: 'A', amount: Money.parse('11.00', 'USD'), shortfall: Money.zero('USD') }];
    expect(allocationDigest('p1', base, Money.zero('USD'))).not.toBe(allocationDigest('p1', edited, Money.zero('USD')));
  });
});
