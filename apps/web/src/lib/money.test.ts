import { describe, expect, it } from 'vitest';
import { formatMinor, parseToMinor } from './money.js';

describe('formatMinor', () => {
  it('formats with grouping and currency decimals', () => {
    expect(formatMinor('123456', 'USD')).toBe('1,234.56');
    expect(formatMinor('1500', 'JPY')).toBe('1,500');
    expect(formatMinor('1234', 'BHD')).toBe('1.234');
    expect(formatMinor('-5000', 'USD')).toBe('-50.00');
  });
});

describe('parseToMinor', () => {
  it('parses valid decimals', () => {
    expect(parseToMinor('1,234.56', 'USD')).toBe(123456n);
    expect(parseToMinor('1500', 'JPY')).toBe(1500n);
  });
  it('rejects over-precise or invalid input', () => {
    expect(parseToMinor('1.999', 'USD')).toBeNull();
    expect(parseToMinor('abc', 'USD')).toBeNull();
    expect(parseToMinor('', 'USD')).toBeNull();
  });
  it('round-trips with formatMinor', () => {
    const minor = parseToMinor('98.76', 'USD')!;
    expect(formatMinor(minor, 'USD')).toBe('98.76');
  });
});
