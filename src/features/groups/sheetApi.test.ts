import { describe, expect, it } from 'vitest';
import { describeRestore, looksLikeSheet, nextAutoBackup } from './sheetApi';

describe('nextAutoBackup', () => {
  it('picks the coming Sunday or Wednesday at 3 am India time', () => {
    // Saturday 19 Dec 2026, 10:00 IST → Sunday 20 Dec, 03:00 IST (19 Dec 21:30 UTC).
    expect(nextAutoBackup(new Date('2026-12-19T04:30:00Z')).toISOString()).toBe('2026-12-19T21:30:00.000Z');
    // Sunday 20 Dec, 03:30 IST (just after the run) → Wednesday 23 Dec, 03:00 IST.
    expect(nextAutoBackup(new Date('2026-12-19T22:00:00Z')).toISOString()).toBe('2026-12-22T21:30:00.000Z');
    // Wednesday 23 Dec, 02:59 IST → that same morning.
    expect(nextAutoBackup(new Date('2026-12-22T21:29:00Z')).toISOString()).toBe('2026-12-22T21:30:00.000Z');
  });
});

describe('looksLikeSheet', () => {
  it('accepts a Sheets link or ID only', () => {
    expect(
      looksLikeSheet('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit'),
    ).toBe(true);
    expect(looksLikeSheet('https://docs.google.com/document/d/abc')).toBe(false);
  });
});

describe('describeRestore', () => {
  it('lists only what changed', () => {
    expect(
      describeRestore({
        expenses: 9,
        payments: 3,
        members_added: 0,
        expenses_added: 1,
        expenses_changed: 2,
        expenses_removed: 0,
        payments_added: 0,
        payments_changed: 0,
        payments_voided: 0,
        months_closed: 0,
        months_opened: 1,
      }),
    ).toEqual(['Expenses: 1 added, 2 changed', 'Payments: no changes', 'Closed months: 1 reopened']);
  });
});
