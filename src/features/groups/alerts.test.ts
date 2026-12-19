import { describe, expect, it } from 'vitest';
import { parseAlerts } from './api';

describe('parseAlerts', () => {
  it('reads requests with their status, and other alerts without one', () => {
    const parsed = parseAlerts({
      unread: 2,
      items: [
        {
          id: 'n1',
          group_id: 'g1',
          group_name: 'Flat 4B',
          kind: 'reimbursement_request',
          title: 'Riya asks to be paid back ₹250.50',
          body: 'Printer paper',
          created_at: '2026-12-18T10:00:00Z',
          read_at: null,
          data: {
            request_id: 'r1',
            member_id: 'm1',
            amount_paise: '25050',
            title: 'Printer paper',
            spent_on: '2026-12-17',
            status: 'open',
          },
        },
        {
          id: 'n2',
          group_id: 'g1',
          group_name: 'Flat 4B',
          kind: 'payment_recorded',
          title: 'Payment recorded: ₹100.00',
          body: null,
          created_at: '2026-12-17T10:00:00Z',
          read_at: '2026-12-17T11:00:00Z',
          data: {},
        },
      ],
    });
    expect(parsed.unread).toBe(2);
    expect(parsed.items[0]?.request).toEqual({
      id: 'r1',
      memberId: 'm1',
      amount: 25050n,
      title: 'Printer paper',
      spentOn: '2026-12-17',
      status: 'open',
    });
    expect(parsed.items[0]?.read).toBe(false);
    expect(parsed.items[1]?.request).toBeNull();
    expect(parsed.items[1]?.read).toBe(true);
  });

  it('copes with an empty answer', () => {
    expect(parseAlerts({})).toEqual({ unread: 0, items: [] });
  });
});

describe('bill alerts', () => {
  it('carry the month they are about', () => {
    const parsed = parseAlerts({
      unread: 1,
      items: [
        {
          id: 'n3',
          group_id: 'g1',
          group_name: 'Flat 4B',
          kind: 'bill_ready',
          title: 'Your bill for December 2026 is ready',
          body: 'Amount due: ₹2,997.39. Open it to pay with UPI.',
          created_at: '2026-12-18T12:00:00Z',
          read_at: null,
          data: { month: '2026-12-01', member_id: 'm1' },
        },
      ],
    });
    expect(parsed.items[0]?.kind).toBe('bill_ready');
    expect(parsed.items[0]?.month).toBe('2026-12-01');
    expect(parsed.items[0]?.request).toBeNull();
  });
});
