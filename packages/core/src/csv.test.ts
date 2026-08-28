import { describe, expect, it } from 'vitest';
import { csvEscape, parseCsv, toCsv } from './csv.js';

describe('parseCsv', () => {
  it('parses headers and rows', () => {
    const { headers, rows } = parseCsv('a,b,c\n1,2,3\n4,5,6\n');
    expect(headers).toEqual(['a', 'b', 'c']);
    expect(rows).toEqual([
      { a: '1', b: '2', c: '3' },
      { a: '4', b: '5', c: '6' },
    ]);
  });

  it('handles quoted fields with commas and newlines', () => {
    const { rows } = parseCsv('name,note\n"Acme, Inc.","line1\nline2"\n');
    expect(rows[0]).toEqual({ name: 'Acme, Inc.', note: 'line1\nline2' });
  });

  it('handles escaped quotes', () => {
    const { rows } = parseCsv('q\n"she said ""hi"""\n');
    expect(rows[0]!.q).toBe('she said "hi"');
  });

  it('tolerates CRLF and missing trailing newline', () => {
    const { rows } = parseCsv('a,b\r\n1,2');
    expect(rows[0]).toEqual({ a: '1', b: '2' });
  });

  it('returns empty for empty input', () => {
    expect(parseCsv('')).toEqual({ headers: [], rows: [] });
  });
});

describe('csvEscape (formula injection defense)', () => {
  it('neutralizes leading formula triggers', () => {
    expect(csvEscape('=1+1')).toBe("'=1+1");
    expect(csvEscape('+cmd')).toBe("'+cmd");
    expect(csvEscape('-2')).toBe("'-2");
    expect(csvEscape('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('leaves safe values alone', () => {
    expect(csvEscape('hello')).toBe('hello');
    expect(csvEscape('123.45')).toBe('123.45');
  });

  it('quotes values containing separators', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
  });

  it('combines quoting and formula guard', () => {
    // A dangerous value that also needs quoting.
    expect(csvEscape('=HYPERLINK("http://x"),2')).toBe('"\'=HYPERLINK(""http://x""),2"');
  });
});

describe('toCsv', () => {
  it('serializes deterministically with fixed columns', () => {
    const out = toCsv(
      ['id', 'amount'],
      [
        { id: 'p1', amount: '10.00' },
        { id: 'p2', amount: '20.00' },
      ],
    );
    expect(out).toBe('id,amount\np1,10.00\np2,20.00\n');
  });
});
