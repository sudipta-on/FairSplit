import { describe, expect, it } from 'vitest';
import { balanceStatus, ledgerRow } from './api';

describe('balanceStatus', () => {
  it('says "due" only when the member owes', () => {
    const row = ledgerRow('m1', { paid: 0n, share: 50000n, sent: 10000n, received: 0n, opening: 0n });
    expect(balanceStatus(row)).toEqual({ kind: 'due', amount: 40000n });
  });

  it('says the group owes them when they paid more than their share (never "settled")', () => {
    const row = ledgerRow('m1', { paid: 300000n, share: 100000n, sent: 0n, received: 0n, opening: 0n });
    expect(row.due).toBe(0n);
    expect(balanceStatus(row)).toEqual({ kind: 'refund', amount: 200000n });
  });

  it('counts a refund carried over from earlier months', () => {
    const row = ledgerRow('m1', { paid: 0n, share: 0n, sent: 0n, received: 0n, opening: 5000n });
    expect(balanceStatus(row).kind).toBe('refund');
  });

  it('is settled only at exactly zero', () => {
    const row = ledgerRow('m1', { paid: 10000n, share: 10000n, sent: 0n, received: 0n, opening: 0n });
    expect(balanceStatus(row)).toEqual({ kind: 'settled', amount: 0n });
  });
});
