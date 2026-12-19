/**
 * Display helpers for INR amounts held as integer paise (bigint).
 * No floating-point arithmetic touches money: the rupee part is formatted as a bigint
 * with Indian digit grouping, and the paise part is appended as a zero-padded string.
 * (Parsing and arithmetic helpers arrive with the allocation engine in milestone M1.)
 */

const groupInr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export interface FormatPaiseOptions {
  /** Hide ".00" when the amount is whole rupees. Default false. */
  trimZeroPaise?: boolean;
  /** Prefix "+" for positive amounts. Default false. */
  signed?: boolean;
  /** Include the ₹ symbol. Default true. */
  symbol?: boolean;
}

/** U+2212 MINUS SIGN: matches the width of "+" and the figures, unlike the hyphen. */
export const MINUS = '\u2212';

export interface PaiseParts {
  sign: '' | typeof MINUS | '+';
  symbol: string;
  rupees: string;
  paise: string; // "" or ".45"
}

export function paiseParts(paise: bigint, options: FormatPaiseOptions = {}): PaiseParts {
  const { trimZeroPaise = false, signed = false, symbol = true } = options;
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / 100n;
  const remainder = abs % 100n;
  const paisePart = trimZeroPaise && remainder === 0n ? '' : `.${remainder.toString().padStart(2, '0')}`;
  const sign = negative ? MINUS : signed && abs > 0n ? '+' : '';
  return { sign, symbol: symbol ? '₹' : '', rupees: groupInr.format(rupees), paise: paisePart };
}

/** formatPaise(12345678n) → "₹1,23,456.78"; formatPaise(-500n) → "−₹5.00" (true minus sign) */
export function formatPaise(paise: bigint, options: FormatPaiseOptions = {}): string {
  const p = paiseParts(paise, options);
  return `${p.sign}${p.symbol}${p.rupees}${p.paise}`;
}
