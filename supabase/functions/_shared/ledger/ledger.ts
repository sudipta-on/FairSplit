/**
 * Ledger postings (architecture §1.3). Every financial event becomes a set of entries, one per
 * affected member, that sum to zero.
 *
 * Sign convention: a POSITIVE balance means the group owes that member money (they will receive);
 * a NEGATIVE balance means that member owes the group (they need to pay).
 */
import { allocate } from '../allocation/allocate.ts';
import { equalSplit } from '../allocation/presets.ts';
import type { AllocationLine, Candidate, MemberId } from '../allocation/types.ts';
import type { Paise } from '../money.ts';

export interface LedgerEntry {
  memberId: MemberId;
  amountPaise: Paise;
}

/** Thrown only for programming errors; user mistakes are caught earlier by validation. */
export class LedgerInvariantError extends Error {
  override name = 'LedgerInvariantError';
}

function collapse(pairs: Iterable<readonly [MemberId, Paise]>): LedgerEntry[] {
  const totals = new Map<MemberId, Paise>();
  for (const [memberId, amount] of pairs) totals.set(memberId, (totals.get(memberId) ?? 0n) + amount);
  return [...totals]
    .filter(([, amount]) => amount !== 0n)
    .map(([memberId, amountPaise]) => ({ memberId, amountPaise }))
    .sort((a, b) => (a.memberId < b.memberId ? -1 : 1)); // keys are unique after collapsing
}

export function isBalanced(entries: readonly LedgerEntry[]): boolean {
  return entries.reduce((sum, entry) => sum + entry.amountPaise, 0n) === 0n;
}

/**
 * An expense paid by one member: the payer is credited the full amount they paid, and every
 * participant (the payer included, if they take part) is debited their share.
 *   Priya pays ₹1,000 split equally by Priya, Arjun, Kavya, Rahul →
 *   Priya +750, Arjun −250, Kavya −250, Rahul −250.
 */
export function expensePosting(
  payerId: MemberId,
  totalPaise: Paise,
  lines: readonly AllocationLine[],
): LedgerEntry[] {
  if (totalPaise <= 0n) throw new LedgerInvariantError('Expense total must be positive.');
  const shareTotal = lines.reduce((sum, line) => sum + line.amountPaise, 0n);
  if (shareTotal !== totalPaise)
    throw new LedgerInvariantError('Allocation lines must add up to the expense total.');
  return collapse([
    [payerId, totalPaise],
    ...lines.map((line) => [line.memberId, -line.amountPaise] as const),
  ]);
}

/**
 * A confirmed payment of `amountPaise` from one member to another. The payer's balance rises
 * (they owe less) and the recipient's falls (they are owed less, or now hold money for the group).
 * The recipient can be anyone — the default collector or someone chosen manually.
 */
export function paymentPosting(fromId: MemberId, toId: MemberId, amountPaise: Paise): LedgerEntry[] {
  if (fromId === toId) throw new LedgerInvariantError('A member cannot pay themselves.');
  if (amountPaise <= 0n) throw new LedgerInvariantError('Payment amount must be positive.');
  return collapse([
    [fromId, amountPaise],
    [toId, -amountPaise],
  ]);
}

/** Exact negation of an earlier posting, used when an expense is edited or deleted or a payment voided. */
export function reversalOf(entries: readonly LedgerEntry[]): LedgerEntry[] {
  return collapse(entries.map((entry) => [entry.memberId, -entry.amountPaise] as const));
}

/** Net balance per member from any number of postings. Members with no entries are absent. */
export function balancesFrom(postings: Iterable<readonly LedgerEntry[]>): Map<MemberId, Paise> {
  const balances = new Map<MemberId, Paise>();
  for (const entries of postings) {
    for (const entry of entries)
      balances.set(entry.memberId, (balances.get(entry.memberId) ?? 0n) + entry.amountPaise);
  }
  return balances;
}

/**
 * When a member leaves with an unsettled balance, bring them to zero and spread the difference
 * equally across `remaining` members (to the paisa, using the allocation engine). If the leaver was
 * owed money, the others' balances rise; if the leaver owed money, the others absorb it.
 */
export function writeOffPosting(
  departingId: MemberId,
  balancePaise: Paise,
  remaining: readonly Candidate[],
): LedgerEntry[] {
  if (balancePaise === 0n) return [];
  const others = remaining.filter((candidate) => candidate.active && candidate.id !== departingId);
  if (others.length === 0) throw new LedgerInvariantError('A write-off needs at least one remaining member.');
  const magnitude = balancePaise < 0n ? -balancePaise : balancePaise;
  const result = allocate(
    equalSplit(
      magnitude,
      others.map((candidate) => candidate.id),
      others,
    ),
    others,
    { maxTotalPaise: magnitude },
  );
  // Unreachable: an equal split of a positive amount over active members always succeeds.
  // Kept as a guard so a future engine change can never post an unbalanced write-off.
  /* v8 ignore next */
  if (!result.ok) throw new LedgerInvariantError('Write-off could not be allocated.');
  const sign = balancePaise > 0n ? 1n : -1n;
  return collapse([
    [departingId, -balancePaise],
    ...result.lines.map((line) => [line.memberId, sign * line.amountPaise] as const),
  ]);
}
