import { MAX_AMOUNT_PAISE, paiseToDecimal, parseRupees, scaleDecimal, sumPaise } from './money.ts';

describe('parseRupees', () => {
  it.each([
    ['250', 25000n],
    ['249.5', 24950n],
    ['249.50', 24950n],
    ['0.01', 1n],
    ['1,234.56', 123456n],
    ['1,23,456', 12345600n],
    ['9,99,999.99', 99999999n],
    ['123,456', 12345600n],
    ['₹ 250', 25000n],
    ['Rs. 99', 9900n],
    [' 12. ', 1200n],
  ])('%j → %s paise', (input, expected) => {
    expect(parseRupees(input)).toEqual({ ok: true, paise: expected });
  });

  it.each([
    ['', 'empty'],
    ['  ₹ ', 'empty'],
    ['abc', 'invalid'],
    ['-5', 'invalid'],
    ['1e3', 'invalid'],
    ['12,34', 'invalid'],
    ['1,2345', 'invalid'],
    ['1.2.3', 'invalid'],
    ['12,34.50', 'invalid'],
    ['1.234', 'too_many_decimals'],
    ['0', 'not_positive'],
    ['0.00', 'not_positive'],
    ['1000001', 'too_large'],
  ])('%j is rejected as %s', (input, reason) => {
    expect(parseRupees(input)).toEqual({ ok: false, reason });
  });

  it('accepts the maximum exactly and respects a custom limit', () => {
    expect(parseRupees('10,00,000')).toEqual({ ok: true, paise: MAX_AMOUNT_PAISE });
    expect(parseRupees('5', 400n)).toEqual({ ok: false, reason: 'too_large' });
  });
});

describe('paiseToDecimal', () => {
  it.each([
    [0n, '0.00'],
    [5n, '0.05'],
    [24950n, '249.50'],
    [-1250n, '-12.50'],
  ])('%s → %s', (paise, text) => {
    expect(paiseToDecimal(paise)).toBe(text);
  });
});

describe('scaleDecimal', () => {
  it.each([
    ['33.33', 2, 3333n],
    ['1.5', 4, 15000n],
    ['2', 4, 20000n],
    ['0', 2, 0n],
    ['7', 0, 7n],
  ])('%j at %i decimals → %s', (input, decimals, expected) => {
    expect(scaleDecimal(input, decimals)).toBe(expected);
  });

  it.each([
    ['1.234', 2],
    ['-1', 2],
    ['1e2', 2],
    ['', 2],
    ['.5', 2],
  ])('%j is rejected', (input, decimals) => {
    expect(scaleDecimal(input, decimals)).toBeNull();
  });
});

it('sumPaise adds bigint amounts', () => {
  expect(sumPaise([1n, 2n, -3n, 10n])).toBe(10n);
});
