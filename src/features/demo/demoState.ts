/**
 * The sample group's working state: members, expenses and payments, kept in memory only. Every
 * amount comes from the same allocation and settlement engines the server uses, and the state is
 * shaped into a `Dashboard` so the real dashboard components can draw it.
 */
import { createContext, useContext } from 'react';
import { allocate, equalSplit, type AllocationLine, type Candidate } from '@shared/allocation/index.ts';
import { suggestTransfers, type Transfer } from '@shared/settlement/settlement.ts';
import type { Bill, Dashboard, Expense, Member, MonthActivity } from '@/features/groups/api';
import { demoExpenses, demoGroupName, demoMembers, youId } from './demoData';

export const DEMO_MONTH = '2026-12-01';

export interface DemoMember {
  id: string;
  name: string;
  role: 'moderator' | 'member';
  sortOrder: number;
}

export interface DemoExpense {
  id: string;
  title: string;
  /** YYYY-MM-DD, within December 2026. */
  date: string;
  amount: bigint;
  payerId: string;
  lines: AllocationLine[];
  createdAt: string;
}

export interface DemoPayment {
  id: string;
  fromId: string;
  toId: string;
  amount: bigint;
  date: string;
  method: 'upi' | 'cash';
  voided: boolean;
}

export interface DemoState {
  members: DemoMember[];
  expenses: DemoExpense[];
  payments: DemoPayment[];
}

export type DemoAction =
  | { type: 'addExpense'; title: string; date: string; amount: bigint; payerId: string; memberIds: string[] }
  | { type: 'deleteExpense'; id: string }
  | { type: 'addMember'; name: string }
  | { type: 'recordPayment'; fromId: string; toId: string; amount: bigint; method: 'upi' | 'cash' }
  | { type: 'voidPayment'; id: string };

const DAY: Record<string, string> = {
  '18 Dec': '2026-12-18',
  '15 Dec': '2026-12-15',
  '14 Dec': '2026-12-14',
  '9 Dec': '2026-12-09',
};

export function initialDemoState(): DemoState {
  return {
    members: demoMembers.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.id === youId ? 'moderator' : 'member',
      sortOrder: m.sortOrder,
    })),
    expenses: demoExpenses.map((e, index) => ({
      id: e.id,
      title: e.title,
      date: DAY[e.date] ?? '2026-12-01',
      amount: e.totalPaise,
      payerId: e.payerId,
      lines: e.lines,
      createdAt: `2026-12-0${String(index + 1)}T10:00:00Z`,
    })),
    payments: [],
  };
}

export function candidatesOf(state: DemoState): Candidate[] {
  return state.members.map((m) => ({ id: m.id, sortOrder: m.sortOrder, active: true }));
}

/** An equal split to the paisa, or null if it can't be made. */
export function equalLines(state: DemoState, amount: bigint, memberIds: string[]): AllocationLine[] | null {
  if (amount <= 0n || memberIds.length === 0) return null;
  const candidates = candidatesOf(state);
  const result = allocate(equalSplit(amount, memberIds, candidates), candidates);
  return result.ok ? result.lines : null;
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${String(Date.now())}-${String(Math.random()).slice(2)}`;

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case 'addExpense': {
      const lines = equalLines(state, action.amount, action.memberIds);
      if (!lines) return state;
      const expense: DemoExpense = {
        id: newId(),
        title: action.title,
        date: action.date,
        amount: action.amount,
        payerId: action.payerId,
        lines,
        createdAt: new Date().toISOString(),
      };
      return { ...state, expenses: [expense, ...state.expenses] };
    }
    case 'deleteExpense':
      return { ...state, expenses: state.expenses.filter((e) => e.id !== action.id) };
    case 'addMember': {
      const sortOrder = Math.max(...state.members.map((m) => m.sortOrder)) + 1;
      return {
        ...state,
        members: [...state.members, { id: newId(), name: action.name, role: 'member', sortOrder }],
      };
    }
    case 'recordPayment':
      return {
        ...state,
        payments: [
          {
            id: newId(),
            fromId: action.fromId,
            toId: action.toId,
            amount: action.amount,
            date: '2026-12-19',
            method: action.method,
            voided: false,
          },
          ...state.payments,
        ],
      };
    case 'voidPayment':
      return {
        ...state,
        payments: state.payments.map((p) => (p.id === action.id ? { ...p, voided: true } : p)),
      };
  }
}

/** Each member's month: paid for the group, their share, payments sent and received. */
export function activityOf(state: DemoState): Map<string, MonthActivity> {
  const map = new Map<string, MonthActivity>(
    state.members.map((m) => [m.id, { paid: 0n, share: 0n, sent: 0n, received: 0n, opening: 0n }]),
  );
  const get = (id: string) => map.get(id);
  for (const e of state.expenses) {
    const payer = get(e.payerId);
    if (payer) payer.paid += e.amount;
    for (const line of e.lines) {
      const row = get(line.memberId);
      if (row) row.share += line.amountPaise;
    }
  }
  for (const p of state.payments) {
    if (p.voided) continue;
    const from = get(p.fromId);
    const to = get(p.toId);
    if (from) from.sent += p.amount;
    if (to) to.received += p.amount;
  }
  return map;
}

/** Positive: the group owes them. Negative: they owe. Always sums to zero. */
export function balancesOf(state: DemoState): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const [id, a] of activityOf(state)) out.set(id, a.paid - a.share + a.sent - a.received);
  return out;
}

/** The fewest payments that bring everyone to zero. */
export function transfersOf(state: DemoState): Transfer[] {
  const balances = balancesOf(state);
  return suggestTransfers(
    state.members.map((m) => ({
      memberId: m.id,
      balancePaise: balances.get(m.id) ?? 0n,
      sortOrder: m.sortOrder,
    })),
    { mode: 'peer_to_peer' },
  );
}

/** The demo in the shape the real dashboard components read. */
export function toDashboard(state: DemoState): Dashboard {
  const members: Member[] = state.members.map((m) => ({
    id: m.id,
    name: m.name,
    code: m.id.slice(0, 6).toUpperCase(),
    role: m.role,
    status: 'active',
    avatarId: null,
    hasAccount: true,
    defaultShare: '1',
    email: null,
    username: null,
    loginState: 'ready',
  }));
  const expenses: Expense[] = state.expenses
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((e) => ({
      id: e.id,
      title: e.title,
      category: 'other',
      notes: null,
      amount: e.amount,
      date: e.date,
      method: 'equal',
      spec: {},
      version: 1,
      createdAt: e.createdAt,
      updatedAt: e.createdAt,
      payers: [{ memberId: e.payerId, amount: e.amount }],
      shares: e.lines.map((l) => ({
        memberId: l.memberId,
        amount: l.amountPaise,
        kind: 'weighted',
        weight: '1',
      })),
      shareCount: e.lines.length,
    }));
  return {
    group: {
      id: 'demo',
      code: 'DEMO42',
      name: demoGroupName,
      status: 'active',
      settlementMode: 'peer_to_peer',
      defaultPayerId: null,
      collectorId: null,
      collectorUpi: null,
      collectorPayeeName: null,
    },
    me: { memberId: youId, role: 'moderator' },
    month: DEMO_MONTH,
    closedAt: null,
    members,
    expenses,
    activity: activityOf(state),
    balances: balancesOf(state),
    settlements: [],
  };
}

/**
 * One member's December statement, worked out from the sample's state in memory, in the shape the
 * real bill components read. Nothing is saved and no link is made. The sample has no UPI IDs, so
 * the person to pay is the first suggested payment and there is no QR code.
 */
export function demoBill(state: DemoState, memberId: string, generatedAt: string): Bill | null {
  const member = state.members.find((m) => m.id === memberId);
  if (!member) return null;
  const name = (id: string) => state.members.find((m) => m.id === id)?.name ?? 'Someone';
  const a = activityOf(state).get(memberId) ?? { paid: 0n, share: 0n, sent: 0n, received: 0n, opening: 0n };
  const balance = balancesOf(state).get(memberId) ?? 0n;
  const payTo = balance < 0n ? transfersOf(state).find((t) => t.fromMemberId === memberId) : undefined;
  return {
    groupName: demoGroupName,
    groupCode: 'DEMO42',
    memberId,
    memberName: member.name,
    memberCode: member.id.slice(0, 6).toUpperCase(),
    month: DEMO_MONTH,
    previousBalance: 0n,
    monthShare: a.share,
    monthPaid: a.paid,
    monthCredits: a.sent,
    monthReceived: a.received,
    closingBalance: balance,
    due: balance < 0n ? -balance : 0n,
    monthClosed: false,
    collector: payTo
      ? {
          memberId: payTo.toMemberId,
          name: name(payTo.toMemberId),
          upi: null,
          payeeName: name(payTo.toMemberId),
        }
      : null,
    lines: state.expenses
      .filter((e) => e.payerId === memberId || e.lines.some((l) => l.memberId === memberId))
      .sort((x, y) => x.date.localeCompare(y.date) || x.createdAt.localeCompare(y.createdAt))
      .map((e) => ({
        title: e.title,
        date: e.date,
        total: e.amount,
        share: e.lines.find((l) => l.memberId === memberId)?.amountPaise ?? 0n,
        paid: e.payerId === memberId ? e.amount : 0n,
      })),
    payments: state.payments
      .filter((p) => !p.voided && (p.fromId === memberId || p.toId === memberId))
      .map((p) => ({
        date: p.date,
        amount: p.amount,
        method: p.method,
        direction: p.fromId === memberId ? ('sent' as const) : ('received' as const),
        other: name(p.fromId === memberId ? p.toId : p.fromId),
      })),
    generatedAt,
    expiresAt: null,
    published: false,
  };
}

export interface DemoContextValue {
  state: DemoState;
  dispatch: (action: DemoAction) => void;
  dashboard: Dashboard;
  nameOf: (id: string, position?: 'subject' | 'object') => string;
  openAddExpense: () => void;
}

export const DemoContext = createContext<DemoContextValue | null>(null);

export function useDemo(): DemoContextValue {
  const value = useContext(DemoContext);
  if (!value) throw new Error('useDemo must be used inside the sample group');
  return value;
}
