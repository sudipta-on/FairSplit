import { formatPaise, paiseParts } from './money';

describe('formatPaise', () => {
  it.each([
    [0n, '₹0.00'],
    [5n, '₹0.05'],
    [100n, '₹1.00'],
    [25000n, '₹250.00'],
    [33334n, '₹333.34'],
    [12345678n, '₹1,23,456.78'],
    [10000000000n, '₹10,00,00,000.00'],
    [-500n, '\u2212₹5.00'],
  ])('formats %s paise as %s', (input, expected) => {
    expect(formatPaise(input)).toBe(expected);
  });

  it('handles amounts beyond Number.MAX_SAFE_INTEGER without precision loss', () => {
    expect(formatPaise(900719925474099199n)).toBe('₹9,00,71,99,25,47,40,991.99');
  });

  it('trims zero paise only when asked', () => {
    expect(formatPaise(25000n, { trimZeroPaise: true })).toBe('₹250');
    expect(formatPaise(25050n, { trimZeroPaise: true })).toBe('₹250.50');
  });

  it('adds a plus sign for positive amounts when signed', () => {
    expect(formatPaise(100n, { signed: true })).toBe('+₹1.00');
    expect(formatPaise(0n, { signed: true })).toBe('₹0.00');
  });

  it('can omit the currency symbol', () => {
    expect(paiseParts(150n, { symbol: false })).toEqual({ sign: '', symbol: '', rupees: '1', paise: '.50' });
  });
});
