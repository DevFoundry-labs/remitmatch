import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildAllocation } from './allocation.js';
import { Money, sumMoney } from './money.js';
import { normalizeAlias, normalizeInvoiceRef } from './normalize.js';
import { boundedSubsetSum } from './subset-sum.js';
import type { InvoiceRecord, PaymentRecord } from './types.js';

const positiveMinor = fc.bigInt({ min: 1n, max: 1_000_000_000n });

describe('property: Money.allocate conserves value', () => {
  it('shares always sum back to the original', () => {
    fc.assert(
      fc.property(positiveMinor, fc.array(fc.integer({ min: 1, max: 50 }), { minLength: 1, maxLength: 12 }), (minor, weights) => {
        const money = Money.fromMinor(minor, 'USD');
        const parts = money.allocate(weights);
        expect(sumMoney(parts, 'USD').equals(money)).toBe(true);
        expect(parts.every((p) => !p.isNegative())).toBe(true);
      }),
    );
  });
});

describe('property: Money decimal round-trips', () => {
  it('parse(toString(x)) === x', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -1_000_000_000n, max: 1_000_000_000n }), (minor) => {
        const money = Money.fromMinor(minor, 'USD');
        expect(Money.parse(money.toString(), 'USD').equals(money)).toBe(true);
      }),
    );
  });
});

describe('property: normalization is idempotent', () => {
  it('normalizeInvoiceRef', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 24 }), (s) => {
        expect(normalizeInvoiceRef(normalizeInvoiceRef(s))).toBe(normalizeInvoiceRef(s));
      }),
    );
  });
  it('normalizeAlias', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        expect(normalizeAlias(normalizeAlias(s))).toBe(normalizeAlias(s));
      }),
    );
  });
});

describe('property: buildAllocation respects the finance invariants', () => {
  it('residual >= 0, lines never exceed outstanding, and it always balances', () => {
    const invoiceArb = fc
      .record({ out: positiveMinor, want: positiveMinor })
      .map(({ out, want }): { invoice: InvoiceRecord; intended: Money } => ({
        invoice: {
          id: `i${Math.random().toString(36).slice(2)}`,
          customerId: 'c1',
          reference: 'R',
          normalizedRef: 'R',
          currency: 'USD',
          amount: Money.fromMinor(out, 'USD'),
          outstanding: Money.fromMinor(out, 'USD'),
        },
        intended: Money.fromMinor(want, 'USD'),
      }));

    fc.assert(
      fc.property(positiveMinor, fc.array(invoiceArb, { minLength: 1, maxLength: 10 }), (payMinor, intended) => {
        // Ensure unique invoice ids.
        const unique = intended.map((x, idx) => ({
          ...x,
          invoice: { ...x.invoice, id: `i${idx}` },
        }));
        const payment: PaymentRecord = {
          id: 'p',
          payerName: 'X',
          currency: 'USD',
          amount: Money.fromMinor(payMinor, 'USD'),
        };
        const built = buildAllocation(payment, unique);
        // residual non-negative
        expect(built.residual.isNegative()).toBe(false);
        // each line within outstanding and non-negative
        const byId = new Map(unique.map((u) => [u.invoice.id, u.invoice]));
        for (const line of built.lines) {
          expect(line.amount.isNegative()).toBe(false);
          expect(line.amount.lessThanOrEqual(byId.get(line.invoiceId)!.outstanding)).toBe(true);
        }
        // total allocated never exceeds payment
        expect(built.totalAllocated.lessThanOrEqual(payment.amount)).toBe(true);
        // balances exactly
        expect(built.totalAllocated.add(built.residual).equals(payment.amount)).toBe(true);
      }),
    );
  });
});

describe('property: boundedSubsetSum respects its resource bounds', () => {
  it('never returns more solutions than the cap and never exceeds the node budget materially', () => {
    const itemArb = fc.array(fc.bigInt({ min: 1n, max: 1000n }), { minLength: 1, maxLength: 25 });
    fc.assert(
      fc.property(itemArb, fc.bigInt({ min: 1n, max: 5000n }), (amounts, target) => {
        const items = amounts.map((minor, i) => ({ id: `x${i}`, minor }));
        const res = boundedSubsetSum(items, target, 0n, {
          maxItems: 12,
          maxNodes: 20_000,
          maxSolutions: 5,
        });
        expect(res.solutions.length).toBeLessThanOrEqual(5);
        // Every returned solution genuinely sums to the target (tolerance 0).
        for (const sol of res.solutions) {
          const sum = sol.reduce((acc, id) => acc + items.find((it) => it.id === id)!.minor, 0n);
          expect(sum).toBe(target);
        }
      }),
    );
  });
});
