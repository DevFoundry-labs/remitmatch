/**
 * ISO 4217 minor-unit exponents for the currencies RemitMatch handles by default.
 * The exponent is the number of decimal places a currency uses (USD -> 2, JPY -> 0,
 * BHD -> 3). Money is stored as an integer count of minor units, so this table is the
 * single source of truth for how many minor units make one major unit.
 *
 * Unknown currencies default to 2 decimal places, which is correct for the overwhelming
 * majority of trading currencies. Callers that must be strict can use `isKnownCurrency`.
 */
const MINOR_UNIT_EXPONENTS: Readonly<Record<string, number>> = Object.freeze({
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  AUD: 2,
  NZD: 2,
  CHF: 2,
  SGD: 2,
  HKD: 2,
  CNY: 2,
  INR: 2,
  ZAR: 2,
  SEK: 2,
  NOK: 2,
  DKK: 2,
  PLN: 2,
  MXN: 2,
  BRL: 2,
  AED: 2,
  SAR: 2,
  // zero-decimal currencies
  JPY: 0,
  KRW: 0,
  CLP: 0,
  ISK: 0,
  VND: 0,
  XOF: 0,
  XAF: 0,
  // three-decimal currencies
  BHD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
  JOD: 3,
});

const DEFAULT_EXPONENT = 2;

const CURRENCY_CODE_RE = /^[A-Z]{3}$/;

export function isKnownCurrency(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(MINOR_UNIT_EXPONENTS, code);
}

export function assertValidCurrencyCode(code: string): void {
  if (!CURRENCY_CODE_RE.test(code)) {
    throw new Error(`Invalid currency code: ${JSON.stringify(code)} (expected ISO 4217 alpha-3)`);
  }
}

export function minorUnitExponent(code: string): number {
  return MINOR_UNIT_EXPONENTS[code] ?? DEFAULT_EXPONENT;
}

/** 10 ** exponent as a bigint, e.g. USD -> 100n, JPY -> 1n, BHD -> 1000n. */
export function minorUnitScale(code: string): bigint {
  const exp = minorUnitExponent(code);
  let scale = 1n;
  for (let i = 0; i < exp; i += 1) scale *= 10n;
  return scale;
}

export function knownCurrencies(): string[] {
  return Object.keys(MINOR_UNIT_EXPONENTS);
}
