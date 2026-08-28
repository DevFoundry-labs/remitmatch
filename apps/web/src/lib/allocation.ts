import { parseToMinor } from './money.js';

export interface EditableLine {
  invoiceId: string;
  reference: string;
  amountInput: string;
  outstandingMinor: string;
}

export interface AllocationTotals {
  allocatedMinor: bigint;
  residualMinor: bigint;
  valid: boolean;
  errors: Record<string, string>;
}

/**
 * Live allocation math for the workbench. Mirrors the server invariants so the reviewer sees
 * immediate feedback and cannot submit an allocation that would be rejected: each line must be
 * a valid non-negative amount within the invoice's outstanding balance, and the total must not
 * exceed the payment. Returns the residual (payment - allocated), which must be >= 0.
 */
export function computeTotals(
  paymentMinor: string | bigint,
  currency: string,
  lines: EditableLine[],
): AllocationTotals {
  const payment = typeof paymentMinor === 'bigint' ? paymentMinor : BigInt(paymentMinor);
  const errors: Record<string, string> = {};
  let allocated = 0n;
  const seen = new Set<string>();

  for (const line of lines) {
    if (seen.has(line.invoiceId)) {
      errors[line.invoiceId] = 'Invoice allocated more than once';
      continue;
    }
    seen.add(line.invoiceId);
    const minor = parseToMinor(line.amountInput, currency);
    if (minor === null) {
      errors[line.invoiceId] = 'Enter a valid amount';
      continue;
    }
    if (minor < 0n) {
      errors[line.invoiceId] = 'Amount cannot be negative';
      continue;
    }
    if (minor > BigInt(line.outstandingMinor)) {
      errors[line.invoiceId] = 'Exceeds invoice outstanding balance';
      continue;
    }
    allocated += minor;
  }

  const residual = payment - allocated;
  if (residual < 0n && Object.keys(errors).length === 0) {
    errors.__total = 'Total allocated exceeds the payment amount';
  }

  return {
    allocatedMinor: allocated,
    residualMinor: residual,
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
