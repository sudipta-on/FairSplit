import { allocate, compareMembers } from './allocate.ts';
import { detectMethod, equalSplit, excludedFrom, fixedSplit, hybridSplit, ratioSplit } from './presets.ts';
import type { AllocationResult, AllocationSpec, Candidate } from './types.ts';
import { verifyAllocation } from './verify.ts';

const members = (...ids: string[]): Candidate[] =>
  ids.map((id, index) => ({ id, sortOrder: index, active: true }));
const ABCD = members('A', 'B', 'C', 'D');

/** Lines as { member: rupees-with-paise } for readable assertions. */
function shares(result: AllocationResult): Record<string, string> {
  if (!result.ok)
    throw new Error(`Expected success, got ${result.errors.map((error) => error.code).join(', ')}`);
  return Object.fromEntries(
    result.lines.map((line) => [
      line.memberId,
      `${(line.amountPaise / 100n).toString()}.${(line.amountPaise % 100n).toString().padStart(2, '0')}`,
    ]),
  );
}

function codes(result: AllocationResult): string[] {
  if (result.ok) throw new Error('Expected errors');
  return result.errors.map((error) => error.code);
}

describe('architecture fixtures (§6.4)', () => {
  it('equal: ₹1,000 among four', () => {
    expect(shares(allocate(equalSplit(100000n, ['A', 'B', 'C', 'D'], ABCD), ABCD))).toEqual({
      A: '250.00',
      B: '250.00',
      C: '250.00',
      D: '250.00',
    });
  });

  it('rounding: ₹1,000 among three gives the odd paisa to the first by sort order', () => {
    const three = members('A', 'B', 'C');
    expect(shares(allocate(equalSplit(100000n, ['A', 'B', 'C'], three), three))).toEqual({
      A: '333.34',
      B: '333.33',
      C: '333.33',
    });
  });

  it('ratio: 40/30/20/10 %', () => {
    const spec = ratioSplit(100000n, { A: '40', B: '30', C: '20', D: '10' }, 'percent', ABCD);
    expect(shares(allocate(spec, ABCD))).toEqual({ A: '400.00', B: '300.00', C: '200.00', D: '100.00' });
  });

  it('fixed + equal: A ₹300, B ₹200, C and D share the rest', () => {
    const spec = fixedSplit(100000n, { A: 30000n, B: 20000n }, ['C', 'D'], ABCD);
    expect(shares(allocate(spec, ABCD))).toEqual({ A: '300.00', B: '200.00', C: '250.00', D: '250.00' });
  });

  it('hybrid: ₹2,000 with A ₹500, B ₹300, then C 60% D 40%', () => {
    const spec = hybridSplit(200000n, { A: 50000n, B: 30000n }, { C: '60', D: '40' }, 'percent', ABCD);
    expect(shares(allocate(spec, ABCD))).toEqual({ A: '500.00', B: '300.00', C: '720.00', D: '480.00' });
  });

  it('moderator excluded: ₹900 among the other three', () => {
    const group = members('MOD', 'A', 'B', 'C');
    const spec = equalSplit(90000n, ['A', 'B', 'C'], group);
    expect(spec.excluded).toEqual(['MOD']);
    expect(shares(allocate(spec, group))).toEqual({ A: '300.00', B: '300.00', C: '300.00' });
  });

  it('fixed equals total: pool members pay nothing, with a warning', () => {
    const ab = members('A', 'B');
    const result = allocate(fixedSplit(50000n, { A: 50000n }, ['B'], ab), ab);
    expect(shares(result)).toEqual({ A: '500.00', B: '0.00' });
    expect(result.ok && result.warnings.map((warning) => warning.code)).toEqual(['POOL_GETS_NOTHING']);
  });

  it('fixed exceeds total is an error', () => {
    const ab = members('A', 'B');
    expect(codes(allocate(fixedSplit(50000n, { A: 40000n, B: 20000n }, [], ab), ab))).toEqual([
      'FIXED_EXCEEDS_TOTAL',
    ]);
  });
});

describe('weights', () => {
  it('splits by shares (2 : 1 : 1)', () => {
    const three = members('A', 'B', 'C');
    const spec = ratioSplit(100000n, { A: '2', B: '1', C: '1' }, 'shares', three);
    expect(shares(allocate(spec, three))).toEqual({ A: '500.00', B: '250.00', C: '250.00' });
  });

  it('accepts decimal shares and percentages', () => {
    const three = members('A', 'B', 'C');
    expect(
      shares(allocate(ratioSplit(1000n, { A: '1.5', B: '1', C: '0.5' }, 'shares', three), three)),
    ).toEqual({
      A: '5.00',
      B: '3.33',
      C: '1.67',
    });
    expect(
      shares(allocate(ratioSplit(10000n, { A: '33.34', B: '33.33', C: '33.33' }, 'percent', three), three)),
    ).toEqual({
      A: '33.34',
      B: '33.33',
      C: '33.33',
    });
  });

  it('breaks equal-remainder ties by sort order, not by key order', () => {
    const group: Candidate[] = [
      { id: 'zed', sortOrder: 0, active: true },
      { id: 'amy', sortOrder: 1, active: true },
    ];
    const result = allocate(
      { totalPaise: 3n, fixed: {}, pool: { mode: 'shares', weights: { amy: '1', zed: '1' } }, excluded: [] },
      group,
    );
    expect(shares(result)).toEqual({ zed: '0.02', amy: '0.01' });
    // Output follows group order.
    expect(result.ok && result.lines.map((line) => line.memberId)).toEqual(['zed', 'amy']);
  });

  it('breaks full ties (same sort order) by member id', () => {
    const group: Candidate[] = [
      { id: 'b', sortOrder: 0, active: true },
      { id: 'a', sortOrder: 0, active: true },
    ];
    expect(shares(allocate(equalSplit(1n, ['a', 'b'], group), group))).toEqual({ a: '0.01', b: '0.00' });
  });

  it('keeps the weight text on weighted lines', () => {
    const ab = members('A', 'B');
    const result = allocate(ratioSplit(100n, { A: ' 3 ', B: '1' }, 'shares', ab), ab);
    expect(result.ok && result.lines.map((line) => line.weight)).toEqual(['3', '1']);
  });
});

describe('compareMembers', () => {
  it('orders by sortOrder, then id, and treats identical members as equal', () => {
    expect(compareMembers({ id: 'b', sortOrder: 0 }, { id: 'a', sortOrder: 1 })).toBeLessThan(0);
    expect(compareMembers({ id: 'b', sortOrder: 0 }, { id: 'a', sortOrder: 0 })).toBeGreaterThan(0);
    expect(compareMembers({ id: 'a', sortOrder: 0 }, { id: 'a', sortOrder: 0 })).toBe(0);
    expect(compareMembers({ id: 'a', sortOrder: 0 }, { id: 'b', sortOrder: 0 })).toBeLessThan(0);
  });
});

describe('fixed-only splits', () => {
  it('works with no one sharing a remainder when fixed amounts cover the total', () => {
    const ab = members('A', 'B');
    const result = allocate(
      { totalPaise: 1000n, fixed: { A: 600n, B: 400n }, pool: { mode: 'shares', weights: {} }, excluded: [] },
      ab,
    );
    expect(shares(result)).toEqual({ A: '6.00', B: '4.00' });
    expect(result.ok && result.warnings).toEqual([]);
  });
});

describe('validation', () => {
  const ab = members('A', 'B');
  const base = (overrides: Partial<AllocationSpec>): AllocationSpec => ({
    totalPaise: 1000n,
    fixed: {},
    pool: { mode: 'shares', weights: { A: '1', B: '1' } },
    excluded: [],
    ...overrides,
  });

  it('rejects zero, negative and oversized totals', () => {
    expect(codes(allocate(base({ totalPaise: 0n }), ab))).toEqual(['TOTAL_NOT_POSITIVE']);
    expect(codes(allocate(base({ totalPaise: -5n }), ab))).toEqual(['TOTAL_NOT_POSITIVE']);
    expect(codes(allocate(base({ totalPaise: 1001n }), ab, { maxTotalPaise: 1000n }))).toEqual([
      'TOTAL_TOO_LARGE',
    ]);
  });

  it('requires every active member to be placed somewhere', () => {
    const result = allocate(base({ pool: { mode: 'shares', weights: { A: '1' } } }), ab);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0]).toMatchObject({
      code: 'UNASSIGNED_MEMBER',
      memberId: 'B',
      field: 'members',
    });
  });

  it('ignores inactive members who are not mentioned', () => {
    const group: Candidate[] = [...ab, { id: 'gone', sortOrder: 9, active: false }];
    expect(allocate(base({}), group).ok).toBe(true);
  });

  it('rejects unknown, inactive and duplicated members', () => {
    const group: Candidate[] = [...ab, { id: 'gone', sortOrder: 9, active: false }];
    expect(codes(allocate(base({ excluded: ['ghost'] }), group))).toEqual(['UNKNOWN_MEMBER']);
    expect(codes(allocate(base({ excluded: ['gone'] }), group))).toEqual(['INACTIVE_MEMBER']);
    expect(codes(allocate(base({ fixed: { A: 100n } }), ab))).toEqual(['DUPLICATE_ASSIGNMENT']);
    expect(codes(allocate(base({ excluded: ['A'] }), ab))).toEqual(['DUPLICATE_ASSIGNMENT']);
  });

  it('needs at least one participant', () => {
    expect(
      codes(allocate(base({ pool: { mode: 'shares', weights: {} }, excluded: ['A', 'B'] }), ab)),
    ).toEqual(['NO_PARTICIPANTS', 'NO_POOL_FOR_REMAINDER']);
  });

  it('rejects negative fixed amounts', () => {
    expect(
      codes(allocate(base({ fixed: { A: -1n }, pool: { mode: 'shares', weights: { B: '1' } } }), ab)),
    ).toEqual(['FIXED_NEGATIVE']);
  });

  it('requires someone to share any remainder', () => {
    expect(
      codes(
        allocate(base({ fixed: { A: 400n }, pool: { mode: 'shares', weights: {} }, excluded: ['B'] }), ab),
      ),
    ).toEqual(['NO_POOL_FOR_REMAINDER']);
  });

  it('rejects malformed and zero weights with field-level errors', () => {
    const result = allocate(base({ pool: { mode: 'shares', weights: { A: 'two', B: '0' } } }), ab);
    expect(!result.ok && result.errors.map((error) => [error.code, error.field])).toEqual([
      ['WEIGHT_INVALID', 'pool.A'],
      ['WEIGHT_NOT_POSITIVE', 'pool.B'],
    ]);
    expect(
      codes(allocate(base({ pool: { mode: 'shares', weights: { A: '1.00001', B: '1' } } }), ab)),
    ).toEqual(['WEIGHT_INVALID']);
    expect(
      codes(allocate(base({ pool: { mode: 'percent', weights: { A: '50.001', B: '50' } } }), ab)),
    ).toEqual(['WEIGHT_INVALID']);
  });

  it('requires percentages to total exactly 100', () => {
    expect(codes(allocate(base({ pool: { mode: 'percent', weights: { A: '60', B: '30' } } }), ab))).toEqual([
      'PERCENT_NOT_100',
    ]);
    expect(
      codes(allocate(base({ pool: { mode: 'percent', weights: { A: '60', B: '40.01' } } }), ab)),
    ).toEqual(['PERCENT_NOT_100']);
  });

  it('reports every problem at once so the form can show them together', () => {
    const result = allocate(
      { totalPaise: 0n, fixed: { A: -5n }, pool: { mode: 'percent', weights: { B: 'x' } }, excluded: [] },
      members('A', 'B', 'C'),
    );
    expect(codes(result).sort()).toEqual([
      'FIXED_NEGATIVE',
      'TOTAL_NOT_POSITIVE',
      'UNASSIGNED_MEMBER',
      'WEIGHT_INVALID',
    ]);
  });
});

describe('presets', () => {
  it('excludedFrom lists active members not included', () => {
    const group: Candidate[] = [...members('A', 'B', 'C'), { id: 'gone', sortOrder: 9, active: false }];
    expect(excludedFrom(group, ['B'])).toEqual(['A', 'C']);
  });

  it('detectMethod labels each preset', () => {
    expect(detectMethod(equalSplit(100n, ['A', 'B'], ABCD))).toBe('equal');
    expect(detectMethod(ratioSplit(100n, { A: '2', B: '1' }, 'shares', ABCD))).toBe('ratio');
    expect(detectMethod(ratioSplit(100n, { A: '1', B: '1' }, 'percent', ABCD))).toBe('ratio');
    expect(detectMethod(fixedSplit(100n, { A: 10n }, ['B'], ABCD))).toBe('fixed');
    expect(detectMethod(fixedSplit(100n, { A: 100n }, [], ABCD))).toBe('fixed');
    expect(detectMethod(hybridSplit(100n, { A: 10n }, { B: '70', C: '30' }, 'percent', ABCD))).toBe('hybrid');
  });
});

describe('verifyAllocation', () => {
  const spec = fixedSplit(1000n, { A: 400n }, ['B', 'C'], members('A', 'B', 'C'));
  const good = [
    { memberId: 'A', amountPaise: 400n, kind: 'fixed' as const },
    { memberId: 'B', amountPaise: 300n, kind: 'weighted' as const },
    { memberId: 'C', amountPaise: 300n, kind: 'weighted' as const },
  ];

  it('accepts a correct allocation', () => {
    expect(verifyAllocation(spec, good)).toEqual([]);
  });

  it.each([
    ['SUM_MISMATCH', [good[0], good[1], { ...good[2], amountPaise: 299n }]],
    ['NEGATIVE_LINE', [good[0], { ...good[1], amountPaise: 601n }, { ...good[2], amountPaise: -1n }]],
    ['FIXED_MISMATCH', [{ ...good[0], amountPaise: 300n }, { ...good[1], amountPaise: 400n }, good[2]]],
    ['OUTSIDE_QUOTA', [good[0], { ...good[1], amountPaise: 302n }, { ...good[2], amountPaise: 298n }]],
    ['POOL_MISMATCH', [good[0], { ...good[1], amountPaise: 600n }]],
    ['DUPLICATE_LINE', [good[0], good[1], good[1]]],
  ] as const)('detects %s', (problem, lines) => {
    expect(verifyAllocation(spec, lines as never)).toContain(problem);
  });

  it('flags a spec whose weight text is malformed', () => {
    const bad = { ...spec, pool: { mode: 'shares' as const, weights: { B: 'x', C: '1' } } };
    expect(verifyAllocation(bad, good)).toContain('OUTSIDE_QUOTA');
  });

  it('detects lines for excluded members', () => {
    const withExcluded = equalSplit(100n, ['A'], members('A', 'B'));
    expect(
      verifyAllocation(withExcluded, [
        { memberId: 'A', amountPaise: 100n, kind: 'weighted' },
        { memberId: 'B', amountPaise: 0n, kind: 'weighted' },
      ]),
    ).toEqual(expect.arrayContaining(['EXCLUDED_HAS_LINE', 'POOL_MISMATCH']));
  });
});
