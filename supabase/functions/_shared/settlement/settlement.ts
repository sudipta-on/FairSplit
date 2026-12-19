/**
 * Settlement suggestions (architecture §6.6). Suggestions are ADVICE computed from balances;
 * only confirmed payments change balances. After any payment — to the default collector or to
 * someone picked manually — recomputing suggestions from the new balances is always correct.
 */
import { compareMembers } from '../allocation/allocate.ts';
import type { MemberId } from '../allocation/types.ts';
import type { Paise } from '../money.ts';
import { LedgerInvariantError } from '../ledger/ledger.ts';

export interface MemberBalance {
  memberId: MemberId;
  /** + = the group owes them; − = they owe the group. */
  balancePaise: Paise;
  sortOrder: number;
}

export interface Transfer {
  fromMemberId: MemberId;
  toMemberId: MemberId;
  amountPaise: Paise;
}

export type SettlementMode = { mode: 'peer_to_peer' } | { mode: 'collector'; collectorId: MemberId };

function assertZeroSum(balances: readonly MemberBalance[]): void {
  const total = balances.reduce((sum, balance) => sum + balance.balancePaise, 0n);
  if (total !== 0n)
    throw new LedgerInvariantError(`Balances must sum to zero (got ${total.toString()} paise).`);
}

const byKey = (balance: MemberBalance) => ({ id: balance.memberId, sortOrder: balance.sortOrder });

/**
 * Who should pay whom to bring every balance to zero.
 *
 * peer_to_peer: repeatedly match the member who owes most with the member owed most. At most n − 1
 *   transfers; ties broken by sortOrder then id so the plan is reproducible.
 * collector: everyone who owes pays the collector; the collector pays everyone who is owed.
 *   The collector's own balance needs no transfer — it is whatever is left.
 */
export function suggestTransfers(balances: readonly MemberBalance[], settlement: SettlementMode): Transfer[] {
  assertZeroSum(balances);

  if (settlement.mode === 'collector') {
    const { collectorId } = settlement;
    if (!balances.some((balance) => balance.memberId === collectorId)) {
      throw new LedgerInvariantError('The collector must be a member of the group.');
    }
    return [...balances]
      .sort((a, b) => compareMembers(byKey(a), byKey(b)))
      .filter((balance) => balance.memberId !== collectorId && balance.balancePaise !== 0n)
      .map((balance) =>
        balance.balancePaise < 0n
          ? { fromMemberId: balance.memberId, toMemberId: collectorId, amountPaise: -balance.balancePaise }
          : { fromMemberId: collectorId, toMemberId: balance.memberId, amountPaise: balance.balancePaise },
      );
  }

  const debtors = balances
    .filter((balance) => balance.balancePaise < 0n)
    .map((balance) => ({ ...balance, open: -balance.balancePaise }));
  const creditors = balances
    .filter((balance) => balance.balancePaise > 0n)
    .map((balance) => ({ ...balance, open: balance.balancePaise }));
  const largestFirst = (a: { open: Paise } & MemberBalance, b: { open: Paise } & MemberBalance) =>
    a.open !== b.open ? (a.open > b.open ? -1 : 1) : compareMembers(byKey(a), byKey(b));

  const transfers: Transfer[] = [];
  for (;;) {
    debtors.sort(largestFirst);
    creditors.sort(largestFirst);
    const debtor = debtors[0];
    const creditor = creditors[0];
    if (debtor === undefined || creditor === undefined) break;
    const amount = debtor.open < creditor.open ? debtor.open : creditor.open;
    transfers.push({ fromMemberId: debtor.memberId, toMemberId: creditor.memberId, amountPaise: amount });
    debtor.open -= amount;
    creditor.open -= amount;
    if (debtor.open === 0n) debtors.shift();
    if (creditor.open === 0n) creditors.shift();
  }
  return transfers;
}

export interface PaymentSuggestion {
  toMemberId: MemberId;
  amountPaise: Paise;
}

/**
 * Pre-fills the "Record payment" form for `payerId`. In collector mode the recipient defaults to
 * the collector; in peer-to-peer mode to the member they owe most. The form lets a moderator change
 * the recipient — `previewPayment` shows the effect of any choice before it is confirmed.
 * Returns null when the payer has nothing to pay.
 */
export function suggestPayment(
  payerId: MemberId,
  balances: readonly MemberBalance[],
  settlement: SettlementMode,
): PaymentSuggestion | null {
  const own = suggestTransfers(balances, settlement).filter((transfer) => transfer.fromMemberId === payerId);
  const first = own[0];
  if (first === undefined) return null;
  return { toMemberId: first.toMemberId, amountPaise: first.amountPaise };
}

/** Balances as they would be after a payment, for the confirmation screen. Does not mutate input. */
export function previewPayment(
  balances: readonly MemberBalance[],
  fromId: MemberId,
  toId: MemberId,
  amountPaise: Paise,
): MemberBalance[] {
  if (fromId === toId) throw new LedgerInvariantError('A member cannot pay themselves.');
  if (amountPaise <= 0n) throw new LedgerInvariantError('Payment amount must be positive.');
  return balances.map((balance) =>
    balance.memberId === fromId
      ? { ...balance, balancePaise: balance.balancePaise + amountPaise }
      : balance.memberId === toId
        ? { ...balance, balancePaise: balance.balancePaise - amountPaise }
        : balance,
  );
}

export type TransferStatus = 'open' | 'partially_settled' | 'settled';

/**
 * Progress of a snapshotted suggested transfer from the confirmed payments linked to it.
 * Overpayment is reported as settled; the surplus already shows up in balances.
 */
export function transferProgress(amountPaise: Paise, confirmedPaymentsPaise: readonly Paise[]) {
  const settledPaise = confirmedPaymentsPaise.reduce((sum, amount) => sum + amount, 0n);
  const status: TransferStatus =
    settledPaise <= 0n ? 'open' : settledPaise >= amountPaise ? 'settled' : 'partially_settled';
  const remainingPaise = settledPaise >= amountPaise ? 0n : amountPaise - settledPaise;
  return { settledPaise, remainingPaise, status };
}
