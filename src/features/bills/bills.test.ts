import { describe, expect, it } from 'vitest';
import { formatPaise } from '@/lib/money';
import type { Bill } from '@/features/groups/api';
import { billMessage, summarizeBill } from './summary';
import { upiLink, UPI_ID } from './upi';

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
  lines: [],
  payments: [],
  generatedAt: '2026-12-18T10:00:00Z',
  expiresAt: null,
  published: true,
  ...over,
});

describe('upiLink', () => {
  it('builds a upi://pay link with the amount in rupees', () => {
    const link = upiLink({ upiId: 'arjun@okaxis', payeeName: 'Arjun Rao', amount: 135050n, note: 'Flat 4B' });
    expect(link).toBe('upi://pay?pa=arjun%40okaxis&pn=Arjun%20Rao&am=1350.50&cu=INR&tn=Flat%204B');
  });
  it('leaves the amount out when it is zero, so the payer types it', () => {
    expect(upiLink({ upiId: 'a.b@ybl', payeeName: 'A', amount: 0n, note: 'x' })).not.toContain('am=');
  });
  it('refuses malformed UPI IDs', () => {
    expect(upiLink({ upiId: 'not-a-upi', payeeName: 'A', amount: 100n, note: 'x' })).toBeNull();
    expect(UPI_ID.test('name@okaxis')).toBe(true);
    expect(UPI_ID.test('name@ok axis')).toBe(false);
  });
});

describe('summarizeBill', () => {
  it('shows previous months, this month and the amount due with a UPI code', () => {
    const s = summarizeBill(bill());
    expect(s.rows.map((r) => r.label)).toEqual([
      'Previous months',
      'Your share this month',
      'Paid this month',
      'Payments made',
    ]);
    expect(s.rows[0]).toMatchObject({ value: formatPaise(50000n), hint: 'Still to pay' });
    expect(s.outcome).toEqual({ kind: 'due', label: 'Amount due', value: formatPaise(135050n) });
    expect(s.upi).toContain('am=1350.50');
    expect(s.payTo).toBe('Arjun Rao');
  });
  it('has no UPI code when nothing is due', () => {
    const s = summarizeBill(bill({ due: 0n, closingBalance: 20000n, previousBalance: 0n }));
    expect(s.outcome.kind).toBe('receive');
    expect(s.upi).toBeNull();
  });
  it('has no UPI code when the collector has no UPI ID', () => {
    const s = summarizeBill(
      bill({ collector: { memberId: 'm2', name: 'Arjun', upi: null, payeeName: 'Arjun' } }),
    );
    expect(s.outcome.kind).toBe('due');
    expect(s.upi).toBeNull();
  });
  it('reads as settled at zero', () => {
    expect(summarizeBill(bill({ due: 0n, closingBalance: 0n })).outcome.kind).toBe('settled');
  });
});

describe('payments on the bill', () => {
  it('shows money received from the group as received', () => {
    const s = summarizeBill(bill({ monthCredits: 0n, monthReceived: 20000n }));
    expect(s.rows[3]).toMatchObject({ label: 'Payments', hint: 'Received from the group' });
  });
});

describe('billMessage', () => {
  it('lists the amounts, who to pay and the bill link', () => {
    const text = billMessage(bill(), 'https://example.test/bill/abc');
    expect(text).toContain('Riya, your FairSplit bill for');
    expect(text).toContain(`Amount due: ${formatPaise(135050n)}`);
    expect(text).toContain('Pay to: Arjun Rao');
    expect(text.trim().endsWith('See the bill: https://example.test/bill/abc')).toBe(true);
  });
});
