import { describe, expect, it } from 'vitest';
import { buildPayers, buildSplit, emptySplit, paiseToInput, splitStateFrom } from './split';

const ids = ['a', 'b', 'c'];
const amounts = (result: ReturnType<typeof buildSplit>) =>
  result.ok ? result.lines.map((line) => [line.memberId, line.amountPaise]) : result.message;

describe('buildSplit', () => {
  it('splits equally with the spare paisa going to the first person, like the server', () => {
    const result = buildSplit(100000n, emptySplit(ids), ids);
    expect(amounts(result)).toEqual([
      ['a', 33334n],
      ['b', 33333n],
      ['c', 33333n],
    ]);
    expect(result.ok && result.server).toEqual({
      mode: 'shares',
      fixed: {},
      weights: { a: '1', b: '1', c: '1' },
    });
  });

  it('leaves out people who are not included', () => {
    const result = buildSplit(1000n, { ...emptySplit(ids), included: ['a', 'c'] }, ids);
    expect(amounts(result)).toEqual([
      ['a', 500n],
      ['c', 500n],
    ]);
  });

  it('splits by shares (2 : 1)', () => {
    const result = buildSplit(100n, { ...emptySplit(['a', 'b']), mode: 'shares', shares: { a: '2' } }, ids);
    expect(amounts(result)).toEqual([
      ['a', 67n],
      ['b', 33n],
    ]);
  });

  it('requires percentages to total 100', () => {
    const state = { ...emptySplit(['a', 'b']), mode: 'percent' as const, percents: { a: '60', b: '30' } };
    expect(buildSplit(1000n, state, ids)).toMatchObject({
      ok: false,
      message: 'Percentages must add up to 100.',
    });
    const fixed = { ...state, percents: { a: '60', b: '40' } };
    expect(amounts(buildSplit(1000n, fixed, ids))).toEqual([
      ['a', 600n],
      ['b', 400n],
    ]);
  });

  it('takes exact amounts first and shares what is left among empty boxes', () => {
    const state = { ...emptySplit(ids), mode: 'exact' as const, exact: { c: '300' } };
    const result = buildSplit(90000n, state, ids);
    expect(result.ok && result.server).toEqual({
      mode: 'shares',
      fixed: { c: '30000' },
      weights: { a: '1', b: '1' },
    });
    expect(result.ok && Object.fromEntries(result.lines.map((l) => [l.memberId, l.amountPaise]))).toEqual({
      a: 30000n,
      b: 30000n,
      c: 30000n,
    });
    expect(result.ok && result.lines.find((l) => l.memberId === 'c')?.kind).toBe('fixed');
  });

  it('asks for exact amounts to add up when nobody is left to share the rest', () => {
    const state = { ...emptySplit(['a', 'b']), mode: 'exact' as const, exact: { a: '100', b: '200' } };
    expect(buildSplit(40000n, state, ids)).toMatchObject({ ok: false });
    expect(amounts(buildSplit(30000n, state, ids))).toEqual([
      ['a', 10000n],
      ['b', 20000n],
    ]);
  });

  it('rejects an empty group and bad numbers', () => {
    expect(buildSplit(100n, { ...emptySplit(ids), included: [] }, ids)).toMatchObject({ ok: false });
    expect(buildSplit(100n, { ...emptySplit(ids), mode: 'shares', shares: { b: '-1' } }, ids)).toMatchObject({
      ok: false,
      memberId: 'b',
    });
  });
});

describe('splitStateFrom', () => {
  it('restores each method for editing', () => {
    expect(splitStateFrom({ weights: { a: '1', c: '1' } }, 'equal', ids)).toMatchObject({
      mode: 'equal',
      included: ['a', 'c'],
    });
    expect(splitStateFrom({ fixed: { a: '24950' }, weights: { b: '1' } }, 'exact_rest', ids)).toMatchObject({
      mode: 'exact',
      included: ['a', 'b'],
      exact: { a: '249.50' },
    });
  });
});

describe('buildPayers', () => {
  it('uses the whole amount for a single payer', () => {
    expect(buildPayers(500n, { multiple: false, single: 'a', amounts: {} })).toEqual({
      ok: true,
      payers: [{ member_id: 'a', amount_paise: '500' }],
    });
  });

  it('checks that several payers add up to the total', () => {
    const state = { multiple: true, single: '', amounts: { a: '300', b: '150' } };
    expect(buildPayers(50000n, state)).toMatchObject({
      ok: false,
      message: expect.stringContaining('₹50 short') as unknown,
    });
    expect(buildPayers(45000n, state)).toMatchObject({ ok: true });
  });
});

describe('paiseToInput', () => {
  it('drops ".00" for whole rupees', () => {
    expect(paiseToInput(25000n)).toBe('250');
    expect(paiseToInput(24950n)).toBe('249.50');
  });
});
