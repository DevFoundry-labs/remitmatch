import type { Money } from './money.js';

/** A customer with its normalized name and normalized payer aliases (precomputed). */
export interface CustomerRecord {
  id: string;
  name: string;
  /** normalizeAlias(name) plus any additional normalized aliases. */
  normalizedAliases: string[];
}

/** An open invoice eligible for allocation. */
export interface InvoiceRecord {
  id: string;
  customerId: string | null;
  reference: string;
  /** normalizeInvoiceRef(reference) */
  normalizedRef: string;
  currency: string;
  /** Original invoice total (for evidence/display). */
  amount: Money;
  /** Eligible outstanding balance an allocation may draw against. */
  outstanding: Money;
  issueDate?: string | null;
  dueDate?: string | null;
}

/** A single line of remittance advice, any field may be absent in messy real data. */
export interface RemittanceLine {
  reference?: string | null;
  amount?: Money | null;
  note?: string | null;
}

/** A bank payment to be applied to invoices. */
export interface PaymentRecord {
  id: string;
  payerName: string;
  currency: string;
  amount: Money;
  valueDate?: string | null;
  bankReference?: string | null;
  /** Customer explicitly stated by the source, if any. */
  statedCustomerId?: string | null;
  remittanceLines?: RemittanceLine[];
}

export type Confidence = 'high' | 'review' | 'exception';

export type ResidualType = 'none' | 'rounding_or_fee' | 'overpayment_or_unapplied';

export interface Evidence {
  /** Stable machine code, e.g. "exact_reference_match". */
  rule: string;
  /** Human-readable explanation of what this rule found. */
  detail: string;
  /** Optional positive weight contributed to the candidate score. */
  weight?: number;
}

export interface AllocationLine {
  invoiceId: string;
  reference: string;
  amount: Money;
  /** outstanding - amount for this invoice (>=0). Non-zero means the invoice stays open. */
  shortfall: Money;
}

export interface Candidate {
  strategy: string;
  lines: AllocationLine[];
  /** payment.amount - sum(lines.amount), always >= 0. */
  residual: Money;
  residualType: ResidualType;
  confidence: Confidence;
  score: number;
  customerId: string | null;
  evidence: Evidence[];
}

export type ExceptionCode =
  | 'missing_remittance'
  | 'unknown_payer'
  | 'ambiguous_customer'
  | 'unmatched_reference'
  | 'ambiguous_allocation'
  | 'invalid_amount'
  | 'currency_mismatch'
  | 'overpayment'
  | 'no_candidate';

export interface ExceptionSignal {
  code: ExceptionCode;
  detail: string;
}

export interface MatchResult {
  paymentId: string;
  candidates: Candidate[];
  best: Candidate | null;
  exceptions: ExceptionSignal[];
}
