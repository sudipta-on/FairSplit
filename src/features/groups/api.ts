/**
 * Group data for moderators and members. Every call goes to a database function that checks the
 * caller's membership and role; nothing here is trusted for permissions. Amounts arrive as strings
 * and become bigint paise, so no floating-point number ever holds money.
 */
import { requireSupabase } from '@/services/supabase';
import type { ServerSplit } from './split';

export type Role = 'moderator' | 'member';
export type MemberStatus = 'invited' | 'active' | 'inactive';

export const CATEGORIES = [
  'food',
  'groceries',
  'rent',
  'utilities',
  'travel',
  'shopping',
  'entertainment',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export type SplitMethod = 'equal' | 'shares' | 'percent' | 'exact' | 'exact_rest';
export const splitMethodLabel: Record<SplitMethod, string> = {
  equal: 'Split equally',
  shares: 'Split by shares',
  percent: 'Split by percentage',
  exact: 'Exact amounts',
  exact_rest: 'Exact amounts, rest equally',
};

export interface GroupSummary {
  id: string;
  code: string;
  name: string;
  status: 'active' | 'suspended' | 'archived';
  role: Role;
  memberId: string;
  memberCount: number;
  monthTotal: bigint;
  myBalance: bigint;
}

/** What a moderator picks in the role menu. Collector = a member who collects payments. */
export type RoleChoice = 'member' | 'collector' | 'moderator';
export const roleLabel: Record<RoleChoice, string> = {
  member: 'Member',
  collector: 'Collector',
  moderator: 'Moderator',
};

/** none: no sign-in yet; temporary: hasn't chosen their own MPIN/password; ready: signs in. */
export type LoginState = 'none' | 'temporary' | 'ready';

export interface Member {
  id: string;
  name: string;
  code: string;
  role: Role;
  status: MemberStatus;
  avatarId: string | null;
  hasAccount: boolean;
  /** Default ratio for new expenses, as a decimal string ("1", "1.5"). */
  defaultShare: string;
  /** Only returned to moderators. */
  email: string | null;
  username: string | null;
  loginState: LoginState | null;
}

export interface Line {
  memberId: string;
  amount: bigint;
}

export interface Expense {
  id: string;
  title: string;
  category: Category;
  notes: string | null;
  amount: bigint;
  date: string;
  method: SplitMethod;
  spec: { mode?: string; fixed?: Record<string, string>; weights?: Record<string, string> };
  version: number;
  createdAt: string;
  updatedAt: string;
  payers: Line[];
  /** Everyone's shares for moderators; only the viewer's own share for members. */
  shares: (Line & { kind: 'fixed' | 'weighted'; weight: string | null })[];
  /** How many people the expense is split between (members get this without the other shares). */
  shareCount: number;
}

export interface Dashboard {
  group: {
    id: string;
    code: string;
    name: string;
    status: 'active' | 'suspended' | 'archived';
    settlementMode: 'peer_to_peer' | 'collector';
    defaultPayerId: string | null;
    collectorId: string | null;
    collectorUpi: string | null;
    collectorPayeeName: string | null;
  };
  me: { memberId: string; role: Role };
  month: string;
  closedAt: string | null;
  members: Member[];
  expenses: Expense[];
  activity: Map<string, MonthActivity>;
  balances: Map<string, bigint>;
  /** Payments recorded for this month (moderators see all; members only their own). */
  settlements: Settlement[];
}

/** One member's month: expenses paid and shared, payments sent and received, balance coming in. */
export interface MonthActivity {
  paid: bigint;
  share: bigint;
  sent: bigint;
  received: bigint;
  /** Balance from earlier months: positive means they were owed, negative that they owed. */
  opening: bigint;
}

export const noActivity: MonthActivity = { paid: 0n, share: 0n, sent: 0n, received: 0n, opening: 0n };

export type PaymentMethod = 'upi' | 'cash' | 'bank' | 'other';
export const paymentMethodLabel: Record<PaymentMethod, string> = {
  upi: 'UPI',
  cash: 'Cash',
  bank: 'Bank transfer',
  other: 'Other',
};

export interface Settlement {
  id: string;
  fromId: string;
  toId: string;
  amount: bigint;
  paidOn: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

/** A member's line in the monthly ledger. Due is what they still owe at the end of the month. */
export interface LedgerRow {
  memberId: string;
  /** Owed coming into the month (0 if they were owed or settled). */
  previousDue: bigint;
  /** Positive balance coming in (money the group owes them). */
  previousCredit: bigint;
  share: bigint;
  /** Expenses they paid for this month. */
  paid: bigint;
  /** Payments they made this month (net of anything they received). */
  credits: bigint;
  closing: bigint;
  due: bigint;
}

export function ledgerRow(memberId: string, a: MonthActivity): LedgerRow {
  const credits = a.sent - a.received;
  const closing = a.opening + a.paid - a.share + credits;
  return {
    memberId,
    previousDue: a.opening < 0n ? -a.opening : 0n,
    previousCredit: a.opening > 0n ? a.opening : 0n,
    share: a.share,
    paid: a.paid,
    credits,
    closing,
    due: closing < 0n ? -closing : 0n,
  };
}

/**
 * Where a member stands at month end: they owe (due), the group owes them (refund), or nothing
 * either way (settled). "Settled" only ever means zero.
 */
export type BalanceKind = 'due' | 'refund' | 'settled';

export function balanceStatus(row: Pick<LedgerRow, 'closing'>): { kind: BalanceKind; amount: bigint } {
  if (row.closing < 0n) return { kind: 'due', amount: -row.closing };
  if (row.closing > 0n) return { kind: 'refund', amount: row.closing };
  return { kind: 'settled', amount: 0n };
}

export interface HistoryMonth {
  month: string;
  total: bigint;
  count: number;
  closedAt: string | null;
  myShare: bigint;
}

export interface ExpenseVersion {
  version: number;
  action: 'created' | 'edited' | 'deleted';
  createdAt: string;
  by: string | null;
  snapshot: { title: string; amount_paise: string; split_method: SplitMethod; expense_date: string };
}

type Raw = Record<string, unknown>;
const big = (value: unknown) => BigInt(typeof value === 'string' || typeof value === 'number' ? value : 0);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

/** Calls a database function; its error message is already written for people. */
export async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const result: { data: unknown; error: { message: string } | null } = await requireSupabase().rpc(
    name,
    args,
  );
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

export const groupKeys = {
  all: ['groups'] as const,
  list: () => ['groups', 'list'] as const,
  dashboard: (groupId: string, month: string) => ['groups', groupId, 'dashboard', month] as const,
  history: (groupId: string) => ['groups', groupId, 'history'] as const,
  expense: (expenseId: string) => ['expense', expenseId, 'history'] as const,
  account: ['account'] as const,
};

export async function fetchMyGroups(): Promise<GroupSummary[]> {
  const rows = await rpc<Raw[]>('my_groups');
  return rows.map((g) => ({
    id: text(g.id),
    code: text(g.code),
    name: text(g.name),
    status: g.status as GroupSummary['status'],
    role: g.role as Role,
    memberId: text(g.member_id),
    memberCount: Number(g.member_count),
    monthTotal: big(g.month_total),
    myBalance: big(g.my_balance),
  }));
}

function parseMember(m: Raw): Member {
  return {
    id: text(m.id),
    name: text(m.display_name),
    code: text(m.member_code),
    role: m.role as Role,
    status: m.status as MemberStatus,
    avatarId: textOrNull(m.avatar_id),
    hasAccount: m.has_account === true,
    defaultShare: shareText(m.default_share),
    email: textOrNull(m.contact_email),
    username: textOrNull(m.username),
    loginState: textOrNull(m.login_state) as LoginState | null,
  };
}

/** "2.00" → "2", "1.50" → "1.5". */
function shareText(value: unknown): string {
  const n = Number(typeof value === 'string' || typeof value === 'number' ? value : 1);
  return Number.isFinite(n) && n > 0 ? String(n) : '1';
}

/** The role menu value for a member: moderators stay Moderator even when they also collect. */
export function roleChoice(member: Member, collectorId: string | null): RoleChoice {
  if (member.role === 'moderator') return 'moderator';
  return member.id === collectorId ? 'collector' : 'member';
}

function stringMap(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

function parseSpec(value: unknown): Expense['spec'] {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Raw;
  return {
    ...(typeof raw.mode === 'string' ? { mode: raw.mode } : {}),
    fixed: stringMap(raw.fixed),
    weights: Object.fromEntries(Object.entries(stringMap(raw.weights)).map(([k, v]) => [k, shareText(v)])),
  };
}

function parseExpense(e: Raw): Expense {
  return {
    id: text(e.id),
    title: text(e.title),
    category: e.category as Category,
    notes: textOrNull(e.notes),
    amount: big(e.amount_paise),
    date: text(e.expense_date),
    method: e.split_method as SplitMethod,
    spec: parseSpec(e.split_spec),
    version: Number(e.version),
    createdAt: text(e.created_at),
    updatedAt: text(e.updated_at),
    payers: ((e.payers ?? []) as Raw[]).map((p) => ({
      memberId: text(p.member_id),
      amount: big(p.amount_paise),
    })),
    shares: ((e.shares ?? []) as Raw[]).map((s) => ({
      memberId: text(s.member_id),
      amount: big(s.amount_paise),
      kind: s.kind as 'fixed' | 'weighted',
      // The database returns numeric(…, 4) as "1.0000"; show and compare it as "1".
      weight: s.weight === null || s.weight === undefined ? null : shareText(s.weight),
    })),
    shareCount:
      typeof e.share_count === 'number' || typeof e.share_count === 'string'
        ? Number(e.share_count)
        : ((e.shares ?? []) as Raw[]).length,
  };
}

export async function fetchDashboard(groupId: string, month: string): Promise<Dashboard> {
  const d = await rpc<Raw>('group_dashboard', { target_group: groupId, target_month: month });
  const g = d.group as Raw;
  const me = d.me as Raw;
  return {
    group: {
      id: text(g.id),
      code: text(g.code),
      name: text(g.name),
      status: g.status as Dashboard['group']['status'],
      settlementMode: g.settlement_mode as Dashboard['group']['settlementMode'],
      defaultPayerId: textOrNull(g.default_payer_member_id),
      collectorId: textOrNull(g.collector_member_id),
      collectorUpi: textOrNull(g.collector_upi),
      collectorPayeeName: textOrNull(g.collector_payee_name),
    },
    me: { memberId: text(me.member_id), role: me.role as Role },
    month: text(d.month),
    closedAt: d.month_closed ? text((d.month_closed as Raw).closed_at) : null,
    members: ((d.members ?? []) as Raw[]).map(parseMember),
    expenses: ((d.expenses ?? []) as Raw[]).map(parseExpense),
    activity: new Map(
      ((d.month_activity ?? []) as Raw[]).map((a) => [
        text(a.member_id),
        {
          paid: big(a.paid),
          share: big(a.share),
          sent: big(a.sent),
          received: big(a.received),
          opening: big(a.opening),
        },
      ]),
    ),
    balances: new Map(((d.balances ?? []) as Raw[]).map((b) => [text(b.member_id), big(b.balance)])),
    settlements: ((d.settlements ?? []) as Raw[]).map((x) => ({
      id: text(x.id),
      fromId: text(x.from_member_id),
      toId: text(x.to_member_id),
      amount: big(x.amount_paise),
      paidOn: text(x.paid_on),
      method: x.method as PaymentMethod,
      reference: textOrNull(x.reference),
      note: textOrNull(x.note),
      createdAt: text(x.created_at),
      voidedAt: textOrNull(x.voided_at),
      voidReason: textOrNull(x.void_reason),
    })),
  };
}

export interface NewSettlement {
  groupId: string;
  fromId: string;
  toId: string;
  amount: bigint;
  month: string;
  paidOn: string;
  method: PaymentMethod;
  reference: string;
  note: string;
}

/** Records a payment a moderator has checked. Nothing is ever recorded automatically. */
export function recordSettlement(s: NewSettlement) {
  return rpc<string>('record_settlement', {
    target_group: s.groupId,
    from_member: s.fromId,
    to_member: s.toId,
    amount_paise: s.amount.toString(),
    target_month: s.month,
    paid_on: s.paidOn,
    method: s.method,
    reference: s.reference.trim() || null,
    note: s.note.trim() || null,
  });
}

export function voidSettlement(id: string, reason: string) {
  return rpc<null>('void_settlement', { target_settlement: id, reason });
}

export async function fetchHistory(groupId: string): Promise<HistoryMonth[]> {
  const rows = await rpc<Raw[]>('group_history', { target_group: groupId });
  return rows.map((r) => ({
    month: text(r.month),
    total: big(r.total),
    count: Number(r.count),
    closedAt: textOrNull(r.closed_at),
    myShare: big(r.my_share),
  }));
}

export async function fetchExpenseHistory(expenseId: string): Promise<ExpenseVersion[]> {
  const rows = await rpc<Raw[]>('expense_history', { target_expense: expenseId });
  return rows.map((r) => ({
    version: Number(r.version),
    action: r.action as ExpenseVersion['action'],
    createdAt: text(r.created_at),
    by: textOrNull(r.by),
    snapshot: r.snapshot as ExpenseVersion['snapshot'],
  }));
}

export interface ExpenseInput {
  groupId: string;
  expenseId: string | null;
  expectedVersion: number | null;
  title: string;
  /** Categories are no longer shown; kept for the database column. */
  category?: Category;
  notes: string;
  amount: bigint;
  date: string;
  split: ServerSplit;
  payers: { member_id: string; amount_paise: string }[];
}

export function saveExpense(input: ExpenseInput) {
  return rpc<{ id: string; version: number }>('save_expense', {
    target_group: input.groupId,
    target_expense: input.expenseId,
    expected_version: input.expectedVersion,
    title: input.title,
    category: input.category ?? 'other',
    notes: input.notes,
    // Under 2^53 by the ₹10,00,000 limit, so a JSON number is exact.
    amount_paise: Number(input.amount),
    expense_date: input.date,
    split: input.split,
    payers: input.payers,
  });
}

export function deleteExpense(expenseId: string, version: number) {
  return rpc<null>('delete_expense', { target_expense: expenseId, expected_version: version });
}

export function setMonthClosed(groupId: string, month: string, closed: boolean) {
  return rpc<null>('set_month_closed', { target_group: groupId, target_month: month, closed });
}

export function setDefaultPayer(groupId: string, memberId: string | null) {
  return rpc<null>('set_default_payer', { target_group: groupId, payer: memberId });
}

/** The payee name UPI apps show: the server sets it to "<group name> FairSplit". */
export function payeeNameFor(groupName: string): string {
  return `${groupName.trim().slice(0, 50)} FairSplit`;
}

export function setCollectorSettings(groupId: string, collectorId: string | null, upi: string) {
  return rpc<null>('set_collector_settings', {
    target_group: groupId,
    collector: collectorId,
    upi: upi.trim() || null,
    // The server keeps the payee name in step with the group name.
    payee: null,
  });
}

/** Moderators rename their group; the server trims it and checks 2 to 60 characters. */
export function renameGroup(groupId: string, name: string) {
  return rpc<string>('rename_group', { target_group: groupId, new_name: name });
}

export interface MemberUpdate {
  name: string;
  email: string;
  active: boolean;
  role: RoleChoice;
  share: number;
}

export function updateMember(memberId: string, u: MemberUpdate) {
  return rpc<{ needs_login: boolean }>('moderator_update_member', {
    target_member: memberId,
    new_name: u.name,
    new_email: u.email,
    active: u.active,
    new_role: u.role,
    new_share: u.share,
  });
}

/** What a new or reset sign-in looks like. `pin` is shown once and never stored anywhere. */
export interface LoginResult {
  username: string;
  pin: string | null;
  emailed: boolean;
  method: 'pin' | 'password';
}

interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
  id?: string;
  login?: LoginResult | null;
  loginError?: string;
  mail?: { sent: number; configured: boolean } | null;
}

/** Turns a failed Edge Function call into an Error with the server's message for people. */
async function functionCall(name: string, body: Record<string, unknown>): Promise<ActionResult> {
  const result: { data: ActionResult | null; error: Error | null } =
    await requireSupabase().functions.invoke<ActionResult>(name, { body });
  const { data, error } = result;
  if (error) {
    // Non-2xx answers carry a JSON body with a message written for people.
    const context = (error as { context?: Response }).context;
    const details = context ? ((await context.json().catch(() => null)) as ActionResult | null) : null;
    throw new Error(details?.message ?? "Couldn't reach the server. Try again.");
  }
  if (!data?.ok) throw new Error(data?.message ?? 'That didn’t work. Try again.');
  return data;
}

export interface NewMember {
  name: string;
  email: string;
  role: RoleChoice;
  share: number;
}

export function addMember(groupId: string, m: NewMember) {
  return functionCall('group-actions', {
    action: 'add_member',
    groupId,
    name: m.name,
    email: m.email.trim() || null,
    role: m.role,
    share: m.share,
  });
}

/** Creates a sign-in for a member who doesn't have one yet. */
export function setupMemberLogin(memberId: string) {
  return functionCall('group-actions', { action: 'setup_login', memberId });
}

/** Two-step reset: `secret` is the moderator's own password or MPIN, checked on the server. */
export function resetMemberLogin(memberId: string, secret: string) {
  return functionCall('group-actions', { action: 'reset_login', memberId, secret });
}

/** The administrator's two-step reset (admin-actions). */
export function adminResetMemberLogin(memberId: string, secret: string) {
  return functionCall('admin-actions', { action: 'reset_login', memberId, secret });
}

/** The administrator's two-step group deletion (admin-actions). */
export function adminDeleteGroup(groupId: string, confirmName: string, secret: string) {
  return functionCall('admin-actions', { action: 'delete_group', groupId, confirmName, secret });
}

// ---------------------------------------------------------------------------------------------
// Bills
// ---------------------------------------------------------------------------------------------

export interface Bill {
  groupName: string;
  groupCode: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  month: string;
  /** Positive: they were owed money coming into the month; negative: they owed. */
  previousBalance: bigint;
  monthShare: bigint;
  monthPaid: bigint;
  /** Payments they made this month, and any they received. */
  monthCredits: bigint;
  monthReceived: bigint;
  closingBalance: bigint;
  /** What they should pay now (0 when they owe nothing). */
  due: bigint;
  monthClosed: boolean;
  collector: { memberId: string; name: string; upi: string | null; payeeName: string } | null;
  lines: { title: string; date: string; total: bigint; share: bigint; paid: bigint }[];
  payments: {
    date: string;
    amount: bigint;
    method: PaymentMethod;
    direction: 'sent' | 'received';
    other: string;
  }[];
  generatedAt: string;
  expiresAt: string | null;
  /** True for a bill the moderator generated (what members see); false for the live draft. */
  published: boolean;
}

export function parseBill(b: Raw): Bill {
  const group = (b.group ?? {}) as Raw;
  const member = (b.member ?? {}) as Raw;
  const collector = b.collector as Raw | null;
  return {
    groupName: text(group.name),
    groupCode: text(group.code),
    memberId: text(member.id),
    memberName: text(member.name),
    memberCode: text(member.code),
    month: text(b.month),
    previousBalance: big(b.previous_balance),
    monthShare: big(b.month_share),
    monthPaid: big(b.month_paid),
    monthCredits: big(b.month_credits),
    monthReceived: big(b.month_received),
    closingBalance: big(b.closing_balance),
    due: big(b.due),
    monthClosed: b.month_closed === true,
    collector: collector
      ? {
          memberId: text(collector.member_id),
          name: text(collector.name),
          upi: textOrNull(collector.upi),
          payeeName: text(collector.payee_name),
        }
      : null,
    lines: ((b.lines ?? []) as Raw[]).map((l) => ({
      title: text(l.title),
      date: text(l.date),
      total: big(l.total),
      share: big(l.share),
      paid: big(l.paid),
    })),
    payments: ((b.payments ?? []) as Raw[]).map((x) => ({
      date: text(x.date),
      amount: big(x.amount),
      method: x.method as PaymentMethod,
      direction: x.direction === 'received' ? ('received' as const) : ('sent' as const),
      other: text(x.other),
    })),
    generatedAt: text(b.generated_at),
    expiresAt: textOrNull(b.expires_at),
    published: b.published === true,
  };
}

export async function fetchBill(memberId: string, month: string): Promise<Bill> {
  return parseBill(await rpc<Raw>('member_bill', { target_member: memberId, target_month: month }));
}

/**
 * The bill a member sees: the one generated for `month`, or the latest generated before it.
 * `status` is 'none' when the moderator hasn't generated any bill for them yet.
 */
export interface PublishedBill {
  status: 'current' | 'previous' | 'none';
  bill: Bill | null;
}

export async function fetchPublishedBill(memberId: string, month: string): Promise<PublishedBill> {
  const r = await rpc<Raw>('published_bill', { target_member: memberId, target_month: month });
  const status = r.status === 'current' || r.status === 'previous' ? r.status : 'none';
  return { status, bill: status === 'none' || !r.bill ? null : parseBill(r.bill as Raw) };
}

export interface BillRun {
  generatedAt: string | null;
  times: number;
  by: string | null;
  /** Expenses or members changed after the bills were generated. */
  changed: boolean;
}

export const billRunKey = (groupId: string, month: string) => ['bill-run', groupId, month] as const;

export async function fetchBillRun(groupId: string, month: string): Promise<BillRun> {
  const r = await rpc<Raw>('bill_run_status', { target_group: groupId, target_month: month });
  return {
    generatedAt: textOrNull(r.generated_at),
    times: Number(r.times ?? 0),
    by: textOrNull(r.by),
    changed: r.changed === true,
  };
}

export async function generateBills(groupId: string, month: string) {
  const r = await rpc<Raw>('generate_bills', { target_group: groupId, target_month: month });
  return { members: Number(r.members ?? 0), times: Number(r.times ?? 1) };
}

export function createBillLink(memberId: string, month: string) {
  return rpc<{ token: string; expires_at: string }>('create_bill_link', {
    target_member: memberId,
    target_month: month,
  });
}

/** Anyone with the link can call this (no sign-in). Null when the link is wrong or expired. */
export async function fetchPublicBill(token: string): Promise<Bill | null> {
  const data = await rpc<Raw | null>('public_bill', { link_token: token });
  return data ? parseBill(data) : null;
}

// ---------------------------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------------------------

export interface Account {
  /** Null for members added without an email. */
  email: string | null;
  username: string | null;
  /** True when this account signs in with an MPIN rather than a password. */
  hasPin: boolean;
  /** The platform administrator signs in with a password only. */
  isStaffAdmin: boolean;
  phone: string | null;
  /** Whether the group can see this person's phone and email. */
  shareContact: boolean;
  /** An email change waiting for its code, so the code step survives a reload. */
  pendingEmail: { email: string; expiresAt: string } | null;
  name: string | null;
  avatarId: string | null;
  memberships: { groupId: string; groupName: string; role: Role; memberId: string }[];
}

export async function fetchAccount(): Promise<Account> {
  const a = await rpc<Raw>('my_account');
  return {
    email: textOrNull(a.email),
    username: textOrNull(a.username),
    hasPin: a.has_pin === true,
    isStaffAdmin: a.is_staff_admin === true,
    phone: textOrNull(a.phone),
    shareContact: a.share_contact === true,
    pendingEmail:
      a.pending_email && typeof a.pending_email === 'object'
        ? {
            email: text((a.pending_email as Raw).email),
            expiresAt: text((a.pending_email as Raw).expires_at),
          }
        : null,
    name: textOrNull(a.display_name),
    avatarId: textOrNull(a.avatar_id),
    memberships: ((a.memberships ?? []) as Raw[]).map((m) => ({
      groupId: text(m.group_id),
      groupName: text(m.group_name),
      role: m.role as Role,
      memberId: text(m.member_id),
    })),
  };
}

export function updateUsername(username: string) {
  return rpc<string | null>('update_my_username', { new_username: username });
}

export function updateProfile(name: string, avatarId: string | null) {
  return rpc<null>('update_my_profile', { new_name: name, new_avatar: avatarId });
}

export type UsernameStatus = 'ok' | 'yours' | 'taken' | 'invalid';

/** Checks a username before it is saved (the save checks again). */
export function checkUsername(candidate: string) {
  return rpc<UsernameStatus>('username_status', { candidate });
}

export function updateContact(phone: string, share: boolean) {
  return rpc<null>('update_my_contact', { new_phone: phone.trim() || null, share });
}

/** Sets or changes the MPIN, confirmed on the server with the current password or MPIN. */
export async function setOwnPin(current: string, newPin: string) {
  const r = (await functionCall('account-actions', {
    action: 'set_pin',
    current,
    newPin,
  })) as ActionResult & {
    username?: string;
  };
  return r.username ?? null;
}

/** Sets or changes the password, confirmed on the server with the current password or MPIN. */
export async function setOwnPassword(current: string, newPassword: string) {
  await functionCall('account-actions', { action: 'set_password', current, newPassword });
}

/** Sends a 6-digit code to a new email address. Returns whether the email went out right away. */
export async function startEmailChange(current: string, email: string) {
  const r = await functionCall('account-actions', { action: 'email_start', current, email });
  return (r.mail?.sent ?? 0) > 0;
}

/** Sends a new code to the address of the pending change. */
export async function resendEmailCode() {
  const r = await functionCall('account-actions', { action: 'email_resend' });
  return (r.mail?.sent ?? 0) > 0;
}

/** "Use a different email": drops the pending change. */
export function cancelEmailChange() {
  return rpc<null>('cancel_email_change');
}

export async function confirmEmailChange(code: string) {
  const r = (await functionCall('account-actions', { action: 'email_confirm', code })) as ActionResult & {
    email?: string;
  };
  return r.email ?? null;
}

// ---------------------------------------------------------------------------------------------
// Directory, alerts and reimbursement requests
// ---------------------------------------------------------------------------------------------

export interface DirectoryPerson {
  id: string;
  name: string;
  avatarId: string | null;
  tag: RoleChoice;
  isMe: boolean;
  /** Only when that person chose to share their contact details. */
  phone: string | null;
  email: string | null;
}

export async function fetchDirectory(groupId: string): Promise<DirectoryPerson[]> {
  const rows = await rpc<Raw[]>('group_directory', { target_group: groupId });
  return rows.map((p) => ({
    id: text(p.id),
    name: text(p.name),
    avatarId: textOrNull(p.avatar_id),
    tag: p.tag === 'moderator' || p.tag === 'collector' ? p.tag : 'member',
    isMe: p.is_me === true,
    phone: textOrNull(p.phone),
    email: textOrNull(p.email),
  }));
}

export type AlertKind = 'reimbursement_request' | 'reimbursement_update' | 'payment_recorded' | 'bill_ready';

export interface Alert {
  id: string;
  groupId: string | null;
  groupName: string | null;
  kind: AlertKind;
  title: string;
  body: string | null;
  createdAt: string;
  read: boolean;
  /** For bill and payment alerts: the month (YYYY-MM-01) they are about. */
  month: string | null;
  /** For reimbursement requests: what the member asked for and whether it was answered. */
  request: {
    id: string;
    memberId: string;
    amount: bigint;
    title: string;
    spentOn: string;
    status: 'open' | 'added' | 'declined';
  } | null;
}

export interface Alerts {
  unread: number;
  items: Alert[];
}

export function parseAlerts(raw: Raw): Alerts {
  return {
    unread: Number(raw.unread ?? 0),
    items: ((raw.items ?? []) as Raw[]).map((n) => {
      const d = (n.data ?? {}) as Raw;
      const kind = n.kind as AlertKind;
      return {
        id: text(n.id),
        groupId: textOrNull(n.group_id),
        groupName: textOrNull(n.group_name),
        kind,
        title: text(n.title),
        body: textOrNull(n.body),
        createdAt: text(n.created_at),
        read: n.read_at !== null && n.read_at !== undefined,
        month: textOrNull(d.month),
        request:
          kind === 'reimbursement_request'
            ? {
                id: text(d.request_id),
                memberId: text(d.member_id),
                amount: big(d.amount_paise),
                title: text(d.title),
                spentOn: text(d.spent_on),
                status: d.status === 'added' || d.status === 'declined' ? d.status : 'open',
              }
            : null,
      };
    }),
  };
}

export const alertKeys = { mine: ['alerts'] as const };

export async function fetchAlerts(): Promise<Alerts> {
  return parseAlerts(await rpc<Raw>('my_notifications'));
}

/** Marks the given alerts read, or all of them when `ids` is null. */
export function markAlertsRead(ids: string[] | null) {
  return rpc<null>('mark_notifications_read', { ids });
}

export interface NewReimbursement {
  groupId: string;
  amount: bigint;
  title: string;
  spentOn: string;
  message: string;
}

export function requestReimbursement(r: NewReimbursement) {
  return rpc<string>('request_reimbursement', {
    target_group: r.groupId,
    amount_paise: r.amount.toString(),
    title: r.title,
    spent_on: r.spentOn,
    message: r.message.trim() || null,
  });
}

export function resolveReimbursement(requestId: string, outcome: 'added' | 'declined', reply: string) {
  return rpc<null>('resolve_reimbursement', {
    target_request: requestId,
    outcome,
    reply: reply.trim() || null,
  });
}

/** Changes the caller's MPIN: 'ok', 'wrong' (current MPIN is wrong) or 'locked'. */
export function setMyPin(currentPin: string, newPin: string) {
  return rpc<'ok' | 'wrong' | 'locked'>('set_my_pin', { current_pin: currentPin, new_pin: newPin });
}

// ---------------------------------------------------------------------------------------------
// Months (India time, since every group is in Asia/Kolkata)
// ---------------------------------------------------------------------------------------------

/** "2026-12-01" for the current month in India. */
export function currentMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  })
    .formatToParts(now)
    .reduce<Record<string, string>>((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year ?? '1970'}-${parts.month ?? '01'}-01`;
}

/** Today's date in India as "YYYY-MM-DD". */
export function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function shiftMonth(month: string, delta: number): string {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${String(Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

export function monthLabel(month: string, style: 'long' | 'short' = 'long'): string {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: style, year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

export function dayLabel(date: string): string {
  const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}
