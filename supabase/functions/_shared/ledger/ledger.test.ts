import {
  balancesFrom,
  expensePosting,
  isBalanced,
  LedgerInvariantError,
  paymentPosting,
  reversalOf,
  writeOffPosting,
} from './ledger.ts';

const line = (memberId: string, amountPaise: bigint) => ({
  memberId,
  amountPaise,
  kind: 'weighted' as const,
});

describe('expensePosting', () => {
  it('credits the payer the full amount and debits each participant their share', () => {
    const entries = expensePosting('priya', 100000n, [
      line('priya', 25000n),
      line('arjun', 25000n),
      line('kavya', 25000n),
      line('rahul', 25000n),
    ]);
    expect(entries).toEqual([
      { memberId: 'arjun', amountPaise: -25000n },
      { memberId: 'kavya', amountPaise: -25000n },
      { memberId: 'priya', amountPaise: 75000n },
      { memberId: 'rahul', amountPaise: -25000n },
    ]);
    expect(isBalanced(entries)).toBe(true);
  });

  it('credits the whole amount when the payer is not part of the split', () => {
    expect(expensePosting('mod', 90000n, [line('a', 45000n), line('b', 45000n)])).toEqual([
      { memberId: 'a', amountPaise: -45000n },
      { memberId: 'b', amountPaise: -45000n },
      { memberId: 'mod', amountPaise: 90000n },
    ]);
  });

  it('produces no entry for a payer whose share equals what they paid', () => {
    expect(expensePosting('a', 500n, [line('a', 500n), line('b', 0n)])).toEqual([]);
  });

  it('refuses lines that do not add up, and non-positive totals', () => {
    expect(() => expensePosting('a', 1000n, [line('a', 999n)])).toThrow(LedgerInvariantError);
    expect(() => expensePosting('a', 0n, [])).toThrow(LedgerInvariantError);
  });
});

describe('paymentPosting', () => {
  it('raises the payer and lowers the recipient', () => {
    expect(paymentPosting('arjun', 'priya', 25000n)).toEqual([
      { memberId: 'arjun', amountPaise: 25000n },
      { memberId: 'priya', amountPaise: -25000n },
    ]);
  });

  it('refuses self-payments and non-positive amounts', () => {
    expect(() => paymentPosting('a', 'a', 1n)).toThrow(LedgerInvariantError);
    expect(() => paymentPosting('a', 'b', 0n)).toThrow(LedgerInvariantError);
  });
});

describe('reversalOf and balancesFrom', () => {
  it('a reversal exactly cancels the original', () => {
    const original = expensePosting('a', 1000n, [line('a', 400n), line('b', 600n)]);
    const balances = balancesFrom([original, reversalOf(original)]);
    expect([...balances.values()].every((value) => value === 0n)).toBe(true);
  });

  it('editing = reverse + repost leaves only the new version in balances', () => {
    const v1 = expensePosting('a', 1000n, [line('a', 500n), line('b', 500n)]);
    const v2 = expensePosting('a', 1200n, [line('a', 600n), line('b', 600n)]);
    expect(balancesFrom([v1, reversalOf(v1), v2])).toEqual(balancesFrom([v2]));
  });
});

describe('writeOffPosting', () => {
  const remaining = ['a', 'b', 'c'].map((id, index) => ({ id, sortOrder: index, active: true }));

  it('spreads a leaver’s debt across the others to the paisa', () => {
    const entries = writeOffPosting('leaver', -1000n, remaining);
    expect(entries).toEqual([
      { memberId: 'a', amountPaise: -334n },
      { memberId: 'b', amountPaise: -333n },
      { memberId: 'c', amountPaise: -333n },
      { memberId: 'leaver', amountPaise: 1000n },
    ]);
    expect(isBalanced(entries)).toBe(true);
  });

  it('spreads money owed to a leaver as gains for the others', () => {
    const entries = writeOffPosting('leaver', 600n, remaining);
    expect(entries.find((entry) => entry.memberId === 'leaver')?.amountPaise).toBe(-600n);
    expect(
      entries.filter((entry) => entry.memberId !== 'leaver').every((entry) => entry.amountPaise === 200n),
    ).toBe(true);
  });

  it('ignores inactive members and the leaver themselves', () => {
    const entries = writeOffPosting('a', -200n, [...remaining, { id: 'gone', sortOrder: 9, active: false }]);
    expect(entries.map((entry) => entry.memberId).sort()).toEqual(['a', 'b', 'c']);
  });

  it('does nothing for a zero balance and needs someone to absorb it', () => {
    expect(writeOffPosting('a', 0n, remaining)).toEqual([]);
    expect(() => writeOffPosting('a', -5n, [{ id: 'a', sortOrder: 0, active: true }])).toThrow(
      LedgerInvariantError,
    );
  });
});
