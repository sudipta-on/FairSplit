/**
 * Turns the expense form into (a) the split request the server checks and computes, and (b) a live
 * preview from the same shared engine. The server recomputes every share itself; the preview only
 * shows people what will happen before they save.
 */
import {
  allocate,
  type AllocationLine,
  type AllocationSpec,
  type Candidate,
} from '@shared/allocation/index.ts';
import { parseRupees } from '@shared/money.ts';

export type SplitMode = 'equal' | 'shares' | 'percent' | 'exact';

export interface SplitState {
  mode: SplitMode;
  /** Who takes part. */
  included: string[];
  /** Shares mode: weight per person, e.g. "2" for someone who had twice as much. */
  shares: Record<string, string>;
  /** Percent mode: percentage per person. */
  percents: Record<string, string>;
  /** Exact mode: rupees per person. Left empty = shares what's left equally. */
  exact: Record<string, string>;
}

/** The request body for save_expense's `split` argument. */
export interface ServerSplit {
  mode: 'shares' | 'percent';
  fixed: Record<string, string>;
  weights: Record<string, string>;
}

export type SplitResult =
  | { ok: true; server: ServerSplit; lines: AllocationLine[] }
  | { ok: false; message: string; memberId?: string };

const WEIGHT = /^\d{1,7}(\.\d{1,4})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

export function emptySplit(memberIds: string[]): SplitState {
  return { mode: 'equal', included: memberIds, shares: {}, percents: {}, exact: {} };
}

/**
 * The split a new expense starts with: everyone listed, weighted by their default share ratio.
 * If every ratio is the same it is a plain equal split; otherwise the ratios fill the Shares mode.
 */
export function defaultSplit(members: readonly { id: string; defaultShare: string }[]): SplitState {
  const state = emptySplit(members.map((m) => m.id));
  const ratios = new Set(members.map((m) => m.defaultShare));
  if (ratios.size <= 1) return state;
  return { ...state, mode: 'shares', shares: Object.fromEntries(members.map((m) => [m.id, m.defaultShare])) };
}

/** Members in group order: the order the engine and the server use to place leftover paise. */
export function candidatesOf(memberIds: readonly string[]): Candidate[] {
  return memberIds.map((id, index) => ({ id, sortOrder: index, active: true }));
}

/**
 * Builds the split for `totalPaise`. `memberIds` are the active members in group order; the
 * candidates passed to the engine are exactly the people taking part.
 */
export function buildSplit(totalPaise: bigint, state: SplitState, memberIds: readonly string[]): SplitResult {
  const included = memberIds.filter((id) => state.included.includes(id));
  if (included.length === 0) return { ok: false, message: 'Choose at least one person to split with.' };

  const fixed: Record<string, string> = {};
  const weights: Record<string, string> = {};
  let mode: ServerSplit['mode'] = 'shares';

  if (state.mode === 'equal') {
    for (const id of included) weights[id] = '1';
  } else if (state.mode === 'shares') {
    for (const id of included) {
      const value = (state.shares[id] ?? '').trim() || '1';
      if (!WEIGHT.test(value) || Number(value) <= 0)
        return { ok: false, message: 'Shares must be numbers above zero, like 1, 2 or 1.5.', memberId: id };
      weights[id] = value;
    }
  } else if (state.mode === 'percent') {
    mode = 'percent';
    for (const id of included) {
      const value = (state.percents[id] ?? '').trim();
      if (!PERCENT.test(value) || Number(value) <= 0)
        return { ok: false, message: 'Enter a percentage above zero for everyone included.', memberId: id };
      weights[id] = value;
    }
  } else {
    for (const id of included) {
      const value = (state.exact[id] ?? '').trim();
      if (value === '') {
        weights[id] = '1';
        continue;
      }
      if (/^0+(\.0+)?$/.test(value)) {
        fixed[id] = '0';
        continue;
      }
      const parsed = parseRupees(value);
      if (!parsed.ok) return { ok: false, message: 'Enter amounts like 250 or 249.50.', memberId: id };
      fixed[id] = parsed.paise.toString();
    }
  }

  const spec: AllocationSpec = {
    totalPaise,
    fixed: Object.fromEntries(Object.entries(fixed).map(([id, paise]) => [id, BigInt(paise)])),
    pool: { mode, weights },
    excluded: [],
  };
  const result = allocate(spec, candidatesOf(included));
  if (!result.ok) {
    const first = result.errors[0];
    const message =
      first?.code === 'NO_POOL_FOR_REMAINDER'
        ? 'The amounts must add up to the total, or leave someone empty to share what’s left.'
        : first?.code === 'FIXED_EXCEEDS_TOTAL'
          ? 'The amounts add up to more than the total.'
          : first?.code === 'PERCENT_NOT_100'
            ? 'Percentages must add up to 100.'
            : (first?.message ?? 'Check the split.');
    return { ok: false, message, ...(first?.memberId ? { memberId: first.memberId } : {}) };
  }
  return { ok: true, server: { mode, fixed, weights }, lines: result.lines };
}

/** Restores the form from a saved expense, so editing shows what was chosen. */
export function splitStateFrom(
  spec: { mode?: string; fixed?: Record<string, string>; weights?: Record<string, string> },
  method: string,
  memberIds: string[],
): SplitState {
  const fixed = spec.fixed ?? {};
  const weights = spec.weights ?? {};
  const included = memberIds.filter((id) => id in fixed || id in weights);
  const state = emptySplit(included);
  if (method === 'equal') return state;
  if (method === 'shares') return { ...state, mode: 'shares', shares: { ...weights } };
  if (method === 'percent') return { ...state, mode: 'percent', percents: { ...weights } };
  const exact: Record<string, string> = {};
  for (const [id, paise] of Object.entries(fixed)) exact[id] = paiseToInput(BigInt(paise));
  return { ...state, mode: 'exact', exact };
}

/** 24950n → "249.50", 25000n → "250": a value that reads naturally in an input. */
export function paiseToInput(paise: bigint): string {
  const rupees = paise / 100n;
  const rest = paise % 100n;
  return rest === 0n ? rupees.toString() : `${rupees.toString()}.${rest.toString().padStart(2, '0')}`;
}

export interface PayerState {
  multiple: boolean;
  single: string;
  amounts: Record<string, string>;
}

export type PayersResult =
  | { ok: true; payers: { member_id: string; amount_paise: string }[] }
  | { ok: false; message: string; memberId?: string };

export function buildPayers(totalPaise: bigint, state: PayerState): PayersResult {
  if (!state.multiple) {
    if (!state.single) return { ok: false, message: 'Choose who paid.' };
    return { ok: true, payers: [{ member_id: state.single, amount_paise: totalPaise.toString() }] };
  }
  const payers: { member_id: string; amount_paise: string }[] = [];
  let sum = 0n;
  for (const [id, raw] of Object.entries(state.amounts)) {
    if (raw.trim() === '') continue;
    const parsed = parseRupees(raw);
    if (!parsed.ok) return { ok: false, message: 'Enter amounts like 250 or 249.50.', memberId: id };
    payers.push({ member_id: id, amount_paise: parsed.paise.toString() });
    sum += parsed.paise;
  }
  if (payers.length === 0) return { ok: false, message: 'Enter how much each person paid.' };
  if (sum !== totalPaise) {
    const gap = totalPaise - sum;
    return {
      ok: false,
      message:
        gap > 0n
          ? `The amounts paid are ₹${paiseToInput(gap)} short of the total.`
          : `The amounts paid are ₹${paiseToInput(-gap)} more than the total.`,
    };
  }
  return { ok: true, payers };
}

export type ResplitResult =
  { ok: true; server: ServerSplit; lines: AllocationLine[] } | { ok: false; message: string };

/**
 * Changes one person's share of an existing expense, as in the monthly ledger: they get exactly
 * `amountPaise`, anyone else with a fixed amount keeps it, and the rest of the total is shared by
 * the others in their current ratio. `null` puts the person back into the ratio share with
 * `weight`. The server recomputes all of this when the expense is saved.
 */
export function resplitWithFixed(
  totalPaise: bigint,
  shares: readonly { memberId: string; amount: bigint; kind: 'fixed' | 'weighted'; weight: string | null }[],
  memberId: string,
  amountPaise: bigint | null,
  weight = '1',
): ResplitResult {
  const fixed: Record<string, string> = {};
  const weights: Record<string, string> = {};
  // Percent splits keep their proportions as share weights. The edited person is set below.
  for (const s of shares) {
    if (s.memberId === memberId) continue;
    if (s.kind === 'fixed') fixed[s.memberId] = s.amount.toString();
    else
      weights[s.memberId] =
        s.weight !== null && WEIGHT.test(s.weight) && Number(s.weight) > 0 ? s.weight : '1';
  }
  if (amountPaise === null) weights[memberId] = WEIGHT.test(weight) && Number(weight) > 0 ? weight : '1';
  else {
    if (amountPaise < 0n) return { ok: false, message: 'A share can’t be negative.' };
    if (amountPaise > totalPaise) return { ok: false, message: 'A share can’t be more than the expense.' };
    fixed[memberId] = amountPaise.toString();
  }

  const fixedTotal = Object.values(fixed).reduce((sum, v) => sum + BigInt(v), 0n);
  if (fixedTotal > totalPaise)
    return { ok: false, message: 'The fixed shares add up to more than the expense.' };
  if (fixedTotal < totalPaise && Object.keys(weights).length === 0)
    return { ok: false, message: 'Someone else has to share the rest of the expense.' };

  const members = [...new Set([...Object.keys(fixed), ...Object.keys(weights)])];
  const spec: AllocationSpec = {
    totalPaise,
    fixed: Object.fromEntries(Object.entries(fixed).map(([id, paise]) => [id, BigInt(paise)])),
    pool: { mode: 'shares', weights },
    excluded: [],
  };
  const result = allocate(spec, candidatesOf(members));
  if (!result.ok) return { ok: false, message: result.errors[0]?.message ?? 'Check the shares.' };
  return { ok: true, server: { mode: 'shares', fixed, weights }, lines: result.lines };
}

/** One person's part in a split edited row by row: a fixed amount, a ratio, or left out. */
export type SplitEntry =
  | { memberId: string; kind: 'fixed'; amountPaise: bigint }
  | { memberId: string; kind: 'ratio'; weight: string }
  | { memberId: string; kind: 'out' };

/**
 * The whole split at once, as in the share editor: fixed amounts come off the total first, and
 * what is left is shared by everyone on a ratio. `order` is the group order, used for the paise
 * the engine hands out when the remainder doesn't divide evenly.
 */
export function splitFromEntries(
  totalPaise: bigint,
  entries: readonly SplitEntry[],
  order: readonly string[] = entries.map((e) => e.memberId),
): ResplitResult {
  const fixed: Record<string, string> = {};
  const weights: Record<string, string> = {};
  for (const e of entries) {
    if (e.kind === 'fixed') {
      if (e.amountPaise < 0n) return { ok: false, message: 'A share can’t be negative.' };
      fixed[e.memberId] = e.amountPaise.toString();
    } else if (e.kind === 'ratio') {
      const w = e.weight.trim();
      if (!WEIGHT.test(w) || Number(w) <= 0)
        return { ok: false, message: 'Use a ratio above zero, like 1, 1.5 or 2.' };
      weights[e.memberId] = String(Number(w));
    }
  }
  const fixedTotal = Object.values(fixed).reduce((sum, v) => sum + BigInt(v), 0n);
  if (fixedTotal > totalPaise)
    return { ok: false, message: 'The fixed amounts add up to more than the expense.' };
  if (fixedTotal < totalPaise && Object.keys(weights).length === 0)
    return {
      ok: false,
      message:
        Object.keys(fixed).length === 0
          ? 'Include at least one person.'
          : 'The fixed amounts don’t cover the expense. Put someone on a ratio to share the rest.',
    };
  const inSplit = new Set([...Object.keys(fixed), ...Object.keys(weights)]);
  const members = [
    ...order.filter((id) => inSplit.has(id)),
    ...[...inSplit].filter((id) => !order.includes(id)),
  ];
  const result = allocate(
    {
      totalPaise,
      fixed: Object.fromEntries(Object.entries(fixed).map(([id, paise]) => [id, BigInt(paise)])),
      pool: { mode: 'shares', weights },
      excluded: [],
    },
    candidatesOf(members),
  );
  if (!result.ok) return { ok: false, message: result.errors[0]?.message ?? 'Check the shares.' };
  return { ok: true, server: { mode: 'shares', fixed, weights }, lines: result.lines };
}
