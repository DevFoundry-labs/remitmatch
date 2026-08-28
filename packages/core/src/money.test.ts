import { describe, expect, it } from 'vitest';
import { Money, sumMoney } from './money.js';

describe('Money.parse', () => {
  it('parses whole and fractional USD exactly', () => {
    expect(Money.parse('1234.56', 'USD').minor).toBe(123456n);
    expect(Money.parse('0.01', 'USD').minor).toBe(1n);
    expect(Money.parse('1000', 'USD').minor).toBe(100000n);
  });

  it('tolerates grouping commas and signs', () => {
    expect(Money.parse('1,234.56', 'USD').minor).toBe(123456n);
    expect(Money.parse('-1,234.56', 'USD').minor).toBe(-123456n);
    expect(Money.parse('+50.00', 'USD').minor).toBe(5000n);
  });

  it('respects zero-decimal currencies (JPY)', () => {
    expect(Money.parse('1500', 'JPY').minor).toBe(1500n);
    expect(() => Money.parse('1500.5', 'JPY')).toThrow(/decimal places/);
  });

  it('respects three-decimal currencies (BHD)', () => {
    expect(Money.parse('1.234', 'BHD').minor).toBe(1234n);
  });

  it('rejects over-precise input rather than silently rounding', () => {
    expect(() => Money.parse('1.999', 'USD')).toThrow(/decimal places/);
  });

  it('rejects garbage', () => {
    expect(() => Money.parse('abc', 'USD')).toThrow();
    expect(() => Money.parse('', 'USD')).toThrow();
    expect(() => Money.parse('1.2.3', 'USD')).toThrow();
  });

  it('rejects invalid currency codes', () => {
    expect(() => Money.parse('1.00', 'US')).toThrow(/Invalid currency/);
    expect(() => Money.parse('1.00', 'usdd')).toThrow(/Invalid currency/);
  });
});

describe('Money arithmetic', () => {
  it('adds and subtracts exactly', () => {
    const a = Money.parse('10.10', 'USD');
    const b = Money.parse('0.20', 'USD');
    expect(a.add(b).toString()).toBe('10.30');
    expect(a.subtract(b).toString()).toBe('9.90');
  });

  it('avoids classic float error 0.1 + 0.2', () => {
    const sum = Money.parse('0.10', 'USD').add(Money.parse('0.20', 'USD'));
    expect(sum.toString()).toBe('0.30');
    expect(sum.minor).toBe(30n);
  });

  it('refuses cross-currency arithmetic', () => {
    const usd = Money.parse('1.00', 'USD');
    const eur = Money.parse('1.00', 'EUR');
    expect(() => usd.add(eur)).toThrow(/Currency mismatch/);
    expect(() => usd.compare(eur)).toThrow(/Currency mismatch/);
  });

  it('compares correctly', () => {
    const a = Money.parse('5.00', 'USD');
    const b = Money.parse('7.50', 'USD');
    expect(a.lessThan(b)).toBe(true);
    expect(b.greaterThan(a)).toBe(true);
    expect(a.compare(a)).toBe(0);
  });

  it('sums a list', () => {
    const total = sumMoney(
      ['1.11', '2.22', '3.33'].map((v) => Money.parse(v, 'USD')),
      'USD',
    );
    expect(total.toString()).toBe('6.66');
  });
});

describe('Money.allocate', () => {
  it('splits without losing or inventing minor units', () => {
    const parts = Money.parse('10.00', 'USD').allocate([1, 1, 1]);
    expect(parts.map((p) => p.toString())).toEqual(['3.34', '3.33', '3.33']);
    expect(sumMoney(parts, 'USD').toString()).toBe('10.00');
  });

  it('splits by weight and still reconciles', () => {
    const parts = Money.parse('100.00', 'USD').allocate([70, 30]);
    expect(sumMoney(parts, 'USD').toString()).toBe('100.00');
  });

  it('handles negative totals (deductions)', () => {
    const parts = Money.parse('-1.00', 'USD').allocate([1, 1, 1]);
    expect(sumMoney(parts, 'USD').toString()).toBe('-1.00');
  });
});

describe('Money serialization', () => {
  it('round-trips through JSON', () => {
    const original = Money.parse('-9876.54', 'EUR');
    const restored = Money.fromJSON(JSON.parse(JSON.stringify(original)));
    expect(restored.equals(original)).toBe(true);
  });

  it('formats with currency code', () => {
    expect(Money.parse('12.00', 'USD').format()).toBe('12.00 USD');
    expect(Money.parse('1500', 'JPY').format()).toBe('1500 JPY');
  });
});
