/**
 * Minimal, dependency-free RFC-4180-ish CSV parsing and safe serialization.
 *
 * Parsing supports quoted fields, escaped quotes (""), embedded newlines and commas, and a
 * configurable delimiter. Serialization defends against CSV formula injection: a field that
 * begins with =, +, -, @, tab or CR (the spreadsheet formula triggers) is prefixed with a
 * single quote so Excel/Sheets treat it as text rather than executing it.
 */

export type CsvRow = Record<string, string>;

export interface ParsedCsv {
  headers: string[];
  rows: CsvRow[];
}

export function parseCsv(input: string, delimiter = ','): ParsedCsv {
  const records = tokenize(input, delimiter);
  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0]!.map((h) => h.trim());
  const rows: CsvRow[] = [];
  for (let i = 1; i < records.length; i += 1) {
    const record = records[i]!;
    // Skip fully empty trailing lines.
    if (record.length === 1 && record[0] === '') continue;
    const row: CsvRow = {};
    for (let c = 0; c < headers.length; c += 1) {
      row[headers[c]!] = (record[c] ?? '').trim();
    }
    rows.push(row);
  }
  return { headers, rows };
}

function tokenize(input: string, delimiter: string): string[][] {
  const out: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  let i = 0;
  const text = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  while (i < text.length) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      record.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\n') {
      record.push(field);
      out.push(record);
      record = [];
      field = '';
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  // Flush final field/record if the file did not end with a newline.
  if (field !== '' || record.length > 0) {
    record.push(field);
    out.push(record);
  }
  return out;
}

const FORMULA_TRIGGERS = new Set(['=', '+', '-', '@', '\t', '\r']);

/** Escape a single value for safe inclusion in a CSV cell (quotes + formula-injection guard). */
export function csvEscape(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (s.length > 0 && FORMULA_TRIGGERS.has(s[0]!)) {
    s = `'${s}`;
  }
  if (/[",\n]/.test(s)) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Serialize rows to a CSV string with a fixed column order and deterministic output. */
export function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines: string[] = [];
  lines.push(headers.map(csvEscape).join(','));
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h] as string)).join(','));
  }
  return lines.join('\n') + '\n';
}
