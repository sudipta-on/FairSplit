/**
 * Parsing for INR amounts typed by people. Amounts are integer paise (bigint) everywhere.
 * Display formatting lives in the app (src/lib/money.ts); this module is shared with Edge Functions.
 */

export type Paise = bigint;

export const PAISE_PER_RUPEE = 100n;

/** Upper bound for a single expense or payment: ₹10,00,000. Guards against typos like an extra zero. */
export const MAX_AMOUNT_PAISE: Paise = 10_00_000n * PAISE_PER_RUPEE;

export type ParseAmountResult =
  | { ok: true; paise: Paise }
  | { ok: false; reason: 'empty' | 'invalid' | 'too_many_decimals' | 'not_positive' | 'too_large' };

/**
 * Parse "1,234.5", "₹ 250", "249.50" or "250" into paise. Rejects negatives, more than two decimals
 * and anything that is not a plain number. Indian or international comma grouping is accepted.
 */
export function parseRupees(input: string, max: Paise = MAX_AMOUNT_PAISE): ParseAmountResult {
  const cleaned = input.replace(/[₹\s]/g, '').replace(/^Rs\.?/i, '');
  if (cleaned === '') return { ok: false, reason: 'empty' };
  // Commas must form real digit groups: Indian (1,23,456) or international (123,456). Anything else,
  // e.g. "12,34", is ambiguous (a European decimal?) and is rejected rather than read as ₹1,234.
  const groupedInteger = /^(\d+|\d{1,2}(,\d{2})*,\d{3}|\d{1,3}(,\d{3})+)$/;
  const [integerPart = '', ...rest] = cleaned.split('.');
  if (rest.length > 1 || !groupedInteger.test(integerPart) || !/^\d*$/.test(rest[0] ?? '')) {
    return { ok: false, reason: 'invalid' };
  }
  const [whole = '', fraction = ''] = cleaned.replace(/,/g, '').split('.');
  if (fraction.length > 2) return { ok: false, reason: 'too_many_decimals' };
  const paise = BigInt(whole) * PAISE_PER_RUPEE + BigInt(fraction.padEnd(2, '0'));
  if (paise <= 0n) return { ok: false, reason: 'not_positive' };
  if (paise > max) return { ok: false, reason: 'too_large' };
  return { ok: true, paise };
}

/** 24950n → "249.50". Plain, unformatted decimal string for storage, CSV and UPI links. */
export function paiseToDecimal(paise: Paise): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const text = `${(abs / PAISE_PER_RUPEE).toString()}.${(abs % PAISE_PER_RUPEE).toString().padStart(2, '0')}`;
  return negative ? `-${text}` : text;
}

export function sumPaise(values: Iterable<Paise>): Paise {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

/**
 * Parse a non-negative decimal string into an integer scaled by 10^decimals.
 * scaleDecimal("33.33", 2) → 3333n; scaleDecimal("1.5", 4) → 15000n. Returns null if malformed
 * or if it has more decimals than allowed. Used for weights so no float ever touches a split.
 */
export function scaleDecimal(input: string, decimals: number): bigint | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const [whole = '0', fraction = ''] = trimmed.split('.');
  if (fraction.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
}
