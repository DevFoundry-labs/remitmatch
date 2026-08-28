import { createHash } from 'node:crypto';
import { Money, sumMoney } from './money.js';
import type { AllocationLine, InvoiceRecord, PaymentRecord } from './types.js';

export interface IntendedAllocation {
  invoice: InvoiceRecord;
  /** Amount the caller wants to apply; will be capped at outstanding and remaining payment. */
  intended: Money;
}

export interface BuiltAllocation {
  lines: AllocationLine[];
  totalAllocated: Money;
  /** payment.amount - totalAllocated, always >= 0. */
  residual: Money;
}

/**
 * Build allocation lines, capping each line at the invoice's outstanding balance AND at the
 * payment's remaining unallocated amount. This makes it structurally impossible to allocate
 * more than the payment provides or more than an invoice can absorb — the two hard finance
 * invariants — regardless of what the caller intended.
 */
export function buildAllocation(
  payment: PaymentRecord,
  intended: IntendedAllocation[],
): BuiltAllocation {
  const currency = payment.currency;
  let remaining = payment.amount;
  const lines: AllocationLine[] = [];
  const seen = new Set<string>();

  for (const { invoice, intended: want } of intended) {
    if (invoice.currency !== currency) {
      throw new Error(
        `Cannot allocate ${currency} payment to ${invoice.currency} invoice ${invoice.id}`,
      );
    }
    if (seen.has(invoice.id)) {
      throw new Error(`Duplicate invoice ${invoice.id} in a single allocation`);
    }
    seen.add(invoice.id);

    const cap = minMoney(invoice.outstanding, remaining);
    const amount = want.isNegative() ? Money.zero(currency) : minMoney(want, cap);
    if (amount.isZero()) continue;
    lines.push({
      invoiceId: invoice.id,
      reference: invoice.reference,
      amount,
      shortfall: invoice.outstanding.subtract(amount),
    });
    remaining = remaining.subtract(amount);
  }

  const totalAllocated = sumMoney(
    lines.map((l) => l.amount),
    currency,
  );
  return { lines, totalAllocated, residual: payment.amount.subtract(totalAllocated) };
}

export interface InvariantViolation {
  code: string;
  detail: string;
}

/**
 * Validate the non-negotiable accounting invariants for a set of allocation lines against a
 * payment and the invoices involved. Returns an empty array when the allocation is valid.
 */
export function validateAllocation(
  payment: PaymentRecord,
  lines: AllocationLine[],
  invoices: Map<string, InvoiceRecord>,
  residual: Money,
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const currency = payment.currency;

  // Currency consistency.
  if (residual.currency !== currency) {
    violations.push({ code: 'currency', detail: 'residual currency differs from payment' });
  }
  for (const line of lines) {
    if (line.amount.currency !== currency) {
      violations.push({
        code: 'currency',
        detail: `line ${line.invoiceId} currency ${line.amount.currency} != ${currency}`,
      });
    }
  }

  // Balance: sum(lines) + residual == payment.
  const total = sumMoney(
    lines.map((l) => l.amount),
    currency,
  );
  if (!total.add(residual).equals(payment.amount)) {
    violations.push({
      code: 'unbalanced',
      detail: `sum(${total.toString()}) + residual(${residual.toString()}) != payment(${payment.amount.toString()})`,
    });
  }

  // Residual must not be negative (would mean over-allocation).
  if (residual.isNegative()) {
    violations.push({ code: 'negative_residual', detail: 'allocated more than the payment' });
  }

  // Per-line bounds and duplicates.
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.invoiceId)) {
      violations.push({ code: 'duplicate_line', detail: `invoice ${line.invoiceId} allocated twice` });
    }
    seen.add(line.invoiceId);
    if (line.amount.isNegative()) {
      violations.push({ code: 'negative_line', detail: `invoice ${line.invoiceId} has negative amount` });
    }
    const invoice = invoices.get(line.invoiceId);
    if (!invoice) {
      violations.push({ code: 'unknown_invoice', detail: `invoice ${line.invoiceId} not found` });
      continue;
    }
    if (line.amount.greaterThan(invoice.outstanding)) {
      violations.push({
        code: 'exceeds_outstanding',
        detail: `invoice ${line.invoiceId} amount ${line.amount.toString()} > outstanding ${invoice.outstanding.toString()}`,
      });
    }
  }
  return violations;
}

/**
 * Deterministic content digest binding an approval to the EXACT allocation revision that was
 * reviewed. Any change to lines, amounts, residual, or payment id yields a different digest,
 * so a stale approval can be detected and rejected.
 */
export function allocationDigest(
  paymentId: string,
  lines: AllocationLine[],
  residual: Money,
): string {
  const canonical = {
    paymentId,
    lines: [...lines]
      .sort((a, b) => (a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0))
      .map((l) => ({ invoiceId: l.invoiceId, amount: l.amount.toJSON() })),
    residual: residual.toJSON(),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function minMoney(a: Money, b: Money): Money {
  return a.lessThanOrEqual(b) ? a : b;
}
