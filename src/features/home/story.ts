/**
 * The landing page's worked example. The amounts are not typed in by hand: they come from the
 * same allocation engine and ledger the server uses, so the page can never show a split
 * the product would not produce.
 */
import { allocate, fixedSplit, type Candidate } from '@shared/allocation/index.ts';
import { balancesFrom, expensePosting } from '@shared/ledger/ledger.ts';

export interface ReceiptItem {
  name: string;
  paise: bigint;
}

export const cafeName = 'Chai & Toast';
export const cafePlace = 'Koramangala, Bengaluru';

/** Prices include GST where it applies; the water bottle is sold at MRP. */
export const receiptItems: readonly ReceiptItem[] = [
  { name: 'Masala chai × 3', paise: 21000n },
  { name: 'Cold coffee', paise: 18000n },
  { name: 'Paneer sandwich × 2', paise: 39800n },
  { name: 'Maggi × 2', paise: 22000n },
  { name: 'Brownie × 2', paise: 19000n },
];
const subtotal = receiptItems.reduce((sum, item) => sum + item.paise, 0n);
/** 5% restaurant GST, rounded to the paisa. */
export const gstPaise = (subtotal * 5n + 50n) / 100n;
export const waterPaise = 2000n;
export const subtotalPaise = subtotal;
export const totalPaise = subtotal + gstPaise + waterPaise;

export interface Friend {
  id: string;
  /** First name used in the story, on the share cards and in the balances. */
  name: string;
  /** Hue used by the 3D figure and the split card. */
  colour: string;
  note: string;
}

export const friends: readonly Friend[] = [
  { id: 'payer', name: 'Ananya', colour: '#1aa3ad', note: 'Paid the whole bill' },
  { id: 'coffee', name: 'Rohan', colour: '#e0a028', note: 'Just a cold coffee' },
  { id: 'flatmate', name: 'Kabir', colour: '#d0574e', note: 'Shared the food' },
  { id: 'you', name: 'Meera', colour: '#7f8fd6', note: 'Shared the food' },
];

export const payerId = 'payer';

export function nameOf(id: string): string {
  return friends.find((friend) => friend.id === id)?.name ?? '';
}

export const payerName = nameOf('payer');
export const coffeeName = nameOf('coffee');
export const coffeeId = 'coffee';

const candidates: Candidate[] = friends.map((friend, index) => ({
  id: friend.id,
  sortOrder: index,
  active: true,
}));

/** The coffee drinker pays exactly for the cold coffee; the other three split the rest equally. */
const spec = fixedSplit(totalPaise, { coffee: 18000n }, ['payer', 'flatmate', 'you'], candidates);
const result = allocate(spec, candidates);
if (!result.ok) throw new Error('Landing example no longer allocates cleanly.');

export const shares: ReadonlyMap<string, bigint> = new Map(
  result.lines.map((line) => [line.memberId, line.amountPaise]),
);

/** Positive: the group owes them. Negative: they owe. */
export const balances: ReadonlyMap<string, bigint> = balancesFrom([
  expensePosting(payerId, totalPaise, result.lines),
]);

export function shareOf(id: string): bigint {
  return shares.get(id) ?? 0n;
}

export function balanceOf(id: string): bigint {
  return balances.get(id) ?? 0n;
}
