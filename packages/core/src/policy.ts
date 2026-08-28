/**
 * Matching policy — every threshold that affects a suggestion is here, so policy is
 * configuration-backed and auditable rather than scattered magic numbers. Amounts are in
 * minor units to stay currency-exact.
 */
export interface MatchPolicy {
  /** A payment residual at or below this (minor units) is treated as rounding/fee, not a real gap. */
  feeToleranceMinor: bigint;
  /** An invoice shortfall at or below this is a fee/deduction note; above it is a partial payment. */
  shortfallToleranceMinor: bigint;
  /** Max invoices considered in subset-sum search (resource bound). */
  maxSubsetInvoices: number;
  /** Max DFS nodes explored in subset-sum before declaring the search truncated (resource bound). */
  maxSubsetNodes: number;
  /** Max distinct subset solutions collected before stopping. */
  maxSubsetSolutions: number;
  /** Days between value date and invoice date that still counts as corroborating proximity. */
  dateProximityDays: number;
}

export const DEFAULT_POLICY: MatchPolicy = Object.freeze({
  feeToleranceMinor: 0n, // exact by default; operators opt into tolerance explicitly
  shortfallToleranceMinor: 500n, // e.g. $5.00 fee/deduction band for 2-dp currencies
  maxSubsetInvoices: 18,
  maxSubsetNodes: 200_000,
  maxSubsetSolutions: 8,
  dateProximityDays: 45,
});

/** Scoring weights for evidence rules (higher = stronger). Centralized for auditability. */
export const EVIDENCE_WEIGHTS = Object.freeze({
  exact_reference_match: 100,
  normalized_reference_match: 70,
  remittance_amount_reconciled: 60,
  exact_amount_single_invoice: 55,
  customer_resolved_stated: 40,
  customer_resolved_alias: 30,
  subset_sum_unique: 50,
  date_proximity: 10,
  fully_applied: 25,
});
