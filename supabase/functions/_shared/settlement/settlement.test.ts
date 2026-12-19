import * as fc from 'fast-check';
import { LedgerInvariantError } from '../ledger/ledger.ts';
import {
  previewPayment,
  suggestPayment,
  suggestTransfers,
  transferProgress,
  type MemberBalance,
} from './settlement.ts';

const balances = (entries: Record<string, bigint>): MemberBalance[] =>
  Object.entries(entries).map(([memberId, balancePaise], index) => ({
    memberId,
    balancePaise,
    sortOrder: index,
  }));

describe('suggestTransfers — peer to peer', () => {
  it('matches the largest debtor with the largest creditor', () => {
    expect(
      suggestTransfers(balances({ priya: 75000n, arjun: -25000n, kavya: -25000n, rahul: -25000n }), {
        mode: 'peer_to_peer',
      }),
    ).toEqual([
      { fromMemberId: 'arjun', toMemberId: 'priya', amountPaise: 25000n },
      { fromMemberId: 'kavya', toMemberId: 'priya', amountPaise: 25000n },
      { fromMemberId: 'rahul', toMemberId: 'priya', amountPaise: 25000n },
    ]);
  });

  it('splits a debt across creditors when needed', () => {
    expect(suggestTransfers(balances({ a: 300n, b: 200n, c: -500n }), { mode: 'peer_to_peer' })).toEqual([
      { fromMemberId: 'c', toMemberId: 'a', amountPaise: 300n },
      { fromMemberId: 'c', toMemberId: 'b', amountPaise: 200n },
    ]);
  });

  it('returns nothing when everyone is settled', () => {
    expect(suggestTransfers(balances({ a: 0n, b: 0n }), { mode: 'peer_to_peer' })).toEqual([]);
  });

  it('refuses balances that do not sum to zero', () => {
    expect(() => suggestTransfers(balances({ a: 1n }), { mode: 'peer_to_peer' })).toThrow(
      LedgerInvariantError,
    );
  });
});

describe('suggestTransfers — collector', () => {
  it('routes every debt to the collector and every credit from the collector', () => {
    expect(
      suggestTransfers(balances({ priya: 75000n, arjun: -25000n, kavya: -25000n, rahul: -25000n }), {
        mode: 'collector',
        collectorId: 'rahul',
      }),
    ).toEqual([
      { fromMemberId: 'rahul', toMemberId: 'priya', amountPaise: 75000n },
      { fromMemberId: 'arjun', toMemberId: 'rahul', amountPaise: 25000n },
      { fromMemberId: 'kavya', toMemberId: 'rahul', amountPaise: 25000n },
    ]);
  });

  it('refuses a collector who is not in the group', () => {
    expect(() => suggestTransfers(balances({ a: 0n }), { mode: 'collector', collectorId: 'x' })).toThrow(
      LedgerInvariantError,
    );
  });
});

describe('suggestPayment (form defaults)', () => {
  const owed = balances({ priya: 75000n, arjun: -25000n, kavya: -25000n, rahul: -25000n });

  it('defaults the recipient to the collector in collector mode', () => {
    expect(suggestPayment('arjun', owed, { mode: 'collector', collectorId: 'kavya' })).toEqual({
      toMemberId: 'kavya',
      amountPaise: 25000n,
    });
  });

  it('defaults to the member owed most in peer-to-peer mode', () => {
    expect(suggestPayment('arjun', owed, { mode: 'peer_to_peer' })).toEqual({
      toMemberId: 'priya',
      amountPaise: 25000n,
    });
  });

  it('suggests the collector pays out what they hold', () => {
    expect(suggestPayment('kavya', owed, { mode: 'collector', collectorId: 'kavya' })).toEqual({
      toMemberId: 'priya',
      amountPaise: 75000n,
    });
  });

  it('returns null for someone who owes nothing', () => {
    expect(suggestPayment('priya', owed, { mode: 'peer_to_peer' })).toBeNull();
  });
});

describe('previewPayment', () => {
  it('shows balances after a payment without changing the input', () => {
    const before = balances({ a: 500n, b: -500n, c: 0n });
    const after = previewPayment(before, 'b', 'a', 200n);
    expect(after.map((balance) => balance.balancePaise)).toEqual([300n, -300n, 0n]);
    expect(before.map((balance) => balance.balancePaise)).toEqual([500n, -500n, 0n]);
  });

  it('refuses self-payments and non-positive amounts', () => {
    const list = balances({ a: 0n });
    expect(() => previewPayment(list, 'a', 'a', 1n)).toThrow(LedgerInvariantError);
    expect(() => previewPayment(list, 'a', 'b', -1n)).toThrow(LedgerInvariantError);
  });
});

describe('transferProgress', () => {
  it.each([
    ['no payments', [], 'open', 0n, 1000n],
    ['one partial payment', [400n], 'partially_settled', 400n, 600n],
    ['two payments covering it', [400n, 600n], 'settled', 1000n, 0n],
    ['an overpayment', [1200n], 'settled', 1200n, 0n],
  ] as const)('%s → %s', (_label, payments, status, settledPaise, remainingPaise) => {
    expect(transferProgress(1000n, payments)).toEqual({ status, settledPaise, remainingPaise });
  });
});

describe('settlement properties', () => {
  const zeroSumBalances = fc
    .array(fc.bigInt({ min: -10_000_000n, max: 10_000_000n }), { minLength: 1, maxLength: 12 })
    .map((values) => {
      const adjusted = [...values, -values.reduce((sum, value) => sum + value, 0n)];
      return adjusted.map((balancePaise, index) => ({
        memberId: `m${String(index)}`,
        balancePaise,
        sortOrder: index,
      }));
    });

  const apply = (list: MemberBalance[], transfers: ReturnType<typeof suggestTransfers>) =>
    transfers.reduce(
      (current, transfer) =>
        previewPayment(current, transfer.fromMemberId, transfer.toMemberId, transfer.amountPaise),
      list,
    );

  it('peer-to-peer plans settle everyone with at most n − 1 positive transfers', async () => {
    await fc.assert(
      fc.property(zeroSumBalances, (list) => {
        const plan = suggestTransfers(list, { mode: 'peer_to_peer' });
        expect(plan.length).toBeLessThanOrEqual(Math.max(list.length - 1, 0));
        expect(
          plan.every(
            (transfer) => transfer.amountPaise > 0n && transfer.fromMemberId !== transfer.toMemberId,
          ),
        ).toBe(true);
        expect(apply(list, plan).every((balance) => balance.balancePaise === 0n)).toBe(true);
      }),
      { numRuns: 20_000 },
    );
  });

  it('collector plans settle everyone and always involve the collector', async () => {
    await fc.assert(
      fc.property(zeroSumBalances, fc.nat(), (list, pick) => {
        const collectorId = list[pick % list.length]?.memberId ?? 'm0';
        const plan = suggestTransfers(list, { mode: 'collector', collectorId });
        expect(
          plan.every(
            (transfer) => transfer.fromMemberId === collectorId || transfer.toMemberId === collectorId,
          ),
        ).toBe(true);
        expect(apply(list, plan).every((balance) => balance.balancePaise === 0n)).toBe(true);
      }),
      { numRuns: 20_000 },
    );
  });
});
