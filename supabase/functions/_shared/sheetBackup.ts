/**
 * Google Sheets backup format (docs/ARCHITECTURE.md, "Sheet backup").
 *
 * The database exports a group as plain JSON (`Backup`, paise as text). `buildTabs` turns it into
 * readable sheet tabs (amounts in rupees, names next to IDs) and `parseTabs` reads those tabs back
 * into the same JSON for restore_group_backup, which checks everything again before writing.
 *
 * Columns are found by their header, so moving columns around in the sheet is fine. IDs are what
 * restore goes by; the name columns are only there to make the sheet readable.
 */
import { paiseToDecimal, parseRupees } from './money.ts';

export const BACKUP_FORMAT = 1;

export interface BackupMember {
  id: string;
  name: string;
  code: string;
  role: string;
  status: string;
  default_share: string | null;
}

export interface BackupPayer {
  member_id: string;
  amount_paise: string;
}

export interface BackupShare {
  member_id: string;
  kind: 'fixed' | 'ratio';
  amount_paise: string;
  ratio: string | null;
}

export interface BackupExpense {
  id: string;
  expense_date: string;
  title: string;
  category: string;
  notes: string | null;
  amount_paise: string;
  split_method?: string;
  mode: 'shares' | 'percent';
  payers: BackupPayer[];
  shares: BackupShare[];
}

export interface BackupPayment {
  id: string;
  paid_on: string;
  month: string;
  from_member_id: string;
  to_member_id: string;
  amount_paise: string;
  method: string;
  reference: string | null;
  note: string | null;
  voided: boolean;
  void_reason: string | null;
}

export interface Backup {
  format: number;
  exported_at?: string;
  group: { id: string; code: string; name: string };
  members: BackupMember[];
  expenses: BackupExpense[];
  payments: BackupPayment[];
  closed_months: string[];
}

/** One sheet tab: the first row is the header. Every cell is text. */
export interface Tab {
  name: string;
  rows: string[][];
}

export const TAB = {
  about: 'About',
  members: 'Members',
  expenses: 'Expenses',
  payers: 'Paid by',
  shares: 'Shares',
  payments: 'Payments',
  months: 'Closed months',
  totals: 'Totals',
} as const;

/** The tabs FairSplit writes and reads, in sheet order. Other tabs in the sheet are left alone. */
export const TAB_NAMES: string[] = Object.values(TAB);

const H = {
  expenseId: 'Expense ID',
  memberId: 'Member ID',
  paymentId: 'Payment ID',
  amount: 'Amount (₹)',
} as const;

const SPLIT_LABEL: Record<BackupExpense['mode'], string> = { shares: 'Ratio', percent: 'Percent' };

/** Turns a Google Sheets link (or a bare ID) into the spreadsheet ID, or null. */
export function parseSheetId(input: string): string | null {
  const text = input.trim();
  const fromUrl = /\/spreadsheets\/d\/([A-Za-z0-9_-]{25,100})/.exec(text);
  if (fromUrl?.[1]) return fromUrl[1];
  return /^[A-Za-z0-9_-]{25,100}$/.test(text) ? text : null;
}

const rupees = (paise: string) => paiseToDecimal(BigInt(paise));

/** The sheet tabs for a backup. */
export function buildTabs(backup: Backup, now: Date = new Date()): Tab[] {
  const names = new Map(backup.members.map((m) => [m.id, m.name]));
  const nameOf = (id: string) => names.get(id) ?? '';
  const titles = new Map(backup.expenses.map((e) => [e.id, e.title]));

  const totals = new Map(backup.members.map((m) => [m.id, { paid: 0n, share: 0n, sent: 0n, received: 0n }]));
  for (const e of backup.expenses) {
    for (const p of e.payers) {
      const t = totals.get(p.member_id);
      if (t) t.paid += BigInt(p.amount_paise);
    }
    for (const s of e.shares) {
      const t = totals.get(s.member_id);
      if (t) t.share += BigInt(s.amount_paise);
    }
  }
  for (const p of backup.payments) {
    if (p.voided) continue;
    const from = totals.get(p.from_member_id);
    const to = totals.get(p.to_member_id);
    if (from) from.sent += BigInt(p.amount_paise);
    if (to) to.received += BigInt(p.amount_paise);
  }

  return [
    {
      name: TAB.about,
      rows: [
        ['Field', 'Value'],
        ['Format', String(BACKUP_FORMAT)],
        ['Group ID', backup.group.id],
        ['Group code', backup.group.code],
        ['Group name', backup.group.name],
        ['Backed up at', (backup.exported_at ? new Date(backup.exported_at) : now).toISOString()],
        [
          'How restore works',
          'Restore in FairSplit makes the group match this sheet: expenses, payments and closed months. ' +
            'IDs link the rows together, so keep them as they are. Totals is for reading only.',
        ],
      ],
    },
    {
      name: TAB.members,
      rows: [
        [H.memberId, 'Name', 'Code', 'Role', 'Status', 'Default share'],
        ...backup.members.map((m) => [m.id, m.name, m.code, m.role, m.status, m.default_share ?? '']),
      ],
    },
    {
      name: TAB.expenses,
      rows: [
        [H.expenseId, 'Date', 'Title', 'Category', H.amount, 'Split', 'Notes'],
        ...backup.expenses.map((e) => [
          e.id,
          e.expense_date,
          e.title,
          e.category,
          rupees(e.amount_paise),
          SPLIT_LABEL[e.mode],
          e.notes ?? '',
        ]),
      ],
    },
    {
      name: TAB.payers,
      rows: [
        [H.expenseId, 'Expense', H.memberId, 'Member', H.amount],
        ...backup.expenses.flatMap((e) =>
          e.payers.map((p) => [e.id, e.title, p.member_id, nameOf(p.member_id), rupees(p.amount_paise)]),
        ),
      ],
    },
    {
      name: TAB.shares,
      rows: [
        [H.expenseId, 'Expense', H.memberId, 'Member', 'Kind', 'Ratio', H.amount],
        ...backup.expenses.flatMap((e) =>
          e.shares.map((s) => [
            e.id,
            titles.get(e.id) ?? '',
            s.member_id,
            nameOf(s.member_id),
            s.kind === 'fixed' ? 'Fixed' : 'Ratio',
            s.kind === 'ratio' ? (s.ratio ?? '') : '',
            rupees(s.amount_paise),
          ]),
        ),
      ],
    },
    {
      name: TAB.payments,
      rows: [
        [
          H.paymentId,
          'Paid on',
          'For month',
          'From ID',
          'From',
          'To ID',
          'To',
          H.amount,
          'Method',
          'Reference',
          'Note',
          'Status',
          'Void reason',
        ],
        ...backup.payments.map((p) => [
          p.id,
          p.paid_on,
          p.month,
          p.from_member_id,
          nameOf(p.from_member_id),
          p.to_member_id,
          nameOf(p.to_member_id),
          rupees(p.amount_paise),
          p.method,
          p.reference ?? '',
          p.note ?? '',
          p.voided ? 'Voided' : 'Active',
          p.void_reason ?? '',
        ]),
      ],
    },
    { name: TAB.months, rows: [['Month'], ...backup.closed_months.map((m) => [m])] },
    {
      name: TAB.totals,
      rows: [
        ['Member', 'Paid (₹)', 'Share (₹)', 'Payments made (₹)', 'Payments received (₹)'],
        ...backup.members.map((m) => {
          const t = totals.get(m.id) ?? { paid: 0n, share: 0n, sent: 0n, received: 0n };
          return [
            m.name,
            paiseToDecimal(t.paid),
            paiseToDecimal(t.share),
            paiseToDecimal(t.sent),
            paiseToDecimal(t.received),
          ];
        }),
      ],
    },
  ];
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; errors: string[] };

const MAX_ERRORS = 8;

/** Reads tabs (as the Apps Script returns them: name → rows of text) back into a backup. */
export function parseTabs(tabs: Record<string, unknown>): ParseResult {
  const errors: string[] = [];
  const fail = (message: string) => {
    if (errors.length < MAX_ERRORS) errors.push(message);
  };

  const table = (name: string, required: string[]) => {
    const raw = tabs[name];
    if (!Array.isArray(raw) || raw.length === 0) {
      fail(`The ${name} tab is missing or empty.`);
      return null;
    }
    const rows = raw.map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? '' : String(c).trim())) : []));
    const header = rows[0] ?? [];
    const index = new Map(header.map((h, i) => [h, i]));
    const missing = required.filter((h) => !index.has(h));
    if (missing.length) {
      fail(`The ${name} tab has no ${missing.map((m) => `"${m}"`).join(', ')} column.`);
      return null;
    }
    const body = rows
      .slice(1)
      .map((cells, i) => ({ cells, line: i + 2 }))
      .filter(({ cells }) => cells.some((c) => c !== ''));
    const get = (cells: string[], column: string) => {
      const i = index.get(column);
      return i === undefined ? '' : (cells[i] ?? '');
    };
    return { body, get };
  };

  const money = (text: string, where: string, allowZero = false): string | null => {
    if (allowZero && /^[₹\s]*0+(\.0{1,2})?$/.test(text)) return '0';
    const parsed = parseRupees(text);
    if (!parsed.ok) {
      fail(`${where}: "${text}" is not an amount in rupees (like 249.50).`);
      return null;
    }
    return parsed.paise.toString();
  };

  // About
  const about = new Map<string, string>();
  const aboutRaw = tabs[TAB.about];
  if (Array.isArray(aboutRaw)) {
    for (const row of aboutRaw) {
      if (Array.isArray(row) && row.length >= 2)
        about.set(String(row[0]).trim(), String(row[1] ?? '').trim());
    }
  }
  const groupId = about.get('Group ID') ?? '';
  if (!groupId) fail('The About tab has no Group ID. This does not look like a FairSplit backup.');

  // Members
  const members: BackupMember[] = [];
  const mt = table(TAB.members, [H.memberId, 'Name', 'Code']);
  if (mt) {
    for (const { cells, line } of mt.body) {
      const id = mt.get(cells, H.memberId);
      if (!id) fail(`Members row ${String(line)}: the Member ID is empty.`);
      members.push({
        id,
        name: mt.get(cells, 'Name'),
        code: mt.get(cells, 'Code'),
        role: mt.get(cells, 'Role'),
        status: mt.get(cells, 'Status'),
        default_share: mt.get(cells, 'Default share') || null,
      });
    }
  }

  // Paid by and Shares, grouped by expense
  const payers = new Map<string, BackupPayer[]>();
  const pt = table(TAB.payers, [H.expenseId, H.memberId, H.amount]);
  if (pt) {
    for (const { cells, line } of pt.body) {
      const amount = money(pt.get(cells, H.amount), `Paid by row ${String(line)}`);
      if (amount === null) continue;
      const list = payers.get(pt.get(cells, H.expenseId)) ?? [];
      list.push({ member_id: pt.get(cells, H.memberId), amount_paise: amount });
      payers.set(pt.get(cells, H.expenseId), list);
    }
  }

  const shares = new Map<string, BackupShare[]>();
  const st = table(TAB.shares, [H.expenseId, H.memberId, 'Kind', 'Ratio', H.amount]);
  if (st) {
    for (const { cells, line } of st.body) {
      const kind = st.get(cells, 'Kind').toLowerCase();
      const where = `Shares row ${String(line)}`;
      let share: BackupShare | null = null;
      if (kind === 'fixed') {
        const amount = money(st.get(cells, H.amount), where, true);
        if (amount !== null)
          share = { member_id: st.get(cells, H.memberId), kind: 'fixed', amount_paise: amount, ratio: null };
      } else if (kind === 'ratio') {
        const ratio = st.get(cells, 'Ratio');
        if (!/^\d{1,7}(\.\d{1,4})?$/.test(ratio) || Number(ratio) <= 0) {
          fail(`${where}: the ratio "${ratio}" must be a number above zero (like 1 or 1.5).`);
        } else {
          share = { member_id: st.get(cells, H.memberId), kind: 'ratio', amount_paise: '0', ratio };
        }
      } else {
        fail(`${where}: Kind must be Fixed or Ratio.`);
      }
      if (!share) continue;
      const list = shares.get(st.get(cells, H.expenseId)) ?? [];
      list.push(share);
      shares.set(st.get(cells, H.expenseId), list);
    }
  }

  // Expenses
  const expenses: BackupExpense[] = [];
  const et = table(TAB.expenses, [H.expenseId, 'Date', 'Title', 'Category', H.amount]);
  if (et) {
    for (const { cells, line } of et.body) {
      const id = et.get(cells, H.expenseId);
      const where = `Expenses row ${String(line)}`;
      if (!id) {
        fail(`${where}: the Expense ID is empty.`);
        continue;
      }
      const amount = money(et.get(cells, H.amount), where);
      if (amount === null) continue;
      const split = et.get(cells, 'Split').toLowerCase();
      expenses.push({
        id,
        expense_date: et.get(cells, 'Date'),
        title: et.get(cells, 'Title'),
        category: et.get(cells, 'Category').toLowerCase(),
        notes: et.get(cells, 'Notes') || null,
        amount_paise: amount,
        mode: split === 'percent' ? 'percent' : 'shares',
        payers: payers.get(id) ?? [],
        shares: shares.get(id) ?? [],
      });
    }
  }
  const known = new Set(expenses.map((e) => e.id));
  for (const id of [...payers.keys(), ...shares.keys()]) {
    if (!known.has(id)) fail(`Paid by or Shares mentions expense ${id}, which is not in the Expenses tab.`);
  }

  // Payments
  const payments: BackupPayment[] = [];
  const yt = table(TAB.payments, [
    H.paymentId,
    'Paid on',
    'For month',
    'From ID',
    'To ID',
    H.amount,
    'Method',
  ]);
  if (yt) {
    for (const { cells, line } of yt.body) {
      const amount = money(yt.get(cells, H.amount), `Payments row ${String(line)}`);
      if (amount === null) continue;
      const status = yt.get(cells, 'Status').toLowerCase();
      payments.push({
        id: yt.get(cells, H.paymentId),
        paid_on: yt.get(cells, 'Paid on'),
        month: yt.get(cells, 'For month'),
        from_member_id: yt.get(cells, 'From ID'),
        to_member_id: yt.get(cells, 'To ID'),
        amount_paise: amount,
        method: yt.get(cells, 'Method').toLowerCase(),
        reference: yt.get(cells, 'Reference') || null,
        note: yt.get(cells, 'Note') || null,
        voided: status === 'voided',
        void_reason: yt.get(cells, 'Void reason') || null,
      });
    }
  }

  // Closed months
  const closed: string[] = [];
  const ct = table(TAB.months, ['Month']);
  if (ct) for (const { cells } of ct.body) closed.push(ct.get(cells, 'Month'));

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    backup: {
      format: Number(about.get('Format') ?? BACKUP_FORMAT),
      group: { id: groupId, code: about.get('Group code') ?? '', name: about.get('Group name') ?? '' },
      members,
      expenses,
      payments,
      closed_months: closed,
    },
  };
}
