import { describe, expect, it } from 'vitest';
import { resplitWithFixed, splitFromEntries } from './split';

const equal = (ids: string[], each: bigint) =>
  ids.map((id) => ({ memberId: id, amount: each, kind: 'weighted' as const, weight: '1' }));
const amounts = (r: ReturnType<typeof resplitWithFixed>) =>
  r.ok ? Object.fromEntries(r.lines.map((l) => [l.memberId, l.amountPaise])) : r.message;

describe('resplitWithFixed', () => {
  it('fixes one share and splits what is left among the rest', () => {
    const r = resplitWithFixed(120000n, equal(['a', 'b', 'c', 'd'], 30000n), 'a', 30000n + 15000n);
    expect(amounts(r)).toEqual({ a: 45000n, b: 25000n, c: 25000n, d: 25000n });
    expect(r.ok && r.server).toEqual({
      mode: 'shares',
      fixed: { a: '45000' },
      weights: { b: '1', c: '1', d: '1' },
    });
  });
  it('keeps the others in their ratio', () => {
    const shares = [
      { memberId: 'a', amount: 50000n, kind: 'weighted' as const, weight: '2' },
      { memberId: 'b', amount: 25000n, kind: 'weighted' as const, weight: '1' },
      { memberId: 'c', amount: 25000n, kind: 'weighted' as const, weight: '1' },
    ];
    expect(amounts(resplitWithFixed(100000n, shares, 'c', 10000n))).toEqual({
      a: 60000n,
      b: 30000n,
      c: 10000n,
    });
  });
  it('keeps other fixed amounts, and can add someone who was not in it', () => {
    const shares = [
      { memberId: 'a', amount: 20000n, kind: 'fixed' as const, weight: null },
      ...equal(['b', 'c'], 40000n),
    ];
    expect(amounts(resplitWithFixed(100000n, shares, 'd', 20000n))).toEqual({
      a: 20000n,
      b: 30000n,
      c: 30000n,
      d: 20000n,
    });
  });
  it('puts someone back into the ratio share', () => {
    const shares = [
      { memberId: 'a', amount: 10000n, kind: 'fixed' as const, weight: null },
      ...equal(['b'], 90000n),
    ];
    expect(amounts(resplitWithFixed(100000n, shares, 'a', null))).toEqual({ a: 50000n, b: 50000n });
  });
  it('refuses splits that cannot add up', () => {
    expect(resplitWithFixed(100000n, equal(['a', 'b'], 50000n), 'a', 100001n).ok).toBe(false);
    const onlyFixed = [{ memberId: 'a', amount: 100000n, kind: 'fixed' as const, weight: null }];
    expect(amounts(resplitWithFixed(100000n, onlyFixed, 'a', 40000n))).toMatch(/Someone else/);
  });
});

describe('changing a ratio in the ledger', () => {
  it('gives the member their new ratio and keeps fixed shares as they are', () => {
    const shares = [
      { memberId: 'a', amount: 20000n, kind: 'fixed' as const, weight: null },
      { memberId: 'b', amount: 40000n, kind: 'weighted' as const, weight: '1' },
      { memberId: 'c', amount: 40000n, kind: 'weighted' as const, weight: '1' },
    ];
    // 800 left after a's fixed 200: b on 1, c on 3.
    expect(amounts(resplitWithFixed(100000n, shares, 'c', null, '3'))).toEqual({
      a: 20000n,
      b: 20000n,
      c: 60000n,
    });
  });

  it('adds someone who was not in the expense by their ratio', () => {
    expect(amounts(resplitWithFixed(90000n, equal(['a', 'b'], 45000n), 'c', null, '1'))).toEqual({
      a: 30000n,
      b: 30000n,
      c: 30000n,
    });
  });

  it('leaves someone out with a fixed zero; the others share it all', () => {
    expect(amounts(resplitWithFixed(90000n, equal(['a', 'b', 'c'], 30000n), 'a', 0n))).toEqual({
      a: 0n,
      b: 45000n,
      c: 45000n,
    });
  });
});

describe('editing the whole split at once', () => {
  const amountOf = (r: ReturnType<typeof splitFromEntries>, id: string) =>
    r.ok ? r.lines.find((l) => l.memberId === id)?.amountPaise : undefined;

  it('takes a fixed amount off first and splits the rest by the others’ new ratios', () => {
    const r = splitFromEntries(100000n, [
      { memberId: 'a', kind: 'fixed', amountPaise: 40000n },
      { memberId: 'b', kind: 'ratio', weight: '2' },
      { memberId: 'c', kind: 'ratio', weight: '1' },
    ]);
    expect(r.ok).toBe(true);
    expect(amountOf(r, 'a')).toBe(40000n);
    expect(amountOf(r, 'b')).toBe(40000n);
    expect(amountOf(r, 'c')).toBe(20000n);
    if (r.ok)
      expect(r.server).toEqual({ mode: 'shares', fixed: { a: '40000' }, weights: { b: '2', c: '1' } });
  });

  it('cleans ratios like "1.0000" and leaves out people marked out', () => {
    const r = splitFromEntries(30000n, [
      { memberId: 'a', kind: 'ratio', weight: '1.0000' },
      { memberId: 'b', kind: 'out' },
      { memberId: 'c', kind: 'ratio', weight: '2' },
    ]);
    expect(amountOf(r, 'a')).toBe(10000n);
    expect(amountOf(r, 'b')).toBeUndefined();
    if (r.ok) expect(r.server.weights).toEqual({ a: '1', c: '2' });
  });

  it('refuses fixed amounts over the total, or a remainder nobody shares', () => {
    expect(
      splitFromEntries(10000n, [
        { memberId: 'a', kind: 'fixed', amountPaise: 8000n },
        { memberId: 'b', kind: 'fixed', amountPaise: 3000n },
      ]).ok,
    ).toBe(false);
    expect(
      splitFromEntries(10000n, [
        { memberId: 'a', kind: 'fixed', amountPaise: 8000n },
        { memberId: 'b', kind: 'out' },
      ]).ok,
    ).toBe(false);
    expect(splitFromEntries(10000n, [{ memberId: 'a', kind: 'ratio', weight: '0' }]).ok).toBe(false);
  });
});
