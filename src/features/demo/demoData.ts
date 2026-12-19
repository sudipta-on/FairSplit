/**
 * The sample group behind /demo. It is clearly labelled as a sample in the UI and nothing in it
 * is saved. Every amount is produced by the same engines the server uses.
 */
import {
  allocate,
  equalSplit,
  fixedSplit,
  type AllocationLine,
  type AllocationSpec,
  type Candidate,
} from '@shared/allocation/index.ts';
import { balancesFrom, expensePosting } from '@shared/ledger/ledger.ts';
import { suggestTransfers, type Transfer } from '@shared/settlement/settlement.ts';
import { friends } from '@/features/home/story';

export const demoGroupName = 'Koramangala flat';
export const youId = 'you';

/** Sample members are labelled by number, not with made-up personal names. */
const demoLabels: Record<string, string> = {
  payer: 'Flatmate 1',
  coffee: 'Flatmate 2',
  flatmate: 'Flatmate 3',
  you: 'You',
};
export const demoMembers = friends.map((friend, index) => ({
  ...friend,
  name: demoLabels[friend.id] ?? friend.name,
  sortOrder: index,
}));
export const candidates: Candidate[] = demoMembers.map((m) => ({
  id: m.id,
  sortOrder: m.sortOrder,
  active: true,
}));
const everyone = demoMembers.map((m) => m.id);

/** `object` gives the lower-case "you" for the middle of a sentence. */
export function nameOf(id: string, position: 'subject' | 'object' = 'subject') {
  if (id === youId) return position === 'object' ? 'you' : 'You';
  return demoMembers.find((m) => m.id === id)?.name ?? id;
}

export interface DemoExpense {
  id: string;
  title: string;
  date: string;
  payerId: string;
  totalPaise: bigint;
  method: string;
  lines: AllocationLine[];
}

function expense(
  id: string,
  title: string,
  date: string,
  payerId: string,
  method: string,
  spec: AllocationSpec,
): DemoExpense {
  const result = allocate(spec, candidates);
  if (!result.ok) throw new Error(`Sample expense ${id} does not allocate.`);
  return { id, title, date, payerId, totalPaise: spec.totalPaise, method, lines: result.lines };
}

export const demoExpenses: DemoExpense[] = [
  expense(
    'cafe',
    'Dinner at Chai & Toast',
    '18 Dec',
    'payer',
    'Fixed for Flatmate 2 (coffee only), equal for the rest',
    fixedSplit(127790n, { coffee: 18000n }, ['payer', 'flatmate', 'you'], candidates),
  ),
  expense('wifi', 'Wi-Fi, December', '15 Dec', 'flatmate', 'Equal', equalSplit(99900n, everyone, candidates)),
  expense(
    'groceries',
    'Groceries, weekly shop',
    '14 Dec',
    'you',
    'Equal',
    equalSplit(234650n, everyone, candidates),
  ),
  expense('gas', 'Cooking gas refill', '9 Dec', 'coffee', 'Equal', equalSplit(110500n, everyone, candidates)),
];

export const demoBalances: ReadonlyMap<string, bigint> = balancesFrom(
  demoExpenses.map((e) => expensePosting(e.payerId, e.totalPaise, e.lines)),
);

export function balanceOf(id: string) {
  return demoBalances.get(id) ?? 0n;
}

export const demoTransfers: Transfer[] = suggestTransfers(
  demoMembers.map((m) => ({ memberId: m.id, balancePaise: balanceOf(m.id), sortOrder: m.sortOrder })),
  { mode: 'peer_to_peer' },
);

export function shareIn(expense: DemoExpense, memberId: string) {
  return expense.lines.find((line) => line.memberId === memberId)?.amountPaise ?? 0n;
}
