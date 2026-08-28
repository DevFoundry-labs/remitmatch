import { describe, expect, it } from 'vitest';
import {
  daysBetweenIso,
  normalizeAlias,
  normalizeInvoiceRef,
  parseDateToIso,
} from './normalize.js';

describe('normalizeInvoiceRef', () => {
  it('collapses formatting differences', () => {
    expect(normalizeInvoiceRef('INV-000123')).toBe('123');
    expect(normalizeInvoiceRef('Invoice #123')).toBe('123');
    expect(normalizeInvoiceRef('inv 123')).toBe('123');
    expect(normalizeInvoiceRef('123')).toBe('123');
  });

  it('keeps alphanumeric identity (only a purely-numeric leading run loses leading zeros)', () => {
    expect(normalizeInvoiceRef('AB-0123-X')).toBe('AB0123X');
    expect(normalizeInvoiceRef('0123')).toBe('123');
  });

  it('does not over-strip words that merely start with a prefix', () => {
    expect(normalizeInvoiceRef('INVESTMENT001')).toBe('INVESTMENT001');
  });

  it('is idempotent', () => {
    for (const s of ['INV-000123', 'Invoice #123', 'AB-0123-X', 'INVINV123', '000']) {
      expect(normalizeInvoiceRef(normalizeInvoiceRef(s))).toBe(normalizeInvoiceRef(s));
    }
  });
});

describe('normalizeAlias', () => {
  it('drops legal suffixes and punctuation', () => {
    expect(normalizeAlias('Acme, Inc.')).toBe('acme');
    expect(normalizeAlias('ACME  Incorporated')).toBe('acme');
    expect(normalizeAlias('Acme Co. Ltd')).toBe('acme');
  });

  it('keeps distinguishing tokens', () => {
    expect(normalizeAlias('Acme (US)')).toBe('acme us');
  });

  it('strips diacritics', () => {
    expect(normalizeAlias('Café Beté SA')).toBe('cafe bete');
  });

  it('is idempotent', () => {
    for (const s of ['Acme, Inc.', 'Café Beté SA', 'Acme Co. Ltd']) {
      expect(normalizeAlias(normalizeAlias(s))).toBe(normalizeAlias(s));
    }
  });
});

describe('parseDateToIso', () => {
  it('parses ISO directly', () => {
    expect(parseDateToIso('2024-03-15')).toBe('2024-03-15');
    expect(parseDateToIso('2024-03-15T10:00:00Z')).toBe('2024-03-15');
  });

  it('parses DMY by default', () => {
    expect(parseDateToIso('15/03/2024')).toBe('2024-03-15');
    expect(parseDateToIso('15.03.2024')).toBe('2024-03-15');
  });

  it('respects MDY order when requested', () => {
    expect(parseDateToIso('03/15/2024', 'MDY')).toBe('2024-03-15');
  });

  it('rejects impossible dates', () => {
    expect(parseDateToIso('2024-02-31')).toBeNull();
    expect(parseDateToIso('31/31/2024')).toBeNull();
  });

  it('returns null for junk', () => {
    expect(parseDateToIso('not a date')).toBeNull();
    expect(parseDateToIso('')).toBeNull();
  });
});

describe('daysBetweenIso', () => {
  it('computes whole-day distance', () => {
    expect(daysBetweenIso('2024-03-01', '2024-03-15')).toBe(14);
    expect(daysBetweenIso('2024-03-15', '2024-03-01')).toBe(14);
  });
  it('returns null when a side is missing', () => {
    expect(daysBetweenIso(null, '2024-03-01')).toBeNull();
  });
});
