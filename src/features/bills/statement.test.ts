import { describe, expect, it } from 'vitest';
import type { Bill } from '@/features/groups/api';
import { billText, statementNumber, statementTiles } from './summary';

const bill = (over: Partial<Bill> = {}): Bill => ({
  groupName: 'Flat 4B',
  groupCode: 'FLAT4B',
  memberId: 'm1',
  memberName: 'Riya',
  memberCode: 'M-01',
  month: '2026-12-01',
  previousBalance: -50000n,
  monthShare: 125050n,
  monthPaid: 40000n,
  monthCredits: 0n,
  monthReceived: 0n,
  closingBalance: -135050n,
  due: 135050n,
  monthClosed: false,
  collector: { memberId: 'm2', name: 'Arjun', upi: 'arjun@okaxis', payeeName: 'Arjun Rao' },
  lines: [
    { title: 'Groceries', date: '2026-12-03', total: 300000n, share: 75000n, paid: 0n },
    { title: 'Gas', date: '2026-12-09', total: 200100n, share: 50050n, paid: 40000n },
  ],
  payments: [],
  generatedAt: '2026-12-18T10:35:00Z',
  expiresAt: null,
  published: true,
  ...over,
});

describe('statementTiles', () => {
  it('lists carried over, share, paid and payments in order', () => {
    const tiles = statementTiles(bill());
    expect(tiles.map((t) => t.label)).toEqual([
      'Carried over',
      'Share this month',
      'Paid for the group',
      'Payments made',
    ]);
    expect(tiles[0]).toMatchObject({ value: '₹500.00', tone: 'owe' });
    expect(tiles[1]?.note).toBe('2 expenses');
  });

  it('marks a balance in their favour and payments they received', () => {
    const tiles = statementTiles(bill({ previousBalance: 2000n, monthCredits: 100n, monthReceived: 600n }));
    expect(tiles[0]).toMatchObject({ tone: 'receive', note: 'In your favour' });
    expect(tiles[3]).toMatchObject({ label: 'Payments received', value: '₹5.00' });
  });
});

describe('billText', () => {
  it('has the figures, every expense, the payee and the link', () => {
    const text = billText(bill(), 'https://example.test/bill/abc');
    expect(text).toContain('Prepared for Riya (M-01/2026-12)');
    expect(text).toContain('Amount due: ₹1,350.50');
    expect(text).toContain('Groceries  ₹3,000.00  ₹750.00');
    expect(text).toContain('Total share: ₹1,250.50');
    expect(text).toContain('Pay to: Arjun Rao (UPI: arjun@okaxis)');
    expect(text).toContain('See the bill: https://example.test/bill/abc');
    expect(text).toContain('IST with FairSplit');
  });

  it('leaves out the payee when nothing is due, and the link when there is none', () => {
    const text = billText(bill({ due: 0n, closingBalance: 0n }), null);
    expect(text).not.toContain('Pay to');
    expect(text).not.toContain('See the bill');
  });
});

describe('statementNumber', () => {
  it('combines the member code and month', () => {
    expect(statementNumber(bill())).toBe('M-01/2026-12');
  });
});
