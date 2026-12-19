import { describe, expect, it } from 'vitest';
import { buildTabs, parseSheetId, parseTabs, TAB, TAB_NAMES, type Backup, type Tab } from './sheetBackup.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const E1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const E2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const backup: Backup = {
  format: 1,
  exported_at: '2026-12-20T21:30:00.000Z',
  group: { id: '99999999-9999-4999-8999-999999999999', code: 'FS-ABC123', name: 'Hall 4 Flat' },
  members: [
    { id: A, name: 'Aarav', code: 'M-01', role: 'moderator', status: 'active', default_share: '1' },
    { id: B, name: 'Diya', code: 'M-02', role: 'member', status: 'active', default_share: '1.5' },
  ],
  expenses: [
    {
      id: E1,
      expense_date: '2026-12-02',
      title: 'Groceries, big shop',
      category: 'groceries',
      notes: 'DMart',
      amount_paise: '124950',
      mode: 'shares',
      payers: [{ member_id: A, amount_paise: '124950' }],
      shares: [
        { member_id: A, kind: 'ratio', amount_paise: '49980', ratio: '1' },
        { member_id: B, kind: 'ratio', amount_paise: '74970', ratio: '1.5' },
      ],
    },
    {
      id: E2,
      expense_date: '2026-12-05',
      title: '=Rent',
      category: 'rent',
      notes: null,
      amount_paise: '1000000',
      mode: 'shares',
      payers: [
        { member_id: A, amount_paise: '600000' },
        { member_id: B, amount_paise: '400000' },
      ],
      shares: [
        { member_id: A, kind: 'fixed', amount_paise: '0', ratio: null },
        { member_id: B, kind: 'ratio', amount_paise: '1000000', ratio: '1' },
      ],
    },
  ],
  payments: [
    {
      id: P1,
      paid_on: '2026-12-10',
      month: '2026-12',
      from_member_id: B,
      to_member_id: A,
      amount_paise: '50000',
      method: 'upi',
      reference: 'UTR123',
      note: null,
      voided: false,
      void_reason: null,
    },
  ],
  closed_months: ['2026-11'],
};

type Sheet = Record<string, string[][]>;
const asSheet = (tabs: Tab[]): Sheet => Object.fromEntries(tabs.map((t) => [t.name, t.rows]));

function tabOf(tabs: Tab[], name: string): Tab {
  const tab = tabs.find((t) => t.name === name);
  if (!tab) throw new Error(`no ${name} tab`);
  return tab;
}

function rowsOf(sheet: Sheet, name: string): string[][] {
  const rows = sheet[name];
  if (!rows) throw new Error(`no ${name} tab`);
  return rows;
}

function setCell(sheet: Sheet, name: string, row: number, column: number, value: string) {
  const cells = rowsOf(sheet, name)[row];
  if (!cells) throw new Error(`no row ${String(row)}`);
  cells[column] = value;
}

describe('sheet backup tabs', () => {
  it('writes every tab, in order, with rupee amounts and names beside IDs', () => {
    const tabs = buildTabs(backup);
    expect(tabs.map((t) => t.name)).toEqual(TAB_NAMES);
    const expenses = tabOf(tabs, TAB.expenses);
    expect(expenses.rows[1]).toEqual([
      E1,
      '2026-12-02',
      'Groceries, big shop',
      'groceries',
      '1249.50',
      'Ratio',
      'DMart',
    ]);
    const shares = tabOf(tabs, TAB.shares);
    expect(shares.rows[2]).toEqual([E1, 'Groceries, big shop', B, 'Diya', 'Ratio', '1.5', '749.70']);
    const totals = tabOf(tabs, TAB.totals);
    expect(totals.rows[1]).toEqual(['Aarav', '7249.50', '499.80', '0.00', '500.00']);
  });

  it('reads back exactly what it wrote', () => {
    const parsed = parseTabs(asSheet(buildTabs(backup)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const rest: Omit<Backup, 'exported_at'> = {
      format: backup.format,
      group: backup.group,
      members: backup.members,
      expenses: backup.expenses,
      payments: backup.payments,
      closed_months: backup.closed_months,
    };
    // Ratio shares come back without amounts: the server recalculates them.
    const expected = {
      ...rest,
      expenses: rest.expenses.map((e) => ({
        ...e,
        shares: e.shares.map((s) => (s.kind === 'ratio' ? { ...s, amount_paise: '0' } : s)),
      })),
    };
    expect(parsed.backup).toEqual(expected);
  });

  it('finds columns by header, whatever their order, and skips blank rows', () => {
    const sheet = asSheet(buildTabs(backup));
    const rows = rowsOf(sheet, TAB.expenses);
    sheet[TAB.expenses] = [...rows.map((r) => [...r].reverse()), ['', '', '', '', '', '', '']];
    const parsed = parseTabs(sheet);
    expect(parsed.ok && parsed.backup.expenses.map((e) => e.amount_paise)).toEqual(['124950', '1000000']);
  });

  it('accepts amounts the way people type them in Sheets', () => {
    const sheet = asSheet(buildTabs(backup));
    setCell(sheet, TAB.expenses, 1, 4, '₹1,249.5');
    const parsed = parseTabs(sheet);
    expect(parsed.ok && parsed.backup.expenses[0]?.amount_paise).toBe('124950');
  });

  it('explains what is wrong, with the row', () => {
    const sheet = asSheet(buildTabs(backup));
    setCell(sheet, TAB.expenses, 2, 4, 'ten thousand');
    setCell(sheet, TAB.shares, 1, 4, 'Half');
    const parsed = parseTabs(
      Object.fromEntries(Object.entries(sheet).filter(([name]) => name !== TAB.payments)),
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors).toContain(
      'Expenses row 3: "ten thousand" is not an amount in rupees (like 249.50).',
    );
    expect(parsed.errors).toContain('Shares row 2: Kind must be Fixed or Ratio.');
    expect(parsed.errors).toContain('The Payments tab is missing or empty.');
  });

  it('refuses a sheet that is not a FairSplit backup', () => {
    const parsed = parseTabs({ Sheet1: [['hello']] });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors[0]).toMatch(/Group ID/);
  });
});

describe('parseSheetId', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  it('takes a link or a bare ID', () => {
    expect(parseSheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id);
    expect(parseSheetId(`  ${id} `)).toBe(id);
  });
  it('rejects anything else', () => {
    expect(parseSheetId('https://example.com/file')).toBeNull();
    expect(parseSheetId('short')).toBeNull();
  });
});
