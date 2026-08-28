import {
  assertValidCurrencyCode,
  minorUnitExponent,
  minorUnitScale,
} from './currency.js';

/**
 * Exact-decimal monetary value.
 *
 * Money is NEVER represented with binary floating point. It is an integer count of the
 * currency's minor unit (cents for USD, yen for JPY, fils for BHD) held as a bigint, plus
 * the ISO 4217 currency code. All arithmetic is therefore exact.
 *
 * Cross-currency arithmetic is forbidden: adding USD to EUR throws, because there is no
 * safe implicit exchange rate. Currency conversion, if ever needed, must be an explicit,
 * audited operation outside this type.
 */
export class Money {
  private constructor(
    /** Integer count of minor units. Can be negative (e.g. deductions). */
    readonly minor: bigint,
    /** ISO 4217 alpha-3 currency code, upper-cased. */
    readonly currency: string,
  ) {}

  static fromMinor(minor: bigint | number, currency: string): Money {
    const code = currency.toUpperCase();
    assertValidCurrencyCode(code);
    const value = typeof minor === 'bigint' ? minor : BigInt(assertSafeInteger(minor));
    return new Money(value, code);
  }

  /**
   * Parse a decimal string like "1234.56" or "-1,234.56" into Money for the given currency.
   * Grouping commas are tolerated. The fractional length must not exceed the currency's
   * minor-unit exponent (no silent rounding of money the user typed).
   */
  static parse(input: string | number, currency: string): Money {
    const code = currency.toUpperCase();
    assertValidCurrencyCode(code);
    const raw = String(input).trim().replace(/,/g, '');
    if (raw === '' || raw === '-' || raw === '+') {
      throw new Error(`Cannot parse money from ${JSON.stringify(input)}`);
    }
    const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
    if (!match) {
      throw new Error(`Cannot parse money from ${JSON.stringify(input)} for ${code}`);
    }
    const [, sign, whole, frac = ''] = match;
    const exp = minorUnitExponent(code);
    if (frac.length > exp) {
      throw new Error(
        `${JSON.stringify(input)} has more decimal places than ${code} allows (${exp})`,
      );
    }
    const paddedFrac = frac.padEnd(exp, '0');
    const combined = `${whole}${paddedFrac}`;
    const magnitude = BigInt(combined === '' ? '0' : combined);
    const minor = sign === '-' ? -magnitude : magnitude;
    return new Money(minor, code);
  }

  static zero(currency: string): Money {
    return Money.fromMinor(0n, currency);
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new Error(
        `Currency mismatch: cannot combine ${this.currency} with ${other.currency}`,
      );
    }
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.minor + other.minor, this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.minor - other.minor, this.currency);
  }

  negate(): Money {
    return new Money(-this.minor, this.currency);
  }

  abs(): Money {
    return new Money(this.minor < 0n ? -this.minor : this.minor, this.currency);
  }

  /** Multiply by an exact integer factor (e.g. a count). No fractional factors. */
  multiplyInt(factor: bigint | number): Money {
    const f = typeof factor === 'bigint' ? factor : BigInt(assertSafeInteger(factor));
    return new Money(this.minor * f, this.currency);
  }

  isZero(): boolean {
    return this.minor === 0n;
  }

  isNegative(): boolean {
    return this.minor < 0n;
  }

  isPositive(): boolean {
    return this.minor > 0n;
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.minor === other.minor;
  }

  /** -1, 0, or 1 comparing this to other (same currency required). */
  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    if (this.minor < other.minor) return -1;
    if (this.minor > other.minor) return 1;
    return 0;
  }

  greaterThan(other: Money): boolean {
    return this.compare(other) === 1;
  }

  lessThan(other: Money): boolean {
    return this.compare(other) === -1;
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.compare(other) >= 0;
  }

  lessThanOrEqual(other: Money): boolean {
    return this.compare(other) <= 0;
  }

  /**
   * Split this amount into `parts` shares using the largest-remainder method so that the
   * shares sum EXACTLY back to the original (no lost or invented minor units). Weights
   * default to equal. Used for proportional fee/deduction distribution.
   */
  allocate(weights: number[]): Money[] {
    if (weights.length === 0) throw new Error('allocate requires at least one weight');
    if (weights.some((w) => w < 0 || !Number.isFinite(w))) {
      throw new Error('allocate weights must be finite and non-negative');
    }
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) throw new Error('allocate weights must sum to a positive number');

    const totalMinor = this.minor;
    const sign = totalMinor < 0n ? -1n : 1n;
    const absTotal = totalMinor < 0n ? -totalMinor : totalMinor;

    // Floor share for each weight, tracking remainders for the largest-remainder pass.
    const shares: bigint[] = [];
    const remainders: { index: number; remainder: number }[] = [];
    let distributed = 0n;
    for (let i = 0; i < weights.length; i += 1) {
      const exact = (Number(absTotal) * weights[i]!) / total;
      const floor = BigInt(Math.floor(exact));
      shares.push(floor);
      remainders.push({ index: i, remainder: exact - Math.floor(exact) });
      distributed += floor;
    }
    let leftover = absTotal - distributed;
    remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    let cursor = 0;
    while (leftover > 0n) {
      shares[remainders[cursor % remainders.length]!.index]! += 1n;
      leftover -= 1n;
      cursor += 1;
    }
    return shares.map((s) => new Money(s * sign, this.currency));
  }

  /** Decimal string, e.g. "1234.56" (always uses the currency's minor-unit exponent). */
  toString(): string {
    const exp = minorUnitExponent(this.currency);
    const scale = minorUnitScale(this.currency);
    const negative = this.minor < 0n;
    const abs = negative ? -this.minor : this.minor;
    const whole = abs / scale;
    const frac = abs % scale;
    const body =
      exp === 0 ? whole.toString() : `${whole.toString()}.${frac.toString().padStart(exp, '0')}`;
    return negative ? `-${body}` : body;
  }

  /** Human display with currency code, e.g. "1234.56 USD". */
  format(): string {
    return `${this.toString()} ${this.currency}`;
  }

  toJSON(): { minor: string; currency: string } {
    return { minor: this.minor.toString(), currency: this.currency };
  }

  static fromJSON(value: { minor: string; currency: string }): Money {
    return Money.fromMinor(BigInt(value.minor), value.currency);
  }
}

export function sumMoney(values: Money[], currency: string): Money {
  return values.reduce((acc, v) => acc.add(v), Money.zero(currency));
}

function assertSafeInteger(n: number): number {
  if (!Number.isInteger(n)) {
    throw new Error(`Expected an integer, received ${n}`);
  }
  if (!Number.isSafeInteger(n)) {
    throw new Error(`Integer ${n} exceeds the safe range; pass a bigint instead`);
  }
  return n;
}
