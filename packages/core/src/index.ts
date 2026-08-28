export { Money, sumMoney } from './money.js';
export {
  isKnownCurrency,
  assertValidCurrencyCode,
  minorUnitExponent,
  minorUnitScale,
  knownCurrencies,
} from './currency.js';
export {
  NORMALIZATION_VERSION,
  normalizeInvoiceRef,
  normalizeAlias,
  parseDateToIso,
  daysBetweenIso,
  type DateOrder,
} from './normalize.js';
export { parseCsv, toCsv, csvEscape, type CsvRow, type ParsedCsv } from './csv.js';
export {
  buildAllocation,
  validateAllocation,
  allocationDigest,
  type IntendedAllocation,
  type BuiltAllocation,
  type InvariantViolation,
} from './allocation.js';
export { boundedSubsetSum, type SubsetItem, type SubsetSumResult } from './subset-sum.js';
export { matchPayment, type MatchInput } from './matching.js';
export {
  DEFAULT_POLICY,
  EVIDENCE_WEIGHTS,
  type MatchPolicy,
} from './policy.js';
export type {
  CustomerRecord,
  InvoiceRecord,
  RemittanceLine,
  PaymentRecord,
  Confidence,
  ResidualType,
  Evidence,
  AllocationLine,
  Candidate,
  ExceptionCode,
  ExceptionSignal,
  MatchResult,
} from './types.js';
