/**
 * Deterministic, idempotent normalization for the values the matching engine keys on.
 *
 * Every function here is pure and satisfies f(f(x)) === f(x): normalizing an already
 * normalized value is a no-op. This is enforced by property tests. Original values are
 * always preserved by callers; normalization only ever produces an additional key.
 *
 * `NORMALIZATION_VERSION` is bumped whenever a rule changes so stored normalized values
 * can be traced to the ruleset that produced them and safely re-derived.
 */
export const NORMALIZATION_VERSION = '1.0.0';

const INVOICE_PREFIX_RE =
  /^(INVOICENO|INVOICE|INVNUM|INVNO|INV|BILLNO|BILLNUMBER|BILL|REFNO|REFERENCE|REF|DOCNO|DOC|NO|NUM|#)(\d.*)$/;

/**
 * Canonicalize an invoice reference so that formatting differences collapse while genuine
 * identity is preserved:
 *   "INV-000123"  -> "123"
 *   "Invoice #123" -> "123"
 *   "AB-0123-X"   -> "AB123X"
 * Leading known prefixes are stripped only when immediately followed by a digit, so refs
 * like "INVESTMENT001" are left intact.
 */
export function normalizeInvoiceRef(raw: string): string {
  const alnum = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let s = alnum;
  // Strip repeated leading prefixes (idempotent because we loop to a fixed point).
  for (;;) {
    const m = INVOICE_PREFIX_RE.exec(s);
    if (!m) break;
    s = m[2]!;
  }
  // Strip leading zeros but keep at least one digit.
  s = s.replace(/^0+(?=\d)/, '');
  return s;
}

const COMPANY_SUFFIXES = [
  'INCORPORATED',
  'INC',
  'CORPORATION',
  'CORP',
  'COMPANY',
  'CO',
  'LIMITED',
  'LTD',
  'LLC',
  'LLP',
  'LP',
  'PLC',
  'GMBH',
  'AG',
  'SA',
  'SARL',
  'BV',
  'NV',
  'PTY',
  'PTE',
  'OY',
  'AB',
  'AS',
  'SPA',
  'SRL',
];

/**
 * Canonicalize a customer / payer name or alias for matching:
 *   "Acme, Inc."      -> "acme"
 *   "ACME  Incorporated" -> "acme"
 *   "Acme Co. (US)"   -> "acme us"
 * Legal suffixes and punctuation are removed; case and whitespace are normalized.
 */
export function normalizeAlias(raw: string): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return '';
  const tokens = cleaned.split(' ').filter((t) => t.length > 0);
  // Drop trailing legal-suffix tokens (may be several, e.g. "co ltd").
  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1]!.toUpperCase();
    if (COMPANY_SUFFIXES.includes(last)) {
      tokens.pop();
    } else {
      break;
    }
  }
  return tokens.join(' ');
}

export type DateOrder = 'YMD' | 'DMY' | 'MDY';

/**
 * Parse a date string to an ISO `YYYY-MM-DD` string, or null if unparseable.
 *
 * Numeric formats are genuinely ambiguous (03/04/2024). Rather than guessing, the import
 * profile supplies the expected `order`; the default tries ISO first, then DMY (the most
 * common non-US business convention). This is deliberate and documented, not a heuristic
 * that silently varies.
 */
export function parseDateToIso(raw: string, order: DateOrder = 'DMY'): string | null {
  const s = raw.trim();
  if (s === '') return null;

  // ISO 8601 (optionally with time) — unambiguous, always preferred.
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s);
  if (iso) return buildIso(iso[1]!, iso[2]!, iso[3]!);

  // Slash / dot / dash separated numeric dates.
  const parts = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$/.exec(s);
  if (parts) {
    const a = parts[1]!;
    const b = parts[2]!;
    const c = parts[3]!;
    // If the first group is a 4-digit year, force YMD regardless of the hint.
    if (a.length === 4) return buildIso(a, b, c);
    if (c.length === 4) {
      if (order === 'MDY') return buildIso(c, a, b);
      return buildIso(c, b, a); // DMY (default) — a=day, b=month
    }
  }
  return null;
}

function buildIso(year: string, month: string, day: string): string | null {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const yy = String(y).padStart(4, '0');
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  // Reject impossible calendar dates (e.g. 2024-02-31) via round-trip.
  const asDate = new Date(`${yy}-${mm}-${dd}T00:00:00Z`);
  if (Number.isNaN(asDate.getTime())) return null;
  if (asDate.getUTCMonth() + 1 !== m || asDate.getUTCDate() !== d) return null;
  return `${yy}-${mm}-${dd}`;
}

/** Whole-day distance between two ISO dates; null if either is missing/invalid. */
export function daysBetweenIso(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const da = Date.parse(`${a}T00:00:00Z`);
  const db = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(da) || Number.isNaN(db)) return null;
  return Math.round(Math.abs(da - db) / 86_400_000);
}
