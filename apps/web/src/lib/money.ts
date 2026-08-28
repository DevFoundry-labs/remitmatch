// Browser-safe money helpers (mirrors @remitmatch/core's exact-decimal rules without pulling
// in Node-only dependencies). All values are integer minor units.

const DECIMALS: Record<string, number> = {
  JPY: 0, KRW: 0, CLP: 0, ISK: 0, VND: 0,
  BHD: 3, KWD: 3, OMR: 3, TND: 3, JOD: 3,
};

export function decimalsFor(currency: string): number {
  return DECIMALS[currency] ?? 2;
}

export function formatMinor(minor: string | bigint, currency: string): string {
  const exp = decimalsFor(currency);
  const value = typeof minor === 'bigint' ? minor : BigInt(minor);
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const scale = 10n ** BigInt(exp);
  const whole = abs / scale;
  const frac = abs % scale;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = exp === 0 ? wholeStr : `${wholeStr}.${frac.toString().padStart(exp, '0')}`;
  return neg ? `-${body}` : body;
}

/** Parse a decimal string to minor units for a currency, or null if invalid/over-precise. */
export function parseToMinor(input: string, currency: string): bigint | null {
  const raw = input.trim().replace(/,/g, '');
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!m) return null;
  const exp = decimalsFor(currency);
  const frac = m[3] ?? '';
  if (frac.length > exp) return null;
  const combined = `${m[2]}${frac.padEnd(exp, '0')}`;
  const magnitude = BigInt(combined);
  return m[1] === '-' ? -magnitude : magnitude;
}
