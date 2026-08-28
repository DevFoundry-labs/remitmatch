import { buildAllocation, type IntendedAllocation } from './allocation.js';
import { Money } from './money.js';
import { daysBetweenIso, normalizeAlias, normalizeInvoiceRef } from './normalize.js';
import { DEFAULT_POLICY, EVIDENCE_WEIGHTS, type MatchPolicy } from './policy.js';
import { boundedSubsetSum, type SubsetItem } from './subset-sum.js';
import type {
  Candidate,
  Confidence,
  CustomerRecord,
  Evidence,
  ExceptionSignal,
  InvoiceRecord,
  MatchResult,
  PaymentRecord,
  ResidualType,
} from './types.js';

export interface MatchInput {
  payment: PaymentRecord;
  invoices: InvoiceRecord[];
  customers: CustomerRecord[];
  policy?: MatchPolicy;
}

/**
 * Deterministic matching. Given one payment and the pool of open invoices/customers it
 * produces ranked, fully-explained allocation candidates plus any exception signals. There
 * is no randomness and no LLM: identical inputs always produce identical output, and every
 * candidate carries the exact rules that created it.
 */
export function matchPayment(input: MatchInput): MatchResult {
  const policy = input.policy ?? DEFAULT_POLICY;
  const { payment } = input;
  const exceptions: ExceptionSignal[] = [];

  if (!payment.amount.isPositive()) {
    exceptions.push({ code: 'invalid_amount', detail: 'payment amount is not positive' });
    return { paymentId: payment.id, candidates: [], best: null, exceptions };
  }

  // Only same-currency invoices are eligible; different currency is never silently converted.
  const sameCurrency = input.invoices.filter((i) => i.currency === payment.currency);
  const otherCurrency = input.invoices.filter((i) => i.currency !== payment.currency);
  if (sameCurrency.length === 0 && otherCurrency.length > 0) {
    exceptions.push({
      code: 'currency_mismatch',
      detail: `payment is ${payment.currency}; no open invoices in that currency`,
    });
  }

  // Resolve the customer (stated id wins; else payer-alias match).
  const resolution = resolveCustomer(payment, input.customers);
  if (resolution.ambiguous) {
    exceptions.push({
      code: 'ambiguous_customer',
      detail: `payer "${payment.payerName}" matches multiple customers`,
    });
  }
  if (!resolution.customerId && (!payment.remittanceLines || payment.remittanceLines.length === 0)) {
    exceptions.push({
      code: 'unknown_payer',
      detail: `payer "${payment.payerName}" not recognized and no remittance advice`,
    });
  }

  // Candidate invoice pool: prefer the resolved customer's invoices, else all same-currency.
  const pool = resolution.customerId
    ? sameCurrency.filter((i) => i.customerId === resolution.customerId)
    : sameCurrency;

  const candidates: Candidate[] = [];
  const refCandidate = referenceStrategy(payment, sameCurrency, resolution, policy);
  if (refCandidate) candidates.push(refCandidate);
  const amountCandidate = exactAmountStrategy(payment, pool, resolution, policy);
  if (amountCandidate) candidates.push(amountCandidate);
  const subsetCandidates = subsetStrategy(payment, pool, resolution, policy);
  candidates.push(...subsetCandidates);

  // De-duplicate candidates that resolve to the same set of lines, keeping the highest score.
  const deduped = dedupeCandidates(candidates);

  // Cross-strategy ambiguity: if two or more DIFFERENT allocations each fully reconcile the
  // payment, a human must choose — UNLESS one allocation is uniquely backed by authoritative
  // evidence (the remittance told us which invoices). An exact reference match beats a merely
  // coincidental amount/subset match; but two amount-only allocations, or two contradictory
  // reference-backed allocations, are genuinely ambiguous. This prevents both silent arbitrary
  // allocation and needless demotion of clearly-referenced payments.
  const balanced = deduped.filter((c) => c.residual.isZero());
  const balancedKeys = new Set(balanced.map((c) => linesetKey(c)));
  if (balancedKeys.size > 1) {
    const authoritativeKeys = new Set(
      balanced.filter((c) => hasAuthoritativeEvidence(c)).map((c) => linesetKey(c)),
    );
    const uniquelyAuthoritative = authoritativeKeys.size === 1;
    if (!uniquelyAuthoritative) {
      for (const c of deduped) {
        if (c.residual.isZero() && c.confidence === 'high') c.confidence = 'review';
      }
      exceptions.push({
        code: 'ambiguous_allocation',
        detail: `${balancedKeys.size} different allocations each fully reconcile this payment`,
      });
    } else {
      // One authoritative allocation wins; any non-authoritative balanced rival cannot be high.
      for (const c of deduped) {
        if (c.residual.isZero() && c.confidence === 'high' && !hasAuthoritativeEvidence(c)) {
          c.confidence = 'review';
        }
      }
    }
  }

  deduped.sort(rankCandidates);

  const best = deduped[0] ?? null;

  if (!best) {
    if (pool.length === 0 && exceptions.length === 0) {
      exceptions.push({ code: 'no_candidate', detail: 'no eligible invoices to allocate against' });
    } else if (exceptions.length === 0) {
      exceptions.push({ code: 'unmatched_reference', detail: 'no allocation reconciled the payment' });
    }
  } else if (best.confidence === 'exception') {
    exceptions.push({ code: 'ambiguous_allocation', detail: 'best candidate is not safe to auto-suggest' });
  }

  return { paymentId: payment.id, candidates: deduped, best, exceptions: dedupeExceptions(exceptions) };
}

function dedupeExceptions(list: ExceptionSignal[]): ExceptionSignal[] {
  const seen = new Set<string>();
  const out: ExceptionSignal[] = [];
  for (const e of list) {
    const key = `${e.code}:${e.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

interface Resolution {
  customerId: string | null;
  via: 'stated' | 'alias' | null;
  ambiguous: boolean;
}

function resolveCustomer(payment: PaymentRecord, customers: CustomerRecord[]): Resolution {
  if (payment.statedCustomerId) {
    const exists = customers.some((c) => c.id === payment.statedCustomerId);
    if (exists) return { customerId: payment.statedCustomerId, via: 'stated', ambiguous: false };
  }
  const alias = normalizeAlias(payment.payerName);
  if (alias === '') return { customerId: null, via: null, ambiguous: false };
  const matches = customers.filter((c) => c.normalizedAliases.includes(alias));
  if (matches.length === 1) return { customerId: matches[0]!.id, via: 'alias', ambiguous: false };
  if (matches.length > 1) return { customerId: null, via: null, ambiguous: true };
  return { customerId: null, via: null, ambiguous: false };
}

function referenceStrategy(
  payment: PaymentRecord,
  invoices: InvoiceRecord[],
  resolution: Resolution,
  policy: MatchPolicy,
): Candidate | null {
  const refs = collectReferences(payment);
  if (refs.length === 0) return null;

  const byNormRef = new Map<string, InvoiceRecord[]>();
  for (const inv of invoices) {
    const list = byNormRef.get(inv.normalizedRef) ?? [];
    list.push(inv);
    byNormRef.set(inv.normalizedRef, list);
  }

  const intended: IntendedAllocation[] = [];
  const evidence: Evidence[] = [];
  let anyAmbiguous = false;
  let exactHits = 0;

  for (const ref of refs) {
    const norm = normalizeInvoiceRef(ref.reference);
    const matches = byNormRef.get(norm) ?? [];
    if (matches.length === 0) continue;
    if (matches.length > 1) {
      anyAmbiguous = true;
      continue;
    }
    const invoice = matches[0]!;
    const exact = invoice.reference.trim().toUpperCase() === ref.reference.trim().toUpperCase();
    if (exact) exactHits += 1;
    const want = ref.amount ?? invoice.outstanding;
    intended.push({ invoice, intended: want });
    evidence.push({
      rule: exact ? 'exact_reference_match' : 'normalized_reference_match',
      detail: `remittance ref "${ref.reference}" -> invoice ${invoice.reference}${
        ref.amount ? ` for ${ref.amount.toString()}` : ''
      }`,
      weight: exact ? EVIDENCE_WEIGHTS.exact_reference_match : EVIDENCE_WEIGHTS.normalized_reference_match,
    });
  }

  if (intended.length === 0) return null;

  const built = buildAllocation(payment, intended);
  const residualType = classifyResidual(built.residual, policy);
  addCustomerEvidence(evidence, resolution);
  addDateEvidence(evidence, payment, intended, policy);
  if (built.residual.isZero()) {
    evidence.push({ rule: 'fully_applied', detail: 'payment fully applied', weight: EVIDENCE_WEIGHTS.fully_applied });
  }
  if (built.lines.some((l) => !l.shortfall.isZero())) {
    evidence.push({
      rule: 'remittance_amount_reconciled',
      detail: 'one or more invoices partially settled per remittance',
      weight: EVIDENCE_WEIGHTS.remittance_amount_reconciled,
    });
  }

  const confidence = classifyConfidence({
    resolution,
    ambiguous: anyAmbiguous,
    residual: built.residual,
    residualType,
    hasStrongEvidence: exactHits > 0,
    policy,
  });

  return {
    strategy: 'reference',
    lines: built.lines,
    residual: built.residual,
    residualType,
    confidence,
    score: scoreOf(evidence),
    customerId: resolution.customerId,
    evidence,
  };
}

function exactAmountStrategy(
  payment: PaymentRecord,
  pool: InvoiceRecord[],
  resolution: Resolution,
  policy: MatchPolicy,
): Candidate | null {
  const hits = pool.filter((i) => i.outstanding.equals(payment.amount));
  if (hits.length === 0) return null;

  const invoice = hits[0]!;
  const built = buildAllocation(payment, [{ invoice, intended: payment.amount }]);
  const evidence: Evidence[] = [
    {
      rule: 'exact_amount_single_invoice',
      detail: `payment ${payment.amount.toString()} equals invoice ${invoice.reference} outstanding`,
      weight: EVIDENCE_WEIGHTS.exact_amount_single_invoice,
    },
  ];
  addCustomerEvidence(evidence, resolution);
  addDateEvidence(evidence, payment, [{ invoice, intended: payment.amount }], policy);
  if (built.residual.isZero()) {
    evidence.push({ rule: 'fully_applied', detail: 'payment fully applied', weight: EVIDENCE_WEIGHTS.fully_applied });
  }

  // Multiple invoices with the identical amount => competing evidence, cannot be high.
  const ambiguous = hits.length > 1;
  const confidence: Confidence = ambiguous
    ? 'review'
    : classifyConfidence({
        resolution,
        ambiguous: false,
        residual: built.residual,
        residualType: 'none',
        hasStrongEvidence: resolution.customerId !== null,
        policy,
      });
  if (ambiguous) {
    evidence.push({
      rule: 'competing_amount_matches',
      detail: `${hits.length} invoices share this exact amount`,
    });
  }

  return {
    strategy: 'exact-amount',
    lines: built.lines,
    residual: built.residual,
    residualType: 'none',
    confidence,
    score: scoreOf(evidence),
    customerId: resolution.customerId,
    evidence,
  };
}

function subsetStrategy(
  payment: PaymentRecord,
  pool: InvoiceRecord[],
  resolution: Resolution,
  policy: MatchPolicy,
): Candidate[] {
  if (pool.length < 2) return [];
  const items: SubsetItem[] = pool.map((i) => ({ id: i.id, minor: i.outstanding.minor }));
  const result = boundedSubsetSum(items, payment.amount.minor, policy.feeToleranceMinor, {
    maxItems: policy.maxSubsetInvoices,
    maxNodes: policy.maxSubsetNodes,
    maxSolutions: policy.maxSubsetSolutions,
  });
  if (result.solutions.length === 0) return [];

  const byId = new Map(pool.map((i) => [i.id, i]));
  const distinct = dedupeSolutions(result.solutions);
  const multiple = distinct.length > 1;

  return distinct.map((ids): Candidate => {
    const intended: IntendedAllocation[] = ids.map((id) => {
      const invoice = byId.get(id)!;
      return { invoice, intended: invoice.outstanding };
    });
    const built = buildAllocation(payment, intended);
    const residualType = classifyResidual(built.residual, policy);
    const evidence: Evidence[] = [
      {
        rule: multiple ? 'subset_sum_competing' : 'subset_sum_unique',
        detail: `${ids.length} invoices sum to ${payment.amount.toString()}${
          result.truncated ? ' (bounded search — may be incomplete)' : ''
        }`,
        weight: multiple ? 0 : EVIDENCE_WEIGHTS.subset_sum_unique,
      },
    ];
    addCustomerEvidence(evidence, resolution);
    if (built.residual.isZero()) {
      evidence.push({ rule: 'fully_applied', detail: 'payment fully applied', weight: EVIDENCE_WEIGHTS.fully_applied });
    }
    const confidence: Confidence = multiple
      ? 'exception'
      : classifyConfidence({
          resolution,
          ambiguous: false,
          residual: built.residual,
          residualType,
          hasStrongEvidence: resolution.customerId !== null,
          policy,
        });
    return {
      strategy: 'subset-sum',
      lines: built.lines,
      residual: built.residual,
      residualType,
      confidence,
      score: scoreOf(evidence),
      customerId: resolution.customerId,
      evidence,
    };
  });
}

// ---- helpers -------------------------------------------------------------

function collectReferences(payment: PaymentRecord): { reference: string; amount: Money | null }[] {
  const refs: { reference: string; amount: Money | null }[] = [];
  for (const line of payment.remittanceLines ?? []) {
    if (line.reference && line.reference.trim() !== '') {
      refs.push({ reference: line.reference, amount: line.amount ?? null });
    }
  }
  if (refs.length === 0 && payment.bankReference && payment.bankReference.trim() !== '') {
    refs.push({ reference: payment.bankReference, amount: null });
  }
  return refs;
}

function classifyResidual(residual: Money, policy: MatchPolicy): ResidualType {
  if (residual.isZero()) return 'none';
  if (residual.abs().minor <= policy.feeToleranceMinor) return 'rounding_or_fee';
  return 'overpayment_or_unapplied';
}

function addCustomerEvidence(evidence: Evidence[], resolution: Resolution): void {
  if (resolution.via === 'stated') {
    evidence.push({ rule: 'customer_resolved_stated', detail: 'customer stated by source', weight: EVIDENCE_WEIGHTS.customer_resolved_stated });
  } else if (resolution.via === 'alias') {
    evidence.push({ rule: 'customer_resolved_alias', detail: 'payer name matched a customer alias', weight: EVIDENCE_WEIGHTS.customer_resolved_alias });
  }
}

function addDateEvidence(
  evidence: Evidence[],
  payment: PaymentRecord,
  intended: IntendedAllocation[],
  policy: MatchPolicy,
): void {
  if (!payment.valueDate) return;
  const near = intended.some(({ invoice }) => {
    const d = daysBetweenIso(payment.valueDate ?? null, invoice.dueDate ?? invoice.issueDate ?? null);
    return d !== null && d <= policy.dateProximityDays;
  });
  if (near) {
    evidence.push({ rule: 'date_proximity', detail: 'payment date is close to invoice date', weight: EVIDENCE_WEIGHTS.date_proximity });
  }
}

function classifyConfidence(args: {
  resolution: Resolution;
  ambiguous: boolean;
  residual: Money;
  residualType: ResidualType;
  hasStrongEvidence: boolean;
  policy: MatchPolicy;
}): Confidence {
  if (args.ambiguous) return 'review';
  if (args.residualType === 'overpayment_or_unapplied') return 'review';
  const customerResolved = args.resolution.customerId !== null;
  if (customerResolved && args.hasStrongEvidence && args.residualType === 'none') return 'high';
  return 'review';
}

function scoreOf(evidence: Evidence[]): number {
  return evidence.reduce((acc, e) => acc + (e.weight ?? 0), 0);
}

function dedupeSolutions(solutions: string[][]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const sol of solutions) {
    const key = [...sol].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([...sol].sort());
  }
  return out;
}

const AUTHORITATIVE_RULES = new Set([
  'exact_reference_match',
  'normalized_reference_match',
  'remittance_amount_reconciled',
]);

function hasAuthoritativeEvidence(c: Candidate): boolean {
  return c.evidence.some((e) => AUTHORITATIVE_RULES.has(e.rule));
}

function linesetKey(c: Candidate): string {
  return (
    c.lines
      .map((l) => `${l.invoiceId}:${l.amount.minor}`)
      .sort()
      .join('|') || `empty:${c.strategy}`
  );
}

function dedupeCandidates(candidates: Candidate[]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  for (const c of candidates) {
    const key = linesetKey(c);
    const existing = byKey.get(key);
    if (!existing || c.score > existing.score) byKey.set(key, c);
  }
  return [...byKey.values()];
}

function rankCandidates(a: Candidate, b: Candidate): number {
  const tier = (c: Confidence) => (c === 'high' ? 0 : c === 'review' ? 1 : 2);
  if (tier(a.confidence) !== tier(b.confidence)) return tier(a.confidence) - tier(b.confidence);
  if (a.score !== b.score) return b.score - a.score;
  if (a.lines.length !== b.lines.length) return a.lines.length - b.lines.length;
  // Final deterministic tie-break by joined invoice ids.
  return a.lines.map((l) => l.invoiceId).join(',').localeCompare(b.lines.map((l) => l.invoiceId).join(','));
}
